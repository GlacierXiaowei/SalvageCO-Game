import { AssetRegistry } from '@forgeax/engine/assets-runtime';
import { createWorldContext, defineComponent, Update, World } from '@forgeax/engine/ecs';
import { INPUT_SNAPSHOT_RESOURCE_KEY } from '@forgeax/engine/input';
import { type Plugin } from '@forgeax/engine/plugin';
import { AmbientOcclusion, Camera, CameraView, MeshFilter, MeshRenderer } from '@forgeax/engine/render';
import { RigidBody } from '@forgeax/engine/physics';
import { ChildOf, Children, Name, Transform, scenePlugin, worldInstantiateSceneAsset } from '@forgeax/engine/scene';
import { ok, type AssetHandle, type GuidString, type SceneAsset } from '@forgeax/engine/types';
import { expect, it, vi } from 'vitest';
import { camera } from '../camera/camera.pack.ts';
import player from '../player/player.ts';
import scenePack, { makeScene } from '../scene.pack.ts';
import { assetGuid, guidText, PACKAGE_IDS } from '../shared/asset-refs.ts';
import { resolveGameEntity } from '../shared/scene-refs.ts';
import worldPack, { combatView, objects, scene, soundView } from '../world/world.pack.ts';
import { collectibleAssetRefs } from '../collectibles.pack.ts';

it('authors separate dive, gallery and lab assets with no old hub entities', async () => {
  expect(Object.keys(makeScene().entities).find(key => /^(hub-|lab-|gallery-)/.test(key))).toBeUndefined();
  const baked = (await scenePack.build(undefined as never)).unwrap();
  expect(Object.keys(baked).sort()).toEqual(['scene/dive', 'scene/gallery', 'scene/lobby', 'scene/room-lab']);
  expect(baked['scene/dive']).toEqual(makeScene());
  expect((baked['scene/dive'] as SceneAsset).entities.sun.components.DirectionalLight)
    .toMatchObject({ cascadeCount: 1, shadowDistance: 16, mapSize: 512, normalBias: 0.06 });
  expect((baked['scene/lobby'] as SceneAsset).entities.sun.components.DirectionalLight)
    .toMatchObject({ cascadeCount: 2, shadowDistance: 36, mapSize: 512, normalBias: 0.06 });
});

async function fixture(withResourceViews = false) {
  const registry = new AssetRegistry();
  const world = new World({ assets: registry });
  const ctx = await createWorldContext(world, [scenePlugin()]);
  const SceneInstance = defineComponent('SceneInstance', {
    source: { type: 'asset<scene>' }, mapping: { type: 'array<entity>' }, state: { type: 'unique<SceneInstanceState>' },
  });
  for (const component of [SceneInstance, ChildOf, Children, Name, Transform, Camera, CameraView, AmbientOcclusion, MeshFilter, MeshRenderer, RigidBody])
    world.components.register(component).unwrap();

  const pair = new MessageChannel();
  const states: { sceneLoadProgress?: number; sceneLoadStage?: string; sceneReady: boolean; sceneMode: string }[] = [];
  pair.port2.onmessage = event => { if (event.data.channel === 'salvage/state') states.push(event.data); };
  const post = (action: string, fields = {}) => pair.port2.postMessage({ channel: 'salvage/ui', action, ...fields });
  const hasBody = vi.fn(() => false);
  const teleport = vi.fn();
  const gate = vi.fn();
  const off = () => false;
  world.insertResource(INPUT_SNAPSHOT_RESOURCE_KEY, {
    keyboard: { downCode: off, justPressedCode: off },
    mouse: { pointerLocked: false, movementDelta: { x: 0, y: 0 }, justPressed: off },
  });
  world.insertResource('PhysicsWorld', { hasBody, teleport });
  ctx.provide('physics', {} as never);
  ctx.provide('gameHost', { port: pair.port1, setPointerLockAllowed: gate } as never);
  const programFor = (id: string) => guidText(assetGuid(worldPack.packageId, `plugin/${id}`));
  const sourceByGuid = new Map(['showcase', 'dive', 'gallery', 'lobby', 'room-lab'].map(mode =>
    [guidText(assetGuid(PACKAGE_IDS.scene, `scene/${mode}`)), `scene/${mode}`] as const));
  const data: SceneAsset = { kind: 'scene', entities: {
    player: { components: { Transform: {}, RigidBody: {} } },
    hull: { components: { Transform: {}, RigidBody: {} } },
    camera: { components: { Transform: {}, Camera: {} } },
    mesh: { components: { MeshRenderer: {} } },
  } };
  type Handle = AssetHandle<'scene'>;
  const leases = new Set<Handle>();
  const sources = new Map<Handle, string>();
  const requests: string[] = [];
  const mounted: string[] = [];
  let loading: Promise<void> | undefined;
  let unloading: Promise<void> | undefined;
  let failLoad = false;
  const pauseLoad = () => {
    let resume!: () => void;
    loading = new Promise<void>(resolve => { resume = resolve; });
    return resume;
  };
  const release = vi.fn((handle: Handle) => {
    expect(leases.delete(handle)).toBe(true);
    return registry.release(handle);
  });
  const view = (name: string): Plugin => ({
    name, inject: ['gameScene'], apply(child) {
      mounted.push(name);
      child.effect(() => async () => {
        expect([...world.query({ with: [MeshRenderer] }).unwrap()].length).toBeGreaterThanOrEqual(1);
        await unloading;
        mounted.splice(mounted.indexOf(name), 1);
      });
    },
  });
  let mountHeld = () => {};
  const combatStub: Plugin = {
    name: 'combat', inject: ['gameScene'], apply(child) {
      const camera = resolveGameEntity(world, child.gameScene, 'camera');
      const anchor = world.spawn({ component: ChildOf, data: { parent: camera } },
        { component: Name, data: { value: 'lab-weapon-anchor' } }).unwrap();
      mountHeld = () => world.spawn({ component: ChildOf, data: { parent: anchor } }, { component: MeshRenderer, data: {} }).unwrap();
      child.effect(() => () => { world.despawn(anchor).unwrap(); });
      child.effect(() => {
        mounted.push('combat');
        return () => { mounted.splice(mounted.indexOf('combat'), 1); };
      });
    },
  };
  const plugins = new Map<string, Plugin>([
    ['c034cc6c-b31f-5b16-89d6-4db4d05939d8', player],
    ['2056f194-6791-5504-8ae1-d67c2bdfa28a', camera],
    [programFor('sound-view'), soundView],
    [programFor('objects'), withResourceViews ? objects : view('objects')],
    [programFor('combat-view'), withResourceViews ? combatView : combatStub],
    [programFor('underwater-vfx'), view('underwater-vfx')],
    [programFor('underwater-caustics'), view('underwater-caustics')],
    [guidText(assetGuid(PACKAGE_IDS.preview, 'plugin/room-lab')), view('preview')],
  ]);
  const evidence = { kind: 'source', revision: 1, digest: 'tests' };
  ctx.provide('pluginPrograms', {
    sessionId: 'test', contextId: 'test', sessionGeneration: 0, target: 'engine',
    definitions: new Map([...plugins.keys()].map(guid => [guid, evidence])),
    tools: new Map([...plugins.keys()].map(guid => [guid, {}])),
    programs: new Map([...plugins].map(([guid, plugin]) => [guid, { load: async () => plugin }])),
  } as never);
  const authored = (await worldPack.build(undefined as never)).unwrap();
  const unpack = (value: unknown) => JSON.parse(JSON.stringify(value), (_key, entry) => entry?.$asset ?? entry);
  const definitions = new Map(['sound-view', 'objects', 'combat-view'].map(name => {
    const entry = authored[`plugin/${name}`];
    if (entry.kind !== 'plugin' || !('config' in entry)) throw new Error(`Expected ${name} config`);
    return [programFor(name), name === 'sound-view' || withResourceViews ? unpack(entry.config) : {}];
  }));
  const resourceLeases = new Set<number>();
  const materialLoads: string[] = [];
  let nextResource = 1000;
  ctx.provide('assets', {
    parseGuid: (guid: string) => guid,
    async load(guid: GuidString, kind: string) {
      if (kind === 'mesh' || kind === 'material') {
        if (kind === 'material') materialLoads.push(guid);
        expect(withResourceViews).toBe(true);
        resourceLeases.add(++nextResource);
        return ok(nextResource);
      }
      expect(kind).toBe('scene');
      const source = sourceByGuid.get(guid)!;
      requests.push(source);
      await loading;
      if (failLoad) throw new Error('scene fetch failed');
      const handle = registry.create(data).unwrap();
      sources.set(handle, source);
      leases.add(handle);
      return ok(handle);
    },
    instantiate(handle: Handle) {
      return worldInstantiateSceneAsset(world, handle, data, undefined, new Set(), undefined, sources.get(handle));
    },
    copy(source: number) {
      expect(resourceLeases.has(source)).toBe(true);
      resourceLeases.add(++nextResource);
      return ok(nextResource);
    },
    update(handle: number) {
      expect(resourceLeases.has(handle)).toBe(true);
      return ok(undefined);
    },
    release: (handle: Handle) => resourceLeases.delete(handle) ? ok(undefined) : release(handle),
    readPluginDefinition: async (guid: GuidString) => ok({
      guid, evidence, asset: { program: guid, config: definitions.get(guid) ?? {} },
    }),
  } as never);
  const owner = authored['plugin/scene'];
  if (owner.kind !== 'plugin' || !('config' in owner)) throw new Error('Expected a configured scene owner plugin');
  const config = unpack(owner.config);
  const fork = ctx.plugin(scene, config);
  await fork.await();
  const counts = () => ({
    camera: [...world.query({ with: [Camera] }).unwrap()].length,
    mesh: [...world.query({ with: [MeshRenderer] }).unwrap()].length,
  });
  const dispose = async () => {
    if (fork.ctx.fiber.uid !== null) await fork.dispose();
    await ctx.fiber.dispose();
    pair.port1.close();
    pair.port2.close();
  };
  const tick = () => world.update(0).unwrap();
  return { ctx, world, fork, post, hasBody, teleport, gate, counts, requests, leases, mounted, release, pauseLoad, dispose, states, resourceLeases, tick, mountHeld: () => mountHeld(),
    materialLoads, rejectLoad: () => { failLoad = true; },
    pauseUnload: () => {
      let resume!: () => void;
      unloading = new Promise<void>(resolve => { resume = resolve; });
      return resume;
    },
  };
}

it('boots and handles 2D messages without scenes, meshes, cameras or body checks', async () => {
  const f = await fixture();
  try {
    expect(f.counts()).toEqual({ camera: 0, mesh: 0 });
    expect(f.requests).toEqual([]);
    f.post('load');
    f.post('panel', { panel: 'board' });
    await vi.waitFor(() => expect(f.ctx.salvagePlayer.session.panel).toBe('board'));
    f.world.update(1 / 30).unwrap();
    expect(f.hasBody).not.toHaveBeenCalled();
    expect(f.gate).toHaveBeenLastCalledWith(false);
  } finally { await f.dispose(); }
});

it('releases the formal lobby for the dive, unloads at settlement and returns via the lobby to the title', async () => {
  const f = await fixture();
  try {
    const session = f.ctx.salvagePlayer.session;
    expect(session.company.equipment.carried.every(key => key === null)).toBe(true);
    f.post('equipment-buy', { pending: ['crowbar', null, null, null, null, null, null, null] });
    await vi.waitFor(() => expect(session.company.equipment.carried[0]).toMatch(/^inst:crowbar:/));
    const carried = session.company.equipment.carried[0]!;
    f.post('start');
    await vi.waitFor(() => expect(f.ctx.salvagePlayer).toMatchObject({ sceneMode: 'lobby', sceneReady: true }));
    await vi.waitFor(() => expect(f.states.at(-1)).toMatchObject({ sceneMode: 'lobby', sceneReady: true, sceneCamera: 'ready' }));
    expect([...new Set(f.states.filter(s => s.sceneMode === 'lobby').map(s => s.sceneLoadProgress))])
      .toEqual([0, 10, 20, 85]);
    expect(f.mounted).toEqual(['preview']);
    expect(f.gate).toHaveBeenLastCalledWith(false);
    const [{ entity: lobbyCamera }] = [...f.world.query({ with: [Camera] }).unwrap()];
    f.tick();
    expect(f.world.get(lobbyCamera, CameraView).unwrap().maxRenderShortSide).toBe(1080);
    for (const value of [720, 0]) {
      f.post('render-scale', { maxRenderShortSide: value });
      await vi.waitFor(() => expect(f.world.get(lobbyCamera, CameraView).unwrap().maxRenderShortSide).toBe(value));
    }
    f.post('launch', { contract: 'C', warmup: true });
    await vi.waitFor(() => expect(f.mounted).toContain('underwater-caustics'));
    f.hasBody.mockReturnValue(true);
    f.tick();
    expect(f.ctx.salvagePlayer.sceneReady).toBe(false);
    expect(f.counts().camera).toBe(0);
    f.mountHeld();
    f.hasBody.mockReturnValue(false);
    f.tick();
    expect(f.ctx.salvagePlayer.sceneReady).toBe(false);
    f.hasBody.mockReturnValue(true);
    f.tick();
    await vi.waitFor(() => expect(f.ctx.salvagePlayer).toMatchObject({ sceneMode: 'dive', sceneReady: true }));
    expect(f.requests).toEqual(['scene/lobby', 'scene/dive']);
    expect(f.leases.size).toBe(1);
    expect(f.counts()).toEqual({ camera: 1, mesh: 2 });
    expect(f.teleport).toHaveBeenCalledWith(f.ctx.salvagePlayer.entity, expect.anything());
    expect(f.mounted).toEqual(['preview', 'objects', 'combat', 'underwater-vfx', 'underwater-caustics']);
    const [{ entity: diveCamera }] = [...f.world.query({ with: [Camera] }).unwrap()];
    f.tick();
    const warmupFar = f.world.get(diveCamera, Camera).unwrap().far;
    await vi.waitFor(() => expect(f.states.at(-1)).toMatchObject({ sceneCamera: 'warming' }));
    f.post('dive-warmup-finished');
    await vi.waitFor(() => expect(f.ctx.salvagePlayer.diveWarmupRequested).toBe(false));
    f.tick();
    expect(f.world.get(diveCamera, Camera).unwrap().far).toBe(warmupFar - 0.125);
    await vi.waitFor(() => expect(f.states.at(-1)).toMatchObject({ sceneCamera: 'ready' }));
    f.post('abort');
    await vi.waitFor(() => expect(f.ctx.salvagePlayer.session.screen).toBe('result'));
    expect(session.settlement?.outcome).toBe('failure');
    expect(session.company.equipment.carried.every(key => key === null)).toBe(true);
    expect(session.company.equipment.instances?.[carried]).toBeUndefined();
    expect(f.ctx.salvagePlayer.desiredStage()).toBe('dive');
    expect(f.ctx.salvagePlayer).toMatchObject({ sceneMode: 'dive', sceneReady: true });
    expect(f.counts()).toEqual({ camera: 1, mesh: 2 });
    f.post('result-release-scene');
    await vi.waitFor(() => expect(f.ctx.salvagePlayer).toMatchObject({ sceneMode: 'none', sceneReady: false, entity: null }));
    expect(f.counts()).toEqual({ camera: 0, mesh: 0 });
    expect(f.leases.size).toBe(0);
    expect(f.release).toHaveBeenCalledTimes(2);
    expect(f.mounted).toEqual([]);
    f.post('base');
    await vi.waitFor(() => expect(f.ctx.salvagePlayer).toMatchObject({ sceneMode: 'lobby', sceneReady: true }));
    f.post('leave-lobby');
    await vi.waitFor(() => expect(f.ctx.salvagePlayer.sceneMode).toBe('none'));
    expect(f.leases.size).toBe(0);
    expect(f.counts()).toEqual({ camera: 0, mesh: 0 });
  } finally { await f.dispose(); }
});

it('projects asset milestones before binding, then clears progress when setup is cancelled', async () => {
  const f = await fixture(true);
  const resume = f.pauseLoad();
  try {
    f.post('launch', { contract: 'C' });
    await vi.waitFor(() => expect(f.requests).toEqual(['scene/dive']));
    // A following round trip confirms all earlier reports have reached the front end.
    f.post('load');
    await vi.waitFor(() => expect(f.states.at(-1)).toMatchObject({ sceneMode: 'dive', sceneLoadProgress: 15 }));
    expect(f.resourceLeases.size).toBe(0);
    resume();
    await vi.waitFor(() => expect(f.states.at(-1)).toMatchObject({ sceneReady: false, sceneLoadProgress: 80 }));
    const loot = collectibleAssetRefs().materials.map(ref => ref.$asset);
    expect(loot).toHaveLength(17);
    expect(f.materialLoads.filter(guid => loot.some(id => id === guid)).sort()).toEqual(loot.sort());
    const reports = f.states.filter(s => s.sceneMode === 'dive' && s.sceneLoadProgress);
    const nodes = [...new Set(reports.map(s => s.sceneLoadProgress!))];
    expect(nodes).toEqual([...nodes].sort((a, b) => a - b));
    expect(reports.map(s => s.sceneLoadProgress)).toEqual(reports.map(s => s.sceneLoadProgress).sort((a, b) => a! - b!));
    expect(nodes).toEqual(expect.arrayContaining([15, 35, 45, 65, 80]));
    expect(nodes.some(p => p > 45 && p < 65)).toBe(true);
    expect(nodes.some(p => p > 65 && p < 80)).toBe(true);
    expect(reports.find(s => s.sceneLoadProgress === 35)?.sceneLoadStage).toBe('LOADING // 正在构建海底沉船');
    expect(reports.find(s => s.sceneLoadProgress === 65)?.sceneLoadStage).toBe('LOADING // 正在部署打捞物资');
    expect(reports.find(s => s.sceneLoadProgress === 80)?.sceneLoadStage).toBe('LOADING // 正在载入深海装备');
    f.post('abort');
    await vi.waitFor(() => expect(f.ctx.salvagePlayer.session.screen).toBe('result'));
    f.post('result-release-scene');
    await vi.waitFor(() => expect(f.states.at(-1)).toMatchObject({ sceneMode: 'none', sceneLoadProgress: 0, sceneLoadStage: '' }));
    expect(f.resourceLeases.size).toBe(0);
  } finally { resume(); await f.dispose(); }
});

it.each(['gallery', 'room-lab'] as const)('loads only %s and unloads it when leaving preview', async mode => {
  const f = await fixture();
  try {
    f.post(mode);
    await vi.waitFor(() => expect(f.ctx.salvagePlayer).toMatchObject({ sceneMode: mode, sceneReady: true }));
    expect(f.requests).toEqual([`scene/${mode}`]);
    expect(f.counts()).toEqual({ camera: 1, mesh: 1 });
    expect(f.mounted).toEqual(mode === 'room-lab' ? ['preview', 'underwater-vfx', 'underwater-caustics'] : []);
    await vi.waitFor(() => expect(f.states.at(-1)).toMatchObject({ sceneReady: true, sceneLoadProgress: 85 }));
    expect([...new Set(f.states.filter(s => s.sceneMode === mode && s.sceneLoadProgress).map(s => s.sceneLoadProgress))]).toEqual([15, 35, 45, 85]);
    f.post('base');
    await vi.waitFor(() => expect(f.ctx.salvagePlayer.sceneMode).toBe('none'));
    expect(f.counts()).toEqual({ camera: 0, mesh: 0 });
    expect(f.leases.size).toBe(0);
  } finally { await f.dispose(); }
});

it('discards a pending dive when the target changes, then mounts and disposes only the latest stage', async () => {
  const f = await fixture();
  const resume = f.pauseLoad();
  try {
    f.post('launch', { contract: 'C' });
    await vi.waitFor(() => expect(f.requests).toEqual(['scene/dive']));
    expect(f.counts()).toEqual({ camera: 0, mesh: 0 });
    const state = f.ctx.salvagePlayer;
    f.post('abort');
    f.post('base');
    f.post('gallery');
    await vi.waitFor(() => expect(state.gallery).toBe('deep'));
    resume();
    await vi.waitFor(() => expect(state).toMatchObject({ sceneMode: 'gallery', sceneReady: true }));
    expect(f.requests).toEqual(['scene/dive', 'scene/gallery']);
    expect(f.counts()).toEqual({ camera: 1, mesh: 1 });
    expect(f.leases.size).toBe(1);
    expect(f.mounted).toEqual([]);
    await f.fork.dispose();
    expect(f.counts()).toEqual({ camera: 0, mesh: 0 });
    expect(f.leases.size).toBe(0);
    expect(f.release).toHaveBeenCalledTimes(2);
  } finally { resume(); await f.dispose(); }
});

it('unbinds before owner disposal and holds the scene lease until child cleanup finishes', async () => {
  const f = await fixture();
  const resume = f.pauseUnload();
  try {
    f.post('room-lab');
    const state = f.ctx.salvagePlayer;
    await vi.waitFor(() => expect(state).toMatchObject({ sceneMode: 'room-lab', sceneReady: true }));
    const stopping = f.fork.dispose();
    await vi.waitFor(() => expect(state).toMatchObject({ sceneMode: 'room-lab', sceneReady: false, entity: null }));
    expect(f.counts()).toEqual({ camera: 0, mesh: 1 });
    expect(f.leases.size).toBe(1);
    resume();
    await stopping;
    expect(state.sceneMode).toBe('none');
    expect(f.counts()).toEqual({ camera: 0, mesh: 0 });
    expect(f.leases.size).toBe(0);
  } finally { resume(); await f.dispose(); }
});

it('reports a failed scene request and still permits leaving the dive', async () => {
  const f = await fixture();
  try {
    f.rejectLoad();
    f.post('launch', { contract: 'C' });
    await vi.waitFor(() => expect(f.ctx.salvagePlayer).toMatchObject({ sceneMode: 'none', sceneReady: false, sceneFailed: true }));
    expect(f.counts()).toEqual({ camera: 0, mesh: 0 });
    f.post('abort');
    await vi.waitFor(() => expect(f.ctx.salvagePlayer.session.screen).toBe('result'));
  } finally { await f.dispose(); }
});
