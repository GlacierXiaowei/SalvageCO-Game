#define_import_path salvage_lab::collectible_surface
#import forgeax_material::surface_v1::{SurfaceInput, SurfaceData}
#import forgeax_material::parameters::{material}

// Collectible body, identical for every grade: matte / metal / gloss response (material.kind 0/1/2),
// a 360° self-lit floor in the body's own pigment, and a Fresnel rim.
// lampDim scales only the lit albedo (headlamp on in a dive -> HEADLAMP.surfaceDim.item); the self-lit floor and rim stay.
fn evaluate_surface(input: SurfaceInput) -> SurfaceData {
  let base = input.vertexColor.rgb;
  let n = normalize(input.vertexNormalWS);
  let v = normalize(input.viewDirectionWS);
  var metallic = 0.0;
  var roughness = 0.94;
  var lift = 0.35;
  if (material.kind > 1.5) {
    metallic = 0.04;
    roughness = 0.24;
  } else if (material.kind > 0.5) {
    metallic = 0.72;
    roughness = 0.32;
    lift = 0.22;
  }
  let rimMask = pow(1.0 - abs(dot(n, v)), 2.3);
  let rimColor = min(base * 2.4 + vec3<f32>(0.04), vec3<f32>(1.0)) * 0.30;
  let emissive = base * lift + rimColor * rimMask;
  return SurfaceData(base * material.lampDim, n, metallic, roughness, emissive, 1.0, 1.0, 0.0);
}
