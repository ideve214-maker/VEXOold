# VEXO 阶段5硬骨头实现 / 2026-12-20（北京时间）

## 0. 交付结论、实际验收与合并门槛

**P0-1 真实公共 WASM 版本级互通通过；FRB 真实生成且 Linux 主机动态库验证通过。生产发布仍 fail-closed。**

用户提供现有 app Flutter 3.35.7 / Dart 3.9.2、217/217 测试、Android debug APK 信息，
本次环境有 2.1.7 旧端源码及早期 Flutter 工程，没有包含上述最新合并分支的真实
`E2eeEngine` DTO 构造器、Riverpod provider、DriftAppDatabase schema 或 Firebase 签名配置。
此 ZIP 从根目录 overlay，不覆盖任何现有业务代码、路由、pubspec 或数据库文件。
实际合并后仍需运行你的 217+ 项全量测试和三端签名打包；不能把隔离契约检查等同于你的工程通过。

| 实验 | 实际结果 | 边界 |
|---|---|---|
| Node 24.24.0 加载 @kinsh/vodozemac-wasm 0.4.2 的真实 pkg-web WASM，Rust 1.91.1/Vodozemac 0.9.0 | 21 项通过（interop.log） | 标称版本一致的公共发行产物，不是从实际 2.1.7 壳提取部署字节；没有代理 WASM 冒充旧版 |
| Rust cargo test --locked --offline | 5 项通过（cargo_test.log） | 主机原生，合成密钥 |
| 原始 Dart 离线测试（真实 Rust CLI 加密） | 19 项通过（dart_selftest.log） | CLI 仅测试；生产只用 FRB |
| FRB 代码生成（官方 codegen 2.11.1、cargo-expand 1.0.118） | 实际生成，Rust 编译成功 | 最初缺 cargo-expand，后从校验公开 crate 归档离线构建；记录保留 |
| 真正 Dart FRB 运行 Linux .so | 4 组回放 + 损坏 pickle 拒绝；全套 Dart 19 项用真实 FRB 复跑通过，见 frb_host_smoke.log | Linux 实验目标不是用户三端签名产物 |
| Drift + SQLite 真事务 fixture | 1 个综合测试通过：回滚、CAS、receipt、密文 outbox、隔离、去重、扫文件（drift_sqlite_selftest.log） | 系统 SQLite + Rust AEAD，不是你实际 SQLCipher 实现的 PRAGMA key 验收 |
| 隔离契约边界 | 2 项通过（contract_boundary_test.log） | 固定真实测试密文，不假装 fixture 是加密；SSE 使用 test-only event 构造器 |
| 隔离契约 Dart analyze | No issues found（contract_harness_analyze.log） | 真实固定依赖源码 + 用户给的方法签名的隔离 stub，非生产建议类，stub 不在 overlay |
| Flutter test | 本环境 Flutter 工具启动时依赖更新遇 TLS 错误，未运行 | 提供 Flutter test wrapper；不能声称本次 Flutter 测试全绿 |
| Android/iOS/Windows | 均未在本任务真实构建、签名、真机测试 | 只给可执行构建脚本、生成代码和验收要求 |

完整日志和合成测试向量在 `experiments/p0_1/`。真实旧部署 WASM 本体未提供：
公共 npm 压缩包及 pkg-web/pkg-node WASM 的 SHA256 已验证，两个 WASM 字节哈希相同。
**实际发布壳互通仍是未验证项**：请从 2.1.7 最终构建中安全提取内嵌 WASM
（不提取真实用户密钥），比 SHA256、用合成身份运行同一 harness；
若 hash 不同，必须重新跑完整三向及旧 pickle 导入，再决定启用。版本相同不代表部署内容完全相同。
向量全部是合成设备；任何真实密钥禁止作为测试 fixture。

## 1. 合并顺序（保持原有导航和 API）

1. 创建独立 stage5 合并分支，备份现有 **加密** 数据库和设备密钥清单，不删除/改写旧壳数据；
   解压 ZIP 根内容到 vexo_native 工程根。检查 FILE_MANIFEST.tsv。
2. 读 `docs/身份与迁移安全约束.md` 与 `docs/服务端最小密文契约.md`。
   现有生产依赖保留 fail-closed provider，不把验证开关打开。
3. 将 `merge/pubspec.stage5.dependencies.yaml` 的新增依赖精确合并进当前 pubspec；
   不替换现有文件，保留资产、其他功能依赖、测试依赖，运行 `flutter pub get`，提交实际 lock。
   不添加管理端接口。
4. 按 `merge/SQL_migration.md` 在已有 SQLCipher DriftAppDatabase 的创建和迁移事务中增加
   四个独立表（olm_state、olm_receipt、private_outbox、push_seen）。
   原 EncryptedHistoryStore/聊天历史/草稿/DriftAppDatabase 不重写。现有 schema 未提供，
   不能给伪造的完整改后文件。若 SQLCipher 错钥打不开、表创建失败或设备绑定密钥丢失，
   明确报错，绝不删库。
5. 先合并纯 Rust crate/实际生成 Dart API、数据核心和状态存储；
   执行本节后面的离线实验和 Flutter wrapper、实际 app 全量测试。
   将 `DriftAtomicCiphertextStore(actualEncryptedDb)`、
   `SecureOlmBindingKeys(existingSecureStorage,rust,selectedKeyId)`、
   `SealedOlmStateStore` 注入账号级 provider。键需系统保护和账号隔离；
   Windows 的 DPAPI/凭据生命周期、Android Keystore 及备份、iOS Keychain access group
   真机审计必须通过。不要在 ensureDevice 中 stageNewKey 或 provisionNew。
6. E2eeContractCodec 将实际 DeviceIdentity/EncryptedEnvelope/ClaimedDeviceKey/E2eePayload/
   IdentityKeyChanged 的构造器和序列化集中接入；必须沿用现有抽象，完全不更改接口。
   提供真实认证 Key Directory 查询回调（见契约清单）。当前 `OlmActivation.disabled()`
   为默认；以下所有开关保持默认关闭直至验收门槛通过：
   - 真实 2.1.7 部署 WASM、真实现有合成账户旧外层记录、旧 writer 冻结与身份独立校验；
   - iOS、Android、Windows 真实 FRB native 编译/装包、Ffi smoke、密钥/文件权限、
     设备密钥错钥/轮换/退出登录，以及真实 app 的代码与全量测试；
   - SDK / 服务器字段、授权、完整设备列表证据。
7. Windows 将 SSE-only 适配接入现有 chat repo，使用当前 EventsClient；
   如果 SSE 已由全局服务启动则 ownsEventsLifecycle=false，否则设 true 并让唯一 owner 启动。
   规范事件已经有原 reducer 时只接一次；SSE 适配与 SDK 双路同收必须使用既有去重 reducer。
   JuggleIM SDK 在移动平台的默认端口不可用；实际 token 503 时不造凭据、不初始化 SDK。
8. 仅接密文 request/forward/attachment client 到相应原 UI 操作；原来的明文 code path 全部拒绝。
   开关 false 时按钮点击只报明确错误，不能回落旧调用。重试使用 outbox，不能重新加密同一 clientId。
9. PushCoordinator 默认 serverContractVerified=false。FCM/APNs/WNS 接口和真实服务器
   合约验收后才能打开；不增加导航入口。本地通知冷启动 takeInitialHint 通过 PushCoordinator.handleLocalInitialOpen 同一账号校验和去重通路进入已有路由。所有新组件为数据层，不修改深色界面或滚动控制，
   不增加 AI 头像角标、不改变官方内部账号标签。

## 2. 版本与选型

| 项目 | 固定版本 | 理由 / 否掉的备选 |
|---|---|---|
| Flutter / Dart | 3.35.7 / 3.9.2 | 用户现有已通过；不在本阶段升级 SDK |
| Rust | 1.91.1 | 本次实际通过构建；不用未知 Rust nightly |
| Vodozemac | 0.9.0 | Apache-2.0、公共 0.4.2 WASM pickle/Olm 实验通过；不使用 AGPL flutter_vodozemac、不用 Dart 重写、不改用另一个不兼容协议；发布前再做供应链/CVE 审计 |
| flutter_rust_bridge | Rust、Dart、生成器均 2.11.1 | 实际生成及动态库验证；通用 Typed JSON RPC，后续可升级为 typed API 但不能改 wire；否定手写 FFI 密码逻辑 |
| cargo-expand | 1.0.118 | 实际生成器需要，已离线构建验证 |
| aes-gcm / base64 / rand / sha2 | 0.10.3 / 0.22.1 / 0.8.5 / 0.10.9 | RustCrypto AEAD、标准 base64、OS 随机、旧安全号码；不使用自研加密、固定 nonce、登录 token 作为 key |
| serde / serde_json | 1.0.228 / 1.0.145 | pickle 原 JSON + 严格边界；Cargo.lock 锁定全部传递依赖 |
| juggle_im | 0.10.72 | Dart 包明确 Android/iOS、Dart >=3.7.2；实际 archive 源码检查了 setServers、init、connect、disconnect、listener、TextMessage 等。pub uploader 未验证，厂商真实性/SDK 加密 DB/日志需真机验证；Windows 不捏造 SDK 或私有 WS 协议 |
| firebase_core / firebase_messaging | 4.1.1 / 16.0.1 | 包 SDK 约束兼容用户版本，源码核对 FCM API；不用不支持 Windows 的 FCM 假装 WNS |
| flutter_local_notifications | 19.4.2 | 支持 Android/iOS/Windows 本地通知，源 API 核对；不升级到要求更新 Flutter 的版本 |
| 原依赖 | flutter_riverpod 2.6.1, go_router 16.2.4, dio 5.9.0, flutter_secure_storage 9.2.4, drift 2.31.0, sqlite3 2.9.4, sqlcipher_flutter_libs 0.6.8 | 复用用户已落地依赖；不引入额外状态管理/路由/数据库 |

## 3. 离线实验与生成命令（工程根）

安装 Rust 1.91.1 后执行；公共依赖首次下载属于构建工具链，不请求生产后端。
若已经准备好缓存可加 --offline。Node 需有 webcrypto + ESM，实测 24.24.0；
实验包已内置，无须 npm install 或在线拉旧版。以下路径在工程根：

```sh
cargo build --manifest-path rust/Cargo.toml --locked
node experiments/p0_1/interop.mjs
cargo test --manifest-path rust/Cargo.toml --locked
dart test/stage5/standalone_selftest.dart
dart test/stage5/drift_store_selftest.dart
flutter test test/stage5/stage5_offline_test.dart test/stage5/drift_stage5_store_test.dart
flutter analyze
flutter test
```

Windows 运行 `node experiments/p0_1/interop.mjs rust/target/debug/olm_experiment.exe`，
`dart test/stage5/standalone_selftest.dart rust/target/debug/olm_experiment.exe`；
Linux 若系统仅有 libsqlite3.so.0，测试环境可将 libsqlite3.so 指向该系统库，
不能把 Linux 这个普通 SQLite fixture 当成 SQLCipher 生产验证。
契约边界测试：test/stage5/contract_boundary_conformance.dart 的两个 helper 传入实际 DTO/codec 和合成事件，分别验证请求默认关闭、同 clientId 超时重发密文不变及 SSE lifecycle/去重；本次隔离 fixture 两项通过。
真实 SQLCipher 追加测试：`test/stage5/sqlcipher_history_conformance.dart` 提供注册函数，
传入现有 DriftAppDatabase 的临时 fixture、真正的错钥 query、轮换、DB/WAL/SHM 文件枚举。
需实际分支夹具，不能在当前环境假造。错误密钥必须在 query 时失败，而不是仅测试 open handle。

已生成文件 `rust/src/frb_generated.rs` 与
`lib/features/chat/data/stage5/generated/{frb_generated.dart,frb_generated.io.dart,api/olm.dart}`；
`frb_olm_loader.dart` 真实调用 native.olmCall(request:...)、VexoRustLib.init。
FRB --no-web 2.11.1 仍生成不存在的 web 条件 import；脚本只删除该条件 clause，
保留实际生成的 native 代码。本应用无 web 目标。没有用 FFI mock。
API 改动后，先安装固定工具（用户开发机）：

```sh
cargo install flutter_rust_bridge_codegen --version 2.11.1 --locked
cargo install cargo-expand --version 1.0.118 --locked
python scripts/generate_frb.py
```

脚本精确调用：
```sh
flutter_rust_bridge_codegen generate --rust-input crate::api::olm --rust-root rust --rust-output rust/src/frb_generated.rs --dart-output lib/features/chat/data/stage5/generated --dart-entrypoint-class-name VexoRustLib --dart-root . --no-web --no-build-runner --no-auto-upgrade-dependency --no-deps-check --no-dart-fix --stop-on-error
```
生成器校验真实 mod frb_generated;、生成文件存在和 cargo build。
生成/编译失败不可切换到 stub、Dart Olm 或纯文本。
本次官方生成器最初缺 cargo-expand；后使用校验公开归档离线构建，真实生成成功。
生产不依赖 CLI；FRB host 向量回放：
```sh
dart experiments/p0_1/frb_host_smoke.dart /absolute/path/to/libvexo_olm_bridge.so
```
Windows 参数改 DLL 绝对路径；macOS 用户可在宿主实验使用 dylib（非 iOS 设备）。
这只是主机实验，不能替代三端加载与签名测试。

## 4. 三端构建及未验证项

| 平台 | 操作 | 验收 |
|---|---|---|
| Android | 设置实际 ANDROID_NDK_HOME、ANDROID_MIN_API；Linux/macOS 执行 scripts/build_android_rust.sh，Windows 执行 scripts/build_android_rust.ps1；三 ABI .so 到现有 android/app/src/main/jniLibs；flutter build apk --debug / --release | ABI 与 Flutter runner 对齐，APK 内 .so，FRB init+互通+错钥行为；真实 Keystore/SQLCipher；release 16KB 对齐，NDK/AGP/Play 要求当前配置验证；证书校验无 bypass |
| iOS | macOS + Xcode，设置实际 IPHONEOS_DEPLOYMENT_TARGET，scripts/build_ios_rust.sh；生成 device、simulator archive 和 XCFramework。选择一种链接方式：推荐在 Runner 实际构建 config 末尾 include ios/stage5/VexoOlmLink.xcconfig，通过 force_load 选择架构静态库，不再重复链接 XCFramework；flutter build ios --no-codesign 后实际签名 archive | 真机 arm64、sim arm64/x64，对应 Rust/Flutter 产物，nm 检查 FRB 符号，ExternalLibrary.process() 加载，Keychain access group/备份/迁移，签名证书、Provisioning、APNs entitlements。链接策略未在本机 Xcode 运行，不能当签名已通过 |
| Windows | Visual Studio C++ Desktop / Windows SDK / MSVC，scripts/build_windows_rust.ps1 -Target x86_64-pc-windows-msvc；在现有 windows/CMakeLists.txt 定义 INSTALL_BUNDLE_LIB_DIR 后插入 `include(stage5/install_olm.cmake)`，flutter build windows | DLL 放 EXE 同目录（非当前工作目录查找）；MSIX/VC runtime/签名，DPAPI/凭据访问与备份风险；16:9/21:9 原布局不动；真实 WNS 与 Juggle SDK 门槛独立验收 |

本次未改现有 android Gradle/iOS Xcode/Windows CMake 的完整文件：实际合并分支文件未提供。
以上为新增完整脚本和必要插入点。Android flutter_local_notifications 19.4.2
要求 compileSdk >=35、core-library desugaring（核对包 README，现有 Gradle 文件和 Java/AGP 版本后再合并）。
Firebase 自有 google-services.json / GoogleService-Info.plist 和 FirebaseOptions
需实际项目配置；不包含真实私钥。Android 13+ permission、iOS push capability /
Background Modes / Firebase APNs .p8 配置、FCM 真实 token 刷新验证。
Windows WNS 走 Windows App SDK desktop PushNotificationManager.CreateChannelAsync，
不是 UWP 的假装兼容；WNS native MethodChannel ABI 为本项目定义，
native C++ 接入需真实包身份 / Entra app registration 与 Windows App SDK 版本，
未接入时 WnsMethodChannelPort/WindowsWnsPush 明确拒绝。

## 5. 对接契约与 TODO 阻断

| 接口 | 实现 | 需要真实合并文件/合成样本才能启用 |
|---|---|---|
| E2eeEngine 全部 7 个方法及 identityKeyChanges 流 | VodozemacE2eeEngine（不改名、不改签名，core 真实 Olm） | lib/features/chat/data/e2ee_engine.dart 实际 DTO 构造器、payload encode/decode、keyUpload tuple 第一项含义、IdentityKeyChanged 构造器、目录/claim 完整字段；E2eeContractCodec 明确注入 |
| EncryptedHistoryStore | 不重写；现有实现保持。Drift 增量 adapter 管理独立 Olm state/receipt/outbox | 真实 DB migration、错钥/轮换 test fixture，SSE cursor 提交顺序、退出账号不能误删密钥 |
| JuggleImAdapter | SseHttpJuggleImAdapter / NativeJuggleImAdapter / MobileJuggleSdkPort | ServerEvent getter 与 JimRawMessage constructor、JimConnectionState 枚举值，ImCredentials 映射；合成 SDK 的 JIM contentType/extra、单群聊 ID、登录失败、撤回、duplicate 样本。源码中 503 走 SSE。SDK 仅收、HTTP 负责发 |
| EventsClient | 复用，不创建新 SSE 实现 | 事件名/getter 真实形状和生命周期 owner，注入 JimAdapterCodec，projectLegacySse 处理已见旧 wire；测试真实 reducer 合并 Jim 临时 ID/SSE 正式 ID |
| Message request/attachment/forward | PrivateCiphertextClient / ProposedOpaqueAttachmentPort / DriftCiphertextOutbox，默认关闭 | 服务端仅按 docs 提案增量；新 endpoint 未发现不编造，响应字段需合成样本、幂等/授权/附件校验，E2eePayload 新附件 schema 未确定 |
| Push | AndroidFcmPush、IosFcmApnsPush、WindowsWnsPush、GenericLocalNotifications、PushCoordinator | 真实注册/解绑/解析端点、账号 binding 规则、平台凭据、Windows App SDK native 版本、操作系统后台/冷启动，服务端禁止正文 |
| Windows JIM FFI | JuggleNativePort 与平台选择，有与移动 SDK 相同的 receive-only native adapter | 厂商官方 Windows SDK DLL、C ABI header/线程回调/重连/回收/回调取消、ARM64/x64、日志/本地库加密、许可、发送只走 HTTP 的证据。未公开 WS 协议不直连 |

## 6. 风险、自检和生产禁用项

- [x] 真 Wasm npm 0.4.2 与 native Rust 密文互通，真实生成 FRB，旧 pickle 身份与 ratchet 保持，合成 WebCrypto handoff。
- [x] 代码 E2EE fail-closed，NO_PEER_KEYS、NOT_FOR_DEVICE、坏 pickle、错误密钥、错账号、身份变化、持久化失败均拒绝；无自动新身份、无自动信任。
- [x] 账号隔离、AEAD blob、单数据库事务 state + receipt，真实 SQLite rollback 和扫描；密文 outbox 严格字段检查，无出站明文。
- [x] JIM ciphertext 原串、JIM 临时/规范 ID 去重、撤回独立、SSE-only 明确标记。
- [x] 推送客户端只构造固定通用正文，账号过滤、eventId 去重，默认禁止注册；服务端未上线不调用。
- [x] 无生产 VEXO 请求；公有依赖构建下载和查证；未绕过 TLS 证书；登录 token 仅 Header / SDK 参数。
- [x] 未修改 UI / 导航 / 任何生产现有文件。深色、滚动锚、AI 文案均保持用户已有实现。
- [ ] 实际旧壳部署 WASM hash、真实用户壳 AES-GCM/IDB 元数据、旧 writer 排他接管、历史信任绑定和 outbound session proof。未验证，禁止生产迁移。
- [ ] 实际合并分支 DTO、provider、数据库/历史事务和 SQLCipher 真错钥/轮换/扫描；用户报告 217/217 不代表本次分支结果。
- [ ] 三端真机签名、Juggle SDK 可用性及其本地 DB/日志、Windows WNS/原生 SDK、FCM/APNs token 真注册、后台推送、附件/转发/请求后端新契约。
- [ ] 外部磁盘或备份回滚：AEAD 不防旧合法密文快照重放，禁止还原旧 ratchet DB/复制账号；
  真机备份政策、设备代际/单 writer 保障、恢复时明确身份不能静默重置；需安全审计。
- [ ] 私聊业务 UI 所有翻译/内容检查/举报/普通媒体/cache/系统分享出口必须在现有分支做全链路负测试；
  本包没有这些调用，不代表你尚未提供的现有所有业务模块都已核实。

重要：命令、日志、fixture 不含任何生产访问令牌或真实用户密钥；实验的私钥是人工生成，仅测试，禁止加入 app assets。
