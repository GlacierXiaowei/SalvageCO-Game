# game-3d Template Disposition

2026-11-10，Engine 0.4.19；仅 forgeax-game 是 Git 仓库。

## 已有改动

接手时 `git status --short` 有 23 个已暂存删除，均为交接前改动，保持原样：
UV 几何与测试、第三人称辅助与测试、character/fantasy Pack、guide UI 四件套、
touch 测试、player-rig、runtime-vase 五件套、rusted-iron shader、
player/vase UI controls、三个 localization/mobile/vase probe。
没有恢复或重复删除这些文件。

## 剩余文件处置

| 文件或模块 | 处置 | 用途 |
|---|---|---|
| forge.json、game.pack.ts、world/world.pack.ts | 改写 | 保留根 GUID，挂载沉船游戏 |
| scene.pack.ts | 改写 | 预演与三层货轮白模 |
| geometry.pack.ts、materials.pack.ts | 改写 | 引擎方盒几何与纯色材质 |
| camera/camera.pack.ts | 改写 | 第一人称游泳视角 |
| player/player.ts、player.pack.ts、player-input.ts | 改写 | ECS 适配与无 DOM 输入 |
| ui/ui.pack.ts、ui/guide-controller.ts | 改写 | 前端中文 HUD 与原生消息端口 |
| shared/asset-refs.ts、shared/scene-refs.ts | 保留并扩展 | 稳定 GUID 和场景内引用 |
| physics.pack.json | 保留 | 原生 Rapier 3D |
| environment.pack.ts | 保留 | 当前未引用，候选环境资产，不纳入首屏闭包 |
| assets 中剩余测试和 shared 测试 fixture | 改写/复用 | 游戏约束与生命周期检查 |
| scripts/playthrough.mjs | 改写 | 实际输入与逐需求截图 |
| scripts/smoke-browser.mjs、smoke-dawn.mjs、smoke-falsify.mjs | 改写 | 游戏验收入口与检查反证 |
| assets/runtime/zaohua-platform-init.js、vendor/ | 保留 | 已有平台初始化与 SDK |
| skills/、AGENTS.md、.agents/、.claude/ | 保留 | 本版本引擎合同 |
| package.json、pnpm 锁与 workspace、tsconfig、vitest | 保留并必要修改 | 原有构建与测试链 |
| README.md、template.json、docs/feedback.md、.gitignore、.npmrc | 保留并更新适用内容 | 工程说明与问题记录 |

**新增删除清单：空。** 未执行任何新增删除；后续若需要删除，先列明并等负责人确认。

AGENTS.md 链接的远程 game-project-guide/game-delivery 返回 HTTP 404；
按本地 AGENTS.md、CLI skill 与本版本 SDK 类型执行，不拿其他版本冒充。
