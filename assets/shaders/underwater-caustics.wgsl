#define_import_path salvage_underwater::caustics
#import forgeax_material::surface_v1::{SurfaceInput, SurfaceData}
#import forgeax_material::parameters::{material}

// 水下焦散：只在船外露天表面叠一层很淡、很慢的青蓝色流动波纹。
// 底色仍是体素顶点色，PBR 保持全哑光（metallic 0 / roughness 1）；
// causticsStrength <= 0.001（?caustics=0、大厅、船内、夜视仪）时直接返回基线结果，不做任何波纹计算。

// 一层被正弦扭曲的脊线网：1 - |sin| 的交叉处形成细亮线，再取幂收窄，慢速漂移。
fn caustic_plane(p: vec2<f32>, t: f32) -> f32 {
  var q = p;
  q = q + 0.34 * vec2<f32>(sin(q.y * 1.7 + t * 0.55), cos(q.x * 1.9 - t * 0.47));
  let a = 1.0 - abs(sin(q.x * 2.3 + q.y * 1.1 + t * 0.38));
  let b = 1.0 - abs(sin(q.y * 2.7 - q.x * 0.8 - t * 0.33));
  let c = 1.0 - abs(sin((q.x + q.y) * 1.6 + t * 0.29));
  return pow(a * b, 2.2) * 0.75 + pow(b * c, 3.0) * 0.45;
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

  // 世界空间三向投影：波纹跨体素块连续，不随单个模型实例的坐标系跳变。
  var w = pow(abs(n), vec3<f32>(4.0));
  w = w / max(w.x + w.y + w.z, 1e-4);
  let ripple =
    caustic_plane(p.zx * 0.9, t) * w.y +
    caustic_plane(p.zy * 0.9 + vec2<f32>(3.1, 1.7), t) * w.x +
    caustic_plane(p.xy * 0.9 + vec2<f32>(7.3, 5.2), t) * w.z;

  // 光从水面来：朝上的面最亮，侧面减半，朝下的面只剩一点。
  let lit = mix(0.15, 1.0, smoothstep(-0.35, 0.65, n.y));

  // 淡青蓝，并混入一部分表面本色，避免像一层漂浮的荧光贴图。
  let tint = mix(pigment, vec3<f32>(0.30, 0.78, 0.95), 0.6);
  let emission = tint * ripple * lit * strength * 0.16;
  return SurfaceData(pigment, n, 0.0, 1.0, emission, 1.0, 1.0, 0.0);
}
