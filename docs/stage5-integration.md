# 阶段 5 宿主接线与复验

基线为 `vexo-native` 的 `be8dfaa`，Flutter 3.35.7、Dart 3.9.2、Rust 1.91.1。原始增量包保留在 `docs/stage5-integration-package/`，只排除该目录中的历史示例分析。正式实现和测试位于 `lib/features/chat/data/stage5/integration/` 与 `test/stage5_integration/`。不要在已合并分支重跑旧的正则合并脚本。

## 与参考包的差异

- 生产组合根使用 `stage5ProductionOverrides` 与 `Stage5Boot`。只有登录态能建立账号作用域。退出时先停止推送和收件，关闭引擎，再撤销登录凭据。普通退出不擦库。设备身份变化通过 `identityKeyChanges` 转发，查看安全号码后需再点确认，新变化会使之前的核对失效。
- 宿主 `_run` 接收无参回调。`withStage5Database` 在原队列中通过 `_touch(accountId)` 取得同一 SQLCipher 连接。现存库缺钥会拒绝打开。Drift v2 保留 11 张旧表，新增 `vexo_olm_state`、`vexo_olm_receipt`、`vexo_private_outbox` 和 `vexo_push_seen`。显式 `clearAccount` 将四表加入同一批处理。升级后不可用旧版直接打开 v2 文件。
- 宿主使用 `SseConnection(status, body)`，通过 UTF-8 流解码器保留跨块字符。Dio 只访问 `https://47.239.0.90/api/events`，禁止重定向，凭据和恢复游标仅放请求头。控制器通过 `attachEvents` 接收过滤后的流，只有已核验的移动 SDK 端口才调用 `startJim`。Windows 沿用 SSE。
- 适配 `client` 包名和 `ClaimedDeviceKey.identityKey` 的 `DeviceIdentity` 类型。消息请求、附件和私聊转发使用账号密文客户端。密文和发送状态一起持久化，重试前校验目标与设备。旧版明文消息请求仍被拒绝。

## Linux 复验

先安装与主机架构匹配的 SQLCipher 4 动态库，设置 `VEXO_TEST_SQLCIPHER` 为其绝对路径。本次使用 SQLCipher 4.6.1。普通 SQLite 测试还需要能加载系统 `libsqlite3.so`。若系统仅有 `libsqlite3.so.0`，可在临时目录创建同名无版本软链接并把该目录加入测试进程的 `LD_LIBRARY_PATH`。

```bash
flutter pub get
dart run build_runner build --build-filter=lib/core/data/drift/vexo_drift_database.g.dart
(cd rust && cargo build --locked && cargo test --locked)
export VEXO_TEST_BRIDGE="$PWD/rust/target/debug/libvexo_olm_bridge.so"
test -s "$VEXO_TEST_SQLCIPHER" && test -s "$VEXO_TEST_BRIDGE"
flutter analyze --no-pub
flutter test --no-pub --concurrency=4 -r expanded
python3 tool/stage5/ios_registrant.py --check
```

缺少原生桥或实验二进制时，部分原生测试会跳过，复验时应检查跳过计数。迁移测试用基线 Drift 的 `sqlite_master` 导出 11 张表的 DDL，保存在 `test/fixtures/drift_v1_schema.json`。合成账号测试覆盖旧数据保留、错钥拒绝、迁移和清表回滚、重开、换号、重试和身份确认。错钥测试会触发 SQLCipher 预期的解密错误日志。每个账号使用不同文件和 executor，Drift 调试模式可提示存在多个数据库实例。

## 原生构建与上线限制

- iOS 最低版本 15.0。依赖变更后用 `python3 tool/stage5/ios_registrant.py` 更新禁用自动 APNs 注册的副本，再用 `--check` 核对。macOS 上 `scripts/build_ios_rust.sh` 完成双架构模拟器合并和真机静态库构建后调用链接脚本。签名和 `app.nova.client` 保持基线值。
- Android 在本地设置 `ANDROID_NDK_HOME` 和与工程一致的 `ANDROID_MIN_API`，执行 `scripts/build_android_rust.sh` 或同名 PowerShell 脚本。Gradle 属性 `-PverifyVexoOlm=true` 可校验三个 ABI。Windows 在 MSVC 环境执行 `scripts/build_windows_rust.ps1` 后由 CMake 打包 DLL。
- 生产开关全部默认关闭，私聊密文契约和推送 `serverContractVerified` 均未确认。仍需核验密钥绑定与迁移授权、对端设备目录、密文请求及媒体契约、推送注册与解绑。已对照 `juggle_im 0.10.72` Dart API，仍需验证移动 SDK 内容编码、持久化和日志行为。Windows 原生 JIM/WNS、iOS APNs 和 Android FCM 均需平台实测。Linux 验证不覆盖三个目标平台的安装、签名和真机通知。

## 本次验证结果

Linux x86_64 上，`flutter analyze` 零问题，`flutter test` 全量 234 项通过、0 失败、0 跳过。其中包含 15 项新增集成测试，以及仓库原有的两项依赖 Rust 实验程序的测试。另跑 `cargo test --locked --offline`，5 项通过。已核对 iOS 15.0 配置、应用标识与签名字段，检查 iOS 注册副本及 Bash 脚本语法。未连接生产后端，未在服务器上构建应用。
