# RoomCrate Web

[![CI](https://github.com/narrandi/roomcrate-web/actions/workflows/ci.yml/badge.svg)](https://github.com/narrandi/roomcrate-web/actions/workflows/ci.yml)

RoomCrate 的浏览器端（B/S）界面项目，使用 React、TypeScript 和 Vite 构建，通过 HTTP API 与 [roomcrate-server](https://github.com/narrandi/roomcrate-server) 通信。独立构建和部署。

## 当前状态

- 已完成前端基础设施：工程脚手架与运行时配置、类型化 HTTP API 客户端、领域逻辑、房间状态机/控制器、浏览器平台适配层，以及对应的单元测试。
- 已实现完整基础交互：入口创建、邀请码与本机列表进入、创建凭证展示/复制/导出与降级提示、本机展示标识、房间条目安全展示、手动刷新、文本发送、顺序多文件上传（拖放与手动重试）、位图预览与受控下载、创建者管理入口（删除条目、关闭房间的二次确认）。
- 已接入 Chromium Playwright 浏览器端流程测试；测试通过内存假服务模拟 API，不访问真实后端。范围见 [前端设计](docs/frontend-design.md)。
- 已支持响应式房间入口、浅色与深色外观、主题色和本机头像。房间页支持回看消息、跳到最新条目和导出当前记录。
- 已支持简体中文与英文界面：首次访问按浏览器语言选择，可在“个性化”中即时切换并记住本机偏好；界面文案、无障碍名称、日期时间和凭证导出随语言更新，用户内容与邀请码等数据不变。

## 文档

- [前端设计](docs/frontend-design.md)

## 开发

要求 Node.js 满足 [package.json](package.json) 的 `engines` 范围（`^22.12.0 || ^24.0.0 || >=26.0.0`），使用 `npm` 管理依赖并提交 `package-lock.json`。

```bash
npm ci
npm run dev
```

开发或联调真实房间时，需要先启动 [roomcrate-server](https://github.com/narrandi/roomcrate-server)：

1. 在仓库根目录创建 `.env.local`（已被 `.gitignore` 忽略），把 `VITE_ROOMCRATE_API_ORIGIN` 设为后端 `http(s)` origin（不带路径、查询或片段），例如 `VITE_ROOMCRATE_API_ORIGIN=http://127.0.0.1:<server端口>`；`npm run dev` 会读取该文件并重新构建客户端。
2. 将浏览器实际访问前端的 origin（例如 `http://localhost:5173`）加入 roomcrate-server 的 `cors_origins`；跨源部署时前端 origin 必须与服务端配置一致，不支持通配符。
3. 也可以直接执行 `npm run build`，把生成的 `dist/` 交由 roomcrate-server 同源托管（推荐用于生产部署或完整联调）。

默认不设置 `VITE_ROOMCRATE_API_ORIGIN` 时，`npm run dev` 仍可查看界面，但 API 请求会发往 Vite 同源地址，真实创建/进入房间需要按上述方式连接后端。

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

## 部署

推荐由 roomcrate-server 同源托管 `dist/`：

1. 从 GitHub Release 下载 `roomcrate-web-<version>-dist.tar.gz`，或使用手动触发 Release 工作流得到的 workflow artifact，并校验 `.sha256`。也可以在本地 `npm run build` 后直接部署 `dist/`。
2. 解压到服务端配置的 `static_dir`，该目录需要包含 `index.html`：

   ```bash
   tar -xzf roomcrate-web-<version>-dist.tar.gz -C /path/to/roomcrate-web
   ```

3. 在 roomcrate-server 的配置中设置 `static_dir`，重启后访问服务地址即可。服务端静态托管与 SPA 回退细节见 [roomcrate-server 文档](https://github.com/narrandi/roomcrate-server#静态前端托管)。

默认构建的 API 基础地址为同源 `/api/v1`（`VITE_ROOMCRATE_API_ORIGIN` 留空）。前端与后端不同源时，需要在构建时把 `VITE_ROOMCRATE_API_ORIGIN` 设为后端 `http(s)` origin（不带路径、查询或片段），按环境重新构建，并把前端 origin 加入服务端 `cors_origins`（不支持通配符）。

roomcrate-server 本身不提供 TLS 终止。当前开发或可信内网/WireGuard 环境可使用 HTTP；凡跨不可信网络或生产部署必须使用 HTTPS，否则管理令牌会以明文传输。HTTPS 应由反向代理或外部入口提供。

## CI 与发布

- CI 在 `main` 推送和 Pull Request 时运行，覆盖 Node.js 22.12 与 24，执行 lint、typecheck、Vitest 测试和构建。
- 当前 GitHub CI 不安装 Chromium、不运行 Playwright E2E；`npm run test:e2e` 是本地或按需执行的 Chromium 流程测试（基于内存假服务，不访问真实后端）。
- Release 工作流在推送 `v*` 标签时构建并发布 GitHub Release 制品：
  - `roomcrate-web-<version>-dist.tar.gz`：`dist/` 内容，`index.html` 位于归档根目录；
  - `roomcrate-web-<version>-dist.tar.gz.sha256`；
  - `roomcrate-web-manifest.json`：版本、提交、引用、Node.js 版本与构建时的 API origin。
- 手动触发 Release 工作流只上传 workflow artifact，不创建 GitHub Release。
- 部署应以 Release 制品为来源，不要提交 `dist/`（已在 `.gitignore` 中忽略）。

## 许可证

[MIT](LICENSE)
