# 工程索引

本页路径相对于 `forgeax-game/`。按任务找入口和测试，具体模块见下方分层目录。设计资料查 [项目索引](../INDEX.md)，进度与任务单查 [系统清单](../docs/systems.md)。

## 按任务找文件

| 系统 / 关键词 | 源码入口 | 验证入口 |
|---|---|---|
| S1 性能、可见距离、分块 | [场景装配](assets/scene.pack.ts)、[相机与雾](assets/camera/camera.pack.ts)、[沉船分块构建](assets/shared/wreck-build.ts) | [场景统计](scripts/scene-stats.ts)、[分块统计](scripts/ship-stats.ts)；流畅度由负责人本机试玩验收 |
| S2 / S14 体素、材质、光照、海底氛围 | [颜色表](src/data/palette.ts)、[体素样张](src/data/voxel-samples.ts)、[环境材质](assets/environment.pack.ts)、[水深参数](src/logic/atmosphere.ts) | [样张脚本](scripts/gallery.mjs)、[体素测试](src/logic/__tests__/voxel.test.ts)、[氛围测试](src/logic/__tests__/atmosphere.test.ts) |
| S3 游泳、转视角、键位、Pointer Lock | [输入映射](assets/player/player-input.ts)、[玩家插件](assets/player/player.ts)、[移动规则](src/logic/movement.ts)、[原始鼠标锁定](assets/ui/raw-mouse-lock.ts) | [移动测试](src/logic/__tests__/movement.test.ts)、[视角输入测试](assets/player/__tests__/look-input.test.ts)、[时序测试](assets/player/__tests__/temporal-alignment.test.ts) |
| S4 固定主沉船、碰撞、探索地图 | [船体碰撞](src/data/ship.ts)、[船体模型](src/data/ship-model.ts)、[探索地图](src/logic/minimap.ts) | [沉船测试](src/logic/__tests__/ship.test.ts)、[地图测试](src/logic/__tests__/minimap.test.ts) |
| S4 随机拼船、五舱样板 | [模块数据](src/data/room-modules.ts) → [拼装算法](src/logic/ship-assembler.ts)；[舱室模型](src/data/room-models.ts) → [试验场 Pack](assets/room-lab.pack.ts) | [拼装测试](src/logic/__tests__/ship-assembler.test.ts)、`?room-lab`（启动方式见引擎适配） |
| S5 / S8 下潜、撤离、背包、氧气 | [局内规则](src/logic/dive.ts)、[背包规则](src/logic/inventory.ts)、[返航检查](src/logic/navigation.ts)、[调参](src/data/config.ts) | [潜水测试](src/logic/__tests__/dive.test.ts)、[基础规则测试](src/logic/__tests__/rules.test.ts) |
| S6 / S9 开箱、掉落、鉴定、物品 | [物品和容器表](src/data/config.ts)、[掉落](src/logic/loot.ts)、[开箱](src/logic/opening.ts)、[物品模型](src/data/item-models.ts)、[物品显示](src/view/objects.ts) | [基础规则测试](src/logic/__tests__/rules.test.ts)、[模型测试](src/logic/__tests__/models.test.ts) |
| S7 战斗、怪物、武器、耐久 | [战斗规则](src/logic/combat.ts)、[战斗显示](src/view/combat-view.ts) | [战斗测试](src/logic/__tests__/combat.test.ts)、[战斗试玩脚本](scripts/combat.mjs)（历史验证状态见脚本表） |
| S10 / S11 合同、结算、船贷、升级 | [流程](src/logic/session.ts)、[账本](src/logic/economy.ts)、[合同表](src/data/config.ts) | [经济测试](src/logic/__tests__/economy.test.ts)、[大厅循环脚本](scripts/hub-loop.mjs) |
| S12 肉鸽 | 设计阶段 | 见系统清单 |
| S13 大厅、设施与月池 | [2D 大厅与预览](#界面frontend-根)、[玩家插件](assets/player/player.ts)、旧 3D 大厅的[设施数据](src/data/hub.ts)、[交互规则](src/logic/hub.ts)与[模型](src/data/hub-model.ts) | [UI 测试](assets/ui/__tests__/ui.test.ts)、[大厅规则测试](src/logic/__tests__/hub.test.ts) |
| S15 HUD、菜单、文案、引导、存档 | [前端源码与预览](#界面frontend-根)、[HTML](assets/salvage.ui.html)、[样式分片](assets/ui/styles/)、[Token 分域](assets/ui/tokens/)、[控制器](assets/ui/guide-controller.ts)、[文案](src/data/zh.ts)、[引导](src/logic/tutorial.ts)、[存档](src/logic/save.ts) | [UI 测试](assets/ui/__tests__/ui.test.ts)、[引导和存档测试](src/logic/__tests__/tutorial.test.ts) |
| UI-T7 深海秘宝 | [抽奖与保底](src/logic/treasure-gacha.ts)、[抽奖机](assets/ui/treasure-page.ts)、[Token](assets/ui/tokens/treasure.ts)、[样式](assets/ui/styles/08-treasure.css) | [抽奖与存档测试](src/logic/__tests__/treasure-gacha.test.ts)、[界面流程测试](assets/ui/__tests__/treasure-flow.test.ts) |
| UI-T8 核心潜能 | [成长与携带](src/logic/core-potential.ts)、[潜能页](assets/ui/potential-page.ts)、[说明与详细弹窗](assets/ui/potential-modals.ts)、[页面交互](assets/ui/potential-flow.ts)、[Token](assets/ui/tokens/potential.ts)、[页面样式](assets/ui/styles/08-potential.css)、[弹窗样式](assets/ui/styles/08-potential.modals.css) | [成长与存档测试](src/logic/__tests__/core-potential.test.ts)、[潜能流程测试](assets/ui/__tests__/potential-flow.test.ts)、[整备台流程测试](assets/ui/__tests__/contract-flow.test.ts) |
| S16 音效 | [音效表](src/data/sounds.ts)、[触发规则](src/logic/sound-cues.ts)、[播放](src/view/sound-view.ts) | [音效测试](src/logic/__tests__/sounds.test.ts)、[大厅循环脚本](scripts/hub-loop.mjs) |
| S17 构建、发布 | [ForgeaX 配置](forge.json)、[工程命令](package.json)、[造化初始化](assets/runtime/zaohua-platform-init.js) | [根插件和 UI 导入测试](assets/__tests__/starter.test.ts)、[工程约定](AGENTS.md) |

### S4-T3 整船试验场

`?room-lab=2.5` 进入独立的西走廊、食堂、东走廊。靠近两端水密门按 `F` 开关，按 `1` 至 `6` 分别查看走廊顶梁与消防柜、食堂全景、餐桌圆凳、售货机、打菜窗口与南壁、塌陷甲板与藤壶。舱室沿用第一人称游泳与下倾头灯。

`?room-lab=2.5b` 进入双层大舱验收场。西侧货舱与东侧机舱通过两扇 `F` 键水密门相连。`1` 至 `6` 依次定位十字战壕、可游入货箱、货舱重梁与甲板、八缸主机、曲轴箱检修口、轮机控制台。`node --import tsx scripts/scene-stats.ts --room-lab=2.5b` 实测两舱挂载的分片三角数、静态灯光、底层通行净宽与 Pack 耗时。

`?room-lab=2.5c` 进入外海破洞货舱（`RM-L02`）与双跑折返斜梯安全厅（`CON-03`）验收场。两舱门对门衔接，接缝处挂载缩口框与 `F` 键水密门，并按种子挂载断电顶灯与门框变体。`1` 至 `6` 依次定位左舷 8 m 椭圆破口与甲板撕裂、五层侧翻叉车与 `CARGO_CASE` 货箱、东侧坍塌猫道/贴墙直梯与重梁吊顶、双跑折返斜梯与北壁舱号门厅、扶手断口与梯底应急凹龛、两舱接缝门框与墙裂断肋。`node --import tsx scripts/scene-stats.ts --room-lab=2.5c` 实测两舱三角数、零自发光、通道净宽与相关 Pack 耗时。

`?room-lab=2.5d` 进入三舱验收场。工坊居中，西门接冷库，北门接海图室。两道水密门按 `F` 开关，每舱有两盏断电顶灯，海图室放置一只金宝箱供对照。`1 / 2` 看卧式冰柜和三排吊轨冻货，`3 / 4` 看南墙三张加长工位、对面备件台和西北气瓶架，`5 / 6` 看船长桌全景和沙发阅读角。`node --import tsx scripts/scene-stats.ts --room-lab=2.5d` 统计各舱模型和顶灯的三角数、发光面、点光以及选定主通道的碰撞净宽，并计时构建 `rooms-medium` 和 `freighter-preview`。

`?room-lab=2.5e&seed=4` 进入医务室、电工室、私藏密室。`1 / 2` 查看三床留观区和独立急诊隔间、医患对坐问诊台和备药区，`3 / 4` 查看配电柜和蓄电池架，`5 / 6` 查看暗龛金箱和酒架私藏。标准水密门板按种子从七种模板抽取，包含完好及一至三处损伤。`F` 开关水密门，`N` 去雾校色。三舱分别使用薄荷青与医疗白、机电青绿与钴蓝、红棕柚木与祖母绿。`node --import tsx scripts/scene-stats.ts --room-lab=2.5e` 检查主通道、断电网格与机位并计时构建。

`?room-lab=2.5f&seed=4` 进入四舱贯通场。按 `1` 看十字枢纽的消防盲壁，`2` 看双层无护笼梯井，`3 / 4` 看宿舍玄关与卧铺书桌，`5 / 6` 看索具滚筒、网间和船具工台。按 `F` 操作近处的水密门，按 `N` 切换水雾。八款门框和七款门板分别选取，金箱位于索具房。运行 `node --import tsx scripts/scene-stats.ts --room-lab=2.5f` 检查静态网格、槽位、机位、通道、井口和三个 Pack 的构建耗时。

在工程目录用 Git Bash 执行以下命令，打开 `http://localhost:4178/?room-lab=2.5`。若预览已在此端口运行，构建后刷新即可。

```bash
FORGEAX_EXECUTION_WORKERS='{"engine":false,"render":false}' pnpm exec forgeax project build --json
pnpm exec forgeax project preview --port 4178
```

双舱预览可用 `?room-lab=2.5b&seed=4` 查看四箱两开两闭，`seed=7` 查看空舱。两舱各有四盏断电灯，同一种子固定箱位、箱门和灯具状态。2.5b 统计使用满载种子 4，计入道具网格与旋转后的碰撞盒。

验收食堂为 9 × 7.25 米，东西走廊各长 8 米。顶角管线通过同高的舱壁接头衔接，食堂设两个风口，每段走廊一个。`node --import tsx scripts/scene-stats.ts --room-lab=2.5` 统计实际挂载的三间网格、食堂双桌两侧碰撞净宽及相关 Pack 构建耗时。

`?room-lab&seed=42` 从 B2 左舷破口外进入固定货轮。按 `0` 看远景，`2` 定位主机舱，`PageDown / PageUp` 切换船内机位，靠近水密门按 `F` 开关。船头私藏室、索具室经 V6 接入两座双门货舱。破口舱以东分为北侧连续消防走廊与南侧维修工坊、电工室和 V3 直梯，两路分别接入主机舱；V4 在北门与西门接入回环。可追加 `&station=corridor|secret|cargo|breach|workshop|battery|engine|portEngine` 中的一个机位名。种子改变宝箱、波次、门灯外观与舱内货箱开闭。

`src/data/freighter-model.ts` 负责三层船壳、上层建筑与潜艇，`src/data/freighter-parts.ts` 将拼装器的门心、门宽与旋转映射到网格键。`assets/rooms-*.pack.ts` 和 `assets/freighter-{bow,mid,stern,topsides}.pack.ts` 构建网格。动态/轻量道具网格（如 8 个货箱 + 2 个断电顶灯）走三段注册链：`assets/room-lab.pack.ts` 枚举 → 归属分组 Pack（如 `assets/rooms-freight.pack.ts`）实际注册 → `assets/freighter-preview.pack.ts` 引用并按观察位置/种子挂载卸载。`node --import tsx scripts/scene-stats.ts --room-lab` 实测各组 Pack 的 `build()`，列出全部门态变体的三角数与点光数。正式合同关卡继续使用固定沉船。

### 容易找错的入口

- **主游戏场景**：`forge.json` 的 engine root → `assets/game.pack.ts` → `assets/world/world.pack.ts` / `assets/scene.pack.ts`。主循环使用固定沉船与水面小船。`assembleShip()` 当前由独立测试覆盖，整船接入见 S4-T4。
- **房间试验场**：`assets/player/player.ts` 进入试验场，整船观察点与挂载见上方 S4-T3 条目。`assets/scene.pack.ts` 中仍保留早期五舱样板。
- **UI 设计稿与游戏 UI**：[Pencil 交接](../docs/art/design/pencil/设计交接.md)记录静态开始界面和大厅稿。游戏内界面由 frontend root `assets/ui/ui.pack.ts` 挂载。界面意图走 `salvage/ui`，状态走 `salvage/state`。跨层问题从 `player.ts` 的收发和 `src/logic/projection.ts` 查起。

新增、移动或重命名模块，或改变运行、预览入口时，同步更新本页。需要定位未列出的文件时，在 `forgeax-game/` 内用 `rg --files src assets scripts` 或 `rg -n '<符号>' src assets scripts` 缩小范围。

## 一局游戏怎么流转

`session.screen` 依次流转为 `base`（基地）→ `dive`（第一人称潜水）→ `result`（结算）→ `base`。前端在基地状态下管理开始页、加载过渡和 2D 大厅。

1. 大厅不再开启 Pointer Lock 或步行交互；UI 直接通过 `salvage/ui` 发送合同选择、`start`（开始工作）、`launch`（直接下潜）与未完成模块提示等意图；`?room-lab`（含全部参数）与 `?gallery` 3D 试验场保留第一人称操控。
2. 潜水局内可通过 ESC 菜单触发 `abort` 意图，在 `session.ts` 中调用 `abortDive` 清空背包并直接按紧急救援进入结算。
3. 引擎侧每 `TUNING.hudInterval` 秒把公开状态发给界面（`salvage/state`），界面把按钮意图发回来（`salvage/ui`）。

界面 → 引擎的意图（`assets/player/player.ts` 的 `receive`）：
`start`、`accept {contract}`、`launch {contract?}`、`abort`、`pause`、`resume`、`panel {panel}`、`upgrade {id}`、`kit`、`close`、`skip`、`base`、`repay {amount}`、`drop {index}`、`gallery`、`room-lab {search}`、`load {save}`。

## 数据（`src/data`，不 import 引擎）

| 文件 | 用途 | GDD |
|---|---|---|
| config.ts | 全部规则与调参：`RULES`、`TUNING`、`STAMINA`、`DURABILITY`、`COMBAT`、`HUB`、`ATMOSPHERE`、`DARKNESS`、`HEADLAMP`、`CAMERA_OUTPUT`、`TUTORIAL`、`UPGRADES`、`ECONOMY`、`ITEMS`、`CONTAINERS`、`CONTRACTS`。每组注明是已确认还是实现暂定 | loot、inventory、oxygen、economy、danger |
| zh.ts | 全部界面文案、`money()`、`short()`、`itemName()`。写法约定见文件头：面板上不堆按键说明 | controls |
| ship.ts | 沉船的规则层数据（80 × 14 米，三层，11-11 缩船）：`SHIP` 尺寸、`HATCHES`、`LEVELS`、碰撞盒 `shipSolids()`、杂物 `PROPS`、各档容器位、散件、怪物巢、容器碰撞盒尺寸 `CONTAINER_SIZE`、`OBJECT_TUNING`。尺寸都是 1/32 米的整数倍 | map §10.5–10.6 |
| room-modules.ts | S4 模块表：16 款房间、门口插座、刷箱与刷怪候补点、三层船壳和竖井锚点 | map §10.3、S4 §6 |
| room-kit.ts | S4-2.5 舱室公共精工底座：`RoomCarving`（`cbox/rbox/spike/lathe/ring` 均带可选 `solid` 碰撞封装，另含 `carve/relief/barnacles/chip`）、常规层 `precisionWall / precisionCeiling / precisionDeck`、双层大舱 `heavyWall / heavyCeiling / heavyDeck`（顶板四边与侧墙端头退让 `4U` 防 Z-fighting） | art-rules §23、S4 建模指南 §1.2 |
| room-models.ts | S4 16 款舱室与动态道具模型（`T2.5A–2.5C` 6 款已结项归档）：`RoomParts`（`block/bar/drum` 及 `fallenSheet/kelp` 均支持 `solid` 碰撞）、猫道全局 `0.25m` 网格锁定、`buildRoom` 分片构建；公共道具接口 `buildFreightContainer`、`rollHoldContainers`、`buildCeilingLamp`（含灯架碰撞）；`labReducer` 用于 A/B 口缩径衔接 | S4 建模指南 §1、§3 |
| ship-model.ts | 沉船的画面：`shipModel()`（木板船壳与隔墙、钢舱壁、钢肋、横梁、舱口围板、破洞、缺板、驾驶楼、杂物），和 `ship.ts` 的碰撞盒出自同一份 `SHIP`；`SHIP_CHUNKS`（30 块）、`SHIP_DETAIL`（细节档位）、`wreckPackKey` | art §8.2、map §10.5 |
| hub.ts | 作业平台（打捞母船的作业舱）的规则层数据：`HUB_ORIGIN`、`HUB_SPAWN`、`STATIONS`（board / gear / dock）、碰撞盒 `hubSolids()`（只有水面还画成方盒）、`HUB_BOAT`、`HUB_LIGHTS` | 新增方向，未并入 GDD |
| hub-model.ts | 作业平台的画面：`hubModel()`（木板地面、白漆墙、方窗和舷窗、木梁、公告板上的六份 3D 合同、装备架、月池、舱外走道和栏杆），`HUB_CHUNKS`（3 块） | 新增方向 |
| palette.ts | 全部材质的颜色表：`LIT`（受光）、`UNLIT`（自发光）、`WATER`、`MATERIAL_NAMES`；体素模型的表面类别 `VOXEL_SURFACES` 和颜色 `VOXEL_PAINT`、`voxelColor`；点光颜色 `lightColor`。加材质、加颜色先改这里 | art |
| game-models.ts | 游戏里的体素模型：七种容器 `CONTAINER_MODELS`（箱体 + 箱盖或柜门，含铰链和箱缝点光）、鮟鱇 `anglerModel` / `deadAnglerModel`、手 `handModel`、工具 `toolModel`、叉子、小船 `DIVE_BOAT`；网格清单 `GAME_MESHES` 和各种 `*MeshKey` | art、danger §12.4 |
| item-models.ts | 14 种打捞物的体素模型 `ITEM_MODELS`（1/64 米） | loot §6.3、art |
| voxel-samples.ts | 美术定稿的体素样张 `VOXEL_SAMPLES`，只在预览场景里出现；样张函数（`ornateChest`、`carvedChest`、`angler`、`harpoonGun`、`goldBar`、`boat` …）已导出并参数化，游戏模型从它们派生 | art §8.1 |
| voxel-shapes.ts | 体素建模的类型和形状工具：`VoxelModel`（含 `pivot`、`clip`、`lights`）、`Shape`（含一次扫描定色的 `pattern`）、`VOXEL_UNIT`、`box` `cbox` `rbox` `rod` `spike` `torus` `lathe` `relief` 等。做新模型从这里开始 | art §8.2 |
| decals.ts | 像素贴画：`DECALS`（锈迹、藻、舱门号牌、警示牌）、`DECAL_PLACEMENTS`（样张上的）、`WRECK_DECALS`（沉船里的 65 张，`onWall` 按墙面朝向摆）、`decalFaceZ` | art §8.2 |
| gallery.ts | 样张预览场景的位置与摆放参数 `GALLERY`（浅水、深水两份）；`render` 是预览里开的画面效果（只有屏幕空间环境光遮蔽） | art §8.1 |
| sounds.ts | 音效表 `SOUNDS`（每种声音的 GUID、时长、音量、播放速度、同时发声上限）、`AMBIENCE`（水下底噪）、`FOOTSTEP`（大厅脚步）；各片段的来源写在文件头 | art §8.4 |

## 规则（`src/logic`，纯 TS，不 import 引擎）

| 文件 | 用途 | GDD |
|---|---|---|
| session.ts | 核心循环：`openPanel` / `closePanel` / `acceptContract` / `launch` / `startDive` / `finishDive` / `returnToBase` / `repayLoan` / `purchaseUpgrade` / `purchaseKit` | §三 |
| dive.ts | 一局潜水：按合同刷容器、开箱落地、F 单拿 / G 全拿与替换、丢弃、氧气、体力、耐久、撤离 / 救援；每步推进战斗 | loot、oxygen、inventory、danger §12.3 |
| combat.ts | 鮟鱇 AI、撬棍、鱼叉枪（叉子可捡回）、便携修复器 | danger |
| economy.ts | 公司账本：入场费、解锁、鉴定出售、维护账单与挂账、还款、升级、修复器库存 | economy |
| hub.ts | 大厅步行 `walkDelta`、准星选设施 `stationAt` | 新增方向 |
| atmosphere.ts | 黑暗与头灯：`darkness(y)`、`airAt(screen, y)`（雾、主光、天空光、背景色、头灯强度、相机远裁剪面 `far`）；`facingQuat`、`forwardOf` 是相机和模型共用的朝向约定 | danger §12.1、performance |
| minimap.ts | 探索地图：舱室表 `ROOMS`、标记 `MARKS`（小船 / 舱口 / 破洞）、`deckAt`、`chartAt`、`reveal`（进过才揭示）、`publicChart` | map §10.4 |
| voxel-mesh.ts | 体素网格生成：`meshVoxels`（三维数组进，贪心共面合并后的网格出，每面纯色顶点色，四类表面各一组；`grid.pad` 为分块时多算的一圈，不出面） | art §8.2 |
| voxelize.ts | `voxelize(model, unit, range?)`：把用米描述的几何体栅格化成 `VoxelGrid`；给了 `range` 就只生成这一块（分块生成）；`modelBounds`、`modelCells` | art §8.2 |
| placement.ts | 容器和散落物品的摆放：`containerFacing`（正面朝走廊）、`containerPose`（箱盖 / 柜门绕铰链转）、`containerPoint`、`itemLift`、`ITEM_SPIN`、`ITEM_AURA`（紫 / 金 / 红物品的品质色点光） | loot、art |
| gallery.ts | 样张预览场景摆放 `galleryLayout`（小件前排台子上、大件后排） | art §8.1 |
| tutorial.ts | 新手引导：`TUTORIAL_STEPS`、`stepTutorial`（只观察不改状态，做到了才进下一步）、`acknowledgeWelcome`、`finishTutorial` | 新增方向 |
| save.ts | 存档的取出与校验：`toSave`、`parseSave`、`applySave`。只存公司账本和引导是否做完 | 新增方向 |
| sound-cues.ts | 音效的触发规则：`soundSnapshot`（音效关心的状态）、`soundCues(前, 后)`（这一帧该响哪些）、`stepStride`（脚步）、`fadeToward`（底噪淡入淡出）、`SoundReport`（回报给投影的情况）。只读状态，不改规则 | 新增方向 |
| projection.ts | 发给界面的唯一状态出口；不含未开容器内容、隐藏鉴定倍率、怪物位置 | loot §6.2 |
| loot.ts、inventory.ts、opening.ts | 品质 / 物品 / 古董抽取与鉴定、背包与替换、开箱曲线 | loot §6.2–6.5、inventory §7.1–7.2 |
| movement.ts、navigation.ts | 游泳向量与负重减速；返航折线与净空检查 | map §10.5–10.6、inventory §7.1 |
| ship-assembler.ts | `assembleShip(seed, contractRank)`：固定舱位与门口对接、按种子抽取箱位与波次、到潜艇的返航路径 | map §10.3、S4 §6 |
| look.ts、input-latch.ts | 鼠标位移积分与俯仰限制；渲染帧按键边沿锁存、固定步消费一次 | controls |
| `__tests__/` | 规则回归：rules、dive、economy、combat、hub、tutorial（含存档）、atmosphere、models（游戏模型能生成、容器模型与碰撞盒一致、发光必带灯、手和工具的摆法、小船与船梯）、voxel（共面合并、**分块拼起来等于整体**、pivot / clip）、sounds、minimap、ship（返航路线、破洞捷径、容器位、**贴画贴在墙上**）、movement、look、input-latch | architecture |

## 引擎适配（`assets/`、`src/view`）

| 文件 | 用途 |
|---|---|
| assets/game.pack.ts | 插件根与依赖装配 |
| assets/world/world.pack.ts | 场景生命周期，挂载 player、camera、objects、combat-view、sound-view 子插件；两个显示插件要加载哪些网格（`meshRefs`）和四个体素材质、哪些音效片段也在这里配 |
| assets/scene.pack.ts | 场景 Pack：沉船（30 块体素网格 + `shipSolids` 的碰撞盒 + 贴画，海床是方盒）、大厅（3 块体素网格 + 碰撞盒 + 水面 + 点光 + 吊着的小船）、水面上的潜水小船（体素网格 + 碰撞盒 + 航行灯）、太阳、天空光、雾、头灯、相机、player；`colliderEntity` 是只有碰撞的方盒 |
| assets/materials.pack.ts | 把 `src/data/palette.ts` 的颜色表生成材质资产 |
| assets/environment.pack.ts | 程序化日光环境资产 `environment/daylight` |
| assets/geometry.pack.ts | 方盒几何 |
| assets/decals.pack.ts | 贴画资产：每张贴画一张 rgba8 sRGB 贴图（不生成 mip）、一张朝 -Z 的片、一个透明裁切材质；共用最近邻采样器 `sampler/pixel` |
| assets/voxels.pack.ts | 体素样张网格 `mesh/sample/<模型>`；`voxelMeshAsset` 把 `VoxelMesh` 交给 `createMeshBuilder`（顶点色；四类表面各一个子网格，配 `material/voxel-*`）、`VOXEL_MATERIALS`、`SEAM_OVERLAP`，其余体素 Pack 都用它们 |
| assets/wreck-(low / mid / top)-(bow / stern).pack.ts、assets/shared/wreck-build.ts | 沉船画面网格 `mesh/chunk/<块名>`。引擎给一个 Pack 的构建时间上限是 15 秒，整船要 7–21 秒，所以按三层 × 船头船尾拆成 6 个 Pack |
| assets/hub.pack.ts | 作业平台画面网格 `mesh/chunk/hub-<n>` |
| assets/room-lab.pack.ts | 五舱试验场的网格与 A/B 变径封板。单独试玩时在本目录用 Git Bash 执行 `FORGEAX_EXECUTION_WORKERS='{"engine":false,"render":false}' pnpm exec forgeax project build --json`，随后执行 `pnpm exec forgeax project preview --port 4178`，打开 `http://localhost:4178/?room-lab`。默认 Worker 模式可走 `?gallery`，按 `3` 进试验场。舱内 `1` 到 `5` 分别定位直廊、梯厅、宿舍、食堂和货舱。 |
| assets/models.pack.ts | 游戏里全部小模型的网格（`GAME_MESHES`，39 个） |
| assets/physics.pack.json | Rapier 3D 物理插件 |
| assets/player/player.ts | 玩家插件：持有 `Session` 与引导；大厅步行（自己积分重力 + `moveAndSlide`）、设施交互、潜水移动与输入、Pointer Lock 门、状态收发、存档套用 |
| assets/player/player.pack.ts | 注册玩家插件资产与组件 |
| assets/player/player-input.ts | 从 `InputSnapshot` 取键鼠：WASD、Space / C、Shift、F、G、左键、R、1–3、Tab |
| assets/camera/camera.pack.ts | 相机跟随（大厅加 `HUB.eye` 眼高）；每帧按 `airAt` 写雾、主光、天空光、背景色、**远裁剪面**；头灯跟随视线；屏幕空间环境光遮蔽常开（`config.ts` 的 `RENDER`） |
| src/view/objects.ts | 容器（箱体 + 箱盖 / 柜门两个体素网格、一个碰撞盒、箱缝点光）和散落物品（体素网格，慢转微浮，紫及以上带品质色点光）的 ECS 实体；摆放由 `placement.ts` 算 |
| src/view/combat-view.ts | 战斗显示层：鮟鱇（体素网格 + 诱饵灯点光，死后换成不发光的网格）、射出去的叉子、第一人称的手和工具（挥击 / 后坐 / 换弹动作）。只读 `combat.ts` 的状态，只在潜水画面存在 |
| src/view/sound-view.ts | 音效显示层：每帧取 `soundCues`，该响的生成一个带 `AudioSource` 的实体，播完删掉；水下底噪循环并淡入淡出；把触发次数和引擎音频后端状态写进 `state.sound`。全部是非空间声 |
| assets/audio/*.wav、*.wav.meta.json | 21 个音效片段（PCM16 单声道副本）和引擎音频导入器的旁注。加一个声音：放进 wav → `pnpm exec forgeax asset import assets/audio/<名字>.wav --root . --json` → 把 GUID 填进 `src/data/sounds.ts` |
| src/view/types.ts | `SalvagePlayer` 服务类型（含 `alert`、`sound`） |
| assets/shared/asset-refs.ts、scene-refs.ts | GUID；`resolveGameEntity`（必有）与 `findGameEntity`（可选）按键取场景实体 |

## 界面（frontend 根）

`UI-T2` 已实现开始页、三个弹窗、四色加载过渡、打捞大厅和侧边菜单（`0303536`、`e1765ae`）。游戏画布与 UI 共用居中的 16:9 区域，窗口剩余空间留黑。弹窗保留压暗的底层界面并暂停底层控件的交互。[系统清单](../docs/systems.md#3-系统清单) · [页面规范](../docs/art/design/rules-screens.md)

在本地网页地址加 `?ui-preview=1` 打开双端组件样板，再加 `&ui-kit=light` 或 `&ui-kit=dark` 可单独查看一套。弹窗与样板台只有签名变化时才重建。

| 文件 | 用途 |
|---|---|
| assets/salvage.ui.html、.meta.json | 2D 波普工业风界面源资产与伴随资源清单（`importSettings.resources` 声明 63 枚 SVG + 8 张底图）。受引擎 UI 配置约束：无内联 `<svg>` / `style=` / `on*`，CSS 属性遵循 `UI_AUTHORING_PROFILE` |
| [assets/ui/styles/](assets/ui/styles/) | CSS 源码分片按文件名字典序组装，减少动效的规则排在最后。**assets/salvage.ui.css 是引擎的自动生成入口，禁止手改或整文件读取。** |
| [tokens.ts](assets/ui/tokens.ts)、[tokens/](assets/ui/tokens/) | 稳定导出入口。基础、大厅、合同、装备、档案分别维护常量与 CSS 变量分片，汇总时检查重名。 |
| assets/ui/registry.ts | 单点资产与占位注册表：`BG_PLATES`（8 张底图 + `'image' \| '3d'` 切换）、`ITEM_ICONS`（14 种藏品全覆盖）、`TOOL_ICONS`、`UI_ICONS`、`LOADING_PATTERNS` 与 `PLACEHOLDERS` |
| [components.ts](assets/ui/components.ts)、[pop-plate.ts](assets/ui/pop-plate.ts) | 对应 Pencil `pZJ7i` / `e9Ow3` 的公共组件工厂，以及切角轮廓、错位阴影和弹窗顶栏的 SVG 绘制底层。 |
| [profile-pages.ts](assets/ui/profile-pages.ts)、[profile-rewards-page.ts](assets/ui/profile-rewards-page.ts) | 档案主窗、工牌菜单与编辑器，以及等级奖励、轨道翻页与领奖交互。 |
| [profile-details-page.ts](assets/ui/profile-details-page.ts)、[tokens/profile-details.ts](assets/ui/tokens/profile-details.ts)、[styles/07-profile.details.css](assets/ui/styles/07-profile.details.css) | 档案的详细数据、历史战绩与展开交互，以及对应的独立 Token 和样式。 |
| assets/ui/slots.ts | HTML 里全部 `data-slot` 的名字；控制器只能按这里的名字取节点，`ui.test.ts` 核对它与 HTML 一致 |
| [guide-controller.ts](assets/ui/guide-controller.ts)、[guide-view.ts](assets/ui/guide-view.ts) | `createGuideUi` 组装各控制器，分发状态与顶层动作，处理快捷键和存档。视图提供舞台缩放、槽位与组件上下文。 |
| [showcase.ts](assets/ui/showcase.ts)、[loading-flow.ts](assets/ui/loading-flow.ts) | 组件样板的绘制与交互；四色加载过渡、真实进度、最短展示时长与 GPU 帧回执。 |
| [modal-stack.ts](assets/ui/modal-stack.ts)、[modal-content.ts](assets/ui/modal-content.ts) | 弹窗栈负责分层暗幕、进退场、Esc 与档案切换；内容模块管理面板与局部动效。 |
| [spatial-router.ts](assets/ui/spatial-router.ts)、[spatial-motion.ts](assets/ui/spatial-motion.ts)、[equipment-view.ts](assets/ui/equipment-view.ts) | 大厅、公告板、整备台与装备页切换和返回；合同轨道共享滚动与中断；装备视图负责三页签投影与动效。 |
| [dive-hud.ts](assets/ui/dive-hud.ts)、[dive-minimap.ts](assets/ui/dive-minimap.ts) | 水下 HUD 状态与交互提示、探索小地图及潜艇边缘指引。既有背包、引导、结算由 HUD 控制器挂载。 |
| [tokens/dive-hud.ts](assets/ui/tokens/dive-hud.ts)、[styles/08-dive.hud.css](assets/ui/styles/08-dive.hud.css) | Pencil 水下 HUD 共用组件、三态布局的 Token 与样式。 |
| [start-pages.ts](assets/ui/start-pages.ts)、[loading-page.ts](assets/ui/loading-page.ts)、[hub-pages.ts](assets/ui/hub-pages.ts) | 分别渲染开始页与三个弹窗、四色通用加载页、打捞大厅与侧边菜单。 |
| assets/ui/save-store.ts | 存档读写口，走造化 SDK `storage`（本地开发落到 localStorage） |
| assets/ui/raw-mouse-lock.ts | Pointer Lock 请求改用原始鼠标输入，不支持时回退；实体鼠标视角突跳的绕行 |
| [ui.pack.ts](assets/ui/ui.pack.ts)、assets/ui/fonts/ | frontend 根与界面挂载入口。`fitGameViewport` 为浏览器宿主中共用的 3D 画布与 UI 设置 16:9 区域。`hydrateSvgResources` 使浏览器能解码流式 SVG 资源。`loadBarlowCondensed` 注册随包分发的 WOFF2。 |
| assets/runtime/、vendor/ | 造化平台初始化与 SDK |

构建已随包发布 Barlow Condensed 800／900，许可文本嵌入字体文件。Noto Sans SC 目前由系统提供。[字体打包规范](../docs/art/design/design.md#3-字体层级与凝缩数字规范)

## 适配层测试

| 文件 | 守的是什么 |
|---|---|
| assets/__tests__/starter.test.ts | 根 GUID、player 组件、**界面源文件与全部 71 份 SVG/PNG 伴随文件通过引擎 `createUiImporter()` 导入校验** |
| assets/__tests__/plugin-cleanup.test.ts | 只读投影与 Pointer Lock 门随插件释放；**2D 大厅不锁鼠（`gate === false`）、潜水锁鼠、结算关门** |
| assets/__tests__/plugin-dependencies.test.ts | 各插件缺依赖时挂起 |
| assets/player/__tests__/look-input.test.ts | 视角积分只消费一次；**2D 大厅不转视角、潜水转视角、背包/未锁定时不转** |
| assets/player/__tests__/player.test.ts | 输入映射 |
| assets/player/__tests__/temporal-alignment.test.ts | 输入、固定步移动和物理读写的时序 |
| assets/ui/__tests__/ui.test.ts | 文案键齐全、槽位表与 HTML 一致、63 SVG + 8 PNG + 14 藏品注册表与 `meta.json` 同步、Token 与 CSS 变量同步、单 CSS 入口与组装结果逐字节一致、`abortDive` 与无步行引导流转 |
| [loading-flow.test.ts](assets/ui/__tests__/loading-flow.test.ts)、[modal-stack.test.ts](assets/ui/__tests__/modal-stack.test.ts)、[pop-motion.test.ts](assets/ui/__tests__/pop-motion.test.ts)、[contract-flow.test.ts](assets/ui/__tests__/contract-flow.test.ts) | 加载门控、弹窗栈、公共动效、切页反向中断与合同刷新滚动。 |
| [dive-hud.test.ts](assets/ui/__tests__/dive-hud.test.ts) | 水下 HUD 三态、状态阈值、小地图与边缘指引、开箱及拾取提示。 |
| assets/ui/__tests__/raw-mouse-lock.test.ts | 原始输入锁定与回退 |

## 脚本与文档

| 文件 | 用途 |
|---|---|
| [scripts/build-ui-css.mjs](scripts/build-ui-css.mjs) | `pnpm run ui:css` 从 [Token](assets/ui/tokens/) 与 [样式分片](assets/ui/styles/) 生成引擎单 CSS 入口；`pnpm run ui:css:check` 只读校验。 |
| scripts/hub-loop.mjs | 真实输入走完整一圈：开场 → 公告板 → 装备台 → 月池下水 → 捡物返航 → 结算 → 回平台 → 重载读档；沿途核对音效的触发次数。**会占用鼠标** |
| scripts/gallery.mjs | 样张预览场景：带 `?gallery` 重载后进深水那份，按 1 到浅水那份，各截一张图。**不占鼠标，可无头跑**（`--headless true`，约 1 分钟） |
| scripts/voxel-stats.ts | `node scripts/voxel-stats.ts`：样张每档的格子数、三角数、draw call，不开浏览器 |
| scripts/ship-stats.ts | `node scripts/ship-stats.ts [--flat]`：沉船分块生成的实测（每块格子数、三角数、时间，整船合计与内存峰值） |
| scripts/scene-stats.ts | `node scripts/scene-stats.ts`：全场景对照性能预算（三角数、draw call、点光数；全部都画的上界和按视距剔除后的最坏一帧）。**每加一批内容跑一次** |
| scripts/combat.mjs | 真实输入走战斗一趟：升级 → 接 B 级 → 游进 3 号货舱 → 鱼叉与换弹 → 被咬 → 撬棍打死 → 捡叉子 → 修复器 → 氧气耗尽救援。**会占用鼠标。路线已按缩船改过，但 11-11 两次都在大厅里失败（还没下水），见 work-log「第 1 步」** |
| scripts/lib/helpers.mjs | 试玩脚本共用操作：`lock`、`aim`、`lookAt`、`walk`、`swim`、`use`、`button`。数值与 `config.ts`、`hub.ts` 对应，改了那边要同步 |
| scripts/playthrough.mjs、rehearsal.mjs、look-check.mjs | 第 1 阶段脚本，按「开局即潜水」写的，已过时，未随新流程更新 |
| docs/work-log.md | 第 2 阶段到 11-11 的实施记录、自行补全的【待定】项、未验证清单；文末是 11-11 晚的试玩反馈与方向调整。进度表和接手说明已停用，改看上一级目录的 `docs/systems.md` |
| docs/stage1-work.md | 第 1 阶段执行进度与验收证据 |
| docs/feedback.md | 已确认的引擎 / SDK 问题 |
| docs/template-disposition.md | 模板保留、改写、删除记录 |
| skills/ | 随本工程版本提供的引擎合同 |

`node --import tsx scripts/room-audit.ts --room-lab=2.5f` 离线审计种子 4 四舱，逐簇比较体素和碰撞盒，检查门扇、槽位和双层竖井。诊断 JSON 与六像素每格的正交 CT 输出至工程外层的 `artifacts/room-audit-2.5f/`。追加 `--before` 可以原地回放 `20fa1db` 的模型和装配，不切换工作区。报告有硬冲突时退出码为 1，清零时为 0。

整船 `?room-lab&seed=42` 的 F2–F4 分别定位 V4 的顶层、中层与底层，F5 定位 V2 甲板井口，F6 定位二层猫道踏步，F7 定位机舱观察窗，F8 定位变径框，F9 定位左舷破口。食堂可用 `&room=RM-M01` 定位。

运行 `node --import tsx scripts/room-audit.ts --room-lab=ship --seed=4,7,42` 检查整船并生成分层 CT。
