# 贡献指南

感谢愿意改进 RoomCrate Web！本文说明本地开发、代码约定与提交 Pull Request 的流程。

## 开始之前

- 先阅读 [前端设计](docs/frontend-design.md)，了解项目范围与“明确不做”的内容。
- 小改动可以直接提交 Pull Request；涉及页面结构、API 契约或依赖选型的改动，建议先开 Issue 讨论。
- 安全问题请按 [安全策略](SECURITY.md) 私密报告，不要公开提交 Issue。

## 开发环境

要求 Node.js `^22.12.0 || ^24.0.0 || >=26.0.0` 与 npm，依赖由 `package-lock.json` 锁定。

```bash
npm ci
npm run dev
```

默认不设置 API origin 时，界面可以正常打开，但 API 请求会发往 Vite 同源地址。连接真实后端的步骤（`.env.local`、`cors_origins` 与同源托管）见 [README 的“连接后端”](README.md#连接后端)。

运行浏览器端流程测试前需安装 Chromium：

```bash
npx playwright install chromium
npm run test:e2e
```

## 提交前检查

```bash
npm run lint
npm run typecheck
npm run test:run
npm run build
```

CI 会在 Node.js 22.12 与 24 上执行上述检查；`npm run test:e2e` 按需本地运行，CI 不安装 Chromium。

## 代码约定

- 使用 TypeScript `strict`；React 函数组件与内置 hooks/reducer，不引入额外的状态管理或路由库，除非有充分理由并在 Issue 中讨论。
- 用户可见文案必须在 `src/i18n/resources.ts` 中同时维护简体中文与英文；用户内容不翻译。
- 网络请求集中在 `src/api/`，浏览器存储、复制与下载能力封装在 `src/platform/`；页面组件不直接拼接凭证或操作文件路径。
- 样式集中在 `src/styles.css`，复用现有 CSS 变量与断点，保持桌面与移动端可用。
- 标识符、注释与 Git 提交使用英文；文档与讨论可使用中文。
- 逻辑与组件测试使用 Vitest + React Testing Library，浏览器流程测试使用 Playwright 与内存假服务 `e2e/fake-room-server.ts`（不访问真实后端）。修复缺陷时请补充回归测试。

## 提交与分支

- 使用 Conventional Commits，例如 `feat: ...`、`fix: ...`、`docs: ...`、`test: ...`、`chore: ...`。
- 一个 Pull Request 聚焦一个主题，避免混入无关格式化或重构。
- 行为变化同步更新 README 与文档；界面变化请附上截图或录屏。

## Pull Request

- 说明变更动机、实现方式与验证结果。
- 关联相关 Issue，并确认检查清单中的项目。
- 等待 CI 通过后再合并。
