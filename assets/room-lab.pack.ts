import { definePack } from '@forgeax/engine/pack/source';
import { ok, type MeshAsset } from '@forgeax/engine/types';
import { LAB_ROOMS, RoomParts, buildRoom, labReducer } from '../src/data/room-models.ts';
import { meshVoxels } from '../src/logic/voxel-mesh.ts';
import { voxelizeModel } from '../src/logic/voxelize.ts';
import { PACKAGE_IDS } from './shared/asset-refs.ts';
import { SEAM_OVERLAP, voxelMeshAsset } from './voxels.pack.ts';
import { hullPieces, type HullGroup } from '../src/data/freighter-model.ts';
import { ROOM_GROUPS, roomSpecs, makePart, partKey } from '../src/data/freighter-parts.ts';
import type { VoxelModel } from '../src/data/voxel-shapes.ts';

// The inspection rig uses its own A leaf so entering it never constructs the freighter hull.
export function inspectionDoor() {
  const door = new RoomParts('inspection-door');
  door.block([-.0625,0,-.8125],[.0625,2.1875,.8125],'door-leaf');
  for (const sign of [-1,1]) {
    for (const z of [-.53,.53])
      door.bar([sign*.075,.23,z],[sign*.075,1.96,z],.035,'wall-rib');
    door.drum(0,[sign*.09,1.08,0],.125,.04,'marine-brass');
    door.bar([sign*.13,1.08,-.19],[sign*.13,1.08,.19],.035,'marine-brass');
  }
  return door;
}

export function* freighterModels(group:keyof typeof ROOM_GROUPS|HullGroup):Generator<[string,VoxelModel]> {
  if(Object.hasOwn(ROOM_GROUPS,group)){
    for(const id of ROOM_GROUPS[group as keyof typeof ROOM_GROUPS]) for(const spec of roomSpecs(id))
      yield [partKey(spec),makePart(spec).model];
  } else {
    const unique=new Map(hullPieces().filter(p=>p.group===group).map(p=>[p.key,p.parts.model]));
    yield* unique;
  }
}
export function freighterPack(group:keyof typeof ROOM_GROUPS|HullGroup) {
  return definePack({schemaVersion:'2.0.0',packageId:PACKAGE_IDS[group],name:`Salvage / Freighter ${group}`,
    build(){
      const out:Record<string,MeshAsset>={};
      for(const [key,model] of freighterModels(group)){
        const mesh=voxelMeshAsset(meshVoxels(voxelizeModel(model),model.unit*SEAM_OVERLAP));
        if(!mesh.ok) return mesh;
        out[`mesh/${key}`]=mesh.value;
      }
      return ok(out);
    }});
}

export default definePack({
  schemaVersion: '2.0.0', packageId: PACKAGE_IDS.roomLab, name: 'Salvage / S4 room lab',
  build() {
    const out: Record<string,MeshAsset> = {};
    for(const {model} of [...LAB_ROOMS.map(r=>buildRoom(r.id,r.doors)),labReducer(),inspectionDoor()]) {
      const mesh=voxelMeshAsset(meshVoxels(voxelizeModel(model),model.unit*SEAM_OVERLAP));
      if (!mesh.ok) return mesh;
      out[`mesh/${model.id.toLowerCase()}`]=mesh.value;
    }
    return ok(out);
  },
});
