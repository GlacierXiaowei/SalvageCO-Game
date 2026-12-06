#define_import_path salvage_lab::collectible_fx
#import forgeax_material::surface_v1::{SurfaceInput, SurfaceData, surfaceEmissionOnly}
#import forgeax_material::parameters::{material}
#import salvage_lab::collectible_palette::{gradeColor, gradeGlow, rainbow}

// material.mode: 0 centre halo (unit sphere) | 1 rising short tail (unit open taper, y 0..1)
// 2 antique rainbow halo | 3 antique rainbow cube | 4 grade-coloured cube spark | 5 grade-coloured soft mist cube.
fn evaluate_surface(input: SurfaceInput) -> SurfaceData {
  let t = input.frameTime;
  let g = material.grade;
  let mode = material.mode;
  let p = input.positionOS;
  let v = normalize(input.viewDirectionWS);
  let color = gradeColor(g);
  let glow = gradeGlow(g);
  if (mode < 0.5) {
    // Sphere shell: bright centre, silhouette fades to exactly zero. High grades add a wide outer lobe.
    let n = normalize(input.objectToWorld * normalize(p));
    let c = abs(dot(n, v));
    let inner = pow(c, 2.2);
    let outer = pow(c, 1.15) * step(1.5, g) * 0.35;
    let breath = 0.88 + 0.12 * sin(t * 1.7 + g * 1.3);
    return surfaceEmissionOnly(input, color * 1.1, glow * (inner + outer) * breath);
  }
  if (mode < 1.5) {
    let h = clamp(p.y, 0.0, 1.0);
    let n = normalize(input.objectToWorld * normalize(vec3<f32>(p.x, 0.0, p.z) + vec3<f32>(0.0001, 0.0, 0.0)));
    let edge = pow(abs(dot(n, v)), 1.6);
    let rise = smoothstep(0.0, 0.18, h) * pow(1.0 - h, 1.5);
    let flow = 0.82 + 0.18 * sin(h * 14.0 - t * 2.2 + g);
    return surfaceEmissionOnly(input, color * 1.15, glow * 1.2 * edge * rise * flow);
  }
  if (mode < 2.5) {
    let n = normalize(input.objectToWorld * normalize(p));
    let c = abs(dot(n, v));
    let hue = fract(t * 0.16 + atan2(n.z, n.x) * 0.15915 + n.y * 0.35);
    return surfaceEmissionOnly(input, rainbow(hue) * 1.1, 0.50 * pow(c, 1.5) * (0.9 + 0.1 * sin(t * 1.3)));
  }
  if (mode < 3.5) {
    let hue = fract(t * 0.45 + input.positionWS.y * 3.0 + input.positionWS.x * 1.7);
    return surfaceEmissionOnly(input, rainbow(hue) * 1.2, 0.92);
  }
  if (mode < 4.5) {
    return surfaceEmissionOnly(input, mix(color, vec3<f32>(1.0), 0.35) * 1.15, 0.92);
  }
  let n = normalize(input.objectToWorld * normalize(p));
  let soft = 0.45 + 0.55 * abs(dot(n, v));
  return surfaceEmissionOnly(input, mix(color, vec3<f32>(1.0), 0.45), 0.20 * soft);
}
