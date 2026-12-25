# VEXO 正式版本号台账

规则：每个正式构建独立占号，只增不减、失败不复用；分配前先在本台账登记。Flutter `version: 名称+构建号` 中构建号同时作为 Android versionCode 基数与 iOS CFBundleVersion。

## 已发布基线（实测旧包）

| 平台 | versionName | versionCode / build | 说明 |
|---|---|---|---|
| Android 旧版分发包 | 2.1.2 | 20102 | 签名 CN=VEXO Debug，正式包必须大于 20102 |
| iOS 旧版 IPA | 1.0.9 | 10009 | 未签名、用户自己签名，正式包 build 必须大于 10009 |

## 已分配

| 日期 | versionName | 构建号（pubspec +N） | Android 实际 versionCode | iOS CFBundleVersion | 状态 |
|---|---|---|---|---|---|
| 2026-12-25 | 2.1.8 | 20108 | 统一包 20108；分 ABI：armeabi-v7a 21108、arm64-v8a 22108、x86_64 24108 | 20108 | 已登记，未正式打包；等签名钥匙 |

取号依据：旧规则 major×10000+minor×100+patch，2.1.8 → 20108，大于 Android 20102 与 iOS 10009。

## 下一批

- 下一正式构建构建号至少 24109（超过本批分 ABI 最大值 24108），或按新 versionName 规则取号后与 24109 取大者。
- Windows zip 便携包无 versionCode，随 versionName 命名。
