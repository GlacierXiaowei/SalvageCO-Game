#define_import_path salvage_lab::collectible_surface
#import forgeax_material::surface_v1::{SurfaceInput, SurfaceData}
#import forgeax_material::parameters::{material}
#import salvage_lab::collectible_palette::{gradeColor, gradeRim}

// Collectible body: matte / metal / gloss response (material.kind 0/1/2) plus a 360° self-lit floor
// in the body's own pigment and a pure grade-coloured Fresnel rim. No white is mixed in.
fn evaluate_surface(input: SurfaceInput) -> SurfaceData {
  let base = input.vertexColor.rgb;
  let n = normalize(input.vertexNormalWS);
  let v = normalize(input.viewDirectionWS);
  let g = material.grade;
  var metallic = 0.0;
  var roughness = 0.94;
  if (material.kind > 1.5) {
    metallic = 0.04;
    roughness = 0.24;
  } else if (material.kind > 0.5) {
    metallic = 0.72;
    roughness = 0.32;
  }
  let rim = pow(1.0 - abs(dot(n, v)), 2.3);
  // 22% self-lit floor on matte/gloss, ~13.5% on metal so specular contrast survives.
  let lift = 0.22 * (1.0 - 0.53 * metallic);
  let emissive = base * lift + gradeColor(g) * gradeRim(g) * rim;
  return SurfaceData(base, n, metallic, roughness, emissive, 1.0, 1.0, 0.0);
}
