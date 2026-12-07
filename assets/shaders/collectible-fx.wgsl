#define_import_path salvage_lab::collectible_fx
#import forgeax_material::surface_v1::{SurfaceInput, SurfaceData, surfaceEmissionOnly}
#import forgeax_material::parameters::{material}
#import salvage_lab::collectible_palette::{gradeColor, rainbow}

// Voxel particle cubes only. material.mode: 0 grade cube spark | 1 grade soft mist cube
// 2 antique rainbow cube spark | 3 antique rainbow soft mist cube.
//
// material.clock is the CPU animation clock (updated every frame by the plugin), so the alpha envelope below
// and the CPU re-seating in src/view/collectible-fx.ts always share one timeline.
// Every particle mesh carries its own life cycle in the vertex colour: r = phase (0..1), g = period selector.
// Keep PERIOD_MIN / PERIOD_SPAN identical to cubeLife() in src/view/collectible-fx.ts, which re-seats the cube
// (new angle / radius / height) at the exact moment this envelope is zero.
const PERIOD_MIN: f32 = 3.4;
const PERIOD_SPAN: f32 = 2.2;

// 0 -> fade in over the first quarter -> hold -> smooth fade back to 0 at the end of the cycle.
fn lifeEnvelope(time: f32, c: vec4<f32>) -> f32 {
  let period = PERIOD_MIN + PERIOD_SPAN * c.g;
  let life = fract(time / period + c.r);
  return smoothstep(0.0, 0.25, life) * (1.0 - smoothstep(0.6, 1.0, life));
}

fn evaluate_surface(input: SurfaceInput) -> SurfaceData {
  let t = material.clock;
  let mode = material.mode;
  let color = gradeColor(material.grade);
  let hue = fract(t * 0.35 + input.positionWS.y * 3.0 + input.positionWS.x * 1.7);
  let soft = 0.6 + 0.4 * abs(dot(normalize(input.vertexNormalWS), normalize(input.viewDirectionWS)));
  let env = lifeEnvelope(t, input.vertexColor);
  if (mode < 0.5) {
    return surfaceEmissionOnly(input, mix(color, vec3<f32>(1.0), 0.12) * 1.35, env);
  }
  if (mode < 1.5) {
    return surfaceEmissionOnly(input, color * 1.25, 0.5 * soft * env);
  }
  if (mode < 2.5) {
    return surfaceEmissionOnly(input, rainbow(hue) * 1.4, env);
  }
  return surfaceEmissionOnly(input, rainbow(hue) * 1.3, 0.48 * soft * env);
}
