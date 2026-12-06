#define_import_path salvage_lab::collectible_fx
#import forgeax_material::surface_v1::{SurfaceInput, SurfaceData, surfaceEmissionOnly}
#import forgeax_material::parameters::{material}
#import salvage_lab::collectible_palette::{gradeColor, rainbow}

// Voxel particle cubes only. material.mode: 0 grade cube spark | 1 grade soft mist cube
// 2 antique rainbow cube spark | 3 antique rainbow soft mist cube.
fn evaluate_surface(input: SurfaceInput) -> SurfaceData {
  let t = input.frameTime;
  let mode = material.mode;
  let color = gradeColor(material.grade);
  let hue = fract(t * 0.35 + input.positionWS.y * 3.0 + input.positionWS.x * 1.7);
  let soft = 0.6 + 0.4 * abs(dot(normalize(input.vertexNormalWS), normalize(input.viewDirectionWS)));
  if (mode < 0.5) {
    return surfaceEmissionOnly(input, mix(color, vec3<f32>(1.0), 0.12) * 1.35, 1.0);
  }
  if (mode < 1.5) {
    return surfaceEmissionOnly(input, color * 1.25, 0.46 * soft);
  }
  if (mode < 2.5) {
    return surfaceEmissionOnly(input, rainbow(hue) * 1.4, 1.0);
  }
  return surfaceEmissionOnly(input, rainbow(hue) * 1.3, 0.44 * soft);
}
