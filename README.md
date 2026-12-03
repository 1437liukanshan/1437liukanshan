# 1437liukanshan · 刘看山桌宠团队项目

## 共同创作者

以下成员共同参与项目，排名不分先后；具体分工以团队确认的交接文档与实际提交为准。

- [@lsz9874563210-droid](https://github.com/lsz9874563210-droid)
- [@zkx853](https://github.com/zkx853)
- [@oliver1234789](https://github.com/oliver1234789)

## 校园接入版

完整工程在 [campus/](campus/)。它包含校园三维场景、聊天客户端、服务端、素材及配置示例。

需要 Node.js 24+。进入 campus 目录后执行：

```sh
npm ci
npm run build
npm start
```

打开 http://127.0.0.1:5194/ 。配置说明见 [校园 README](campus/README.md)。默认模拟模式；真实聊天需要在本机或服务器配置私有环境变量，仓库不包含 API 密钥。

2026-11-26 验证记录：14 项自动测试、类型检查、生产构建、座位布局检查以及 2 次真实 DeepSeek 代理调用通过。新版本三维页面的实际点击验收尚未完成。此仓库不是公网部署，也尚未打包为桌面安装程序。

## 团队交接

- 搭档新增场景请在独立分支提交并创建 PR，不覆盖已有代码。
- 单独交接的完整工程放入 handoff/<GitHub用户名>/project/，附 HANDOFF.md 说明启动方式、场景入口和未完成事项。
- 同一应用中的多个场景保留原工程结构，不强行拆分。
- 不提交 .env、真实密钥、聊天数据、依赖目录和无关构建产物。
- 合并与打包前统一验收；组织成员权限与署名是两个独立事项。

## 独立聊天模块

仓库根目录保留原有聊天模块，下文为其使用说明。

# 刘看山 · 三场景聊天模块

可供队友接入的本地 HTTP API，带对话测试页面。校园、办公室、公园共用一个核心人格，
分别保存聊天历史；模型调用、密钥、历史管理都留在服务端。

## 启动

需要 Node.js 24 或更新版本，不需要安装 npm 依赖。
在本目录打开终端，执行：

```powershell
node --env-file-if-exists=.env src/server.mjs
```

打开 `http://127.0.0.1:8787`。默认是**模拟模式**，固定文案不代表真实模型效果。

真实模式：复制 `.env.example` 为 `.env`，在本机编辑：

```dotenv
MODEL_PROVIDER=deepseek
DEEPSEEK_API_KEY=在本机填写完整密钥
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_MODEL=deepseek-flash
PORT=8787
```

随后重新启动。`.env` 已加入忽略规则；不要发送或提交这个文件。
配置也可通过外部私有文件加载：

```powershell
node --env-file="你的私有配置文件绝对路径" src/server.mjs
```

环境变量中已经存在的同名配置优先于 env 文件。只允许将 DeepSeek 密钥发送给其官方 HTTPS 地址。
`MODEL_AUTH_FAILED` 表示密钥认证失败；`MODEL_BALANCE_LOW` 表示余额不足。

## 测试

```powershell
node --test test/chat.test.mjs
```

自动测试不调用付费模型，包括：场景/用户隔离、24 小时到期、重启恢复、
重复请求、失败重试、并发保护、输入校验和上游异常处理。

## 队友对接

首版仅监听 `127.0.0.1`，供同机桌宠调用。没有产品账号系统；
`sessionToken` 是随机生成的会话访问凭证，应像登录凭证一样保管。
不要把一个 token 硬编码给所有用户，也不要将它放进 URL。
页面通过本机 localStorage 保存 token；无痕窗口或清理存储后无法恢复原会话。

1. `POST /api/sessions`，JSON 请求体 `{}`，取得 `sessionToken`。
2. 后续请求头带 `X-Session-Token`。
3. `POST /api/chat`，发送：

```json
{
  "scene": "campus",
  "message": "今天有点累。",
  "requestId": "由客户端生成的UUID"
}
```

场景只能是 `campus`、`office`、`park`。`requestId` 在同一场景内标识一次发送，
网络重试时复用它，用户发出新消息时生成新的。已成功保存的重复请求不会再次调用模型。
如果模型已处理但应用未保存（例如中途崩溃），重试仍可能产生额外调用。

成功响应示例：

```json
{
  "requestId": "由客户端生成的UUID",
  "scene": "campus",
  "reply": "回复文字",
  "provider": "deepseek",
  "cached": false,
  "createdAt": "2026-11-24T10:00:00.000Z",
  "expiresAt": "2026-11-25T10:00:00.000Z"
}
```

其他接口：

| 接口 | 用途 |
|---|---|
| `GET /api/health` | 服务状态、模拟/真实模式、主动互动状态；不代表上游模型已验证 |
| `GET /api/history?scene=campus` | 当前会话、当前场景最近 100 轮有效记录 |
| `DELETE /api/history?scene=campus` | 清空当前场景；其他场景不受影响 |

浏览器同源示例：

```js
const { sessionToken } = await fetch('/api/sessions', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: '{}',
}).then(r => r.json());

const response = await fetch('/api/chat', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-Session-Token': sessionToken,
  },
  body: JSON.stringify({
    scene: 'office',
    message: '刚开完一个很长的会。',
    requestId: crypto.randomUUID(),
  }),
});
const data = await response.json();
if (!response.ok) throw new Error(data.error.message);
console.log(data.reply);
```

跨端口网页默认不能直接访问；队友可用开发服务器的同源代理转发 `/api`，
并将转发 Host 改为本服务地址、移除或重写为相同地址的 Origin。不要对任意网站开放 CORS。
桌面应用可在主进程调用本服务。多人远程服务需另外增加身份认证与部署方案，
当前本地版本不应直接暴露到公网。

## 24 小时保存的具体含义

- 每轮成功对话包含用户消息与模型回复，从该轮完成时开始计时，满 24 小时过期。
- 这是滚动 24 小时，不是当天午夜清空。新消息不会延长旧消息的保留期限。
- 历史写入 `.data/chat.sqlite`，重启后仍可恢复未过期记录。
- 每次读取/构建模型上下文时排除过期记录；运行期间每分钟清理一次，启动时也清理。
- 程序关闭时不会后台运行清理；到期数据可能仍暂存在磁盘，重启时清理且不再返回。
- 模型上下文最多使用当前场景最近 8 轮、合计约 12000 字符；保存一天不等于每次发送整天历史。
- 模拟与真实模式的历史隔离，防止将测试模板传给真实模型。
- 本地删除不代表模型服务商的日志也删除；该服务商的数据政策不由本模块控制。

## 角色与范围

提示词在 `src/prompts.mjs`，保持温暖好奇、轻微吐槽但不刻薄。
校园轻快、办公室简洁体贴、公园舒缓；场景风格可继续根据真实回复调整。
提示词能指导表达，但不能保证模型对所有输入都保持人设，需要继续做样例评审。

2026-11-25 已按中文叙事阅读和对话样例迭代表达。阅读来源及技能筛选见
`docs/voice-research.md`，完整比较及不足见 `docs/style-evaluation.md`。
运行时不搜索或传入整篇文章，也不增加第二个润色模型调用。

主动搭话和定时提醒尚未启用；触发类型、频率、免打扰与退出后行为待确认。
健康接口会明确返回 `proactive.enabled: false`，角色不会假称提醒已设置。
当前没有桌宠模型、场景画面、语音、微调或知识库。

## 文件

- `src/server.mjs`：HTTP API 与服务入口。
- `src/store.mjs`：SQLite、会话凭证、24 小时保留。
- `src/provider.mjs`：模拟/DeepSeek 适配与错误处理。
- `src/prompts.mjs`：公共人格、场景表达与上下文限制。
- `public/`：仅用于验收的对话页面。
- `test/chat.test.mjs`：无需 API 的自动测试。

官方协议核对日期：2026-11-24。
DeepSeek 接口：`https://api-docs.deepseek.com/zh-cn/api/create-chat-completion`
Node.js SQLite：`https://nodejs.org/docs/latest-v24.x/api/sqlite.html`
