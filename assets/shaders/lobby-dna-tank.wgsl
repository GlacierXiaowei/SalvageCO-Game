#define_import_path salvage_lobby::dna_tank
#import forgeax_material::surface_v1::{SurfaceInput, SurfaceData, surfaceEmissionOnly}
#import forgeax_material::parameters::{material}

fn evaluate_surface(input: SurfaceInput) -> SurfaceData {
  let n = normalize(input.vertexNormalWS);
  let v = normalize(input.viewDirectionWS);
  let fresnel = pow(1.0 - clamp(abs(dot(n, v)), 0.0, 1.0), 2.1);

  // Vertical emitter glow near the top and bottom collars of the tank.
  let y = clamp(input.uv0.y, 0.0, 1.0);
  let endGlow = pow(1.0 - smoothstep(0.0, 0.24, y), 1.6)
              + pow(smoothstep(0.76, 1.0, y), 1.6);

  // Slow rising cyan micro-bubbles suspended inside the containment cylinder.
  let theta = input.uv0.x * 6.2831853;
  let t = input.frameTime;
  let b1 = pow(max(0.0, sin(theta * 11.0 + y * 19.0 - t * 1.15) * cos(theta * 7.0 - y * 29.0 + t * 0.85)), 4.0);
  let b2 = pow(max(0.0, cos(theta * 17.0 - y * 37.0 + t * 1.45) * sin(theta * 5.0 + y * 23.0 - t * 0.65)), 5.0);
  let bubbles = clamp(b1 * 0.65 + b2 * 0.85, 0.0, 1.0);

  let deepCyan = vec3<f32>(0.04, 0.48, 0.78);
  let brightCyan = vec3<f32>(0.38, 0.92, 1.00);
  let color = mix(deepCyan, brightCyan, clamp(fresnel * 0.70 + endGlow * 0.55 + bubbles * 0.50, 0.0, 1.0));
  let alpha = clamp(0.18 + fresnel * 0.34 + endGlow * 0.20 + bubbles * 0.16, 0.0, 0.72);
  return surfaceEmissionOnly(input, color * material.glow, alpha);
}
