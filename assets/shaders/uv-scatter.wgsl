#define_import_path salvage_lab::uv_scatter
#import forgeax_material::surface_v1::{SurfaceInput, SurfaceData, surfaceEmissionOnly}
#import forgeax_material::parameters::{material}

// Soft underwater volumetric scatter beneath safe-room UV strip lamps.
// Brightest right under the tube, decaying smoothly to 0 both downward and at grazing silhouette angles.
fn evaluate_surface(input: SurfaceInput) -> SurfaceData {
  let v = clamp(input.uv0.y, 0.0, 1.0);
  let n = normalize(input.vertexNormalWS);
  let view = normalize(input.viewDirectionWS);
  // Grazing-angle fade eliminates hard curtain/silhouette edges from every viewing angle.
  let facing = pow(abs(dot(n, view)), 1.65);
  // Smooth entry near the lamp housing and soft quadratic decay down into the room.
  let topSoft = smoothstep(0.0, 0.09, v);
  let downFade = pow(1.0 - v, 2.2);
  let shimmer = 0.94 + 0.06 * sin(input.frameTime * 1.4 + input.uv0.x * 6.2831853);
  let alpha = facing * topSoft * downFade * shimmer * material.strength;
  // Deep pure UV purple so additive blending stays rich violet without washing out to pink/white.
  let col = vec3<f32>(0.22, 0.03, 0.96);
  return surfaceEmissionOnly(input, col, alpha);
}
