import type { Context } from '@forgeax/engine/plugin';
import type { AssetHandle } from '@forgeax/engine/types';
import type { Collectible } from '../data/collectible-models.ts';
import { collectiblePartMaterials, collectibleParticles, ITEM_MATS, LIFE_VARIANTS, type ItemRefs } from './collectible-fx.ts';

type Assets = NonNullable<Context['assets']>;
type Entry = { refs: number; pending: Promise<void> };
const LOAD_CONCURRENCY = 4;

export function lootAssetNeeds(item: Collectible, antique: boolean, seed: number) {
  const meshes = item.parts.map(part => part.model.id);
  const materials = item.parts.flatMap(collectiblePartMaterials);
  const particles = collectibleParticles(item.grade, antique, seed);
  return {
    model: [...new Set([...meshes, ...materials])],
    particles: [...new Set(particles.flatMap(p => [p.mesh, p.material]))],
  };
}

export function lootParticleSeed(uid: string): number {
  let hash = 0;
  for (let i = 0; i < uid.length; i++) hash = (Math.imul(hash, 31) + uid.charCodeAt(i)) >>> 0;
  return hash % LIFE_VARIANTS;
}

export function createLootResidency(assets: Assets, catalog: ItemRefs) {
  const meshes = new Map<string, AssetHandle<'mesh'>>();
  const materials = new Map<string, AssetHandle<'material'>>();
  const materialGuids = new Map(ITEM_MATS.map((key, i) => [key, catalog.materials[i]]));
  const entries = new Map<string, Entry>();
  let loading = 0, clock = 0, lampDim = 1;
  let failure: { error: unknown } | undefined;

  function release(key: string) {
    const mesh = meshes.get(key), material = materials.get(key);
    if (mesh !== undefined) {
      assets.release(mesh).unwrap();
      meshes.delete(key);
    } else if (material !== undefined) {
      assets.release(material).unwrap();
      materials.delete(key);
    }
    entries.delete(key);
  }

  async function load(key: string, entry: Entry) {
    try {
      const materialGuid = materialGuids.get(key);
      if (materialGuid === undefined) {
        const handle = (await assets.load(assets.parseGuid(catalog.meshes[key]), 'mesh')).unwrap();
        meshes.set(key, handle);
      } else {
        const source = (await assets.load(assets.parseGuid(materialGuid), 'material')).unwrap();
        if (entry.refs === 0 || key === 'item-glow' || key === 'item-translucent') {
          materials.set(key, source);
        } else {
          try {
            const copy = assets.copy(source).unwrap();
            materials.set(key, copy);
            assets.update(copy, { values: key.startsWith('item-lit-') ? { lampDim } : { clock } }).unwrap();
          } finally {
            assets.release(source).unwrap();
          }
        }
      }
    } finally {
      loading--;
      if (entry.refs === 0) release(key);
    }
  }

  function start(key: string, refs: number) {
    loading++;
    const entry = { refs, pending: Promise.resolve() };
    entries.set(key, entry);
    entry.pending = load(key, entry);
    return entry.pending;
  }

  const isReady = (key: string) => meshes.has(key) || materials.has(key);
  function counts(keys: Iterable<string>) {
    const refs = new Map<string, number>();
    for (const key of keys) refs.set(key, (refs.get(key) ?? 0) + 1);
    return refs;
  }
  function clear() {
    for (const [key, entry] of entries) {
      entry.refs = 0;
      if (isReady(key)) release(key);
    }
  }

  return {
    meshes, materials, clear,
    ready: (keys: readonly string[]) => keys.every(isReady),
    async prime(keys: Iterable<string>, onLoad: () => void) {
      const queue = counts(keys).entries();
      const results = await Promise.allSettled(Array.from({ length: LOAD_CONCURRENCY }, async () => {
        for (const [key, refs] of queue) {
          await start(key, refs);
          onLoad();
        }
      }));
      for (const result of results) if (result.status === 'rejected') throw result.reason;
    },
    sync(keys: Iterable<string>) {
      if (failure) throw failure.error;
      const refs = counts(keys);
      for (const [key, entry] of entries) {
        entry.refs = refs.get(key) ?? 0;
        // Material copies belong to the scene. Only meshes follow the nearby loot set.
        if (!entry.refs && meshes.has(key)) release(key);
      }
      for (const [key, count] of refs) {
        if (loading >= LOAD_CONCURRENCY) break;
        if (entries.has(key)) continue;
        void start(key, count).catch(error => { failure = { error }; });
      }
    },
    tick(time: number, dim: number) {
      clock = time;
      const changed = Math.abs(dim - lampDim) >= 1e-3;
      if (changed) lampDim = dim;
      for (const [key, handle] of materials) {
        if (key.startsWith('item-lit-')) {
          if (changed) assets.update(handle, { values: { lampDim } }).unwrap();
        } else if (key !== 'item-glow' && key !== 'item-translucent') {
          assets.update(handle, { values: { clock } }).unwrap();
        }
      }
    },
    async dispose() {
      const pending = [...entries.values()].map(entry => entry.pending);
      clear();
      await Promise.allSettled(pending);
    },
  };
}
