import type { EntityHandle, World } from '@forgeax/engine/ecs';
import { createMeshBuilder } from '@forgeax/engine/geometry';
import type { EngineContextServices } from '@forgeax/engine/plugin';
import { Camera, MeshFilter, MeshRenderer, Points, PointShapeValue, PointSizeUnitsValue } from '@forgeax/engine/render';
import { ChildOf, Name, Transform } from '@forgeax/engine/scene';
import type { AssetHandle } from '@forgeax/engine/types';

type Assets = NonNullable<EngineContextServices['assets']>;
type Mesh = AssetHandle<'mesh'>;
type Material = AssetHandle<'material'>;

export const DIVE_CAMERA_PHASE = 'salvage/dive-camera-phase';
export type SceneCameraPhase = 'warming' | 'ready';

type Sample = { name: string; mesh: Mesh; materials: readonly Material[]; points?: true };

export class DiveRenderWarmup {
  private samples: Sample[] = [];
  private pointMesh?: Mesh;
  private far?: { live: number; tagged: number };

  constructor(private world: World, private assets: Assets, private camera: EntityHandle) {}

  mesh(name: string, mesh: Mesh, materials: readonly Material[]): void {
    this.samples.push({ name, mesh, materials });
  }

  points(name: string, material: Material): void {
    // Same vertex layout and topology as the live point pools. An opaque,
    // nonzero point avoids moving the real emitters or touching their buffers.
    this.pointMesh ??= this.assets.create(createMeshBuilder({
      attributes: { position: new Float32Array(3), color: new Float32Array([1, 1, 1, 1]), uv1: new Float32Array([0.06, 0]) },
      submeshes: [{ topology: 'point-list' }],
    }).build().unwrap()).unwrap();
    this.samples.push({ name, mesh: this.pointMesh, materials: [material], points: true });
  }

  tagCamera(): void {
    const far = this.world.get(this.camera, Camera).unwrap().far;
    if (far === this.far?.tagged) return;
    const tagged = Math.floor(far) + 0.125;
    this.far = { live: far, tagged };
    this.world.set(this.camera, Camera, { far: tagged }).unwrap();
  }

  private report(phase: SceneCameraPhase): void {
    this.world.getResource<(phase: SceneCameraPhase) => void>(DIVE_CAMERA_PHASE)(phase);
  }

  draw(): () => void {
    const { world, camera } = this;
    const entities: EntityHandle[] = [];
    const clean = () => {
      for (const entity of entities) world.despawn(entity).unwrap();
      if (this.far && world.hasComponent(camera, Camera)
        && world.get(camera, Camera).unwrap().far === this.far.tagged) {
        world.set(camera, Camera, { far: this.far.live }).unwrap();
      }
    };
    try {
      this.tagCamera();
      for (const [i, sample] of this.samples.entries()) {
        const pos: [number, number, number] = [(i % 8 - 3.5) * 0.075, (Math.floor(i / 8) - 2) * 0.075, -1.35];
        const scale = sample.points ? 1 : 0.06;
        entities.push(world.spawn(
          { component: Name, data: { value: `dive-warmup/${sample.name}` } },
          { component: ChildOf, data: { parent: camera } },
          { component: Transform, data: { pos, scale: [scale, scale, scale] } },
          { component: MeshFilter, data: { assetHandle: sample.mesh } },
          { component: MeshRenderer, data: { materials: [...sample.materials] } },
          ...(sample.points ? [{
            component: Points,
            data: { size: 1, sizeUnits: PointSizeUnitsValue.world, shape: PointShapeValue.square },
          }] : []),
        ).unwrap());
      }
    } catch (error) {
      clean();
      throw error;
    }
    this.report('warming');
    return () => {
      clean();
      this.report('ready');
    };
  }

  dispose(): void {
    this.samples.length = 0;
    if (this.pointMesh !== undefined) {
      this.assets.release(this.pointMesh).unwrap();
      this.pointMesh = undefined;
    }
  }
}

declare module '@forgeax/engine/plugin' {
  interface EngineContextServices {
    diveRenderWarmup?: DiveRenderWarmup;
  }
}
