# 原生构建复验

沿用 Flutter 3.35.7 / Dart 3.9.2、Rust 1.91.1。以下均在开发机从工程根目录执行。使用干净工作副本，保留已有签名和本机私有配置。构建检查不会开启生产 E2EE 或推送。

## Windows

本轮在 Linux 执行 `flutter build windows --debug --no-pub`，Flutter 报 `"build windows" only supported on Windows hosts.`，未进入 MSBuild。可跨平台运行 `python3 tool/stage5/test_windows_install.py`（CMake ≥3.15），用临时文件测试 Runtime 安装、x64/ARM64 隔离、缺库及未知平台。此测试不执行 PE 文件。

### 接线核查

- `windows/runner/CMakeLists.txt` 编入 generated_plugin_registrant.cc，FlutterWindow 创建引擎后调 RegisterPlugins。生成的 generated_plugins.cmake 包含 sqlcipher_flutter_libs，注册函数为 Sqlite3FlutterLibsPluginRegisterWithRegistrar。FFI 列表单独走 bundled libraries。不要手改生成文件或再引入 sqlite3_flutter_libs。
- sqlcipher_flutter_libs 0.6.8 使用静态 OpenSSL::Crypto，HTTPS 下载并核验 SQLCipher 4.10.0 amalgamation 的 SHA-512，生成 sqlite3.dll 及 sqlcipher_flutter_libs_plugin.dll。顶层 CMake 安装到 client.exe 旁。Drift 生产路径指定该目录的 sqlite3.dll，开库先设 key，再校验 cipher_version。缺库、明文 SQLite、错钥均阻断，保留原库。
- Rust 脚本按 MSVC target 暂存到 windows/stage5/native/{x64,arm64}。CMake 按 VS 目标平台安装，忽略旧版单目录 DLL。frb_olm_loader.dart 只从可执行文件所在目录加载。严格检查须在配置 CMake 前设置环境变量，切换架构或移除暂存 DLL 后必须从干净输出重建，防止残留。普通开发构建允许无桥，缺桥时禁止私聊降级。

### Windows 实机步骤

需要 VS 2022 Desktop development with C++、MSVC v143、Windows SDK、CMake、Rustup MSVC、对应架构 Python 3.9+、开发者模式或符号链接权限。安装与目标及 MSVC 运行库匹配的静态 OpenSSL，提前将 OPENSSL_ROOT_DIR 指向含 include 和 lib 的安装目录。允许 Flutter、Cargo、NuGet、Firebase 和上述插件的 HTTPS 依赖下载。Flutter 3.35.7 的 build windows 根据宿主选择目标。在原生 x64 PowerShell 执行以下命令，ARM64 主机把前两行分别改为 arm64 和 aarch64-pc-windows-msvc，另装 ARM64 编译组件并核对每个插件的 ARM64 支持。每步必须成功。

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

仅对可信本机构建运行检查。脚本检查五个 PE 文件架构、桥与暂存副本逐字节一致、两个 FRB 导出和内存库的非空 cipher_version。再从其他工作目录启动程序，使用测试账号验证加密库重启可读、临时测试副本错钥拒绝且无重建、FRB 初始化和没有普通 SQLite 回退。验证发布目录完整依赖与 VC++ Runtime，不能单发 exe。WNS 和原生 JIM 尚未实机验收。

### 响应式回归

`flutter test test/wide_shell_test.dart test/stage4_ui_test.dart test/stage5_ui_test.dart` 检查 599/600 和 1279/1280 逻辑像素边界、导航栏 76 或 15%（限 208–288）、重复点击和缩放后选择保持、Android 宽屏底栏。聊天以窗口宽度 960 切换，左栏 360。社区与项目以内容可用宽度 960 切换，边界两侧及缩窄还原均覆盖。
