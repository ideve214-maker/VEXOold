# VEXO 用户端 Windows 桌面版

把 `dist/nova_v5.html`（`node scripts/build.mjs` 的产物）装进 Electron 窗口，
生成 NSIS 安装程序（`.exe`，可安装，不是绿色版）。

## 本地打包（需要 Windows，或 Linux + Wine）

```sh
npm install
node scripts/build.mjs --api-base=https://47.239.0.90 --disable-demo
npx electron-builder --win --x64 --publish never
```

产物在 `dist-electron/`，如 `VEXO-2.0.7-setup-x64.exe`。

## GitHub Actions 打包

推到本分支后自动跑 `.github/workflows/windows-client.yml`（`windows-latest`），
在 Actions 的 Artifacts 里下载 `VEXO-user-windows-x64`。

## 说明

- 后端固定 `https://47.239.0.90`（构建时注入 `window.NOVA_API_BASE`）。
- 手机端的热更新（`src/33_update.js`）只在 Capacitor 原生壳里生效，桌面版不做热更新，
  新版本重新安装即可。
- 图标：`build/icon.ico` 由 `assets/brand/vexo-v.png` 生成。
