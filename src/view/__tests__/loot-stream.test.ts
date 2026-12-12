import { FixedTime } from '@forgeax/engine/ecs';
import { ChildOf, Name, Transform } from '@forgeax/engine/scene';
import { ok } from '@forgeax/engine/types';
import { expect, it } from 'vitest';
import { collectibleAssetRefs } from '../../../assets/collectibles.pack.ts';
import { COLLECTIBLE_BY_ID } from '../../data/collectible-models.ts';
import { plain } from '../../logic/loot.ts';
import type { GroundItem } from '../../logic/dive.ts';
import { createOpening } from '../../logic/opening.ts';
import { itemLift } from '../../logic/placement.ts';
import { objects } from '../objects.ts';
import { lootAssetNeeds, lootParticleSeed } from '../loot-residency.ts';

it('preloads nearby loot, shares handles through pickup, and retires and remounts after a fixed step', async () => {
  const refs = collectibleAssetRefs();
  const meshes = Object.fromEntries(Object.entries(refs.meshes).map(([key, value]) => [key, value.$asset]));
  const materials = refs.materials.map(value => value.$asset);
  const make = (uid: string, antique: boolean): GroundItem => ({
    ...plain('heart'), uid, antique, pos: [0, itemLift('heart'), 0], taken: false,
  });
  const a = make('box-0', false), b = make('box-1', true);
  const box = { id: 'box', kind: 'small', pos: [6, 0, 0], opening: createOpening(), contents: [a,b], lid: 0 };
  const state = { position: [0, 0, 0], seed: 1, containers: [box], ground: [] as GroundItem[],
    flyingLoot: [] as { item: GroundItem; from: [number, number, number]; elapsed: number }[] };
  let tick = 1, nextEntity = 0, nextHandle = 0, update!: () => void;
  type Part = { component: unknown; data: { value?: string; parent?: number; pos?: number[] } };
  const entities = new Map<number, Part[]>();
  const handles = new Map<number, string>();
  const loads: string[] = [];
  const disposals: (() => unknown)[] = [];
  const world = {
    getResource: (key: unknown) => key === FixedTime ? { tick } : { delta: 1 / 60 },
    addSystem: (_: unknown, system: { fn: () => void }) => { update = system.fn; return ok(undefined); },
    removeSystem: () => ok(undefined),
    spawn: (...parts: Part[]) => { entities.set(++nextEntity, parts); return ok(nextEntity); },
    despawn: (id: number) => { expect(entities.delete(id)).toBe(true); return ok(undefined); },
    set: (id: number, component: unknown, data: Part['data']) => {
      Object.assign(entities.get(id)!.find(part => part.component === component)!.data, data);
      return ok(undefined);
    },
  };
  const register = (key: string) => { handles.set(++nextHandle, key); return ok(nextHandle); };
  const ctx = { world, salvagePlayer: state, assets: {
    parseGuid: (guid: string) => guid,
    load: async (key: string) => { loads.push(key); return register(key); },
    copy: (handle: number) => register(handles.get(handle)!),
    release: (handle: number) => { expect(handles.delete(handle)).toBe(true); return ok(undefined); },
    update: (handle: number) => { expect(handles.has(handle)).toBe(true); return ok(undefined); },
  }, async effect(run: () => AsyncGenerator<() => unknown>) {
    for await (const dispose of run()) disposals.unshift(dispose);
  } };
  const boxKeys = ['mesh/container/small/body', 'mesh/container/small/lid'];
  await objects.apply(ctx as never, {
    meshes: Object.fromEntries(boxKeys.map(key => [key, key])), materials: [],
    collectibles: { meshes, materials }, itemRadii: { heart: 1 } as never,
  });
  const heart = COLLECTIBLE_BY_ID.heart;
  const modelGuid = meshes[heart.parts[0].model.id];
  const needs = [a,b].flatMap(item => {
    const need = lootAssetNeeds(heart, item.antique, lootParticleSeed(item.uid));
    return [...need.model, ...need.particles];
  });
  expect(loads).toHaveLength(boxKeys.length + new Set(needs).size);
  expect(loads.filter(key => key === modelGuid)).toHaveLength(1);
  const count = (filter: (name: string) => boolean) => [...entities.values()]
    .filter(parts => parts.some(p => p.component === Name && filter(p.data.value!))).length;
  const particles = () => count(name => name.startsWith('fx-cube-'));
  const models = () => count(name => name === heart.parts[0].model.id);
  box.lid = 1;
  state.flyingLoot = [a,b].map(item => ({ item, from: [0, 2, 0], elapsed: 0.2 }));
  update();
  expect(models()).toBe(2);
  expect(particles()).toBe(8);
  const model = [...entities.values()].find(parts => parts.some(p => p.component === Name && p.data.value === heart.parts[0].model.id))!;
  const root = model.find(p => p.component === ChildOf)!.data.parent!;
  expect(entities.get(root)!.find(p => p.component === Transform)!.data.pos![1]).toBeGreaterThan(0);
  state.flyingLoot = [];
  state.ground.push(a,b);
  a.taken = true;
  update();
  expect(models()).toBe(1);
  expect([...handles.values()].filter(key => key === modelGuid)).toHaveLength(1);
  state.position = [21, 0, 0];
  const before = entities.size;
  update();
  update();
  expect(entities.size).toBe(before);
  tick++;
  update();
  expect(before - entities.size).toBe(8);
  for (let i = 0; i < 6; i++) update();
  expect(models()).toBe(0);
  expect(particles()).toBe(0);
  expect(handles.has(root)).toBe(false);
  expect([...handles.values()]).not.toContain(modelGuid);
  expect(count(name => name === 'box-body')).toBe(1);
  state.position = [0, 0, 0];
  for (let i = 0; i < 16; i++) {
    update();
    await Promise.resolve();
    await Promise.resolve();
  }
  expect(models()).toBe(1);
  expect(particles()).toBe(24);
  expect(state.ground.map(item => item.taken)).toEqual([true, false]);
  for (const dispose of disposals) await dispose();
  expect(handles.size).toBe(0);
  expect(models()).toBe(0);
  expect(particles()).toBe(0);
});
