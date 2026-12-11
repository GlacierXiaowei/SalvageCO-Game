#define_import_path salvage_lobby::water
#import forgeax_material::surface_v1::{SurfaceInput, SurfaceData, surfaceEmissionOnly}
#import forgeax_material::parameters::{material}

// Analytic slopes keep the waterline fixed against the steel lip. The wavetrains
// run in metres, so a short moon-pool ripple cannot stretch into an ocean swell.
fn water_slope(p: vec2<f32>, t: f32, scale: f32, speed: f32) -> vec2<f32> {
  let a = vec2<f32>(1.24, 4.71) * scale;
  let b = vec2<f32>(-2.43, 2.16) * scale;
  let c = vec2<f32>(4.12, 8.67) * scale;
  let bend = sin(dot(p,vec2<f32>(0.88,-0.46))*scale + t*speed*0.23);
  let crosswind = sin(dot(p,vec2<f32>(0.49,0.77))*scale - t*speed*0.18);
  let packet = 0.64 + 0.36*bend*crosswind;
  return normalize(a) * (0.077*packet) * cos(dot(a,p) - t*speed + 1.67*bend + crosswind)
       + normalize(b) * 0.053 * cos(dot(b,p) + t*speed*0.72 - 1.42*crosswind)
       + normalize(c) * (0.029*packet) * cos(dot(c,p) - t*speed*1.37 + 1.13*bend);
}

fn evaluate_surface(input: SurfaceInput) -> SurfaceData {
  let p = input.positionWS - material.subCenter;
  let t = input.frameTime;
  let v = normalize(input.viewDirectionWS);
  let toSun = normalize(vec3<f32>(-0.22, 0.24, 0.945));
  var slope: vec2<f32>;
  var pigment: vec3<f32>;
  var reflection: vec3<f32>;
  if (material.pool > 0.5) {
    slope = water_slope(p.xz, t, 2.2, 1.68);
    let n = normalize(vec3<f32>(-slope.x, 1.0, -slope.y));
    let ray = reflect(-v, n);
    let up = max(ray.y, 0.08);
    // Intersect the reflected ray with a soft ellipsoid around the hanging hull.
    let axis = vec3<f32>(3.65, 0.83, 1.05);
    let origin = p / axis;
    let dir = ray / axis;
    let travel = max(0.0, -dot(origin, dir) / dot(dir, dir));
    let hull = 1.0 - smoothstep(0.71, 1.14, length(origin + travel * dir));
    let ceiling = p.xz + ray.xz * ((8.34 - input.positionWS.y) / up);
    let lampPos = abs(ceiling - vec2<f32>(sign(ceiling.x) * 4.0, 1.875));
    let strip = (1.0 - smoothstep(0.10, 0.31, lampPos.x)) * (1.0 - smoothstep(0.94, 1.28, lampPos.y));
    let lip = p.xz + ray.xz * ((0.15 - input.positionWS.y) / up);
    let lipStripe = 1.0 - smoothstep(0.025, 0.105, abs(abs(lip.x) - 6.0));
    let rim = lipStripe * (1.0 - smoothstep(3.3, 3.55, abs(lip.y)));
    let opening = smoothstep(0.06, 0.82, ray.z) * (1.0 - smoothstep(0.18, 0.72, ray.y));
    reflection = mix(vec3<f32>(0.12, 0.40, 0.72), vec3<f32>(0.42, 0.74, 0.97), opening);
    reflection = mix(reflection, vec3<f32>(0.18, 0.25, 0.34), hull * 0.16 + rim * 0.10);
    reflection += vec3<f32>(0.16, 0.32, 0.50) * strip;
    let crest = smoothstep(0.015, 0.11, slope.y);
    let trough = smoothstep(0.01, 0.11, -slope.y);
    let sunGlint = pow(max(dot(ray, toSun), 0.0), 48.0) * smoothstep(-0.2, 0.6, p.z);
    pigment = mix(vec3<f32>(0.085, 0.45, 0.78), vec3<f32>(0.036, 0.24, 0.56), trough);
    pigment = mix(pigment, vec3<f32>(0.26, 0.68, 0.94), crest * 0.72);
    pigment += vec3<f32>(0.72, 0.90, 1.0) * (crest * crest * 0.24);
    reflection += vec3<f32>(0.82, 0.90, 0.96) * (sunGlint * 0.26);
  } else {
    let warp = vec2<f32>(sin(p.z * 0.29 + p.x * 0.09 + t * 0.10), cos(p.x * 0.23 - p.z * 0.11 - t * 0.12));
    slope = water_slope(p.xz + 2.3 * warp, t, 0.27, 0.78) * 1.15 + water_slope(p.zx + warp, t, 1.23, 1.21) * 0.31;
    let offshore = normalize(vec3<f32>(-slope.x, 1.0, -slope.y));
    let ray = reflect(-v, offshore);
    let dist = clamp(length(p.xz) / 90.0, 0.0, 1.0);
    let sky = mix(vec3<f32>(0.42, 0.74, 0.96), vec3<f32>(0.14, 0.44, 0.78), clamp(ray.y, 0.0, 1.0));
    let skyStreak = smoothstep(-0.10, 0.13, slope.y);
    let sunGlint = pow(max(dot(ray, toSun), 0.0), 40.0);
    reflection = sky * (0.86 + 0.24 * skyStreak) + vec3<f32>(0.82, 0.90, 0.96) * (sunGlint * 0.28);
    let crest = smoothstep(0.02, 0.12, slope.x + slope.y * 0.5);
    let deepBlue = mix(vec3<f32>(0.055, 0.34, 0.68), vec3<f32>(0.024, 0.17, 0.46), dist);
    pigment = mix(deepBlue, vec3<f32>(0.22, 0.62, 0.90), crest * 0.64) + vec3<f32>(0.68, 0.88, 0.99) * (crest * crest * 0.20);
  }
  let normal = normalize(vec3<f32>(-slope.x, 1.0, -slope.y));
  let grazing = pow(1.0 - clamp(dot(normal, v), 0.0, 1.0), 3.0);
  let weight = mix(0.32, 0.64, grazing);
  return surfaceEmissionOnly(input, mix(pigment, reflection, weight), 1.0);
}
