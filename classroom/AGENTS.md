# 高中教室模块 · 开发与交接

## 接手顺序

1. 在本目录运行 `git status --short --branch`、`git log --oneline --decorate -15` 和 `git diff --stat`。用 `git status --short` 同时清点未跟踪文件。上次展示的版本可能仍处在工作区，不能仅凭 HEAD 判断进度。
2. 阅读 [当前设计约定](DESIGN.md)、[进度和验收记录](PROGRESS.md)、[路线图](ROADMAP.md)、[模块接口](INTEGRATION.md) 和 [素材索引](ASSETS.md)。[原始需求](REQUIREMENTS.md) 保留初始范围，较新的明确变更由 DESIGN.md 记录。
3. 找到 PROGRESS.md 的最新交接节点，打开对应运行截图，检查实际代码或运行预览。以现有实现为起点；发现文档偏差就在本步修正。

## 团队仓库与固定开发目录

- 固定本地目录：`C:\Users\12702\Documents\liukanshan`，是团队仓库 [1437liukanshan/1437liukanshan](https://github.com/1437liukanshan/1437liukanshan) 的克隆。以后所有刘看山开发都在这个目录里做，不再另建副本或重复克隆。
- 本项目在仓库的 `classroom/`；队友的校园接入版在 `campus/`，两边互不覆盖。
- 开发分支：`feature/liukanshan-classroom`，上游为 `origin/feature/liukanshan-classroom`，PR 指向 `main`。
- 每完成一个可以单独说明的小改动：先看 `git diff` 核对改动，运行相关检查，写清提交说明，然后立即 `git commit` 并 `git push`，不用等用户另外说“上传”。当前 PR 还开着时继续往同一分支推，新提交会自动出现在 PR 里。
- 用户说“先存个进度”时，即使功能没做完，也把当前改动作为 WIP 提交推到开发分支，并在提交说明里注明还差什么。
- PR 合并后，下次开发先 `git switch main && git pull`，再从最新 `main` 新建分支；本地目录沿用，不重新克隆。
- 队友改了同一处代码时保留双方改动，解决冲突后再提交；禁止 `git push --force`。
- 提交前核对 `git status`：不要把 `.env`、密钥、`node_modules/`、`dist/`、`test-results/`、浏览器配置和私人数据带进仓库。

## 版本与验收

- 一次可完成多个关联小步。每步记录进度并实际运行；建模、布局、光影与美术变更可以合并展示，等待用户审美确认。技术准备和故障修复可连续推进。
- 用户确认后，把该验收节点的文件一起提交，核对 `git diff --cached --stat` 再提交。反馈要求修改时继续当前节点，文档区分“要求已明确”和“实景已验收”。
- 已通过的模块只改实现新要求必需的部分；复用其入口与测试。回退已提交节点优先使用 `git revert <提交号>`；回退前检查工作区并保护未提交的代码和素材。

## 产品约定

- 写实三维高中教室、侧窗夕阳、旧桌椅、手写数学板书。背景同学使用立体校服刘看山，造型各异，减少占座。当前试排 9 名背景同学。靠窗第四排的聊天伙伴独戴红围巾，玩家坐在他身后。模型换装与后续对话功能分别验收。
- 面对黑板，左侧为校园采光窗，右侧从黑板到教室后方依次为前门、走廊窗和后门。两门连接同一条走廊。
- 每排八席按 1｜3｜3｜1 排列；两侧单桌与三人组间的走道宽于中央小过道。最左独立一列第四排是刘看山，第五排是玩家。具体米数、排数和本次画面的验收状态见 DESIGN.md。
- 入座、环顾、回正、拍肩、椅背倾听、模拟聊天、转回听课和主动搭话均已验收。5.4–5.5 的本地提交为 2248872，5.6 为 aa07f27。纸条外观、展开和椅背递纸的验收提交依次为 a6750ea、98bb138 和 f60f0cf。单折纸条抛到后桌的 6.4 修订版已验收，提交 bcb4153。纸条开发已在 6.5 竖向展开与纸面回信处暂停，审美验收待定。当前待验收节点为 7.1 草稿纸五子棋。红围巾前桌在整局中面向玩家，轮到他时低头执笔，动作和纸面记号分别驱动。点椅背后，刘看山把只对折一次的纸条抛到玩家桌上，落桌即转回听课。玩家单击桌上的纸条展开。冬季凉手伸进后衣领是后续单独的主动交互。
- 你画我猜只做单向玩法：刘看山画，玩家猜。坐稳后从入口进入，镜头靠近桌面，桌上 8:5 草稿纸按创作者录制的笔迹逐笔重画；玩家随时输入答案，猜错换一句台词，猜对或跳过后看答案并进入下一题。题库由平板创作者网页写入电脑端 JSON，游戏端刷新即读，不需要重新构建。
- 猜拳时刘看山固定出石头。PlayerHand 仅在猜拳期间显示一只玩家右手，底部图标选择手势、重玩或退出。RpsSpeech 在亮拳后把胜负台词显示在刘看山头顶，有本机中文语音时同时朗读。右侧活动入口共用纵向布局。手型、气泡与台词待用户验收。
- 用户已否决通过锁定背影视角和搬到最后两排来遮挡人物侧脸。当前基线为右后门远景、可环顾和第四排／第五排前后桌。人物体积感仍待解决。

当前课堂为南宋刘过《唐多令·芦叶满汀洲》。FrontWallDetails 加载 poetry-board.png，ClassroomPeople 加载 literature-teacher.glb，复核用 `node scripts/check-room.mjs --poetry`。此前数学板书与老师条目属于历史版本。

## 代码入口与技术决策

办公世界由 src/office/Office.tsx 独立加载，入口为原网页的「共享办公室」和 `?scene=office`。前景戴红围巾的刘看山负责工位对话，后方同事共用人物 GLB，以不同配饰、比例和朝向区分。运行 `node scripts/check-room.mjs --office` 检查入口、对话和返回路径。角色来源和待确认事项见 PROGRESS.md 的共享办公室节点。

| 所有者 | 维护范围 |
| --- | --- |
| office/OfficeInterior、office/Office | OfficeInterior 生成现代办公室的窗墙、长桌、桌面用品和工位坐标，静态家具按材质合并。Office 复用工位坐标放置角色，管理镜头与工位对话。参考图美术节点及横竖屏截图见 PROGRESS.md。 |
| src/main.tsx、classroom/Classroom.tsx | 独立预览壳、视角状态、宿主回调和场景组合。保留 Classroom 模块接口。 |
| classroom/seating.ts、layout.ts | 座位行列、主角身份、椅子偏移、建筑边界、门窗位置、检查机位。坐标单位为米，朝黑板为 −Z，右侧为 +X。 |
| Architecture、CorridorDoors、ClassroomFittings、AfternoonLight | 建筑实墙与洞口、门扇、窗帘灯具、光照。移动墙体时一起检查地板遮蔽、路线、门框和投影。 |
| Furniture、StudyMaterials、StudyDesk、FrontWallDetails、ReadingShelf | 实例化桌椅、学习用品、前墙与讲台。家具实例索引对应 seats，点击检测依赖这个顺序。 |
| FoldedNote、ReceivedNote | FoldedNote 的局部原点在纸条底面中央，+Z 朝玩家。Kanshan 在放手时传出持纸节点世界变换，ReceivedNote 转为桌面局部坐标，驱动纸张沿弧线落桌，并触发角色转回。Classroom 保存本次落桌状态，SeatedCamera 在落桌后低头，玩家按下鼠标可接管。 |
| NoteReply、FoldedNote、Classroom | 点击竖向展开纸条的下半页或「写回信」打开纸面编辑器。Classroom 持有这封纸条已写好的回复，NoteReplyEditor 暂存输入，确认后用 drawReply 把字画回折页内侧。 |
| Kanshan、ClassmateLooks、RedScarf、ClassroomPeople | ClassmateLooks 管理普通同学的座位、毛色和配饰。身体按部件实例化，配饰沿用同一座椅变换。前桌单独处理点击和红围巾。ClassroomPeople 加载数学老师 GLB。 |
| src/classroom/drawguess/、creator/、quiz-bank/ | 你画我猜：题库读取与抽题、判题、笔迹重播时间线、桌面草稿纸与纸面控件。创作者网页在 creator/（/join 是同学一起出题的 200 词页面），词表在 quiz-bank/words.json，题库在 quiz-bank/quiz-bank.json，保存服务为 scripts/creator-server.mjs，用法见 DRAWGUESS.md。 |
| GameTable、gomoku、useShoulderTap | GameTable 绘制玩家桌上的手绘棋盘并将纸面交点传给规则函数 playTurn。前桌动作完成后才请求回笔。用 `npm run check:room -- --gomoku` 检查试玩，小步验收记录见 PROGRESS.md。 |
| EntryCamera、SeatedCamera | 入座曲线、步态、终点和环顾边界。普通学生读取 chairPose，与座椅使用同一变换。 |
| useShoulderTap、Kanshan | 坐稳后可点前桌左右肩、围巾或上背。肩部周围有额外的点击余量。前桌独立驱动上身、头颈、眼睛、髋部、衣袖和围巾；前爪的落点按椅背上缘设定。修改椅背尺寸或坐姿原点后要重新核对接触。切出坐姿立即复位。 |
| ClassroomChat、classroomDialogue | 独立预览管理聊天开关，ClassroomChat 管理本轮消息。ReplyProvider 接受消息历史和 AbortSignal。当前使用 localReply，无需账号、服务或密钥。 |
| Campus、CampusTrees、src/assets | 校园远近层、美术贴图与资产。人物源图在 art-source/people，重建入口为 scripts/build-people.py。 |

## 启动与测试

使用 Node.js 22.12+ 或本项目已验证的 26.x。已有 node_modules 时直接运行；新环境从锁文件执行 `npm ci`。本地开发使用 `npm run dev`。

1. 从项目目录运行 `npm run check:layout` 和 `npm run build`。
2. 一个终端运行 `npm run preview`，打开 http://127.0.0.1:5194/。若同项目预览已在该端口运行，生产构建更新后直接刷新。
3. 另一个终端运行 `npm run check:room`。默认使用 Windows Edge，可通过 CLASSROOM_BROWSER 指定 Chromium 可执行文件，CLASSROOM_URL 指定本机预览地址。脚本实际点击入座，检查中断、重试、到座、环顾回正与走廊检查位，截图保存在忽略的 test-results/。当前固定画面使用像素一致性回归；引入持续动画时先隔离动画时钟，再沿用此断言。
4. 你画我猜：`npm run creator` 启动平板创作者网页（局域网 :5180，见 DRAWGUESS.md）；`npm run check:drawguess` 跑题库、判题与回合逻辑回归；`npm run check:drawguess:scene` 在 5194 预览上跑实机回归，截图写入 test-results/drawguess/。
5. 将本轮需要验收的截图留在项目内，在 PROGRESS.md 记录名称、执行结果及未覆盖项。人物美术重建可选，安装了 NumPy、Pillow 的 Python 环境执行 `python scripts/build-people.py` 即可；正常构建直接加载仓库内 GLB。

## 每步记录

每个步骤都在 PROGRESS.md 追加或更新带日期的节点，写清需求来源、已完成与未完成、涉及的代码与决策原因、测试命令及结果、已知问题与处理方向、需要用户确认的内容、下一步任务。需求变化同步 DESIGN.md；架构、接口或素材变化同步相应索引。提交后补记提交号或保留可检索的提交标题。下一位 Agent 从这些文件恢复工作。

办公室当前默认视角遵循第一张参考图。OfficeCamera 从主角右后肩取景；companionSeat 为主角和椅子共用的位置。调整机位时同时检查主屏正面、前方同事、背影视线及 --office 用例的角色点击坐标。最近一轮截图见 reviews/2026-12-01-office-screen/。
