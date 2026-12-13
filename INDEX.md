# 工程索引

本页路径相对于 `forgeax-game/`。按任务找入口和测试，具体模块见下方分层目录。设计资料查 [项目索引](../INDEX.md)，进度与任务单查 [系统清单](../docs/systems.md)。

## 按任务找文件

| 系统 / 关键词 | 源码入口 | 验证入口 |
|---|---|---|
| S1 性能、可见距离、分块 | [场景装配](assets/scene.pack.ts)、[相机与雾](assets/camera/camera.pack.ts)、[沉船分块构建](assets/shared/wreck-build.ts) | [场景统计](scripts/scene-stats.ts)、[分块统计](scripts/ship-stats.ts)；流畅度由负责人本机试玩验收 |
| S2 / S14 体素、材质、光照、海底氛围 | [颜色表](src/data/palette.ts)、[体素样张](src/data/voxel-samples.ts)、[环境材质](assets/environment.pack.ts)、[水深参数](src/logic/atmosphere.ts) | [样张脚本](scripts/gallery.mjs)、[体素测试](src/logic/__tests__/voxel.test.ts)、[氛围测试](src/logic/__tests__/atmosphere.test.ts) |
| S3 游泳、转视角、键位、Pointer Lock | [输入映射](assets/player/player-input.ts)、[玩家插件](assets/player/player.ts)、[移动规则](src/logic/movement.ts)、[原始鼠标锁定](assets/ui/raw-mouse-lock.ts) | [移动测试](src/logic/__tests__/movement.test.ts)、[视角输入测试](assets/player/__tests__/look-input.test.ts)、[时序测试](assets/player/__tests__/temporal-alignment.test.ts) |
| S4 固定主沉船、碰撞、探索地图 | [船体碰撞](src/data/ship.ts)、[船体模型](src/data/ship-model.ts)、[探索地图](src/logic/minimap.ts) | [沉船测试](src/logic/__tests__/ship.test.ts)、[地图测试](src/logic/__tests__/minimap.test.ts) |
| S4 固定五层货轮、异步流式与试验场 | [模块数据](src/data/room-modules.ts) → [拼装算法](src/logic/ship-assembler.ts) → [整船布局](src/logic/freighter-layout.ts) → [流式挂载](src/view/freighter-streamer.ts)；[舱室模型](src/data/room-models.ts) → [试验场 Pack](assets/freighter-preview.pack.ts) | [拼装测试](src/logic/__tests__/ship-assembler.test.ts)、[流式测试](src/logic/__tests__/freighter-stream.test.ts)、[试验场速查表](#试验场与测试房间速查表) |
| S5 / S8 下潜、撤离、背包、氧气 | [局内规则](src/logic/dive.ts)、[背包规则](src/logic/inventory.ts)、[返航检查](src/logic/navigation.ts)、[调参](src/data/config.ts) | [潜水测试](src/logic/__tests__/dive.test.ts)、[基础规则测试](src/logic/__tests__/rules.test.ts) |
| S6 / S9 开箱、掉落、鉴定、物品 | [物品和容器表](src/data/config.ts)、[五层固定箱位](src/data/freighter-loot-slots.ts)、[掉落](src/logic/loot.ts)、[容器分配器](src/logic/loot-allocator.ts)、[四向摆放](src/logic/placement.ts)、[开箱](src/logic/opening.ts)、[物品模型](src/data/item-models.ts)、[物品显示](src/view/objects.ts) | [基础规则测试](src/logic/__tests__/rules.test.ts)、[容器分配测试](src/logic/__tests__/loot-allocator.test.ts)、[五层箱位几何测试](src/logic/__tests__/freighter-loot-slots.test.ts)、[箱位离线审计](scripts/audit-loot-slots.ts)、[模型测试](src/logic/__tests__/models.test.ts) |
| S7 战斗、怪物、武器、耐久 | [战斗规则](src/logic/combat.ts)、[战斗显示](src/view/combat-view.ts)；[五层刷怪配置](src/data/monster-spawns.ts)、[五层导航图](src/data/freighter-nav-graph.ts)、[几何落点采样](src/logic/monster-spawn-sampler.ts)、[怪物导演与驻留](src/logic/monster-director.ts)；武器沙盒 [规则](src/logic/combat-sandbox.ts) / [显示](src/view/combat-lab-view.ts)；实怪场 `?room-lab=arena` 的[怪物数值与场地](src/data/arena-gallery.ts)、[招式 AI](src/logic/monster-arena.ts)、[骨骼动画](src/view/monster-animator.ts)、[怪物显示](src/view/arena-lab-view.ts) | [战斗测试](src/logic/__tests__/combat.test.ts)、[怪物导演测试](src/logic/__tests__/monster-director.test.ts)、[五层导航与采样测试](src/logic/__tests__/freighter-nav-graph.test.ts)、[实怪场测试](src/logic/__tests__/monster-arena.test.ts)、[战斗试玩脚本](scripts/combat.mjs)（历史验证状态见脚本表） |
| S10 / S11 合同、结算、修补、升级 | [流程](src/logic/session.ts)、[账本](src/logic/economy.ts)、[合同表](src/data/config.ts) | [经济测试](src/logic/__tests__/economy.test.ts)、[旧大厅循环脚本](scripts/hub-loop.mjs) |
| S12 肉鸽 | 设计阶段 | 见系统清单 |
| S13 大厅与 2D 基地 | [2D 大厅与预览](#界面frontend-根)、[玩家插件](assets/player/player.ts)、（旧 3D 大厅遗留：[设施数据](src/data/hub.ts)、[交互规则](src/logic/hub.ts)与[模型](src/data/hub-model.ts)） | [UI 测试](assets/ui/__tests__/ui.test.ts)、[旧大厅规则测试](src/logic/__tests__/hub.test.ts) |
| S15 HUD、菜单、文案、存档 | [前端源码与预览](#界面frontend-根)、[HTML](assets/salvage.ui.html)、[样式分片](assets/ui/styles/)、[Token 分域](assets/ui/tokens/)、[控制器](assets/ui/guide-controller.ts)、[文案](src/data/zh.ts)、[存档](src/logic/save.ts) | [UI 测试](assets/ui/__tests__/ui.test.ts)、[存档测试](src/logic/__tests__/save.test.ts) |
| S15 新手引导与开局模式 | [教学地图数据](src/data/tutorial-ship.ts)、[冻结文案](src/data/tutorial-copy.ts)、[关卡与波次](src/logic/tutorial-scene.ts)、[流程控制器](assets/ui/tutorial-flow-controller.ts)、[引导框](assets/ui/tutorial-overlay.ts)、[引导框 Token](assets/ui/tokens/tutorial.ts)、[开局配置](src/logic/game-mode.ts) | [教学关测试](src/logic/__tests__/tutorial-scene.test.ts)、[引导逻辑测试](src/logic/__tests__/tutorial-flow.test.ts)、[引导流程测试](assets/ui/__tests__/tutorial-flow.test.ts)、[引导框测试](assets/ui/__tests__/tutorial-overlay.test.ts)、[入局与夜视仪测试](assets/player/__tests__/tutorial-entry.test.ts)、[模式测试](src/logic/__tests__/game-mode.test.ts) |
| UI-T7 深海秘宝 | [抽奖与保底](src/logic/treasure-gacha.ts)、[抽奖机](assets/ui/treasure-page.ts)、[Token](assets/ui/tokens/treasure.ts)、[样式](assets/ui/styles/08-treasure.css) | [抽奖与存档测试](src/logic/__tests__/treasure-gacha.test.ts)、[界面流程测试](assets/ui/__tests__/treasure-flow.test.ts) |
| UI-T8 核心潜能 | [成长与携带](src/logic/core-potential.ts)、[潜能页](assets/ui/potential-page.ts)、[说明与详细弹窗](assets/ui/potential-modals.ts)、[页面交互](assets/ui/potential-flow.ts)、[Token](assets/ui/tokens/potential.ts)、[页面样式](assets/ui/styles/08-potential.css)、[弹窗样式](assets/ui/styles/08-potential.modals.css) | [成长与存档测试](src/logic/__tests__/core-potential.test.ts)、[潜能流程测试](assets/ui/__tests__/potential-flow.test.ts)、[整备台流程测试](assets/ui/__tests__/contract-flow.test.ts) |
| S16 音效 | [音效表](src/data/sounds.ts)、[触发规则](src/logic/sound-cues.ts)、[常驻播放](src/view/sound-view.ts)、[探索音效](src/view/dive-audio.ts)、[战斗与怪物音效](src/view/combat-audio.ts)、[BGM 播放器](assets/ui/bgm-player.ts) | [音效测试](src/logic/__tests__/sounds.test.ts)、[探索音效测试](src/logic/__tests__/dive-audio.test.ts)、[战斗音效测试](src/logic/__tests__/combat-audio.test.ts)、[BGM 播放器测试](assets/ui/__tests__/bgm-player.test.ts)、[音频设置测试](assets/ui/__tests__/audio-settings.test.ts)、[大厅循环脚本](scripts/hub-loop.mjs) |
| S17 构建、发布 | [ForgeaX 配置](forge.json)、[工程命令](package.json)、[造化初始化](assets/runtime/zaohua-platform-init.js) | [根插件和 UI 导入测试](assets/__tests__/starter.test.ts)、[工程约定](AGENTS.md) |

### 试验场与测试房间速查表

> **定位**：本项目全部可测试场景/房间 URL 的唯一速查入口。开发测试阶段**全部保留**、仅带对应 URL 参数时按需加载，不干扰正式主游戏；最终打包发布（`S17`）时再统一收口主地图出口。

本地构建与预览命令（在 `forgeax-game/` 下执行，预览地址如 `http://localhost:4178`）：

```bash
FORGEAX_EXECUTION_WORKERS='{"engine":false,"render":false}' pnpm exec forgeax project build --json
pnpm exec forgeax project preview --port 4178
```

| 场景 / 测试目标 | URL 参数 | 操作与直达机位（`&station=` / `&room=`） |
|---|---|---|
| **正式下潜（主地图）** | 无参数（主入口） | 五层精雕大货轮按距异步流式加载 + 潜艇出生（`[-21.2, -25.6, -17]`，距 L0 左舷登船门约 `6.6m`）与潜艇舱口按 `F` 撤离 + 六面海域边界屏障；靠近水密门按 `F` 开关（拾取/开箱/撤离优先） |
| **3D 科考母船大厅样板** | `?room-lab=lobby` | 独立调试入口：保留 `1–8` / `PageUp/Down` 调试切位、`&station=<机位名>` 直达、`7→8` 预览复位及演示态联动；正式主游戏已同步接入同款 3D 大厅 |
| **五层整船试验场** | `?room-lab=ship&seed=4&nv=1`（或 `?room-lab&seed=42`） | `0` 全船远景，`2` 主机舱，`F2–F9` 巡检点，`PageUp/Down` 切机位，`F` 开水密门，`N` 夜视仪。支持 `&room=<模块ID>`（如 `RM-M01`）及 `&station=<机位名>`：<br>• **L+2 舰桥**：`l2Bridge` / `l2Radio` / `l2Window` / `l2Stair` / `l2Foredeck` / `l2Overhead`<br>• **L+1 军官**：`l1Briefing` / `l1Stair` / `l1PortExit` / `l1BoatExit` / `l1MedicExit`<br>• **L0 主甲板**：`l0Top` / `l0Bow` / `l0Cargo` / `l0Under` / `l0Exit` / `l0Lounge` / `l0Mess` / `l0Cold` / `l0Kitchen` / `l0Pump` / `l0Stair` / `l0V5` / `l0V6`<br>• **B1 中甲板**：`b1Anchor` / `b1Paint` / `b1Damage` / `b1Tally` / `b1TallyDesk` / `b1WashStalls` / `b1CrewLounge` / `b1EcrConsole` / `b1Dorm` / `b1Hall` / `b1Stair` / `b1Ladder`<br>• **B2 底舱**：`b2Archive`（N1）/ `b2Stores`（N2）/ `b2Wash`（N3）/ `cargo` / `breach` / `workshop` / `battery` / `engine` / `portEngine` / `southTurn` / `northShortcut` / `b2Ladder` |
| **L0 独立甲板资产展台** | `?room-lab=l0&nv=1` | `1–6` 看集装箱/克令吊/货舱盖/绑扎桥/艏楼/破损舱盖；`&station=door\|side\|exit\|winches\|stores` |
| **标准舱分批验收场** | `?room-lab=2.5` ~ `2.5f&seed=4` | `1–6` 切机位、`F` 开关水密门、`N` 去雾校色：<br>• `2.5` 食堂 + 东西走廊 · `2.5b` 货舱 + 主机舱 · `2.5c` 破口货舱 + 折返梯<br>• `2.5d` 冷库 + 工坊 + 船长室 · `2.5e` 医务室 + 电工室 + 私藏密室 · `2.5f` 十字廊 + 直梯井 + 宿舍 + 索具房 |
| **7 档容器展台** | `?room-lab=containers&nv=1` | `1–7` / `PageUp/Down` 查看 0～5b 档容器与身高标尺 |
| **丢弃与开箱验收场** | `?drop-lab` | 平坦甲板直接摆放 0 档小货匣、1 档铁皮储物柜、2 档铜箱与 2 件散件，无限氧气、默认夜视（可加 `&nv=0` 关闭），用于实测开箱/丢弃/捡回 |
| **5 武器/道具木桩靶场** | `?room-lab=combat` | 数字键切武器/道具、左键点按/长按攻击、`E` 冲刺、`R` 换弹、`T` 重置、`H` 模拟受击 |
| **5 种怪物静态展台** | `?room-lab=monsters&nv=1` | `1–5` / `PageUp/Down` 查看溺尸/异化电鳗/深海巨蛛/锈钟寄居蟹/锈铁重装潜航傀与变异雾粒 |
| **5 怪实怪实战场** | `?room-lab=arena` | `F1–F6` 刷怪、`K` 切换主动交战/木桩呆立，同套武器沙盒按键 |
| **旧木船新手实战** | `?tutorial-lab=1` | 从潜艇旁开始，按距离信标前往训练、实战和撤离；可加 `&nv=1` 测试夜视初始开启 |
| **普通与快速开局** | `?mode=normal` / `?mode=fast` | 验证对应开局配置、秘宝首次十连及晋升轨道 |
| **临时满级测试账号** | `?test-account=1` | 保持进入 2D 标题页，内存预置 `¥100,000,000` + `Lv.10` + `SSS` 许可 + 免教学（不读写本地持久化存档、刷新即重置）；点「继续」进满级 3D 大厅，点「新游戏」按标准开局重新开始 |
| **体素材质样张** | `?gallery` | `1` 浅水、`2` 深水、`3` 跳转 room-lab、`N` 夜视仪 |
| **2D UI 组件样板** | `?ui-preview=1` | 可加 `&ui-kit=light` 或 `&ui-kit=dark`；深色样板可试引导框模式与位置 |

木桩和实怪靶场可加 `&hit-details=1` 查看准星下方的打击详情。

简写入口：`?combat-lab`、`?monster-lab`、`?container-lab`、`?render-lab` 分别进入木桩靶场、静态怪物展台、容器展台、体素材质样张。

**网格注册与离线统计**：`src/data/freighter-model.ts`、`src/data/freighter-parts.ts` 与 `assets/rooms-*.pack.ts` / `assets/freighter-{bow,mid,stern,topsides}.pack.ts` 构建整船分片网格；动态/轻量道具网格走三段注册链（`assets/room-lab.pack.ts` 枚举 → 归属分组 Pack 注册 → `assets/freighter-preview.pack.ts` 引用挂载）。常用体检命令：`node --import tsx scripts/scene-stats.ts --room-lab=<模式>` 与 `node --import tsx scripts/room-audit.ts --room-lab=ship --seed=4,7,42`。

### 容易找错的入口

- **主游戏场景**：`forge.json` 的 engine root → `assets/game.pack.ts` → `assets/world/world.pack.ts` / `assets/scene.pack.ts`。**正式下潜已由 `S4-T4-1` 切换为五层大货轮异步流式加载（`src/logic/freighter-layout.ts` + `src/view/freighter-streamer.ts`）与潜艇出生/撤离**，旧木板船与水面小船已从主下潜场景移除；`T4-2` 刷箱/刷怪/撬棍门锁仍按 S4 计划推进。五层小地图和全屏探索地图由 `T4-3 / UI-T11` 接入。
- **房间与战斗试验场**：全部由 `assets/player/player.ts` + `assets/freighter-preview.pack.ts` 路由承载，详见上方[试验场与测试房间速查表](#试验场与测试房间速查表)。`assets/scene.pack.ts` 中仍保留早期五舱样板。
- **UI 设计稿与游戏 UI**：[Pencil 交接](../docs/art/design/pencil/设计交接.md)记录 `UI_design_cover.pen` 全流程 52 画板总览（含开始/大厅/HUD/结算/秘宝/潜能）。游戏内界面由 frontend root `assets/ui/ui.pack.ts` 挂载（UI 专属工作分支在 `.worktrees/ui-s15`，`feat/ui-s15`）。界面意图走 `salvage/ui`，状态走 `salvage/state`。跨层问题从 `player.ts` 的收发和 `src/logic/projection.ts` 查起。

新增、移动或重命名模块，或改变运行、预览入口时，同步更新本页。需要定位未列出的文件时，在 `forgeax-game/` 内用 `rg --files src assets scripts` 或 `rg -n '<符号>' src assets scripts` 缩小范围。

## 一局游戏怎么流转

`session.screen` 依次流转为 `base`（基地）→ `dive`（第一人称潜水）→ `result`（结算）→ `base`。标题页与结算页保持 `sceneMode: 'none'`（纯 2D 零 3D 空转）；进入游戏大厅时切换为轻量 `sceneMode: 'lobby'` 挂载 3D 科考母船大厅。

1. 正式 3D 大厅及 `?room-lab=lobby` 不再开启 Pointer Lock 或步行交互；UI 通过 `salvage/ui` 发送 `start` / `new-game` / `leave-lobby` / `select-offer` / `launch` 与机位切换意图；`?room-lab`（除 `lobby` 外）与 `?gallery` 3D 试验场保留第一人称操控。
2. 潜水局内可通过 ESC 菜单触发 `abort` 意图，在 `session.ts` 中调用 `abortDive` 清空背包并直接按紧急救援进入结算。
3. 引擎侧每 `TUNING.hudInterval` 秒把公开状态发给界面（`salvage/state`），界面把按钮意图发回来（`salvage/ui`）。

界面 → 引擎的意图（`assets/player/player.ts` 的 `receive`）：
`start`、`accept {contract}`、`launch {contract?}`、`abort`、`pause`、`resume`、`panel {panel}`、`upgrade {id}`、`kit`、`close`、`skip`、`base`、`repay {amount}`（旧版遗留）、`drop {index}`、`gallery`、`room-lab {search}`、`load {save}`。

## 数据（`src/data`，不 import 引擎）

| 文件 | 用途 | GDD |
|---|---|---|
| config.ts | 全部规则与调参：`RULES`、`TUNING`、`STAMINA`、`DURABILITY`、`COMBAT`、`HUB`、`ATMOSPHERE`、`DARKNESS`、`HEADLAMP`、`NIGHT_VISION`、`CAMERA_OUTPUT`、`TUTORIAL`、`UPGRADES`、`ECONOMY`、`ITEMS`、`CONTAINERS`、`CONTRACTS`（部分仍为旧版数值，待同步 GDD 11-26~29 定稿） | loot、inventory、oxygen、economy、danger |
| zh.ts | 全部界面文案、`money()`、`short()`、`itemName()`。写法约定见文件头：面板上不堆按键说明 | controls |
| ship.ts | 旧固定沉船规则层数据（`80 × 14 米`，待 S4-T4 下线）：`SHIP` 尺寸、`HATCHES`、`LEVELS`、碰撞盒 `shipSolids()`、杂物 `PROPS`、各档容器位、散件、怪物巢、容器碰撞盒尺寸 `CONTAINER_SIZE`、`OBJECT_TUNING` | map §10.5（归档） |
| room-modules.ts | S4 模块表：16 款房间、门口插座、刷箱与刷怪候补点、固定五层底座、B2 部位和竖井锚点 | map §10.3、S4 §6 |
| room-kit.ts | S4-2.5 舱室公共精工底座：`RoomCarving`（`cbox/rbox/spike/lathe/ring` 均带可选 `solid` 碰撞封装，另含 `carve/relief/barnacles/chip`）、常规层 `precisionWall / precisionCeiling / precisionDeck`、双层大舱 `heavyWall / heavyCeiling / heavyDeck`（顶板四边与侧墙端头退让 `4U` 防 Z-fighting） | art-rules §23、S4 建模指南 §1.2 |
| room-models.ts | S4 16 款舱室与动态道具模型（16/16 已封板）：`RoomParts`（`block/bar/drum` 及 `fallenSheet/kelp` 均支持 `solid` 碰撞）、猫道全局 `0.25m` 网格锁定、`buildRoom` 分片构建；公共道具接口 `buildFreightContainer`、`rollHoldContainers`、`buildCeilingLamp`（含灯架碰撞）；`labReducer` 用于 A/B 口缩径衔接 | S4 建模指南 §1、§3 |
| [seabed-model.ts](src/data/seabed-model.ts) | S4 坐底海床、冲刷沟与近船残骸 | S4 建模指南 §2 |
| freighter-model.ts、freighter-parts.ts | S4 五层船体、上层建筑与潜艇网格构建，以及将拼装器门心/门宽/旋转映射到网格键 | S4 建模指南 §2 |
| ship-model.ts | 旧固定木板沉船画面（待 S4-T4 下线）：`shipModel()`、`SHIP_CHUNKS`（30 块）、`SHIP_DETAIL`、`wreckPackKey` | art §8.2（旧版） |
| hub.ts | 旧 3D 作业平台规则层遗留数据：`HUB_ORIGIN`、`HUB_SPAWN`、`STATIONS`、`hubSolids()`、`HUB_BOAT`、`HUB_LIGHTS` | 已切为 2D 大厅 |
| hub-model.ts | 旧 3D 作业平台画面遗留模型：`hubModel()`、`HUB_CHUNKS`（3 块） | 已切为 2D 大厅 |
| palette.ts | 全部材质的颜色表：`LIT`（受光）、`UNLIT`（自发光）、`WATER`、`MATERIAL_NAMES`；体素模型的表面类别 `VOXEL_SURFACES` 和颜色 `VOXEL_PAINT`、`voxelColor`；点光颜色 `lightColor`。加材质、加颜色先改这里 | art |
| game-models.ts | 游戏里的体素模型：七种容器 `CONTAINER_MODELS`（箱体 + 箱盖或柜门，含铰链和箱缝点光）、鮟鱇 `anglerModel` / `deadAnglerModel`、手 `handModel`、工具 `toolModel`、叉子、旧水面小船占位 `DIVE_BOAT`；网格清单 `GAME_MESHES` 和各种 `*MeshKey` | art、danger §12.4 |
| item-models.ts | 当前 14 种旧打捞物体素模型 `ITEM_MODELS`（1/64 米，待随 `loot.md §6.3` 扩充至 17 种） | loot §6.3、art |
| voxel-samples.ts | 美术定稿的体素样张 `VOXEL_SAMPLES`，只在预览场景里出现；样张函数（`ornateChest`、`carvedChest`、`angler`、`harpoonGun`、`goldBar`、`boat` …）已导出并参数化，游戏模型从它们派生 | art §8.1 |
| voxel-shapes.ts | 体素建模的类型和形状工具：`VoxelModel`（含 `pivot`、`clip`、`lights`）、`Shape`（含一次扫描定色的 `pattern`）、`VOXEL_UNIT`、`box` `cbox` `rbox` `rod` `spike` `torus` `lathe` `relief` 等。做新模型从这里开始 | art §8.2 |
| decals.ts | 像素贴画：`DECALS`（锈迹、藻、舱门号牌、警示牌）、`DECAL_PLACEMENTS`（样张上的）、`WRECK_DECALS`（沉船里的 65 张，`onWall` 按墙面朝向摆）、`decalFaceZ` | art §8.2 |
| gallery.ts | 样张预览场景的位置与摆放参数 `GALLERY`（浅水、深水两份）；`render` 是预览里开的画面效果（只有屏幕空间环境光遮蔽） | art §8.1 |
| sounds.ts | 已接入音效的资源登记与片段时长 | S16 |

## 规则（`src/logic`，纯 TS，不 import 引擎）

| 文件 | 用途 | GDD |
|---|---|---|
| session.ts | 核心循环：`openPanel` / `closePanel` / `acceptContract` / `launch` / `startDive` / `finishDive` / `returnToBase` / `repayLoan`（旧版遗留）/ `purchaseUpgrade` / `purchaseKit` | §三 |
| dive.ts | 一局潜水：按合同刷容器、开箱落地、F 单拿 / G 全拿与替换、丢弃、氧气、体力、耐久、撤离 / 救援；每步推进战斗 | loot、oxygen、inventory、danger §12.3 |
| combat.ts | 鮟鱇 AI、撬棍、鱼叉枪（叉子可捡回）、便携修复器 | danger |
| economy.ts | 公司账本：入场费、解锁、出售、旧版维护账单/还款（待按 `economy.md` §4.9–4.12 同步重构）、升级、修复器库存 | economy |
| hub.ts | 旧 3D 大厅步行遗留规则（`walkDelta`、`stationAt`） | 已切为 2D 大厅 |
| atmosphere.ts | 黑暗与头灯：`darkness(y)`、`airAt(screen, y)`（雾、主光、天空光、背景色、头灯强度、相机远裁剪面 `far`）；`facingQuat`、`forwardOf` 是相机和模型共用的朝向约定 | danger §12.1、performance |
| minimap.ts | 五层空间判定、逐局揭雾、同层怪物感知与地图状态投影 | [地图与关卡](../docs/gdd/map.md#103-导航与-2d-分层探索地图) |
| voxel-mesh.ts | 体素网格生成：`meshVoxels`（三维数组进，贪心共面合并后的网格出，每面纯色顶点色，四类表面各一组；`grid.pad` 为分块时多算的一圈，不出面） | art §8.2 |
| voxelize.ts | `voxelize(model, unit, range?)`：把用米描述的几何体栅格化成 `VoxelGrid`；给了 `range` 就只生成这一块（分块生成）；`modelBounds`、`modelCells` | art §8.2 |
| placement.ts | 容器和散落物品的摆放：`containerFacing`（正面朝走廊）、`containerPose`（箱盖 / 柜门绕铰链转）、`containerPoint`、`itemLift`、`ITEM_SPIN`、`ITEM_AURA`（紫 / 金 / 红物品的品质色点光） | loot、art |
| gallery.ts | 样张预览场景摆放 `galleryLayout`（小件前排台子上、大件后排） | art §8.1 |
| tutorial-scene.ts、game-mode.ts | 旧木船的信标、空气墙和实战波次；普通与快速开局配置 | S15 |
| save.ts | `toSave`、`parseSave`、`applySave`：公司、装备、成长状态与引导完成标记的存读及旧档兼容 | S15 |
| sound-cues.ts | 电鳗日常、追击与受击声音的触发、计时及空间可听条件 | S16 |
| projection.ts | 发给界面的唯一状态出口；不含未开容器内容、隐藏鉴定倍率、怪物位置 | loot §6.2 |
| loot.ts、inventory.ts、opening.ts | 品质 / 物品 / 古董抽取与鉴定、背包与替换、开箱曲线 | loot §6.2–6.5、inventory §7.1–7.2 |
| movement.ts、navigation.ts | 游泳向量与负重减速；返航折线与净空检查 | map §10.5–10.6、inventory §7.1 |
| ship-assembler.ts | `assembleShip(seed, contractRank)`：固定舱位与门口对接、按种子抽取箱位与波次、到潜艇的返航路径 | map §10.3、S4 §6 |
| freighter-layout.ts | 五层大货轮件清单组装（船壳、甲板、77 舱、门框/摆门参数、潜艇与观测机位），供正式下潜与 `?room-lab=ship` 共用 | S4 §1、§7 |
| look.ts、input-latch.ts | 鼠标位移积分与俯仰限制；渲染帧按键边沿锁存、固定步消费一次 | controls |
| `__tests__/` | 规则回归：rules、dive、economy、combat、monster-arena、hub、tutorial（含存档）、atmosphere、models、voxel、sounds、dive-audio、combat-audio、minimap、ship、movement、look、input-latch、ceiling-services、mess-layout、room-wear、ship-assembler、freighter-stream | architecture |

## 引擎适配（`assets/`、`src/view`）

| 文件 | 用途 |
|---|---|
| assets/game.pack.ts | 插件根与依赖装配 |
| assets/world/world.pack.ts | 场景生命周期，串行按需加卸载 `'dive'` / `'lobby'` / `'gallery'` / `'room-lab'` 并挂载对应子插件；其中 `'lobby'` 仅挂大厅预览（不挂水下 VFX/焦散） |
| assets/scene.pack.ts | 场景 Pack：太阳、天空光、雾、头灯、相机、player，以及 `'scene/lobby'` / `'scene/dive'` / `'scene/gallery'` / `'scene/room-lab'` 装配；**主下潜已移除旧木板船与水面小船**，由 `freighter-streamer.ts` 按距异步流式挂载五层大货轮 |
| src/view/freighter-streamer.ts | 五层大货轮异步流式挂载器：优先批（潜艇+入口船壳/海床/近舱）就绪即开玩、后台按距渐进 `assets.load`/`release`（5m 滞回）、近距碰撞体、六面海域屏障、摆门动画与退出全释放 |
| assets/materials.pack.ts | 把 `src/data/palette.ts` 的颜色表生成材质资产 |
| assets/environment.pack.ts | 程序化日光环境资产 `environment/daylight` |
| assets/geometry.pack.ts | 方盒几何 |
| assets/decals.pack.ts | 贴画资产：每张贴画一张 rgba8 sRGB 贴图（不生成 mip）、一张朝 -Z 的片、一个透明裁切材质；共用最近邻采样器 `sampler/pixel` |
| assets/voxels.pack.ts | 体素样张网格 `mesh/sample/<模型>`；`voxelMeshAsset` 把 `VoxelMesh` 交给 `createMeshBuilder`（顶点色；四类表面各一个子网格，配 `material/voxel-*`）、`VOXEL_MATERIALS`、`SEAM_OVERLAP`，其余体素 Pack 都用它们 |
| assets/wreck-(low / mid / top)-(bow / stern).pack.ts、assets/shared/wreck-build.ts | 沉船画面网格 `mesh/chunk/<块名>`。引擎给一个 Pack 的构建时间上限是 15 秒，整船要 7–21 秒，所以按三层 × 船头船尾拆成 6 个 Pack |
| assets/hub.pack.ts | 作业平台画面网格 `mesh/chunk/hub-<n>` |
| assets/room-lab.pack.ts | 五舱试验场网格与 A/B 变径封板；另枚举 S4 动态道具键。单独试玩可用 `FORGEAX_EXECUTION_WORKERS='{"engine":false,"render":false}' pnpm exec forgeax project build --json` 后 `pnpm exec forgeax project preview --port 4178` |
| assets/rooms-(small / medium / freight / engine / breach / junctions).pack.ts | S4 16 款标准高精舱室与动态道具分组 Pack |
| assets/freighter-(bow / mid / stern / topsides / preview).pack.ts | S4 五层海事钢货轮壳体与整船预览组装 Pack |
| assets/models.pack.ts | 游戏里全部小模型的网格（`GAME_MESHES`，39 个） |
| assets/physics.pack.json | Rapier 3D 物理插件 |
| assets/player/player.ts | 玩家插件：持有 `Session` 与引导；旧 3D 大厅步行遗留、潜水移动与输入、`N` 切换夜视仪、Pointer Lock 门、状态收发、存档套用 |
| assets/player/player.pack.ts | 注册玩家插件资产与组件 |
| assets/player/player-input.ts | 从 `InputSnapshot` 取键鼠：WASD、Space / C、Shift、F、G、左键、R、1–3、Tab（`UI-T9` 接入后迁至 `I/M/E/1–4`） |
| assets/camera/camera.pack.ts | 相机跟随；每帧按 `airAt` 写雾、主光、天空光、背景色、**远裁剪面**；头灯跟随视线；SSAO 开关（`config.ts` 的 `RENDER`） |
| src/view/objects.ts | 容器（箱体 + 箱盖 / 柜门两个体素网格、一个碰撞盒、箱缝点光）和散落物品（体素网格，慢转微浮，紫及以上带品质色点光）的 ECS 实体；摆放由 `placement.ts` 算 |
| src/view/combat-view.ts | 战斗显示层：鮟鱇（体素网格 + 诱饵灯点光，死后换成不发光的网格）、射出去的叉子、第一人称的手和工具（挥击 / 后坐 / 换弹动作）。只读 `combat.ts` 的状态，只在潜水画面存在 |
| src/view/sound-view.ts | 常驻音频播放与音量控制：UI 2D 非定位音、空间/循环声源、电鳗三维声源，并每帧驱动 [dive-audio.ts](src/view/dive-audio.ts) 与 [combat-audio.ts](src/view/combat-audio.ts) |
| src/view/dive-audio.ts、src/view/combat-audio.ts | 纯状态差分追踪器：拾取/丢弃/开箱/受伤、五把武器、道具、材质命中与五怪三维攻击音效命令生成 |
| assets/audio/*.wav、*.ogg、*.meta.json | 已导入的 69 个单声道 PCM16 WAV（`sfx`）与 5 轨立体声 Vorbis OGG BGM（由 `ui.pack.ts` 预拉、`bgm-player.ts` 播放）。全部在 `src/data/sounds.ts` 登记 |
| src/view/types.ts | `SalvagePlayer` 服务类型（含 `alert`、`sound`） |
| assets/shared/asset-refs.ts、scene-refs.ts | GUID；`resolveGameEntity`（必有）与 `findGameEntity`（可选）按键取场景实体 |

## 界面（frontend 根）

`UI-T2` 静态版已在主干实现开始页、三个弹窗、四色加载过渡、打捞大厅和侧边菜单（`0303536`、`e1765ae`）；UI 线活跃开发分支在 **`.worktrees/ui-s15`（`feat/ui-s15`，端口 `4179`）**，已推进至 `UI-T2-A1b`。当前只做固定 `16:9`（未来再兼容 `16:10`），窗口剩余空间留黑。弹窗保留压暗的底层界面并暂停底层控件的交互。[系统清单](../docs/systems.md#3-系统清单) · [页面规范](../docs/art/design/rules-screens.md)

在本地网页地址加 `?ui-preview=1` 打开双端组件样板，再加 `&ui-kit=light` 或 `&ui-kit=dark` 可单独查看一套。弹窗与样板台只有签名变化时才重建。

| 文件 | 用途 |
|---|---|
| assets/salvage.ui.html、.meta.json | 2D 波普工业风界面源资产与伴随资源清单（`importSettings.resources` 声明 63 枚 SVG + 8 张底图）。受引擎 UI 配置约束：无内联 `<svg>` / `style=` / `on*`，CSS 属性遵循 `UI_AUTHORING_PROFILE` |
| [assets/ui/styles/](assets/ui/styles/) | CSS 源码分片按文件名字典序组装，减少动效的规则排在最后。**assets/salvage.ui.css 是引擎的自动生成入口，禁止手改或整文件读取。** |
| [tokens.ts](assets/ui/tokens.ts)、[tokens/](assets/ui/tokens/) | 稳定导出入口。基础、大厅、合同、装备、档案分别维护常量与 CSS 变量分片，汇总时检查重名。 |
| assets/ui/registry.ts | UI 资源注册表：`BG_PLATES`、`ITEM_ICONS`、`ANTIQUE_ICONS`、`PRODUCT_PHOTOS`、通用图标与占位数据；`lootIcon` 和 `toolIcon` 选择物品图标 |
| [components.ts](assets/ui/components.ts)、[pop-plate.ts](assets/ui/pop-plate.ts) | 对应 Pencil `pZJ7i` / `e9Ow3` 的公共组件工厂，以及切角轮廓、错位阴影和弹窗顶栏的 SVG 绘制底层。 |
| [profile-pages.ts](assets/ui/profile-pages.ts)、[profile-rewards-page.ts](assets/ui/profile-rewards-page.ts) | 档案主窗、工牌菜单与编辑器，以及等级奖励、轨道翻页与领奖交互。 |
| [profile-details-page.ts](assets/ui/profile-details-page.ts)、[tokens/profile-details.ts](assets/ui/tokens/profile-details.ts)、[styles/07-profile.details.css](assets/ui/styles/07-profile.details.css) | 档案的详细数据、历史战绩与展开交互，以及对应的独立 Token 和样式。 |
| assets/ui/slots.ts | HTML 里全部 `data-slot` 的名字；控制器只能按这里的名字取节点，`ui.test.ts` 核对它与 HTML 一致 |
| [guide-controller.ts](assets/ui/guide-controller.ts)、[guide-view.ts](assets/ui/guide-view.ts) | `createGuideUi` 组装各控制器，分发状态与顶层动作，处理快捷键和存档。视图提供舞台缩放、槽位与组件上下文。 |
| [showcase.ts](assets/ui/showcase.ts)、[loading-flow.ts](assets/ui/loading-flow.ts) | 组件样板的绘制与交互；四色加载过渡、真实进度、最短展示时长与 GPU 帧回执。 |
| [modal-stack.ts](assets/ui/modal-stack.ts)、[modal-content.ts](assets/ui/modal-content.ts) | 弹窗栈负责分层暗幕、进退场、Esc 与档案切换；内容模块管理面板与局部动效。 |
| [panel-motion.ts](assets/ui/panel-motion.ts) | 可复用的三拍入场与图钉退场；弹窗栈与水下背包共用。 |
| [spatial-router.ts](assets/ui/spatial-router.ts)、[spatial-motion.ts](assets/ui/spatial-motion.ts)、[equipment-view.ts](assets/ui/equipment-view.ts) | 大厅、公告板、整备台与装备页切换和返回；合同轨道共享滚动与中断；装备视图负责三页签投影与动效。 |
| [dive-hud.ts](assets/ui/dive-hud.ts)、[dive-minimap.ts](assets/ui/dive-minimap.ts) | 水下 HUD 状态与交互提示、探索小地图及潜艇边缘指引。既有背包、引导、结算由 HUD 控制器挂载。 |
| [dive-explore-map.ts](assets/ui/dive-explore-map.ts)、[dive-map-fog.ts](assets/ui/dive-map-fog.ts) | 全屏地图、楼层和视口操作，以及小地图与全屏地图共享的 Canvas 迷雾缓存。 |
| [tokens/dive-hud.ts](assets/ui/tokens/dive-hud.ts)、[styles/08-dive.hud.css](assets/ui/styles/08-dive.hud.css) | Pencil 水下 HUD 共用组件、三态布局的 Token 与样式。 |
| [start-pages.ts](assets/ui/start-pages.ts)、[loading-page.ts](assets/ui/loading-page.ts)、[hub-pages.ts](assets/ui/hub-pages.ts) | 分别渲染开始页与三个弹窗、四色通用加载页、打捞大厅与侧边菜单。 |
| assets/ui/save-store.ts | 存档读写口，走造化 SDK `storage`（本地开发落到 localStorage） |
| assets/ui/raw-mouse-lock.ts | Pointer Lock 请求改用原始鼠标输入，不支持时回退；实体鼠标视角突跳的绕行 |
| [ui.pack.ts](assets/ui/ui.pack.ts)、assets/ui/fonts/ | frontend 根与界面挂载入口。`fitGameViewport` 为浏览器宿主中共用的 3D 画布与 UI 设置 16:9 区域。`hydrateSvgResources` 使浏览器能解码流式 SVG 资源。`loadBarlowCondensed` 注册随包分发的 WOFF2。 |
| assets/runtime/、vendor/ | 造化平台初始化与 SDK |

构建已随包发布 Barlow Condensed 800／900，许可文本嵌入字体文件。Noto Sans SC 目前由系统提供。[字体打包规范](../docs/art/design/design.md#3-字体层级与打包规范)

## 适配层测试

| 文件 | 守的是什么 |
|---|---|
| assets/__tests__/starter.test.ts | 根 GUID、player 组件、**界面源文件与全部 71 份 SVG/PNG 伴随文件通过引擎 `createUiImporter()` 导入校验** |
| assets/__tests__/plugin-cleanup.test.ts | 只读投影与 Pointer Lock 门随插件释放；**2D 大厅不锁鼠（`gate === false`）、潜水锁鼠、结算关门** |
| assets/__tests__/plugin-dependencies.test.ts | 各插件缺依赖时挂起 |
| assets/shared/__tests__/plugin-fixture.ts | 适配层插件测试公共夹具 |
| assets/player/__tests__/look-input.test.ts | 视角积分只消费一次；**2D 大厅不转视角、潜水转视角、背包/未锁定时不转** |
| assets/player/__tests__/player.test.ts | 输入映射 |
| assets/player/__tests__/temporal-alignment.test.ts | 输入、固定步移动和物理读写的时序 |
| assets/ui/__tests__/ui.test.ts | 文案键齐全、槽位表与 HTML 一致、SVG 和 PNG 资源与注册表及 `meta.json` 同步、Token 与 CSS 变量同步、单 CSS 入口与组装结果逐字节一致、`abortDive` 与无步行引导流转 |
| [loading-flow.test.ts](assets/ui/__tests__/loading-flow.test.ts)、[modal-stack.test.ts](assets/ui/__tests__/modal-stack.test.ts)、[pop-motion.test.ts](assets/ui/__tests__/pop-motion.test.ts)、[contract-flow.test.ts](assets/ui/__tests__/contract-flow.test.ts)、[contract-info.test.ts](assets/ui/__tests__/contract-info.test.ts) | 加载门控、弹窗栈、公共动效、切页反向中断、合同刷新滚动与合同说明弹窗。 |
| [dive-hud.test.ts](assets/ui/__tests__/dive-hud.test.ts) | 水下 HUD 三态、状态阈值、小地图与边缘指引、开箱及拾取提示。 |
| assets/ui/__tests__/raw-mouse-lock.test.ts | 原始输入锁定与回退 |

## 脚本与文档

| 文件 | 用途 |
|---|---|
| scripts/room-audit.ts | S4 离线穿模审计器：逐簇比对体素与碰撞盒、生成 CAD 式正交 CT 切片至外层 `artifacts/` |
| scripts/freighter-inspection.mjs | 整船自动巡检与视角截图脚本 |
| scripts/hub-loop.mjs | 旧 3D 大厅循环自动化脚本（已过时，仅保留参考） |
| [scripts/build-ui-css.mjs](scripts/build-ui-css.mjs) | `pnpm run ui:css` 从 [Token](assets/ui/tokens/) 与 [样式分片](assets/ui/styles/) 生成引擎单 CSS 入口；`pnpm run ui:css:check` 只读校验。 |
| [scripts/normalize-sfx.mjs](scripts/normalize-sfx.mjs) | `pnpm run audio:normalize` 用本机 FFmpeg 将 `.assetlib` 原始 `.ogg` 按档位离线统一响度与 `-1.0 dBTP` 限峰，输出单声道 PCM16 WAV 至 `assets/audio/`。 |
| `scripts/synth-modal-pin.mjs`、`scripts/synth-g{1,2,3a,3b,4,5}.mjs` | 离线 DSP 合成与 FFmpeg 规范化脚本，确定性生成全套 61 个新单声道 PCM16 WAV 音效。 |
| scripts/gallery.mjs | 样张预览场景：带 `?gallery` 重载后进深水那份，按 1 到浅水那份，各截一张图。**不占鼠标，可无头跑**（`--headless true`，约 1 分钟） |
| scripts/icon-studio.mjs | 离线生成物品图标：Node 24+，运行 `node scripts/icon-studio.mjs <输出目录> <物品 ID> ...`；古董版 ID 加 `-antique`。脚本不进入游戏包。 |
| scripts/voxel-stats.ts | `node scripts/voxel-stats.ts`：样张每档的格子数、三角数、draw call，不开浏览器 |
| scripts/ship-stats.ts | `node scripts/ship-stats.ts [--flat]`：沉船分块生成的实测（每块格子数、三角数、时间，整船合计与内存峰值） |
| scripts/scene-stats.ts | `node scripts/scene-stats.ts`：全场景对照三角数、draw call、点光数与退化碰撞盒检查。**每加一批 3D 内容跑一次** |
| scripts/combat.mjs | 旧大厅版本战斗自动脚本（已过时，见 work-log「第 1 步」） |
| scripts/lib/helpers.mjs | 试玩脚本共用操作：`lock`、`aim`、`lookAt`、`walk`、`swim`、`use`、`button` |
| scripts/playthrough.mjs、rehearsal.mjs、look-check.mjs、smoke-browser.mjs、smoke-dawn.mjs、smoke-falsify.mjs | 第 1 阶段与冒烟验证脚本（部分随早期流程编写，已过时） |
| docs/work-log.md | 第 2 阶段到 11-11 的实施记录、自行补全的【待定】项、未验证清单；文末是 11-11 晚的试玩反馈与方向调整。进度表和接手说明已停用，改看上一级目录的 `docs/systems.md` |
| docs/stage1-work.md | 第 1 阶段执行进度与验收证据 |
| docs/feedback.md | 已确认的引擎 / SDK 问题 |
| docs/template-disposition.md | 模板保留、改写、删除记录 |
| skills/ | 随本工程版本提供的引擎合同 |

`node --import tsx scripts/room-audit.ts --room-lab=2.5f` 离线审计种子 4 四舱，逐簇比较体素和碰撞盒，检查门扇、槽位和双层竖井。诊断 JSON 与六像素每格的正交 CT 输出至工程外层的 `artifacts/room-audit-2.5f/`。追加 `--before` 可以原地回放 `20fa1db` 的模型和装配，不切换工作区。报告有硬冲突时退出码为 1，清零时为 0。

整船 `?room-lab&seed=42` 的 F2–F4 分别定位 V4 的顶层、中层与底层，F5 定位 V6 底舱东口，F6 定位二层猫道踏步，F7 定位机舱观察窗，F8 定位南线转向区，F9 定位左舷破口。食堂可用 `&room=RM-M01` 定位。

运行 `node --import tsx scripts/room-audit.ts --room-lab=ship --seed=4,7,42` 检查整船并生成分层 CT。
