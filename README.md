<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/banner-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/banner-light.png">
    <img src="docs/assets/banner-light.png" alt="RoomCrate Web —— 临时分享文字与文件，最长保留 24 小时" width="880">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/narrandi/roomcrate-web/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/narrandi/roomcrate-web/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/narrandi/roomcrate-web/releases"><img alt="Latest release" src="https://img.shields.io/github/v/release/narrandi/roomcrate-web?sort=semver&style=flat&color=bc490e"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-222226?style=flat"></a>
  <img alt="Node.js" src="https://img.shields.io/badge/Node.js-%5E22.12%20%7C%7C%20%5E24%20%7C%7C%20%3E%3D26-595961?style=flat">
</p>

<p align="center">
  RoomCrate 的浏览器端（B/S）界面项目：使用 React、TypeScript 和 Vite 构建，通过 HTTP API 与
  <a href="https://github.com/narrandi/roomcrate-server">roomcrate-server</a> 通信，独立构建和部署。<br>
  无需账户与安装，凭邀请码在浏览器中共享文字和文件，房间最长保留 24 小时。
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/room-dark.png">
    <img src="docs/assets/screenshots/room-light.png" alt="RoomCrate 房间界面：左侧为邀请码与房间工具，右侧为消息与文件时间线" width="880">
  </picture>
</p>

## 功能

- **邀请码房间** — 一键创建 6 位邀请码；输入邀请码或从本机保存的房间进入。创建者可复制、导出管理凭证，管理 token 只保存在本机。
- **文字与文件** — 发送纯文本消息；支持选择、拖放或粘贴多个文件并按顺序上传，失败文件可手动重试。位图可内联预览，其余文件以受控附件下载。
- **手动刷新** — 不做轮询与推送；随时刷新获取最新快照，支持回看消息、跳到最新与导出当前记录。
- **房主管理** — 持有管理 token 的用户可删除条目或关闭房间，操作前二次确认；普通成员看不到管理入口。
- **个性化与国际化** — 跟随系统 / 浅色 / 深色外观、6 种主题色、本机头像与展示标识；简体中文与英文即时切换，首次访问按浏览器语言选择并记住本机偏好。
- **响应式与可访问性** — 桌面与手机共用一套界面，提供键盘操作与无障碍名称，用户内容始终按纯文本安全渲染。

## 界面

| 入口 | 个性化 | 移动端 |
| :---: | :---: | :---: |
| <img src="docs/assets/screenshots/entry-light.png" alt="入口页：创建房间、输入邀请码或进入本机保存的房间" width="280"> | <img src="docs/assets/screenshots/customize-dark.png" alt="个性化对话框：外观、主题色、本机头像与界面语言" width="280"> | <img src="docs/assets/screenshots/room-mobile-dark.png" alt="移动端房间界面" width="140"> |

## 快速开始

### 环境要求

- Node.js `^22.12.0 || ^24.0.0 || >=26.0.0`，见 [package.json](package.json) 的 `engines` 范围
- npm，依赖版本由 `package-lock.json` 锁定
- 联调真实房间时，需要先启动 [roomcrate-server](https://github.com/narrandi/roomcrate-server)

### 本地运行

```bash
npm ci
npm run dev
```

默认不设置 `VITE_ROOMCRATE_API_ORIGIN` 时，`npm run dev` 仍可查看界面，但 API 请求会发往 Vite 同源地址；创建或进入真实房间需要先连接后端。

### 连接后端

1. 在仓库根目录创建 `.env.local`（已被 `.gitignore` 忽略），把 `VITE_ROOMCRATE_API_ORIGIN` 设为后端 `http(s)` origin（不带路径、查询或片段），例如：

   ```dotenv
   VITE_ROOMCRATE_API_ORIGIN=http://127.0.0.1:<server端口>
   ```

   `npm run dev` 会读取该文件并重新构建客户端。

2. 将浏览器实际访问前端的 origin（例如 `http://localhost:5173`）加入 roomcrate-server 的 `cors_origins`。跨源部署时前端 origin 必须与服务端配置一致，不支持通配符。
3. 也可以直接执行 `npm run build`，把生成的 `dist/` 交由 roomcrate-server 同源托管（推荐用于生产部署或完整联调）。

### 常用脚本

| 命令 | 说明 |
| --- | --- |
| `npm run dev` | 启动 Vite 开发服务器 |
| `npm run lint` | 运行 ESLint |
| `npm run typecheck` | 检查 TypeScript 类型 |
| `npm run test` | 以监听模式运行 Vitest |
| `npm run test:run` | 运行一次 Vitest |
| `npm run test:e2e` | 构建后运行 Chromium 端到端流程测试（首次需 `npx playwright install chromium`） |
| `npm run build` | 类型检查并构建生产产物到 `dist/` |
| `npm run preview` | 本地预览构建产物 |

## 架构

```text
浏览器（桌面 / 手机）
└─ RoomCrate Web · React 19 + TypeScript + Vite
   └─ /api/v1 · X-Room-Code / X-Host-Token
      └─ roomcrate-server · Rust + Axum
```

- 前端独立构建和部署，只通过类型化 HTTP API 客户端与 [roomcrate-server](https://github.com/narrandi/roomcrate-server) 通信；不依赖 Cookie、Session 或服务端模板。
- 浏览器本地存储、复制、下载等能力封装在 `src/platform/` 适配层，请求集中在 `src/api/`，页面组件只消费领域数据。
- 页面结构、交互、状态与明确不做的范围见 [前端设计](docs/frontend-design.md)。

## 部署

推荐由 roomcrate-server 同源托管 `dist/`：

1. 从 GitHub Release 下载 `roomcrate-web-<version>-dist.tar.gz`，或使用手动触发 Release 工作流得到的 workflow artifact，并校验同名 `.sha256`。也可以在本地 `npm run build` 后直接部署 `dist/`。
2. 解压到服务端配置的 `static_dir`，该目录需要包含 `index.html`：

   ```bash
   tar -xzf roomcrate-web-<version>-dist.tar.gz -C /path/to/roomcrate-web
   ```

3. 在 roomcrate-server 的配置中设置 `static_dir`，重启后访问服务地址即可。服务端静态托管与 SPA 回退细节见 [roomcrate-server 文档](https://github.com/narrandi/roomcrate-server#静态前端托管)。

默认构建的 API 基础地址为同源 `/api/v1`（`VITE_ROOMCRATE_API_ORIGIN` 留空）。前端与后端不同源时，需要在构建时设置 `VITE_ROOMCRATE_API_ORIGIN`，按环境重新构建，并把前端 origin 加入服务端 `cors_origins`（不支持通配符）。

同源 API 请求使用 `credentials: 'same-origin'`，因此浏览器会把该站点已通过的 HTTP Basic Auth 凭据一并带到 API 请求上；前端仍然不使用 Cookie/Session，跨源请求也不会自动携带凭据。若部署在带 HTTP 认证的反向代理之后，无需额外配置。

> [!IMPORTANT]
> roomcrate-server 本身不提供 TLS 终止。当前开发或可信内网 / WireGuard 环境可使用 HTTP；凡跨不可信网络或生产部署必须使用 HTTPS，否则管理 token 会以明文传输。HTTPS 应由反向代理或外部入口提供。

## CI 与发布

- **CI** 在 `main` 推送和 Pull Request 时运行，覆盖 Node.js 22.12 与 24，执行 lint、typecheck、Vitest 测试和构建。
- 当前 GitHub CI 不安装 Chromium、不运行 Playwright E2E；`npm run test:e2e` 是本地或按需执行的 Chromium 流程测试（基于内存假服务，不访问真实后端）。
- **Release** 工作流在推送 `v*` 标签时构建并发布 GitHub Release 制品：
  - `roomcrate-web-<version>-dist.tar.gz`：`dist/` 内容，`index.html` 位于归档根目录；
  - `roomcrate-web-<version>-dist.tar.gz.sha256`；
  - `roomcrate-web-manifest.json`：版本、提交、引用、Node.js 版本与构建时的 API origin。
- 手动触发 Release 工作流只上传 workflow artifact，不创建 GitHub Release。
- 部署应以 Release 制品为来源，不要提交 `dist/`（已在 `.gitignore` 中忽略）。

## 文档

- [前端设计](docs/frontend-design.md)
- [贡献指南](CONTRIBUTING.md)
- [安全策略](SECURITY.md)
- 后端项目：[roomcrate-server](https://github.com/narrandi/roomcrate-server) · [API 契约](https://github.com/narrandi/roomcrate-server/blob/main/docs/api-contract.md) · [后端设计](https://github.com/narrandi/roomcrate-server/blob/main/docs/backend-design.md)

## 项目状态

当前版本 `0.1.3`，前端基础设施、核心交互、主题与中英文界面均已实现。无实时推送、无账户、不做 PWA 等属于设计边界而非缺陷，详见 [前端设计](docs/frontend-design.md)。

## 许可证

本项目基于 [MIT 许可证](LICENSE) 开源。
