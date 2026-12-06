#define_import_path salvage_lab::collectible_surface
#import forgeax_material::surface_v1::{SurfaceInput, SurfaceData}
#import forgeax_material::parameters::{material}
#import salvage_lab::collectible_palette::{gradeColor, gradeRim}

// Restrained lit variant: same matte / metal / gloss response as the stock item materials (material.kind 0/1/2),
// plus a small body-coloured lift on the dark side and a faint grade-tinted outline. Never washes the pigment out.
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
  let rim = pow(1.0 - abs(dot(n, v)), 3.0);
  let lift = 0.07 * (1.0 - 0.5 * metallic);
  let emissive = base * lift + gradeColor(g) * gradeRim(g) * rim;
  return SurfaceData(base, n, metallic, roughness, emissive, 1.0, 1.0, 0.0);
}
