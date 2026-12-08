#define_import_path salvage_underwater::caustics
#import forgeax_material::surface_v1::{SurfaceInput, SurfaceData}
#import forgeax_material::parameters::{material}

// 水下焦散：只在船外露天表面叠一层极稀疏、缓慢流动的淡青蓝细丝波纹。
// 底色仍是体素顶点色，PBR 保持全哑光（metallic 0 / roughness 1）；
// causticsStrength <= 0.001（?caustics=0、大厅、船内、夜视仪）时直接返回基线结果，不做任何波纹计算。

// 双级非对称域扭曲 + 无理角比例慢波门控：
// 门控窗口尺度小于相邻波纹间距，每次只孤立点亮单条弯曲细流，避免成对/成群聚集或规则网格感。
fn caustic_plane(p: vec2<f32>, t: f32) -> f32 {
  let warp1 = vec2<f32>(
    sin(p.y * 0.73 + p.x * 0.31 + t * 0.23),
    cos(p.x * 0.67 - p.y * 0.41 - t * 0.19)
  );
  let q = p + warp1 * 0.95;
  let warp2 = vec2<f32>(
    sin(q.x * 1.13 - q.y * 0.89 + t * 0.31),
    cos(q.y * 1.27 + q.x * 0.61 - t * 0.27)
  );
  let r = q + warp2 * 0.55;

  // 两条非正交、无理频率比的慢波相乘，只在约 18% 的孤立区域开启门控。
  let u2 = -r.x * 0.47 + r.y * 1.19 - t * 0.17;
  let u3 = r.x * 0.39 - r.y * 0.62 + t * 0.13;
  let w2 = 0.5 + 0.5 * sin(u2);
  let w3 = 0.5 + 0.5 * cos(u3);
  let gate = smoothstep(0.58, 0.96, w2 * w3);
  if (gate <= 0.001) {
    return 0.0;
  }

  // 单组大间距弯曲细丝（约 6.5m 间距，远大于门控窗口，天然零散分布）。
  let u1 = r.x * 0.83 + r.y * 0.56 + t * 0.22;
  let w1 = 1.0 - abs(sin(u1));
  let streak = smoothstep(0.68, 0.98, w1);
  return streak * streak * gate;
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

  // 世界空间三向投影：波纹跨体素块连续，互不对称的相位偏移消除接缝重复。
  var w = pow(abs(n), vec3<f32>(4.0));
  w = w / max(w.x + w.y + w.z, 1e-4);
  let ripple =
    caustic_plane(p.zx * 0.48, t) * w.y +
    caustic_plane(p.zy * 0.48 + vec2<f32>(4.7, 2.3), t) * w.x +
    caustic_plane(p.xy * 0.48 + vec2<f32>(9.1, 6.4), t) * w.z;

  // 光从水面来：朝上的面最亮，侧面减半，朝下的面只剩一点。
  let lit = mix(0.15, 1.0, smoothstep(-0.35, 0.65, n.y));

  // 淡青蓝，并混入一部分表面本色，避免像一层漂浮的荧光贴图。
  let tint = mix(pigment, vec3<f32>(0.30, 0.78, 0.95), 0.6);
  let emission = tint * ripple * lit * strength * 0.17;
  return SurfaceData(pigment, n, 0.0, 1.0, emission, 1.0, 1.0, 0.0);
}
