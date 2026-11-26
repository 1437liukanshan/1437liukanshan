# 高中教室模块 · 开发与交接

## 2026-11-26 聊天接入版补充

- 本目录是用户授权从完整源码包制作的校园聊天接入副本，原包及原始解压副本保留。本目录没有继承 `.git` 元数据；以下历史提交号用于原始工程追溯。
- 当前启动、接口和验证以 `README.md`、`INTEGRATION.md` 及 `PROGRESS.md` 最新接入节点为准。需要 Node.js 24+，`npm start` 或 `npm run dev` 同时启动场景与聊天服务。
- 默认入口已向 `ClassroomChat` 传入 `campusChatClient`。真实/模拟模式由服务端配置，不能把密钥放入 `src/` 或 `VITE_` 环境变量。
- 关闭面板只清空草稿；校园聊天保留滚动 24 小时。跨场景保持隔离。旧版“每轮关闭即丢失历史”的描述仅适用于本地规则回复。
- 新增聊天接入测试后，执行 `npm test`、`npm run check:layout`、`npm run build`。三维交互需在支持 WebGL 的浏览器实测，不把构建成功当作动作验收。
- 本次只做本地集成，不自动发布素材或推送 GitHub。

## 接手顺序

1. 在本目录运行 `git status --short --branch`、`git log --oneline --decorate -15` 和 `git diff --stat`。用 `git status --short` 同时清点未跟踪文件。上次展示的版本可能仍处在工作区，不能仅凭 HEAD 判断进度。
2. 阅读 [当前设计约定](DESIGN.md)、[进度和验收记录](PROGRESS.md)、[路线图](ROADMAP.md)、[模块接口](INTEGRATION.md) 和 [素材索引](ASSETS.md)。[原始需求](REQUIREMENTS.md) 保留初始范围，较新的明确变更由 DESIGN.md 记录。
3. 找到 PROGRESS.md 的最新交接节点，打开对应运行截图，检查实际代码或运行预览。以现有实现为起点；发现文档偏差就在本步修正。

## 版本与验收

- 仅在本地 `feature/classroom` 工作。代码和素材保存在本地，不配置 Git 远程、不推送、不上传。将来的团队迁移另行商议。
- 一次可完成多个关联小步。每步记录进度并实际运行；建模、布局、光影与美术变更可以合并展示，等待用户审美确认。技术准备和故障修复可连续推进。
- 用户确认后，只暂存该验收节点的文件，核对 `git diff --cached --stat` 再提交。本地历史保留原提交。反馈要求修改时继续当前节点，文档区分“要求已明确”和“实景已验收”。
- 已通过的模块只改实现新要求必需的部分；复用其入口与测试。回退已提交节点优先使用 `git revert <提交号>`；回退前检查工作区并保护未提交的代码和素材。

## 产品约定

- 写实三维高中教室、侧窗夕阳、旧桌椅、手写数学板书。背景同学使用立体校服刘看山，造型各异，减少占座。当前试排 9 名背景同学。靠窗第四排的聊天伙伴独戴红围巾，玩家坐在他身后。模型换装与后续对话功能分别验收。
- 面对黑板，左侧为校园采光窗，右侧从黑板到教室后方依次为前门、走廊窗和后门。两门连接同一条走廊。
- 每排八席按 1｜3｜3｜1 排列；两侧单桌与三人组间的走道宽于中央小过道。最左独立一列第四排是刘看山，第五排是玩家。具体米数、排数和本次画面的验收状态见 DESIGN.md。
- 入座、环顾、回正、拍肩回头和椅背倾听姿态已验收。阶段 5.4 的本地模拟聊天待实景确认。进入对话后持续面向玩家，结束时松爪转回。冬季凉手伸进后衣领是后续单独的主动交互。
- 用户已否决通过锁定背影视角和搬到最后两排来遮挡人物侧脸。当前基线为右后门远景、可环顾和第四排／第五排前后桌。人物体积感仍待解决。

## 代码入口与技术决策

| 所有者 | 维护范围 |
| --- | --- |
| src/main.tsx、classroom/Classroom.tsx | 独立预览壳、视角状态、宿主回调和场景组合。保留 Classroom 模块接口。 |
| classroom/seating.ts、layout.ts | 座位行列、主角身份、椅子偏移、建筑边界、门窗位置、检查机位。坐标单位为米，朝黑板为 −Z，右侧为 +X。 |
| Architecture、CorridorDoors、ClassroomFittings、AfternoonLight | 建筑实墙与洞口、门扇、窗帘灯具、光照。移动墙体时一起检查地板遮蔽、路线、门框和投影。 |
| Furniture、StudyMaterials、StudyDesk、FrontWallDetails、ReadingShelf | 实例化桌椅、学习用品、前墙与讲台。家具实例索引对应 seats，点击检测依赖这个顺序。 |
| Kanshan、ClassmateLooks、RedScarf、ClassroomPeople | ClassmateLooks 管理普通同学的座位、毛色和配饰。身体按部件实例化，配饰沿用同一座椅变换。前桌单独处理点击和红围巾。ClassroomPeople 加载数学老师 GLB。 |
| EntryCamera、SeatedCamera | 入座曲线、步态、终点和环顾边界。普通学生读取 chairPose，与座椅使用同一变换。 |
| useShoulderTap、Kanshan | 坐稳后可点前桌左右肩、围巾或上背。肩部周围有额外的点击余量。前桌独立驱动上身、头颈、眼睛、髋部、衣袖和围巾；前爪的落点按椅背上缘设定。修改椅背尺寸或坐姿原点后要重新核对接触。切出坐姿立即复位。 |
| ClassroomChat、classroomDialogue | 独立预览管理聊天开关，ClassroomChat 管理本轮消息。ReplyProvider 接受消息历史和 AbortSignal。当前使用 localReply，无需账号、服务或密钥。 |
| Campus、CampusTrees、src/assets | 校园远近层、美术贴图与资产。人物源图在 art-source/people，重建入口为 scripts/build-people.py。 |

## 启动与测试

使用 Node.js 22.12+ 或本项目已验证的 26.x。已有 node_modules 时直接运行；新环境从锁文件执行 `npm ci`。本地开发使用 `npm run dev`。

1. 从项目目录运行 `npm run check:layout` 和 `npm run build`。
2. 一个终端运行 `npm run preview`，打开 http://127.0.0.1:5194/。若同项目预览已在该端口运行，生产构建更新后直接刷新。
3. 另一个终端运行 `npm run check:room`。默认使用 Windows Edge，可通过 CLASSROOM_BROWSER 指定 Chromium 可执行文件，CLASSROOM_URL 指定本机预览地址。脚本实际点击入座，检查中断、重试、到座、环顾回正与走廊检查位，截图保存在忽略的 test-results/。当前固定画面使用像素一致性回归；引入持续动画时先隔离动画时钟，再沿用此断言。
4. 将本轮需要验收的截图留在项目内，在 PROGRESS.md 记录名称、执行结果及未覆盖项。人物美术重建可选，安装了 NumPy、Pillow 的 Python 环境执行 `python scripts/build-people.py` 即可；正常构建直接加载仓库内 GLB。

## 每步记录

每个步骤都在 PROGRESS.md 追加或更新带日期的节点，写清需求来源、已完成与未完成、涉及的代码与决策原因、测试命令及结果、已知问题与处理方向、需要用户确认的内容、下一步任务。需求变化同步 DESIGN.md；架构、接口或素材变化同步相应索引。提交后补记提交号或保留可检索的提交标题。下一位 Agent 从这些文件恢复工作。
