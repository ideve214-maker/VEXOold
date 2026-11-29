// VEXO 桌面壳 preload：只暴露“这是桌面端”标记，并给桌面端做一点布局适配。
// 管理端在宽屏上会把 .nova-frame-inner 锁成居中 430px 的窄栏（src/styles.css 的 media query）；
// 桌面窗口拉大时只留 430px 太浪费，桌面壳把上限放宽到 860px，窄窗口仍是满宽。
// 不改应用本身的代码，适配只活在桌面壳里。
"use strict";

const { contextBridge } = require("electron");

contextBridge.exposeInMainWorld("vexoDesktop", {
  platform: process.platform,
  isDesktop: true,
});

const DESKTOP_CSS =
  "@media (min-width:600px) and (hover:hover) and (pointer:fine){" +
  "html.vexo-desktop .nova-frame-inner{max-width:min(860px,100%) !important}}";

function applyDesktopLayout() {
  const root = document.documentElement;
  if (root) root.classList.add("vexo-desktop");
  const addStyle = () => {
    if (document.head && !document.getElementById("vexo-desktop-css")) {
      const st = document.createElement("style");
      st.id = "vexo-desktop-css";
      st.textContent = DESKTOP_CSS;
      document.head.appendChild(st);
    }
  };
  if (document.head) addStyle();
  else document.addEventListener("DOMContentLoaded", addStyle, { once: true });
}

applyDesktopLayout();
