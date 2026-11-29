# VEXO 管理端 Windows 桌面版

把 `dist-spa/index.html`（`npm run build:spa` 的产物）装进 Electron 窗口，
生成 NSIS 安装程序（`.exe`，可安装，不是绿色版）。

## 本地打包（需要 Windows，或 Linux + Wine）

```sh
npm install
npm run build:spa
npx electron-builder --win --x64 --publish never
```

构建时用环境变量指定后端（不设也行，内置默认就是 `https://47.239.0.90`）：

```sh
VITE_NOVA_API_BASE=https://47.239.0.90 NOVA_REQUIRE_UPDATE_URL=0 npm run build:spa
```

产物在 `dist-electron/`，如 `VEXO 管理端-2.0.9-setup-x64.exe`。

## GitHub Actions 打包

推到本分支后自动跑 `.github/workflows/windows-admin.yml`（`windows-latest`），
在 Actions 的 Artifacts 里下载 `VEXO-admin-windows-x64`。

## 说明

- 后端默认 `https://47.239.0.90`（见 `src/lib/admin/backend.ts` 的内置默认）。
- 桌面版不带手机热更新（`NOVA_REQUIRE_UPDATE_URL=0`），新版本重新安装即可。
- 图标：`build/icon.ico` 由 `resources/icon.png` 生成。
