#define_import_path salvage_lab::pressure_shell
#import forgeax_material::surface_v1::{SurfaceInput, SurfaceData, surfaceEmissionOnly}
#import forgeax_material::parameters::{material}

// Standard's final blended writer applies translucent_fog once. This slot supplies its unfogged radiance.
fn evaluate_surface(input: SurfaceInput) -> SurfaceData {
  let uv = input.uv0;
  let t = input.frameTime;
  let rim = pow(1.0 - abs(dot(input.vertexNormalWS, input.viewDirectionWS)), 2.0);
  if (material.effectKind < 0.5) {
    // Water hammer: crest rings chase along the widening cone.
    let ring = pow(0.5 + 0.5*cos(uv.y*34.0 + t*26.0), 9.0);
    let flutes = pow(0.5 + 0.5*cos(uv.x*81.68 + uv.y*4.0), 5.0);
    return surfaceEmissionOnly(input, vec3<f32>(0.34,0.81,0.95), 0.05 + 0.66*ring + 0.19*flutes);
  }
  if (material.effectKind < 1.5) {
    // A travelling ring comb keeps the field visible after the first broad wavefront.
    let crest = pow(0.5 + 0.5*cos(uv.y*37.7 - t*10.0), 7.0);
    return surfaceEmissionOnly(input, mix(vec3<f32>(0.15,0.44,0.77),vec3<f32>(0.62,0.97,1.0),crest), 0.025 + rim*0.34 + crest*0.29);
  }
  // Offset rows of pressure armour tiles; only the seams and grazing edges glow.
  let row = floor(uv.y*10.0);
  let cell = abs(fract(vec2<f32>(uv.x*12.0 + 0.5*(row%2.0), uv.y*10.0)) - 0.5);
  let seam = smoothstep(0.42,0.49,max(cell.x,cell.y));
  let glint = pow(0.5+0.5*cos(uv.y*6.283 - t*2.1),8.0);
  return surfaceEmissionOnly(input, mix(vec3<f32>(0.05,0.35,0.5),vec3<f32>(0.48,0.94,0.96),seam), 0.045 + 0.45*seam + 0.26*rim + 0.12*glint);
}
