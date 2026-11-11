import { createBoxGeometry } from '@forgeax/engine/geometry';
import { definePack } from '@forgeax/engine/pack/source';
import { ok } from '@forgeax/engine/types';
import { PACKAGE_IDS } from './shared/asset-refs.ts';
export default definePack({
  schemaVersion: '2.0.0', packageId: PACKAGE_IDS.geometry, name: 'Salvage / Whitebox',
  build() {
    const box = createBoxGeometry(1, 1, 1);
    if (!box.ok) return box;
    return ok({ 'mesh/box': box.value });
  },
});
