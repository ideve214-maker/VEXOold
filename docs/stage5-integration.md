# 阶段 5 宿主接线与复验

基线为 `vexo-native` 的 `be8dfaa`，Flutter 3.35.7、Dart 3.9.2、Rust 1.91.1。原始增量包保留在 `docs/stage5-integration-package/`，只排除该目录中的历史示例分析。正式实现和测试位于 `lib/features/chat/data/stage5/integration/` 与 `test/stage5_integration/`。不要在已合并分支重跑旧的正则合并脚本。

近期验收入口为 [密文回执及待批服务端契约](stage5-server-contract.md)、[Android 真机脚本与清单](android-device-check.md)、[Windows 与 iOS 构建](native-build-checks.md) 和 [覆盖安装及签名准备](release-upgrade.md)。

## 与参考包的差异

- 生产组合根使用 `stage5ProductionOverrides` 与 `Stage5Boot`。只有登录态能建立账号作用域。退出时先用旧账号凭据解绑已注册推送，停止收件，关闭引擎，再清理四表和撤销登录凭据。设备身份变化通过 `identityKeyChanges` 转发，查看安全号码后需再点确认，新变化会使之前的核对失效。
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

## 上一批验证结果

Linux x86_64 上，`flutter analyze` 零问题，`flutter test` 全量 234 项通过、0 失败、0 跳过。其中包含 15 项新增集成测试，以及仓库原有的两项依赖 Rust 实验程序的测试。另跑 `cargo test --locked --offline`，5 项通过。已核对 iOS 15.0 配置、应用标识与签名字段，检查 iOS 注册副本及 Bash 脚本语法。未连接生产后端，未在服务器上构建应用。


## 普通文本与账号生命周期

- 登录和恢复会话经 `AuthRepository` 复用原有接口。登录后只读拉取 `GET /api/e2ee/keys`。公开身份仅在本次会话内缓存，不缓存预密钥。对端在打开私聊、手动核对、发送和重试时通过 `GET /api/e2ee/keys/:user` 重新校验。设备列表字段沿用原仓库的 devices 或 keys，缺失或异常时拒绝使用。仍需脱敏的线上样本确认字段。
- 开启 Olm 后，私聊页的盾牌按钮可以重新检查设备。身份变化或首次见面时，查看安全号码并通过可信渠道核对后才可点“已核对，信任设备”。确认不会自动重发。原密文绑定的设备已变化时，旧记录继续被拦截。
- 文本发送要求 olm、send、privateContractVerified 全开。先领取预密钥，原子提交棘轮和密文，提交完成后才 POST。超时后可在会话内重试原密文，重开页面也可找到未确认记录。重试不再 claim 或加密。只有加密回执中的消息 ID 有效、clientId 和密文匹配，且可选会话与发送设备字段无冲突时才删除对应记录。TODO 用脱敏样本确认回执字段和服务端 clientId 幂等行为。
- 退出会丢弃未确认密文、已解密回执及推送去重记录。为保留原有设备密钥和棘轮，先在同一账号 SQLCipher 事务中把 sealed_blob 移到保留的 kv_entries 项 stage5:sealed-session，清空四张阶段 5 表。下次同账号首次使用阶段 5 存储时事务移回。冲突或失败整笔回滚，不覆盖、不重建。显式 clearAccount 也会清除移存项。解绑或本机清理失败仍退出并显示未确认提示。

## juggle_im 0.10.72 核对记录

- 对照 pub 包 lib/juggle_im.dart、lib/model/connection_listener.dart 和两端 JuggleIMFlutterWrapper。实际调用 setServers(List<String>)、init(String, [InitConfig?])、connect(String)、disconnect(bool)，退出传 false。addConnectionListener 和 removeConnectionListener 按字符串键管理，连接回调参数是 int、int、String。消息及撤回分别使用单例的 onMessageReceive 和 onMessageRecall，每个回调接收一个 Message。
- 仅 Android 在 mobileJim、mobileContractVerified 和 SSE 均开启时才使用此接收端口。只接受当前固定 HTTPS 源，token 单独传给 connect。插件示例的 wss 地址不作协议转换。只投影结构校验通过的 jg:text 密文，私聊须唯一匹配已有会话。已用插件真实 Dart 层和模拟 MethodChannel 验证调用与监听器释放。
- iOS 的 ios/Classes/JuggleIMFlutterWrapper.m 中 disconnect 分支未调用 result(nil)，Dart Future 可能一直等待。修复并验证前禁用该原生通道。两端原生包装器只读取 consoleLevel，未见读取 writeLevel。TODO 需实机核对 SDK 写盘、网络传输、日志关闭、VEXO 消息注册与密文样本，以及 HTTPS 地址是否受支持。全部生产开关继续关闭。

## Android 本地复验

Flutter 3.35.7 使用 minSdk 24，按本机 SDK 路径设置 ANDROID_HOME、ANDROID_NDK_HOME 和 JAVA_HOME。执行以下命令，最后一步检查通用 APK 的压缩包完整性，以及三个 ABI 下的 Flutter、FRB、SQLCipher 动态库和 ELF 头。本次实际验收使用下方的独立分包。

```sh
ANDROID_MIN_API=24 bash scripts/build_android_rust.sh
ORG_GRADLE_PROJECT_verifyVexoOlm=true flutter build apk --debug
python3 tool/stage5/verify_android_apk.py
```

本批宿主复验使用 Flutter 3.35.7、Dart 3.9.2，加载真实 Linux FRB 动态库、Rust 实验程序和 SQLCipher 4.6.1。`flutter analyze` 零问题，`flutter test` 237 项通过，0 失败，0 跳过。Android NDK 27.0.12077973 已生成三种目标 ABI 的动态库，独立核对 SQLCipher 4.10.0 AAR 所含库的架构一致。

### 按 ABI 打包验证

本次在 Linux 工作区本地使用 JDK 21、Android SDK 36、Build Tools 35.0.0、独立 CMake 3.22.1 和 Ninja。CMake 路径仅写入未跟踪的 android/local.properties。七牛 SDK 8.7.0 与宿主的应用名冲突，主清单仅为 android:label 添加 tools:replace，保留 VEXO、现有签名配置与 app.nova.client。

工作区容量限制下逐个构建，保留每次输出后再切换目标。在运行过上方 Rust 脚本并取得 Flutter 依赖的工程根目录执行以下命令。

```sh
set -e
mkdir -p build/verified-apks
for pair in android-arm64:arm64-v8a android-arm:armeabi-v7a android-x64:x86_64; do
  abi=${pair#*:}
  ORG_GRADLE_PROJECT_verifyVexoOlm=true flutter build apk --debug --no-pub \
    --split-per-abi --target-platform "${pair%:*}"
  apk="build/app/outputs/flutter-apk/app-$abi-debug.apk"
  python3 tool/stage5/verify_android_apk.py --abi "$abi" "$apk"
  "$ANDROID_HOME/build-tools/35.0.0/apksigner" verify --verbose "$apk"
  "$ANDROID_HOME/build-tools/35.0.0/aapt" dump badging "$apk" |
    grep -E '^(package:|native-code:|sdkVersion:|application-label:)'
  cp "$apk" build/verified-apks/
done
```

### 本批 Android 验收结果

三个 Debug 分包均通过 APK v2 签名、ZIP 完整性和原生库架构检查。使用 `--abi` 时，脚本还会拒绝包含其他架构的分包。三个包的应用名都是 VEXO，包名为 `app.nova.client`，版本为 2.1.8，最低 API 为 24。

| ABI | versionCode | libflutter.so 字节 | libvexo_olm_bridge.so 字节 | libsqlcipher.so 字节 |
| --- | ---: | ---: | ---: | ---: |
| arm64-v8a | 2001 | 36,364,048 | 1,264,232 | 5,187,544 |
| armeabi-v7a | 1001 | 30,927,704 | 868,764 | 3,557,424 |
| x86_64 | 4001 | 37,480,072 | 1,405,408 | 5,746,024 |

本次覆盖编译和安装包静态检查。尚未在 Android 真机或模拟器中执行安装、FRB 调用、SQLCipher 开库、推送解绑或 JIM 消息收发。服务端契约仍待核实，生产加密开关保持关闭。未更改签名、应用标识或 iOS 配置。
