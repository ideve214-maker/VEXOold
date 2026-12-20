# VEXO 阶段 5 集成接线

**增量包，生产全部关闭。** 基线是已经合入 575200 字节硬骨头包并锁定依赖的 vexo_native。不要将本包当作独立 Flutter 项目。解压只覆盖一份已知源码，必须运行下面的本机生成步骤才有完整的宿主接线。

## 1. 范围和限制

当前工作区有 2.1.7 源码、早期 Flutter 工程和上一份阶段 5 包，缺少你本机已合入的 217 项测试分支。当前包内没有你的完整 main、Drift 表定义或 ChatController 原文。为保留原表、路由、业务和签名，工具从本机读取这些文件，按结构生成各个完整改后文件和对照差异。这里实际运行过隔离契约工程，未在你的当前分支运行。本包不含替代宿主的 DTO、控制器和数据库桩。

**假设，未验证**　项目名为 vexo_native，现有宿主结构满足第 3 节。若实际签名不同，工具可能停止，或需依本机分析结果适配。不要把隔离测试通过当成全工程通过。未通过第 7 节前不得开生产开关。本包不请求生产、不改服务器。

## 2. 合并与回退

在干净的本地合并分支，保留旧设备和加密数据库备份，关闭正在运行的应用。先核对上一包同名源文件无本地改动，再将本 zip 的根内容解压到工程根。文件、字节数、行数、SHA-256 见 STAGE5_INTEGRATION_FILES.tsv。Python 3.10+，Windows 可将 python 换成 py -3。Dart 需在 PATH 上。

~~~sh
flutter --version
dart --version
rustc --version
flutter pub get
python tool/stage5/integrate.py preview
python tool/stage5/integrate.py apply
~~~

- preview 只把结果写入 .dart_tool/vexo_stage5/，其中 after/ 是完整改后文件，before/ 是原文件，integration.diff 是对照，patch.json 是路径和哈希。确认差异与第 3 节一致再 apply。preview 只保留最近一次候选，重新执行会清理该工具自己的暂存目录。
- iOS 13 与已锁定的两个 Firebase pod 不兼容。默认保留 13，将 iOS 构建标为阻断。若明确接受最低版本 15，在上面的 preview 命令末尾加 --ios15。已 apply 时须先 restore 还原，再用新选项生成。iOS 15 选项也不会启用推送。
- apply 先逐文件检查哈希，任一不符不写入。写入异常会尝试逆序还原。执行 python tool/stage5/integrate.py restore 可回退这次脚本修改，出现本地改动会拒绝覆盖。还原前不要 flutter clean 或删除 .dart_tool。脚本不会回退 zip 内容、Rust 产物、链接配置、依赖或已升级的数据库。磁盘已是 v2 时禁止用 v1 应用强开或删库重建。
- 工具不打开数据库。实际启动 v2 应用时即使 Olm 关闭也会执行 schema 迁移。先只用合成账号和库副本。绝不以普通登录、退出、缓存清理触发身份擦除。检查原工程所有 clearAccount 调用点，若用于常规退出，须先把该调用与明确的账号数据擦除区分开。
- 出现 STOP 时只根据本地真实文件适配。找不到唯一声明、签名不匹配、已有自定义迁移、原生配置冲突均不强改。即使 preview 成功也必须执行 analyze 和全量测试。

## 3. 覆盖与生成清单

| 文件或定位方式 | 改动 |
|---|---|
| lib/features/chat/data/stage5/private_ciphertext_client.dart | zip 唯一直接覆盖，完整文件，发送前持久化、重试校验目标与会话。非生产的上版测试 outbox 接口保留 |
| lib/features/chat/data/stage5/integration/ | 10 个新增 Dart 源文件，另由脚本生成 host_events.dart |
| vexo_drift_database.dart | 保留原 11 张表、构造和注解，schemaVersion 升为 2，接入 stage5Migration |
| drift_app_database.dart | 增加 Stage5DatabaseOwner，通过原 _run 队列操作同一库，clearAccount 在原事务内擦除四表 |
| persistence_providers.dart | 保留原生产 overrides，增加 stage5ProductionOverrides，绑定账号、库、事件工厂及 E2eeEngine。测试/预览默认没有账号和网络 |
| lib/main.dart | 更换 overrides 调用，原 child 外套 Stage5Boot，未替换原导航 |
| 声明 chatControllerProvider 的 Dart 文件 | 将 receiver.adapter 传给 jimAdapter，attachEvents 接收过滤后的流，移动 SDK 有端口才 startJim，销毁时 stopJim |
| android/app/build.gradle.kts | 缺省增加 desugaring 与 desugar_jdk_libs 2.1.4，兼容本地通知。已有版本不覆盖，增加可选 ABI 检查 |
| android/app/src/main/AndroidManifest.xml | 禁用 FCM 自动初始化和 Firebase Analytics 自动采集。已有冲突配置阻断 |
| ios/Runner/Info.plist | 禁用 Firebase Messaging 自动初始化 |
| ios/Runner.xcodeproj/project.pbxproj、ios/Runner/Stage5PluginRegistrant.m | 将原 registrant 源文件引用指向本地生成的副本，仅移除 Firebase Messaging 主动注册那一行。原 GeneratedPluginRegistrant.m、AppDelegate、签名保持不变 |
| ios/Flutter/Debug.xcconfig、Release.xcconfig、存在时 Profile.xcconfig | 加可选链接配置。tool/stage5/link_ios.sh 在两类静态库均存在后生成 ios/stage5/Enabled.xcconfig |
| 仅 --ios15 | 改 Runner 工程最低版本、ios/Podfile 中的平台声明，缺失时由 Podfile.ios15 生成。按需更新 ios/Flutter/AppFrameworkInfo.plist 的 MinimumOSVersion |
| windows/CMakeLists.txt | 按 DLL 存在性追加上一包 stage5/install_olm.cmake |
| test/stage5_integration/、tool/stage5/、stage5_evidence/ | 新增测试、合并工具、验收记录。没有替换 pubspec、Cargo.lock、原 Rust 或 FRB 生成文件 |

**宿主匹配条件，假设，未验证**　按唯一文件名和 provider 声明定位。工具支持 clearAccount(String accountId) 或同名具名参数，内部以 _run(accountId,(db) async {...}) 或回调直接返回 db.transaction 的结构执行。需要泛型 _run<T>、返回 GeneratedDatabase 的回调参数和账号独立文件。检查 _run 不吞异常、没有失败重建路径。clearAccount 原体若异步嵌套多个事务须复核边界。schemaVersion 使用表达式 getter，暂无自定义 migration。生产入口为 ProviderScope(overrides: productionPersistenceOverrides(), child: ...)，controller 由 ref 所在的 provider 直接构造，attachEvents 接 Stream<ServerEvent>，startJim、stopJim 无参。需要 EventsClient.events 支持广播、SseConnection 具名构造、JimRawMessage.sentTime 类型、JimConnectionState 枚举可唯一判断。token 读取支持同步与异步两类。生成器不改 DTO 和 SDK。测试假设 ServerEvent.id 为字符串、data 为 Map，ClaimedDeviceKey.identityKey 为 Map，E2eePayload.text 接位置参数。若有差别，证据以本机这些构造器、_run、clearAccount、controller provider 以及实际 SSE 测试样本为准。

## 4. 运行时边界

### 账号、Olm、身份

默认调用 stage5ProductionOverrides()。Stage5Services 没有默认凭据或端点。Stage5Flags 的 olm、send、migration、sse、mobileJim、push、privateContractVerified 以及 PrivateFeatureFlags 三项均为 false。PushSetup.serverContractVerified、iosRegistrantVerified、windowsNativeVerified 也默认 false。所有配置均为启动时受控注入，禁止用远端任意字段或用户输入启用。

- 关闭时 e2eeEngineProvider 仍提供原 UnavailableE2eeEngine。stage5AccountProvider 监听 currentAccountIdProvider 和真实 encryptedHistoryStoreProvider。没有账号或库适配器时不构造引擎。非空账号创建懒加载运行时，按需初始化生成的 FRB。缺库、错钥、缺设备、密钥材料格式错误、目录失败都会停用操作。换号使旧实例失效并关闭引擎、网络和订阅。退出前在原认证流程仍有效时 await stopStage5BeforeLogout(container)。实际登出函数未提供，这一调用点待合入，不能只依靠 dispose 完成远端解绑。
- TODO 需本地认证仓库的读取方法与换号语义。异步读取注入 token，同步读取注入 readToken，均只返回该账号的原始令牌。keyId 由本机已确认绑定密钥选择器提供。directory 只读完整设备目录，不能每次消耗一次性密钥。需提供设备撤销、缺失、增删和错误样本。默认没有任何回调时不发送。
- 2.1.7 src/26_e2ee.js 第 158–177 行确定上传，210 行确认 oneTimeKey.key、fallbackKey.key。只读取 key，缺失的可选 map 返回 null，提供了错误 map 直接拒绝。tuple 第一项原样 oneTimeKeys，第二项可空 fallbackKey。发布成功才由现有仓库调用 markKeysPublished。实际返回样本仍需验证。
- AccountEngine.encrypt 是现有 ChatController 的统一观察入口。先检查空设备、发送权限、observePeerKeys，再比对最新目录。首见和变化发事件并阻断。界面需先查看安全号码、再点击确认才 trustIdentity，不重发原操作。仅 Curve 改变不能靠相同 Ed 号码确认。对话页不换路由。尚未做三端滚动和读屏实测。
- 只在明确授权且不存在旧绑定时使用 SecureOlmBindingKeys.stageNewKey，并保存同账号选择器。confirmFresh 要求已证明从未存在身份。confirmImport 需要一次性密封交接、独立身份核对、旧写入端已冻结，出站老会话需独立证明。失败保留原密钥和旧端，禁止随后自动新建。不得两个客户端并行推进同一 Account。旧版实际发布 WASM 字节及外层 IndexedDB 迁移尚需在合成账号复验。

### 数据库和原子边界

四表复用上一包 SQL 常量，物理名为 vexo_olm_state、vexo_olm_receipt、vexo_private_outbox、vexo_push_seen。原 11 张表不加 accountId。四表各自保留既有 account_id 或 account_binding 作为额外隔离。首次 m.createAll 与四表在一个事务，1→2 只加四表，校验列名、主键与非空约束。未知版本或不兼容表失败退出。这里采用 Drift 自定义 SQL，不会生成四张新 TableInfo。原库 .g.dart 未取得也未伪造，需本机再生成。

- 收件时，更新后的 ratchet 与本机 AEAD 加密的 payload receipt 用同一 CAS 事务提交，提交成功才返回解密值。receipt 可供重复读取。原 EncryptedHistoryStore 的远端密文缓存由现有调用链独立写入，未声称和该缓存跨三处原子提交。
- 消息请求、私密附件和转发使用 AccountStores.prepareOnce。先查同账号 clientId，通过一次异步作用域暂存一次待提交的密封状态，事务内重查并 CAS、同库插入 outbox。失败整体回滚。发送前再次比对身份目录和已保存 session。网络只在提交之后，超时以同 clientId、目标、原密文重试。服务端必须幂等。已确认记录保留，重复调用可能再次发同一请求。客户端不支持自动改目标或重新加密旧记录。老 ChatController 普通文本仍是原 HTTP 通道，未扩展为此 outbox。
- 文件和缩略图独立 AEAD 后进入专用端点，文件名、密钥和描述只经 Olm。转发重新生成目标密文，引用只带 replyToId。文件上传早于消息事务，中途失败可能遗留无引用的密文对象，服务端需限时清理。转发文字只放行已知纯文字结构。消息请求/附件/转发入口的原页面调用点未提供，当前交付到 privateCiphertextClientProvider。禁止回调旧明文 API。

### SSE、JuggleIM、推送

- Dio 固定 HTTPS origin 和 GET /api/events，仅携带授权头、Accept、Cache-Control 和可选 Last-Event-ID。禁重定向、拒绝错误 MIME。401/403/429 状态返给原 EventsClient，断流与退避仍由该类执行。真实退避和 503 行为须用原 EventsClient、ChatController 复验。
- 白名单 conversation.message、conversation.recall。仅接受旧 data.message 投影。未知事件留给其他订阅者，聊天忽略。私聊和未知分类拒绝明文，密文原串保持，明显混入正文的事件拒绝。jimMsgId、clientId 与规范 ID 仅同会话合并，撤回独立去重。Windows 仅 SSE 收、HTTP 发，厂商 SDK/FFI 尚未接入。需厂商签名 DLL、x64/ARM64 ABI、回调线程、重连和撤回样本、日志与本地数据库合规证据。
- 已核对锁定 juggle_im 0.10.72 包的实际 API。复用上包移动端 port。需要 ImCredentials 的真实结构、经确认的 HTTPS 服务地址、directConversationId 查询、classify 分类、jg:text 或自定义消息与 extra 样本。GET /api/im/token 503 必须不调用 SDK，SSE 保持。未实现私有协议直连。新开关未启用。
- PushSetup 需同账号的 installId、binding、平台注册信息、服务端路径及两个受权回调。resolveAllowedConversation 先查该账号的真实权限，openExistingChat 只进入已存在会话。display/open 分开去重。数据提示仅允许 kind、eventId、accountBinding。私聊固定「收到新消息」。后台系统通知也必须由服务端保证通用文案。
- 两个 Firebase podspec 锁定 iOS 15。firebase_messaging 16.0.1 的 FLTFirebaseMessagingPlugin.m 第 301–308 行包含启动时注册 APNs 的调用。仅关 Dart 开关不足以阻断它，本包默认过滤 iOS 该插件的注册，保留其他插件。iOS 推送在此版本不可启用，需另行验收受控注册、APNs entitlement、真实授权和点击生命周期。Windows WNS 仅接到已有 MethodChannel，尚无已验收的 WinRT 原生端。Android 禁用自动初始化，仍需检查升级安装中曾持久化启用的配置。依据见 [Firebase 官方初始化设置](https://firebase.google.com/docs/cloud-messaging/flutter/get-started#prevent-auto-initialization)。插件调用以固定版本源文件为准。

## 5. 固定版本与构建顺序

沿用 Flutter 3.35.7、Dart 3.9.2、Rust 1.91.1、Vodozemac 0.9.0 和既有 Cargo.lock。现有 flutter_riverpod 2.6.1、go_router 16.2.4、dio 5.9.0、flutter_secure_storage 9.2.4、drift 2.31.0、sqlite3 2.9.4、sqlcipher_flutter_libs 0.6.8 保持不变，复用状态、导航、认证边界和同一 SQLCipher 文件。flutter_rust_bridge 2.11.1 对齐已生成的 Rust/Dart ABI。juggle_im 0.10.72、firebase_core 4.1.1、firebase_messaging 16.0.1、flutter_local_notifications 19.4.2 按上一包锁定的包源码对接。没有新增 pub 依赖。不以升级锁文件绕开部署目标冲突。

在第 2 节完成后从工程根执行。原 Rust/FRB 文件已在上一包，只有修改 Rust API 或复验生成器时才需前三条命令。Drift 生成使用现有锁定的 build_runner 与 drift_dev，不猜实际 dev_dependencies 版本。生成前提交原文件，检查生成差异。依赖已缓存可用离线模式。

~~~sh
cargo install flutter_rust_bridge_codegen --version 2.11.1 --locked
cargo install cargo-expand --version 1.0.118 --locked
python scripts/generate_frb.py
cargo build --locked --manifest-path rust/Cargo.toml
cargo test --locked --manifest-path rust/Cargo.toml
node experiments/p0_1/interop.mjs
dart run build_runner build --delete-conflicting-outputs
flutter analyze
flutter test test/stage5_integration/integration_test.dart
flutter test
~~~

原生联测需要主机自己的 SQLCipher。默认没有设置 VEXO_TEST_BRIDGE 时 native_test.dart 两项标记 skip。以下是 Windows PowerShell 示例，测试进程必须能加载项目实际 SQLCipher 版 sqlite3.dll。只使用匹配架构、可信构建的库。若 cipher_version 为空，测试主动失败，禁止改用普通 SQLite 让测试变绿。

~~~powershell
$env:VEXO_TEST_BRIDGE = (Resolve-Path rust/target/debug/vexo_olm_bridge.dll).Path
flutter test test/stage5_integration/native_test.dart -r expanded
~~~

Linux 实验环境将 VEXO_TEST_BRIDGE 指向 rust/target/debug/libvexo_olm_bridge.so 绝对路径，动态库搜索路径须含提供 SQLCipher 的 libsqlite3.so。macOS 用本机动态库，需确认进程加载 SQLCipher。脚本不会修改系统 SQLite。数据库专项也可直接执行 dart test/stage5_integration/database_probe.dart。

**Android 调试包**　设置 ANDROID_NDK_HOME 指向本工程 NDK，ANDROID_MIN_API 为有效 minSdk 数值，需核对 Android 合并 manifest 中所有插件的最低要求。PowerShell 命令如下。macOS/Linux 对应执行 bash scripts/build_android_rust.sh，设置 ORG_GRADLE_PROJECT_verifyVexoOlm=true 后构建。

~~~powershell
& ./scripts/build_android_rust.ps1
$env:ORG_GRADLE_PROJECT_verifyVexoOlm = 'true'
flutter build apk --debug
jar tf build/app/outputs/flutter-apk/app-debug.apk | Select-String 'libvexo_olm_bridge.so'
~~~

预期 arm64-v8a、armeabi-v7a、x86_64 都存在。AGP 默认打包 android/app/src/main/jniLibs。签名和 applicationId 不改。检查合并 manifest 的两项 Firebase 配置。真机先验证缺库拒绝、再验证真实库加载与身份迁移。

**iOS**　仅在批准 --ios15 选项并应用后，在 macOS/Xcode 执行。Firebase 限制来自 firebase_core-4.1.1/ios/firebase_core.podspec 第 30 行和 firebase_messaging-16.0.1/ios/firebase_messaging.podspec 第 31 行。保留 iOS 13 必须另行选取经验证的兼容依赖或从该目标分离不兼容插件，本包没有擅自替换版本。

~~~sh
flutter pub get
python tool/stage5/integrate.py sync-ios
python tool/stage5/integrate.py check-ios
export IPHONEOS_DEPLOYMENT_TARGET=15.0
bash scripts/build_ios_rust.sh
bash tool/stage5/link_ios.sh
(cd ios && pod install)
flutter build ios --debug --simulator --no-pub
flutter build ios --debug --no-codesign --no-pub
python tool/stage5/integrate.py check-ios
~~~

若 Windows 预览时尚无 GeneratedPluginRegistrant.m，工具会生成明确的 iOS 编译阻断文件，待 macOS flutter pub get 生成原文件后由 sync-ios 替换。插件变动后重跑 sync-ios 和 check-ios。对照 Runner 实际 Build Settings 验证 OTHER_LDFLAGS、静态库符号和模拟器架构。已有脚本生成 XCFramework，链接选择 VexoOlmLink.xcconfig 里的静态库，禁止再重复链接 XCFramework。旧脚本检测到同名产物会停止，使用干净构建工作区。未修改证书、团队、entitlements 或 Bundle ID。

**Windows**　在 Visual Studio C++ 环境中执行。x64 与 ARM64 独立构建，确保 DLL 架构跟 Runner 一致。

~~~powershell
& ./scripts/build_windows_rust.ps1 -Target x86_64-pc-windows-msvc
flutter build windows --debug
Get-ChildItem build/windows -Recurse -Filter vexo_olm_bridge.dll
~~~

检查 DLL 与可执行文件同目录，加载使用绝对路径。只有原生库已先放在 windows/stage5/native 时，CMake 才加入安装规则。缺库不允许启用发送。这些是调试和验收命令，没有制作 release、签名、MSIX 或发布。

## 6. 服务端最小契约与 TODO

仅清单。代码沿用 HTTPS https://47.239.0.90，不做探测、不在 URL 放 token、不绕过证书。下表中的新增请求体是待确认提案，不能凭返回 200 就启用。缺证据保持关闭。

| 操作 | 已知入口或阻断点 | 上线前证据 |
|---|---|---|
| 设备 | POST /api/e2ee/keys | 现有 deviceId、identityKey、oneTimeKeys、可选 fallbackKey 的合成提交、成功与冲突响应，预密钥领取与只读设备目录分离 |
| 事件 | GET /api/events，GET /api/im/token | 401、403、429、503、Last-Event-ID 重连、单群会话和撤回、断流及 SDK 临时条目合并样本 |
| 普通私聊 | POST /api/conversations/:cid/messages | encrypted 为 true、ciphertext 原串、senderDeviceId、clientId 和可选 replyToId，验证旧服务端只保存密文和路由元数据 |
| 请求 | POST /api/message-requests | 旧版 userId 加 text 被禁止。需明确接受 userId 加密文信封、发送设备及 clientId，并返回规范请求 ID、状态和幂等结果，提供请求接受前的设备目录权限样本 |
| 转发 | POST /api/messages/:id/forward | 只发送目标 conversationId、新密文信封、发送设备及 clientId。需源授权、目标设备变动冲突、重复提交响应。不得复制正文、文件密钥或引用正文 |
| 私密文件 | TODO 独立 upload、download 路径和成功失败样本 | 上一包试验协议 ciphertextBase64 与 opaqueId，文件最大 16 MiB 加标签。须确认授权下载、过期、清理、缩略图、文件密钥经 Olm 封装的 payload 样本。普通媒体入口不可用 |
| 推送 | TODO 注册更新、解绑、权限解析路径 | 确认 installationId、platform、credential 的归属，解绑按安装，accountBinding 由服务端验证，按 eventId 鉴权解析。验证 token 更新、撤销、离线退出、TTL、无效凭据清理和跨账号隔离 |

同账号 clientId 和操作必须幂等，重复返回同一规范 ID，同 ID 不同目标必须拒绝。现有 transport 将 2xx JSON 对象作为成功返回，具体业务 ACK、错误码和返回字段未取得，仍需按合成样本核实后才可打开 privateContractVerified。私聊不得进入翻译、内容检查、举报正文副本、分析日志或公开预览。原应用其他模块未取得，需对整条调用链另做回归。

## 7. 本次实测与发布门槛

| 记录 | 结果 | 范围 |
|---|---|---|
| cargo.log、build.log | 5/5，Linux 动态库构建完成 | 上一包真实 Rust 源码，合成身份 |
| interop.log | 21 PASS | 实际公开 @kinsh/vodozemac-wasm 0.4.2 与原生三向、旧 pickle，未取得线上壳字节 |
| frb.log | 5 项向量检查和 19 项离线套件 | 真实生成 FRB 与 Rust，包括损坏 pickle、身份变化、附件、私聊、推送关闭和去重 |
| database.log | 6 组通过 | Drift 和 SQLCipher 4.6.1，合成旧表与文件。错钥产生的 HMAC 错误是负例预期。未运行你的真实 11 表副本 |
| engine.log | 5 组通过 | Flutter 3.35.7 前端编译后直接用 Linux flutter_tester 执行。宿主 DTO、账号、controller、事件源为隔离契约夹具。真实 FRB、Rust、Drift、SQLCipher 两个不同文件。内存测试绑定密钥与记录 HTTP 的测试端口。重复创建 ProbeDb 的调试提醒来自不同文件和不同 executor |
| sse.log | 通过 | 真 Dio，测试专用 HTTP adapter，无网络。状态透传、头、错误 MIME、重定向、关闭 |
| integrate.log、guard.log | 通过 | 隔离宿主、早期平台文件、模拟生成的注册行。两种 iOS 选项、回滚哈希、拒绝本地改动、未知版本中止、重复输出一致 |
| analyze.log | No issues found | Dart 3.9.2 analyze lib test，隔离工程和固定包源码 |
| flutter.log | 未运行完整测试 | Flutter CLI 获取 test 包遇 TLS 错误。未在你的真实分支运行 flutter analyze 或 flutter test，217 例成绩属于此前基线 |

Linux 联测只拦截 HTTP，实际加解密由原生库完成。验证了错误迁移后身份保持、未信任时重复阻断、outbox 或 receipt 插入故障回滚、超时后重试字节一致、目录变化阻断、解密和回执复读。没使用真实用户数据。四表测试扫库只针对合成标记，不代表做过生产磁盘审计。部分测试覆盖重叠，不将各组简单相加。

仍须关闭生产的条件包括以下各项。

- 本机宿主预览、宿主 DTO 与 provider 测试、真实 11 表脱敏副本迁移、Drift 生成、全量分析和测试未过。
- 旧发布版 WASM 哈希与真实外层密封交接、设备目录授权、三端安全存储轮换、系统备份、撤销及进程被杀恢复未验证。
- 原 ChatController 的登录登出、503、事件重连、普通私聊 HTTP 路径及 UI 触发点未做完整链路验收。不得对未确认设备盲重发。AI 账号及头像、主题、资料页标签、列表滚动逻辑没有改动，未执行真机视觉验收。
- Android APK、iOS 最低版本决策和原生链接、Windows 打包、厂商 JuggleIM、WNS、推送凭据与点击路由、私密端点均未验收。未接入管理端。
