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

阶段 5.4 已提供可选 onChatReady 与 chatting。前爪落稳后调用一次 onChatReady；宿主打开输入面板并把 chatting 设为 true，结束时设回 false，角色播放归位动作。未传回调的宿主沿用定时回头流程。切出 seated 时宿主关闭面板。ClassroomChat 的 reply 参数接受异步 ReplyProvider(history, signal)，可替换本地规则回复；面板卸载会中止正在等待的请求。当前消息仅在该轮会话内存中保存。

5.5 中宿主关闭面板后，角色从当前倾听表情过渡到归位，约 1.84 秒后可以再次拍肩。切换到其他机位会立即重置动作。宿主继续使用同一组聊天接口。

5.6 新增可选的 onInviteReady。传入回调才启用主动回头。角色转好时，宿主展示邀请并设置 chatting=true，接话时维持 true，婉拒或超时设为 false。独立预览用本机 localStorage 保存邀请开关，宿主嵌入时可使用自己的设置系统。主动邀请的开场由 ClassroomChat 的可选 opening 传入，仍使用相同的回复接口。

6.4 的纸条状态由 Classroom 在本次挂载期间保存。爪边持纸节点在抛出时提供世界变换，ReceivedNote 将其换算为桌面局部坐标。落桌后即可点击展开，同时 useShoulderTap 驱动刘看山转回黑板。切换检查机位保留纸条，重播重置本次动作。

6.5 沿用 Classroom 入口。单封回信保存在已挂载的 Classroom。折叠、换机位后文字保留；重播或刷新开始新纸条。NoteReplyEditor 在 DOM 中提供原生多行输入，确认后 drawReply 将最终文字绘到同一张三维纸内侧。后续手绘笔迹可沿用该内页纹理坐标。

7.1 的可选宿主接口为 game、onGameEvent 和 onStartGame。宿主进入 seated 后使用 freshMatch 新开一局，将 playTurn 用作 reducer，派发 reset、ready、play 或 reply。退出时清除游戏模式；独立预览下次进入会开新局。GameTable 用纸面的 UV 定位交叉点，useShoulderTap 在回头或落笔动作完成后通知规则模块。棋局只用本机计算。老师打断和存档待接入。

## 你画我猜（2026-11-28）

可选宿主接口为 `draw` 与 `onDrawEvent`。宿主进入 seated 后读取题库并把 `DrawState` 传给 Classroom；Classroom 仅当 `draw.current` 存在时用 DrawingTable 接管镜头与纸面，并通过 `onDrawEvent({type:'drawn'})` 汇报当前题目播放完毕。`draw.replay` 每次自增表示从头重播，此时 DrawingTable 会清纸重画，所以换题、重播和退出都不会残留上一题的笔迹。

题库只读 `/quiz-bank/quiz-bank.json`（dev 读 public/，preview 读 dist/，创作者服务保存时同时刷新两处），格式见 DRAWGUESS.md。判题、重播时间线与回合状态都在 src/classroom/drawguess 内，不依赖三维场景，可用 `npm run check:drawguess` 单独回归。

后续握笔动画建议在 Classroom 内监听 onDrawEvent，或在 DrawingTable 播放期间提供笔尖的世界坐标；本轮只保留事件入口，没有改动刘看山的动作与模型。
