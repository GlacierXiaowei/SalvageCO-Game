#define_import_path salvage_lab::collectible_fx
#import forgeax_material::surface_v1::{SurfaceInput, SurfaceData, surfaceEmissionOnly}
#import forgeax_material::parameters::{material}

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

// Grade index: 0 white, 1 blue, 2 purple, 3 gold, 4 red (same order as GRADES in src/view/collectible-fx.ts).
// Only the particles use grade colour now; the body glow is the same for every grade.
fn gradeColor(g: f32) -> vec3<f32> {
  if (g < 0.5) { return vec3<f32>(0.82, 0.94, 1.0); }   // clear ice white
  if (g < 1.5) { return vec3<f32>(0.0, 0.52, 1.0); }    // electric sea blue
  if (g < 2.5) { return vec3<f32>(0.64, 0.06, 1.0); }   // vivid violet
  if (g < 3.5) { return vec3<f32>(1.0, 0.70, 0.0); }    // saturated gold
  return vec3<f32>(1.0, 0.02, 0.05);                    // pure crimson
}

fn evaluate_surface(input: SurfaceInput) -> SurfaceData {
  let color = gradeColor(material.grade);
  let env = lifeEnvelope(material.clock, input.vertexColor);
  if (material.mode < 0.5) {
    return surfaceEmissionOnly(input, mix(color, vec3<f32>(1.0), 0.12) * 1.35, env);
  }
  let soft = 0.6 + 0.4 * abs(dot(normalize(input.vertexNormalWS), normalize(input.viewDirectionWS)));
  return surfaceEmissionOnly(input, color * 1.25, 0.5 * soft * env);
}
