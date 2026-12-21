# 原生构建复验

沿用 Flutter 3.35.7 / Dart 3.9.2、Rust 1.91.1。以下均在开发机从工程根目录执行。使用干净工作副本，保留已有签名和本机私有配置。构建检查不会开启生产 E2EE 或推送。

## Windows

本轮在 Linux 执行 `flutter build windows --debug --no-pub`，Flutter 报 `"build windows" only supported on Windows hosts.`，未进入 MSBuild。可跨平台运行 `python3 tool/stage5/test_windows_install.py`（CMake ≥3.15），用临时文件测试 Runtime 安装、x64/ARM64 隔离、缺库及未知平台。此测试不执行 PE 文件。

### 接线核查

- `windows/runner/CMakeLists.txt` 编入 generated_plugin_registrant.cc，FlutterWindow 创建引擎后调 RegisterPlugins。生成的 generated_plugins.cmake 包含 sqlcipher_flutter_libs，注册函数为 Sqlite3FlutterLibsPluginRegisterWithRegistrar。FFI 列表单独走 bundled libraries。不要手改生成文件或再引入 sqlite3_flutter_libs。
- sqlcipher_flutter_libs 0.6.8 使用静态 OpenSSL::Crypto，HTTPS 下载并核验 SQLCipher 4.10.0 amalgamation 的 SHA-512，生成 sqlite3.dll 及 sqlcipher_flutter_libs_plugin.dll。顶层 CMake 安装到 client.exe 旁。Drift 生产路径指定该目录的 sqlite3.dll，开库先设 key，再校验 cipher_version。缺库、明文 SQLite、错钥均阻断，保留原库。
- Rust 脚本按 MSVC target 暂存到 windows/stage5/native/{x64,arm64}。CMake 按 VS 目标平台安装，忽略旧版单目录 DLL。frb_olm_loader.dart 只从可执行文件所在目录加载。严格检查须在配置 CMake 前设置环境变量，切换架构或移除暂存 DLL 后必须从干净输出重建，防止残留。普通开发构建允许无桥，缺桥时禁止私聊降级。

### Windows 实机步骤

需要 VS 2022 Desktop development with C++、MSVC v143、Windows SDK、CMake、Rustup MSVC、对应架构 Python 3.9+、开发者模式或符号链接权限。安装与目标及 MSVC 运行库匹配的静态 OpenSSL，提前将 OPENSSL_ROOT_DIR 指向含 include 和 lib 的安装目录。允许 Flutter、Cargo、NuGet、Firebase 和上述插件的 HTTPS 依赖下载。Flutter 3.35.7 的 build windows 根据宿主选择目标。在原生 x64 PowerShell 执行以下命令，ARM64 主机把前两行分别改为 arm64 和 aarch64-pc-windows-msvc，另装 ARM64 编译组件。每步必须成功。

**ARM64 限制**。本机解析到的 media_kit_libs_windows_video 1.0.11 在 windows/CMakeLists.txt 固定下载 mpv-dev-x86_64，并将 libmpv-2.dll 和 ANGLE 组件一同打包。原生 ARM64 仍需匹配的媒体依赖和 Firebase 支持。Rust ARM64 产物与安装路径可单独验证，不能据此宣称完整应用支持 ARM64。当前整包验收以 x64 为准。

```powershell
$arch = 'x64'
$target = 'x86_64-pc-windows-msvc'
flutter config --enable-windows-desktop
flutter doctor -v
flutter pub get
.\scripts\build_windows_rust.ps1 -Target $target
$env:VEXO_VERIFY_OLM = '1'
flutter build windows --release
if ($LASTEXITCODE -ne 0) { throw 'Windows build failed' }
python tool/stage5/verify_windows_bundle.py "build/windows/$arch/runner/Release" $arch
if ($LASTEXITCODE -ne 0) { throw 'Windows verification failed' }
```

仅对可信本机构建运行检查。脚本检查主程序和同目录所有 DLL 的 PE 架构及关键文件是否齐全、桥与暂存副本逐字节一致、两个 FRB 导出和内存库的非空 cipher_version。再从其他工作目录启动程序，使用测试账号验证加密库重启可读、临时测试副本错钥拒绝且无重建、FRB 初始化和没有普通 SQLite 回退。验证发布目录完整依赖与 VC++ Runtime，不能单发 exe。WNS 和原生 JIM 尚未实机验收。

### 响应式回归

`flutter test test/wide_shell_test.dart test/stage4_ui_test.dart test/stage5_ui_test.dart` 检查 599/600 和 1279/1280 逻辑像素边界、导航栏 76 或 15%（限 208–288）、重复点击和缩放后选择保持、Android 宽屏底栏。聊天以窗口宽度 960 切换，左栏 360。社区与项目以内容可用宽度 960 切换，边界两侧及缩窄还原均覆盖。

## iOS

Linux 上 Flutter 不提供 ios 构建子命令，Rust 脚本返回 `macOS/Xcode required`。缺少 macOS、完整 Xcode（含 iPhoneOS / Simulator SDK、lipo、xcodebuild）、CocoaPods 和签名设备。本地检查覆盖源码及 shell 语法。Pod 解析与 Mach-O 链接由下述 GitHub Actions 任务单独验证，证书、真机和 APNs 仍待验收。

- `ios/Podfile`、Xcode 工程三套配置、AppFrameworkInfo.plist、Rust 部署目标均为 15.0。Runner Bundle ID 保持 app.nova.client。Profile 复用 Release.xcconfig。未修改团队、证书或签名设置。
- Podfile 通过 use_frameworks! 和 flutter_install_all_ios_pods 安装插件，post_install 对各目标调用 flutter_additional_ios_build_settings。sqlcipher_flutter_libs 0.6.8 要求 SQLCipher ~> 4.10.0。插件旧 podspec 限模拟器 x86_64，Flutter 3.35.7 podhelper 会对 Flutter 插件覆盖 VALID_ARCHS。仍须核对解析后是否包含 Apple Silicon 模拟器切片，不要全局排除 arm64。
- 根据 SQLCipher 插件关于 firebase_messaging 的兼容性提示，将 `-framework SQLCipher` 放在继承的链接参数前，保留 Pods 设置。Dart 从进程解析符号，需防止误用系统 sqlite3。必须用本地测试账号实际验证 cipher_version 非空、重开成功、错钥和非加密库被拒。只看到 Podfile.lock 或成功启动均不足以验收。
- Rust 按仓库工具链构建真机 arm64 和模拟器 arm64/x86_64，验证切片，生成 XCFramework 作为独立产物。link_ios.sh 仅生成本机 Enabled.xcconfig，按 SDK 选择静态库并用 -force_load 和 -export_dynamic 供 FRB 的 ExternalLibrary.process 使用。不要再将 XCFramework 链进 Runner。已有 XCFramework 时先归档旧产物或使用干净工作副本，脚本不覆盖。

### macOS 云端编译

[build-ios.yml](../.github/workflows/build-ios.yml) 在 vexo-native 的工作流、ios 目录、pubspec.yaml、Rust 源码和依赖、iOS 构建及检查脚本变更时触发。声明了 workflow_dispatch，GitHub 仅在默认分支包含该工作流时提供手动入口。普通文档提交不会重复占用 macOS 构建机。

1. 使用 macos-15-intel（手动调度也可选择 macos-15，真机目标均为 arm64）、Flutter 3.35.7 和 Rust 1.91.1。验证 iOS 15.0、app.nova.client、关闭推送的插件注册表，构建 Rust 真机和模拟器静态库。
2. CocoaPods 解析依赖。juggle_im 0.10.72 的 JuggleIM 1.8.39、JuggleUlt 1.8.19.3 是静态 XCFramework，仅将其 Flutter 包装层设为 static_framework，保留依赖检查和 SQLCipher 动态框架。
3. 执行 `flutter build ios --release --no-codesign`，再检查 arm64、最低版本、Bundle ID、FRB 导出和 SQLCipher 链接及嵌入。确认 Actions 中最后的校验步骤也为绿色。
4. 本工作流不导入密钥、不上传 IPA、不发布。后续正式签名需用户提供对应团队的分发证书与私钥、匹配 app.nova.client 的描述文件及导出方式，使用受保护的 CI 签名环境另行接线。不要将材料提交仓库或打印到日志。

### macOS 复验

```bash
set -euo pipefail
flutter doctor -v
xcodebuild -version
pod --version
flutter pub get
python3 tool/stage5/check_ios_config.py
bash -n scripts/build_ios_rust.sh
bash -n tool/stage5/link_ios.sh
bash scripts/build_ios_rust.sh
(cd ios && pod install)
grep -E 'SQLCipher|sqlcipher_flutter_libs' ios/Podfile.lock
xcodebuild -workspace ios/Runner.xcworkspace -scheme Runner -configuration Release -sdk iphoneos -showBuildSettings | grep -E 'IPHONEOS_DEPLOYMENT_TARGET|PRODUCT_BUNDLE_IDENTIFIER|OTHER_LDFLAGS|CODE_SIGN_ENTITLEMENTS'
flutter build ios --simulator --debug
flutter build ios --release --no-codesign
app=build/ios/iphoneos/Runner.app
plutil -p "$app/Info.plist" | grep -E 'MinimumOSVersion|CFBundleIdentifier'
xcrun nm -gU "$app/Runner" | grep -E '_frb_get_rust_content_hash$'
xcrun nm -gU "$app/Runner" | grep -E '_frb_pde_ffi_dispatcher_primary$'
xcrun otool -L "$app/Runner" | grep -E 'SQLCipher|sqlite3'
```

检查最终链接参数含正确 SDK 静态库，确认导出未被裁剪，检查依赖顺序和真机开库。模拟器 Debug 的符号也可能位于 Runner.debug.dylib。若依赖变动导致注册表不一致，先审阅 GeneratedPluginRegistrant.m，再运行 `python3 tool/stage5/ios_registrant.py` 更新副本并复查。禁止直接恢复推送自动注册。

### 推送 entitlement 放行清单（本批保持关闭）

- [ ] Apple Developer 中核对原 Team、App ID 和 Push Notifications capability。仅在批准开启后为各环境更新 provisioning profile、Runner 的 CODE_SIGN_ENTITLEMENTS 及 aps-environment。开发使用 development，分发使用 production。仅需要静默唤醒时才评估 Background Modes / remote-notification。
- [ ] 目前 Runner 未接入推送 entitlement，Info.plist 关闭 FirebaseMessagingAutoInitEnabled。AppDelegate 调用的注册表由 Stage5PluginRegistrant.m 实现，保留 SQLCipher、跳过 Firebase Messaging 注册。后续须核验 Firebase 项目与 Bundle ID、APNs Key 归属、设备 token 到 FCM 映射、用户同意和 SDK 初始化顺序。凭证不得入库。
- [ ] 使用真实签名构建检查 `codesign -d --entitlements :- "$app"` 和 `security cms -D -i "$app/embedded.mobileprovision" | plutil -extract Entitlements xml1 -o - -`，核对 Team、application-identifier、aps-environment 及原 Keychain Access Groups。不要上传原始 profile。无签名产物不具备该验收条件。
- [ ] 沙箱和分发环境分别在真机验收拒绝授权、凭据轮换、前后台/冷启动、跨账号隔离、去重、退出解绑和无内容通知。服务端注册契约未核验前保持关闭。
