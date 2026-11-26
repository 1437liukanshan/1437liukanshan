# 刘看山 · 校园聊天接入版

以搭档提供的完整教室源码为基础，沿用入座、拍肩、回头倾听及结束聊天动作，接入三场景聊天模块的 `campus` 场景。默认模拟模式；真实聊天通过服务端调用 DeepSeek。

## 启动

安装 Node.js 24 或更新版本，在本目录打开终端：

```sh
npm ci
npm run build
npm start
```

打开 `http://127.0.0.1:5194/`。点击“我的座位”，等待入座后点前桌肩膀或红围巾，回头搭好椅背后出现输入框。终端需保持运行；关闭终端会停止网站。`npm start` 同时启动校园预览和聊天服务；聊天默认使用本机 8787 端口。

开发时执行 `npm run dev`，同样会同时启动聊天服务。

## 真实聊天

把 `.env.example` 复制为 `.env`，在本机填写：

```dotenv
MODEL_PROVIDER=deepseek
DEEPSEEK_API_KEY=在本机填写密钥
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_MODEL=deepseek-flash
PORT=8787
```

重新执行 `npm start`。也可从外部私有文件加载：

```sh
node --env-file="私有配置文件的绝对路径" scripts/start.mjs
```

密钥只在服务端读取，不能改成 `VITE_` 开头的变量，也不能发给浏览器。`.env`、`.data` 已忽略。无密钥时用默认模拟模式核对流程，界面会标记“模拟模式 · 固定回复”，不会把固定文案当作真实 AI 回复。

## 聊天行为

- 核心人格和校园表达复用 `chat-service/src/prompts.mjs`。
- 记录按每轮完成起滚动保存 24 小时，存入 `.data/chat.sqlite`；关闭面板、离座、刷新、重启后恢复未过期记录。
- 会话令牌保存在当前网址的浏览器存储中。换浏览器、清理存储或改用 `localhost` 地址会进入另一会话。浏览器拒绝存储时会显示提示。
- 校园固定使用 `campus`，不读取办公室或公园历史。
- 关闭面板中止前端等待，但模型可能已接到请求，已完成结果仍可能保存及计费。重新打开会读取服务端记录；不确定是否完成时重试同一句使用原请求 ID。
- 错误会显示在面板里并保留输入以便重试，不自动改用假回复。记录打开期间定期刷新，过期显示最多有一次 15 秒检查间隔的延迟。
- 主动搭话和定时提醒仍未启用。

## 集成结构与验证

- `src/classroom/campusChatClient.ts`：会话、校园 API、历史和幂等重试。
- `src/classroom/ClassroomChat.tsx`：聊天面板；保留原 `reply` 接口，未提供 `client` 的独立宿主仍可本地模拟。
- `vite.config.mjs`：本机同源 `/api/` 代理，代理前校验原始 Host 和 Origin。
- `scripts/start.mjs`：同时启动场景和聊天服务。
- `chat-service/`：已验证聊天模块的副本。后续修改服务端需与独立聊天包保持一致。

```sh
npm test
npm run check:layout
npm run build
```

原 `npm run check:room` 使用外部浏览器的 CDP 脚本；本次接入使用当前协作环境的浏览器工具验收。`npm run preview` 仅启动场景预览，需要另行启动聊天服务；完整试玩优先使用 `npm start`。

本包用于本机联调，不包含公网部署。素材来源与原场景限制见 `ASSETS.md`。原始源码包和历史验收图另行保留；本包包含运行所需源码、资源及检查脚本，没有打包 Git 历史或私人聊天数据。
