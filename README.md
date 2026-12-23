# dsh-opencode-quota

在 DeepSeek Harness 里查看 OpenCode Go 的用量。桌面端在会话标题栏显示额度，窄屏端把徽章放在输入框旁。点击徽章即可查看过去 5 小时、本周和本月的用量与重置时间。

<img src="docs/quota.png" alt="模拟用量，过去 5 小时已用 15%，本周已用 42%，本月剩余 72%" width="410">

*预览使用模拟数据。百分比来自服务端统计，不能直接换算成金额。*

## 安装

需要可用的 DeepSeek Harness Web 配置和 OpenCode Go 账号。克隆本仓库后，进入包含 `package.json` 的目录执行以下命令。

```bash
npx @deepseek-ai/dsh plugin --profile web add "link:$PWD"
```

如果当前配置名不是 `web`，请替换命令中的配置名。刷新页面后查看徽章。链接安装时请保留本地仓库目录。

## 使用

| 入口 | 功能 |
| --- | --- |
| 额度徽章 | 点击展开明细，按 Esc 或点击外部收起 |
| `/quota` | 在会话中查看文字报告 |
| `/quota refresh` | 跳过 60 秒缓存并重新查询 |
| `opencode_quota` | 供宿主的 Agent 调用 |

桌面版和移动版共享轮询状态。页面重新可见时也会请求更新。显示时间使用 Asia/Taipei 时区。

## 配置与隐私

插件读取当前配置中 `llm-pi-ai` 的 `opencode-go` 路由，使用其中的 `apiKeyEnv` 引用。没有找到引用时回退到 `OPENCODE_API_KEY`。宿主依次尝试凭据服务、对应环境变量和本地凭据文件。请在宿主中配置密钥，避免将其写进代码、截图或问题报告。

[宿主模块](index.js)请求 OpenCode 的用量接口，[浏览器模块](client.js)从 `/opencode-quota/api` 获取结果。默认检查本机 Host，并在请求带有 Origin 时核对主机和端口。通过反向代理访问时，请单独配置访问控制。`DSH_QUOTA_ALLOWED_HOSTS` 可额外放行指定 Host，默认留空。

## 本地检查

```bash
node --check index.js
node --check client.js
node --test test/*.test.js
```

测试使用模拟数据，不需要真实账号。直接运行 `node index.js` 则会尝试读取宿主配置并查询真实额度。

## 卸载

```bash
npx @deepseek-ai/dsh plugin --profile web remove dsh-opencode-quota
```
