# 教室模块与团队集成

## 已确定的边界

教室可独立运行和测试，后续可嵌入 Electron 宿主。教室负责场景、镜头、人物表现、场景交互和本场景 UI。桌宠、真实 AI、长期记忆及生活助手由队友负责。

## 待团队对齐的接口

独立预览由宿主管理入座状态。Classroom 接受可选的 entering、onEnter 和 onArrival，分别表示正在入座、请求开始和抵达。未传入这些参数时仍支持按 view 切换检查视点。

当前入口为 `src/classroom/Classroom.tsx`。独立预览壳传入 `view` 和 `reset`（变化时复位）。layout.ts 提供 doorway、interior、seating、seated、corridor、hallway 六个机位，后两者分别从教室内和走廊内检查右墙。Architecture.tsx 构建建筑与走廊，CorridorDoors.tsx 提供门扇与窗玻璃，seating.ts 是桌椅、角色、接触阴影及拾取共用的布局来源。场景不依赖预览壳的按钮、样式或 URL。

进出世界、对话、人格、存档、记忆权限和全局设置通过适配层连接。独立开发时可用明确标记的模拟实现。具体调用方式、数据结构及宿主生命周期待团队架构确定。

另外两个可选检查位 studentSide、studentBack 对准第一排第六列的普通同学。独立预览支持 ?student=side 和 ?student=back。主角由 seating.fox 标识，聊天伙伴的点击处理与普通同学相互独立。

模型、动作和材质由资源配置映射到场景角色与道具。交互逻辑使用角色或道具标识，模型替换时只调整资源与动画适配。

拍肩是 Classroom 内部的场景交互。view 为 seated 且 entering 为 false 时启用；肩部拾取椭球及角色肩背高度内的表面均可触发，包含围巾中央。动作仅在播放期间请求下一帧，宿主可通过原有 view 切换取消。后续接聊天时可在当前注视停留段接入对话状态。

阶段 5.4 已提供可选 onChatReady 与 chatting。前爪落稳后调用一次 onChatReady；宿主打开输入面板并把 chatting 设为 true，结束时设回 false，角色播放归位动作。未传回调的宿主沿用定时回头流程。切出 seated 时宿主关闭面板。ClassroomChat 的 reply 参数接受异步 ReplyProvider(history, signal)，可替换本地规则回复；面板卸载会中止正在等待的请求。仅使用原 reply 参数时，消息保存在本轮内存。

## 2026-11-26 校园聊天服务接入

默认宿主通过 `createCampusChatClient()` 创建一个稳定的客户端，传给 `ClassroomChat` 的 `client` 属性。该接口优先于 `reply`，承担会话创建、历史恢复和发送。`client.load(signal)` 返回 messages 和 provider；`client.send(text, signal)` 返回 reply、requestId、expiresAt 和 provider。关闭面板再打开仍复用客户端与请求重试 ID；刷新页面从浏览器令牌恢复会话。

浏览器向同源 `/api/` 请求，Vite 开发和生产预览都代理到本机聊天服务。代理先检查原始 Host/Origin，再将上游 Host/Origin 设为聊天服务地址，不开放任意跨站来源。后端协议与独立聊天包一致，校园固定发送 `scene: "campus"`，不上传前端拼接的历史。

`scripts/start.mjs` 同时启动 5194 场景和 8787 聊天服务。密钥仅从后端环境加载。聊天记录由后端 SQLite 按每轮完成起保存 24 小时；前端只持久化会话令牌，定期重读有效历史并清除到期显示。模型已接收的请求可能在前端取消后仍完成并保存，不能承诺取消就不会计费。

接入复用了原有模型、镜头、拍肩与聊天开关，没有修改三维动作文件。完整运行说明与当前验证限制见 README.md、PROGRESS.md。
