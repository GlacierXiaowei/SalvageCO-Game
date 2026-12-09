#define_import_path salvage_lab::collectible_palette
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

fn rainbow(h: f32) -> vec3<f32> {
  return vec3<f32>(0.5) + 0.5 * cos(6.2831853 * (vec3<f32>(h) + vec3<f32>(0.0, 0.3333, 0.6667)));
}

fn evaluate_surface(input: SurfaceInput) -> SurfaceData {
  let t = material.clock;
  let hue = fract(t * 0.35 + input.positionWS.y * 3.0 + input.positionWS.x * 1.7);
  let env = lifeEnvelope(t, input.vertexColor);
  if (material.mode < 2.5) {
    return surfaceEmissionOnly(input, rainbow(hue) * 1.4, env);
  }
  let soft = 0.6 + 0.4 * abs(dot(normalize(input.vertexNormalWS), normalize(input.viewDirectionWS)));
  return surfaceEmissionOnly(input, rainbow(hue) * 1.3, 0.48 * soft * env);
}
