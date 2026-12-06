#define_import_path salvage_lab::collectible_surface
#import forgeax_material::surface_v1::{SurfaceInput, SurfaceData}
#import forgeax_material::parameters::{material}
#import salvage_lab::collectible_palette::{gradeColor, gradeRim}

// Collectible body: keeps matte / metal / gloss response (material.kind 0/1/2) and adds
// a uniform self-lit floor plus a soft grade-coloured Fresnel rim, so every side stays readable in dark water.
fn evaluate_surface(input: SurfaceInput) -> SurfaceData {
  let base = input.vertexColor.rgb;
  let n = normalize(input.vertexNormalWS);
  let v = normalize(input.viewDirectionWS);
  let g = material.grade;
  var metallic = 0.0;
  var roughness = 0.94;
  if (material.kind > 1.5) {
    metallic = 0.04;
    roughness = 0.16;
  } else if (material.kind > 0.5) {
    metallic = 0.72;
    roughness = 0.32;
  }
  let breath = 0.94 + 0.06 * sin(input.frameTime * 1.6 + g);
  let rim = pow(1.0 - abs(dot(n, v)), 2.2);
  let floorGlow = (0.24 + 0.02 * g) * (1.0 + 0.6 * metallic);
  let emissive = (base * floorGlow + gradeColor(g) * gradeRim(g) * rim) * breath;
  return SurfaceData(base, n, metallic, roughness, emissive, 1.0, 1.0, 0.0);
}
