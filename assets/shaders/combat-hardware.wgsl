#define_import_path salvage_lab::active_hardware
#import forgeax_material::surface_v1::{SurfaceInput, SurfaceData}
#import forgeax_material::parameters::{material}

fn evaluate_surface(input: SurfaceInput) -> SurfaceData {
  let p = input.positionOS;
  let t = input.frameTime;
  let level = material.activity;
  let pigment = input.vertexColor.rgb;
  var emission = vec3<f32>(0.0);
  if (material.effectKind < 0.5) {
    let teeth = 0.5 + 0.5*cos(atan2(p.y,p.z)*14.0 - t*9.0);
    let rim = smoothstep(0.04,0.19,length(p.yz));
    emission = vec3<f32>(1.0,0.11+0.22*teeth,0.012)*level*(0.25+0.75*rim)*(0.62+0.38*teeth);
  } else if (material.effectKind < 1.5) {
    let helix = pow(0.5+0.5*cos(p.z*97.0 + atan2(p.y,p.x)*3.0 - t*11.0),3.0);
    emission = vec3<f32>(0.14,0.68,0.93)*level*(0.25 + 0.75*helix);
  } else if (material.effectKind < 2.5) {
    let pulse = pow(0.5+0.5*cos(p.z*78.0 - t*(4.0+level*5.0)),3.0);
    emission = vec3<f32>(0.1,0.85,0.52)*(0.21 + 0.36*level + 0.33*pulse);
  } else if (material.effectKind < 3.5) {
    emission = vec3<f32>(0.95,0.57,0.19);
  } else if (material.effectKind < 4.5) {
    // 实怪受击 / 击杀白闪：保留体素本色，叠一层白热自发光。
    emission = vec3<f32>(1.0,0.93,0.82)*level;
  } else {
    // 寄居蟹钟壳挡格：冷白金属反光。
    emission = vec3<f32>(0.62,0.82,1.0)*level;
  }
  return SurfaceData(pigment,input.vertexNormalWS,0.0,1.0,emission,1.0,1.0,0.0);
}
