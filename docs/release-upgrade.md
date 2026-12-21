# app.nova.client 覆盖安装与签名准备

当前 Flutter 工程为 2.1.8+1，Android applicationId、namespace 和 iOS Runner Bundle ID 都是 app.nova.client。Android 默认 release 仍沿用原工程的 debug 签名，供本机运行，**禁止分发**。本批未替换任何证书、未生成密钥、未签发正式包。签名对齐必须以实际已分发的包为准。

## 核对旧包和版本

1. 历史用户端提交 [2b5bacb](https://github.com/ideve214-maker/VEXOold/tree/2b5bacb) 的 capacitor.config.json 可核对 app.nova.client，scripts/stamp-native.mjs 按 major × 10000 + minor × 100 + patch 计算。若 2.1.7 沿用此规则则为 20107。现有源码不足以确认实际发布值。收集每个渠道已签名 APK、商店记录和测试轨道信息，记录 applicationId、versionName、versionCode、签名证书 SHA-256、ABI 和最低系统版本。严禁从源码版本号推断可覆盖。
2. 取所有已发布、已上传及已预留 versionCode 的最大值 M。推荐统一 APK 或 AAB，以 `N = max(M + 1, major × 10000 + minor × 100 + patch)` 分配正整数，minor、patch 均小于 100。每个新发布构建独立占号，即使 versionName 不变或回滚代码也要递增。Play 上限 2100000000。分配需在同一台账串行完成，失败后也不要复用已占用号。示例仅当 M=20107 时，2.1.8 可用 20108。当前 +1 不能直接发布。
3. Flutter 3.35.7 的 `--split-per-abi` 对 armeabi-v7a、arm64-v8a、x86_64 分别加 1000、2000、4000。第二批 debug 包为 1001、2001、4001，未作为发布记录。若分发分包，先让基数 N 大于 M，验证最大值 N+4000 不越界，将实际三值登记，下一批按新最大值起算。切回统一 APK/AAB 同样超过最高分包号。最终取 aapt / Play 产物值，不能拿基础号替代实际值。
4. iOS 单独按 App Store Connect 已上传版本管理 CFBundleShortVersionString 和递增 CFBundleVersion。核对原 Team、Bundle ID、签名分发方式、Keychain Access Groups 和描述文件，最低 15.0。Android 的 APK 版本规则不决定 iOS 覆盖资格。

## 本机签名骨架

- 只在受控工作站复制 android/key.properties.example 为 android/key.properties，限制本机读权限，填写仓库外绝对 storeFile 路径和 keyAlias、storePassword、keyPassword。Windows 路径使用正斜线。优先使用受保护的本地秘密管理或临时 CI 文件，禁止把值放入命令参数、提交记录或日志。示例文件全部为空，真实文件及 Android 目录内的 jks、keystore、p12、pfx 已忽略。不要在仓库其他位置保存密钥。
- 显式传入 Gradle 项目属性 `vexoReleaseSigning=true` 才加载 vexoRelease。开启后缺文件、缺字段或无效路径会中止配置，绝不改签 debug。未开启时沿用开发配置。正式流水线须固定开启并复检最终 APK 证书。直发 APK 必须由原应用签名密钥签发。Play App Signing 的上传证书与最终应用签名证书可能不同，必须检查 Play 实际下发的 APK。
- 以下为直发统一 APK 的 Bash 复验步骤，需要已核对的旧包、证书摘要、最高版本号和已分配的新版本号。PATH 中需含 Java、Android SDK Build Tools（aapt、apksigner）和 platform-tools。使用受控临时目录保存实际安装包。先按 [阶段 5 原生构建](stage5-integration.md) 配置 NDK 环境及三架构依赖。

```bash
set -euo pipefail
: "${OLD_APK:?old distributed APK}" "${APP_CERT_SHA256:?trusted app signer digest}"
: "${MAX_PUBLISHED_CODE:?verified version floor}" "${NEXT_CODE:?reserved build number}"
aapt dump badging "$OLD_APK" | grep -E '^package:|^sdkVersion|^native-code'
apksigner verify --print-certs "$OLD_APK"
flutter pub get
bash scripts/build_android_rust.sh
ORG_GRADLE_PROJECT_vexoReleaseSigning=true ORG_GRADLE_PROJECT_verifyVexoOlm=true \
  flutter build apk --release --build-name=2.1.8 --build-number="$NEXT_CODE"
apk=build/app/outputs/flutter-apk/app-release.apk
python3 tool/stage5/verify_android_apk.py "$apk"
python3 tool/stage5/check_android_upgrade.py "$OLD_APK" "$apk" \
  --maximum "$MAX_PUBLISHED_CODE" --sha256 "$APP_CERT_SHA256"
aapt dump badging "$apk" | grep -E '^package:|^sdkVersion|^native-code'
```

检查脚本仅处理单签名、同证书的直接 APK 升级。发现调试包、证书不一致、版本号未递增、包名不符或超限即拒绝。合法证书轮换需单独核查签名历史及各目标 Android 版本支持，不能仅凭别名或 DN 相同放行。AAB 经 Play 内测轨道核对实际签名及覆盖安装，不直接用 adb 安装 AAB。

## 设备放行清单

- [ ] 经授权的测试机保留旧版真实安装状态，核对 `adb shell pm path app.nova.client`、`adb shell dumpsys package app.nova.client`。同一 Android 用户、同一应用 ID、相容签名及签名历史、更高版本号。核实旧包是否为历史 debug 签名，密钥不匹配时停止，不能承诺原地升级。
- [ ] 系统满足 minSdk 24，ABI 与设备匹配，存储空间充足，核对 FRB、SQLCipher、Flutter 引擎均包含对应架构。拆分安装包需完整且来自同次构建。核查旧包 sharedUserId、权限、备份策略和安装渠道限制。
- [ ] 仅在隔离测试账号与可恢复的测试数据上执行 `adb install -r "$apk"`，再核对 versionCode、UID 与首次启动。记录 UPDATE_INCOMPATIBLE、VERSION_DOWNGRADE 等原始失败类别。禁止卸载、清数据、降级参数或换包名规避失败。
- [ ] 验证 Capacitor WebView 数据、旧身份密钥、登录、历史记录与媒体迁移。覆盖安装保留沙箱，不保证 Flutter 可读取旧 WebView/Keystore 数据。旧密钥不可用时阻断私聊并明确提示，不生成替代身份，不清旧库，不自动信任。检查多账号隔离、重启、退出及升级失败恢复。
- [ ] 正式渠道另核验生产开关全关、TLS、日志脱敏、通知权限与签名指纹绑定服务。无旧包证书、无最高版本记录或无真机覆盖结果时，结论只到“配置就绪”。
