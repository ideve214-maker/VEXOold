// VEXO 管理端 — Windows 桌面壳（Electron）。
// 只做一件事：把构建好的 admin/dist-spa/index.html 装进一个窗口。
// 后端地址默认 https://47.239.0.90（见 admin/src/lib/admin/backend.ts 的内置默认；
// 构建时也可以用 VITE_NOVA_API_BASE 覆盖）。
"use strict";

const { app, BrowserWindow, Menu, shell } = require("electron");
const path = require("node:path");

const APP_ENTRY = path.join(__dirname, "..", "dist-spa", "index.html");

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    resizable: true, // 窗口可自由拖拽改大小；页面为流式布局，随窗口自适应
    title: "VEXO 管理端",
    backgroundColor: "#0b0f14",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.loadFile(APP_ENTRY);

  // 应用内只走 file://；任何 http(s) 跳转都在系统浏览器里打开，
  // 防止页面里的外链把应用窗口带走。
  win.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith("file://")) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("file://")) return { action: "allow" };
    shell.openExternal(url);
    return { action: "deny" };
  });

  return win;
}

// 单实例：重复打开安装好的程序时只聚焦已有窗口。
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    const [win] = BrowserWindow.getAllWindows();
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    createWindow();
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}
