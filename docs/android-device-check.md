# Android 真机验收

仅使用获授权的专用测试机和可信构建。脚本执行原生代码并通过 `adb install -r` 安装或覆盖 app.nova.client，随后停止并启动该应用。不会降级、卸载、清数据、读取账号库、抓取通知内容或收集完整日志。已有正式版本的设备先执行[覆盖安装核对](release-upgrade.md)，不要用 debug 包覆盖正式包。

## 一键执行

需要 Python 3.9+、Java、Android SDK platform-tools 和 build-tools、与工程匹配的 NDK。配置 ANDROID_HOME、ANDROID_NDK_HOME，或将 adb、aapt、apksigner 加入 PATH。使用与 APK 一致的源码提交。测试机 Android 7.0/API 24 以上，开启 USB 调试并只授权当前开发机。先用 `adb devices` 确认状态为 device。获取 APK 的步骤见[分架构构建](stage5-integration.md)。

从仓库根目录执行，按实际 APK 路径修改最后一个参数。

```bash
python3 tool/stage5/android_device_check.py build/app/outputs/flutter-apk/app-arm64-v8a-debug.apk
```

Windows PowerShell 可用 `py -3` 替代 python3。多台设备时追加 `--serial 设备序列号`。只在手机输入凭据，不向脚本提供账号、密码、验证码、token 或密钥。

| 模式 | 结果范围 |
|---|---|
| 默认 | 自动预检、真机原生探测、安装、启动，再逐项提示人工核对，逐项确认后才记 MANUAL PASS |
| 追加 --prepare-only | 只检查 APK 和交叉编译，完全不调用 ADB。所有真机项标为 PENDING |
| 追加 --automated-only | 自动执行到启动，登录、信息流和推送标为 PENDING |

命令失败或人工未通过时返回非零。带 PENDING 的成功退出只代表所选阶段完成。不得把模拟器、宿主测试或打包检查计作真机通过。

## 自动验收

- [ ] apksigner 验证签名有效，aapt 校验应用 ID、禁明文流量、FCM 自动初始化关闭和 Analytics 采集关闭。签名有效不代表签发者可信，证书指纹须另行核对。
- [ ] 脚本检查 libflutter.so、libvexo_olm_bridge.so、libsqlcipher.so 的 ELF 架构与 APK 完整性，按设备 ABI 优先级选择。使用 NDK API 24 编译独立探测程序，不修改宿主应用或生产开关。
- [ ] 在设备新建随机的 /data/local/tmp/vexo-* 子目录，只放本次探测程序和 APK 内两份库。FRB_LOAD_AND_HASH 表示真实加载桥、找到分发符号且原生内容哈希与当前生成的 Dart 绑定相同。该项不代表 Flutter 已跑通登录或端到端消息。
- [ ] SQLCIPHER_VERSION_AND_WRITE 表示加载 APK 中的 SQLCipher，使用随机 32 字节临时密钥、检查 cipher_version 并写入合成值。WRONG_KEY_REJECTED_ORIGINAL_RECOVERED 要求错误密钥读表失败且为 SQLITE_NOTADB，再用原密钥恢复同一值。预期可能有一次 HMAC 校验失败。只删除本次探测文件，绝不对用户库试错。探测失败时停止安装。
- [ ] 确认安装成功、MainActivity 冷启动且进程存在。出现 INSTALL_FAILED_UPDATE_INCOMPATIBLE 或 VERSION_DOWNGRADE 时停止，核对证书和版本台账。设备策略拒绝临时目录执行时保留失败状态，不使用 root 或关闭安全策略。

## 真机人工核对

1. **登录与恢复**。首次启动检查无崩溃和明文网络提示。用测试账号正常登录，断网后操作应提示失败，恢复网络后可重试。退出进程重开，检查登录态和数据归属。仅允许 HTTPS 源 `https://47.239.0.90`。如需核对请求，使用批准的脱敏诊断，确认 URL 不含 token，不绕过 TLS 校验。
2. **信息流**。逐一打开为你推荐、最新、正在关注、热门话题。验证加载、翻页、空态、断网重试。向下滚动后点详情返回、重复点当前入口、切换五入口再返回，确认位置与选档保留。检查深色界面，内部账号保留“官方内部账号”标签、无头像角徽，数量来自数据。
3. **私聊关闭**。新建私聊、消息请求、附件和转发均不得发送明文或触发普通消息兜底。不得出现明文预览、旧钥重置或身份变化后自动信任。异常回执与原包重试使用离线测试复验，禁止在生产打开开关试发。
4. **推送关闭与退出**。检查首次登录、前后台切换、冷启动无意外通知授权或注册。退出账号 A 再登录 B，不得看到 A 的私聊内容、旧提醒或未读跳转。当前只验关闭态。真实推送需另获批准，在隔离环境用已验证注册契约和测试凭据检查授权拒绝、刷新、后台、冷启动、重复事件、解绑及离线过期，样本禁止包含消息正文。

每次记录提交号、包版本、Android 版本、机型、ABI、自动 PASS 行、各人工结果及失败步骤。不要附可识别用户的数据、序列号、聊天截图或完整 logcat。
