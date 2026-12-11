# 刘看山 · 高中教室 / 共享办公室 交接说明

本目录（`classroom/`）是刘看山教室项目的完整实现，包含高中教室、共享办公室两个场景，以及聊天、传纸条、猜拳、五子棋、日记、你画我猜及其平板出题端和题库。

队友的校园接入版在 `campus/`，是较早的教室快照加上聊天服务对接，两者互不覆盖；本目录是包含全部玩法与对话入口的最新版本。

## 快速开始

需要 Node.js 22.12+（本项目用 26.x 验证）。

```sh
npm ci
npm run dev                        # 开发服务器 http://127.0.0.1:5173
npm run build && npm run preview   # 生产预览 http://127.0.0.1:5194
```

## 场景与功能入口

| 功能 | 入口 | 主要代码 |
| --- | --- | --- |
| 高中教室 | 打开首页，点「我的座位」或戴红围巾的刘看山/他的课桌 | `src/classroom/*` |
| 共享办公室 | 右侧「共享办公室」，或 `?scene=office` | `src/office/Office.tsx`、`src/office/OfficeInterior.tsx` |
| 拍肩聊天 | 坐稳后点前桌椅背、肩部或围巾，或点右侧「和刘看山聊聊」 | `useShoulderTap.ts`、`Kanshan.tsx`、`ClassroomChat.tsx` |
| 对话里开游戏 | 聊天面板的建议按钮：剪刀石头布 / 五子棋 / 你画我猜；退出游戏后回到同一段对话 | `ClassroomChat.tsx`、`src/main.tsx` |
| 办公室邀请 | 聊天里点「十年后的你在做什么？」→「想啊，带我去看看。」进办公室并继续聊，或「等会儿再去。」留在教室 | `ClassroomChat.tsx`、`src/main.tsx` |
| 传纸条 | 坐稳后点椅背，纸条落到桌上后单击展开 | `FoldedNote.tsx`、`ReceivedNote.tsx`、`NoteReply.tsx` |
| 猜拳（石头剪刀布） | 聊天建议按钮，或右侧「石头剪刀布」 | `PlayerHand.tsx`、`RpsSpeech.tsx` |
| 五子棋 | 聊天建议按钮，或右侧「草稿纸五子棋」 | `GameTable.tsx`、`gomoku.ts` |
| 日记 | 坐稳后点「日记本」 | `src/classroom/diary/*` |
| 你画我猜（玩家端） | 聊天建议按钮，或右侧「草稿纸你画我猜」 | `src/classroom/drawguess/*` |
| 平板创作者端（连续画册） | `npm run creator` 后打开 `http://<局域网IP>:5180/` | `creator/*`、`scripts/creator-server.mjs` |
| 一起出题（词表分工） | `http://<局域网IP>:5180/join` | `creator/join.html`、`creator/join.js`、`creator/paper.js` |
| 题库 | `quiz-bank/words.json`（200 个词）、`quiz-bank/quiz-bank.json`（已录制的题目） | `src/classroom/drawguess/bank.ts` |

玩法细节见 [DRAWGUESS.md](DRAWGUESS.md)，设计约定见 [DESIGN.md](DESIGN.md)，逐节点进度与验收状态见 [PROGRESS.md](PROGRESS.md)。

## 检查命令

```sh
npm run check:layout              # 座位布局与过道宽度
npm run check:room                # 教室八机位、入座、拍肩、传纸条回归（需要 preview 在 5194）
npm run check:drawguess           # 题库解析、判题、重播与回合逻辑
npm run check:drawguess:scene     # 教室内你画我猜实机回归（需要 preview 在 5194）
```

`check:room` 默认使用 Windows Edge，可用 `CLASSROOM_BROWSER` 指定 Chromium，用 `CLASSROOM_URL` 指定预览地址；截图写入 `test-results/`（不提交）。

## 素材与工具

| 目录 | 内容 |
| --- | --- |
| `src/assets/` | 运行时实际加载的贴图、GLB 模型与美术素材 |
| `art-source/people/` | 人物可编辑源文件与重建脚本（`vroid-base-cc0.vrm`、`build-student-writing-v2.mjs`、`build-writing-classmate.py`） |
| `scripts/` | 布局/房间/你画我猜检查、人物重建、座位规划、创作者题库服务 |
| `ds/student-v2/` | 学生模型建模过程脚本、预览渲染与导出的 `student-writing-v2.glb` |
| `ds/gomoku-probe/` | 五子棋规则与日记的早期验证脚本 |
| `交接补充/` | 看山三视图、环境原画、历史工具与最初需求 |
| `reviews/` | 各验收节点的实景截图 |
| `quiz-bank/` | 词表与已录制的绘画题库 |

## 当前状态与未完成

- 已验收：入座、环顾、拍肩回头、椅背倾听、模拟聊天、传纸条、五子棋、日记、你画我猜。
- 本轮新增（待团队审核）：聊天里的三个游戏入口、退出游戏继续聊天、办公室邀请的接受与婉拒。
- 待用户审美验收：猜拳手势与头顶报幕、语文老师与《唐多令》板书、共享办公室四个机位版本。
- 未实测：真实 iPad + Apple Pencil 的手写与掌误触、多台平板同时出题、Windows 防火墙放行 5180。
- 已知问题：桌面日记本书体会盖住五子棋脚本点击桌面草稿纸的落点，`check:room` 的低头极限像素断言也会受日记本悬停影响；两处属于日记本摆放与拾取范围问题。
- 题库目前 182 道（词表 200 个），其余由用户和同学在 `/join` 继续补。

## 仓库协作

- 当前开发分支 `feature/chat-activities`，PR 指向 `main`。
- 本地固定开发目录与提交约定见 [AGENTS.md](AGENTS.md) 的「版本与验收」一节。
