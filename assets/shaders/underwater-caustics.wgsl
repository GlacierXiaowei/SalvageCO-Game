#define_import_path salvage_underwater::caustics
#import forgeax_material::surface_v1::{SurfaceInput, SurfaceData}
#import forgeax_material::parameters::{material}

// 水下焦散：只在船外露天表面叠一层稀疏、缓慢流动的淡青蓝波纹。
// 底色仍是体素顶点色，PBR 保持全哑光（metallic 0 / roughness 1）；
// causticsStrength <= 0.001（?caustics=0、大厅、船内、夜视仪）时直接返回基线结果，不做任何波纹计算。

// 大尺度单网脊线 + 低频漂移包络：相比密铺网格把光斑数量压掉 80% 以上，只留零散柔和的流动光斑。
fn caustic_plane(p: vec2<f32>, t: f32) -> f32 {
  let m1 = 0.5 + 0.5 * sin(p.x * 0.55 + p.y * 0.37 + t * 0.14);
  let m2 = 0.5 + 0.5 * cos(p.y * 0.61 - p.x * 0.43 - t * 0.11);
  let poolMask = smoothstep(0.28, 0.72, m1 * m2);
  if (poolMask <= 0.001) {
    return 0.0;
  }
  var q = p;
  q = q + 0.40 * vec2<f32>(sin(q.y * 1.45 + t * 0.42), cos(q.x * 1.55 - t * 0.36));
  let a = 1.0 - abs(sin(q.x * 2.1 + q.y * 0.95 + t * 0.30));
  let b = 1.0 - abs(sin(q.y * 2.3 - q.x * 0.75 - t * 0.26));
  let ridge = smoothstep(0.40, 0.94, a * b);
  return ridge * ridge * poolMask;
}

fn evaluate_surface(input: SurfaceInput) -> SurfaceData {
  let pigment = input.vertexColor.rgb;
  let strength = clamp(material.causticsStrength, 0.0, 1.0);
  if (strength <= 0.001) {
    return SurfaceData(pigment, input.vertexNormalWS, 0.0, 1.0, vec3<f32>(0.0), 1.0, 1.0, 0.0);
  }
  let t = input.frameTime;
  let p = input.positionWS;
  let n = input.vertexNormalWS;

  // 世界空间三向投影（约 2.6m 单元尺度）：波纹跨体素块连续且分布稀疏。
  var w = pow(abs(n), vec3<f32>(4.0));
  w = w / max(w.x + w.y + w.z, 1e-4);
  let ripple =
    caustic_plane(p.zx * 0.55, t) * w.y +
    caustic_plane(p.zy * 0.55 + vec2<f32>(3.1, 1.7), t) * w.x +
    caustic_plane(p.xy * 0.55 + vec2<f32>(7.3, 5.2), t) * w.z;

  // 光从水面来：朝上的面最亮，侧面减半，朝下的面只剩一点。
  let lit = mix(0.15, 1.0, smoothstep(-0.35, 0.65, n.y));

  // 淡青蓝，并混入一部分表面本色，避免像一层漂浮的荧光贴图。
  let tint = mix(pigment, vec3<f32>(0.30, 0.78, 0.95), 0.6);
  let emission = tint * ripple * lit * strength * 0.17;
  return SurfaceData(pigment, n, 0.0, 1.0, emission, 1.0, 1.0, 0.0);
}
