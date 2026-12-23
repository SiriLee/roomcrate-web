# 安全策略

## 报告漏洞

请勿通过公开 Issue 报告安全漏洞。请使用 GitHub 的私密漏洞报告功能：

<https://github.com/narrandi/roomcrate-web/security/advisories/new>

报告中请说明影响范围、复现步骤，以及受影响的版本或提交。维护者确认后会尽快回复。

## 安全边界

- RoomCrate 面向受控局域网 / WireGuard，或经 HTTPS 反向代理暴露的环境；roomcrate-server 本身不提供 TLS 终止。
- 管理 token 只保存在浏览器本机，前端不会把它发送给其他成员；跨不可信网络或生产部署必须使用 HTTPS。
- 文本、展示标识与文件名按纯文本渲染，不解析 HTML / Markdown；SVG、HTML 等文件不会作为页面内容内联打开。
- 房间在服务重启、创建者关闭或到期后清空，不提供长期存储与账户体系。
- 其他设计边界见 [前端设计](docs/frontend-design.md) 与 [roomcrate-server 安全边界](https://github.com/narrandi/roomcrate-server#安全边界)。

## 支持范围

安全修复面向 `main` 分支与最新 Release。报告旧版本问题前，请先确认是否已在最新版本中复现。
