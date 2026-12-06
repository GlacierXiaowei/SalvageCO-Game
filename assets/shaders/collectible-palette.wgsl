#define_import_path salvage_lab::collectible_palette

// Grade index: 0 white, 1 blue, 2 purple, 3 gold, 4 red (same order as GRADES in src/view/collectible-fx.ts).
fn gradeColor(g: f32) -> vec3<f32> {
  if (g < 0.5) { return vec3<f32>(0.64, 0.72, 0.76); }
  if (g < 1.5) { return vec3<f32>(0.055, 0.49, 0.99); }
  if (g < 2.5) { return vec3<f32>(0.59, 0.12, 0.97); }
  if (g < 3.5) { return vec3<f32>(1.0, 0.56, 0.075); }
  return vec3<f32>(1.0, 0.065, 0.13);
}

// Fresnel rim strength: clearly stepped white < blue < purple < gold < red.
fn gradeRim(g: f32) -> f32 {
  return 0.14 + 0.27 * g + 0.04 * g * g;
}

// Peak opacity of the centre halo / tail / sparks per grade.
fn gradeGlow(g: f32) -> f32 {
  return 0.16 + 0.10 * g;
}

fn rainbow(h: f32) -> vec3<f32> {
  return vec3<f32>(0.5) + 0.5 * cos(6.2831853 * (vec3<f32>(h) + vec3<f32>(0.0, 0.3333, 0.6667)));
}
