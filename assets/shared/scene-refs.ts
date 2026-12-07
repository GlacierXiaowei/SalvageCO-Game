import type { EntityHandle, World } from '@forgeax/engine/ecs';
import { sceneEntity, worldResolveSceneEntity } from '@forgeax/engine/scene';

export interface GameScene {
  readonly root: EntityHandle;
  readonly sourceKey?: string;
}
declare module '@forgeax/engine/plugin' {
  interface EngineContextServices {
    gameScene: GameScene;
  }
}
/** assets/scene.pack.ts 里场景实体的键。 */
type GameEntityKey =
  | 'camera'
  | 'player'
  | 'sun'
  | 'ambient'
  | 'fog'
  | 'headlamp'
  | `player/joint/${string}`;

const GAME_SCENE_SOURCE_KEY = 'scene/showcase' as const;

/** Resolve an instance-relative authored binding without consulting display names. */
export function resolveGameEntity(
  world: World,
  host: GameScene,
  entityKey: GameEntityKey,
): EntityHandle {
  if (host.root === undefined) {
    throw new Error(`game-3d default scene is unavailable for entity ${entityKey}`);
  }
  const resolved = worldResolveSceneEntity(
    world,
    host.root,
    sceneEntity(host.sourceKey ?? GAME_SCENE_SOURCE_KEY, entityKey),
  );
  if (!resolved.ok) throw resolved.error;
  return resolved.value;
}

/** 可选的场景实体：场景里没有它时返回 undefined，而不是抛错。 */
export function findGameEntity(
  world: World,
  host: GameScene,
  entityKey: GameEntityKey,
): EntityHandle | undefined {
  if (host.root === undefined) return undefined;
  const resolved = worldResolveSceneEntity(
    world,
    host.root,
    sceneEntity(host.sourceKey ?? GAME_SCENE_SOURCE_KEY, entityKey),
  );
  return resolved.ok ? resolved.value : undefined;
}
