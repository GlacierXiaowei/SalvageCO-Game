#define_import_path salvage_lab::collectible_palette

// Grade index: 0 white, 1 blue, 2 purple, 3 gold, 4 red (same order as GRADES in src/view/collectible-fx.ts).
// Only the particles use grade colour now; the body glow is the same for every grade.
fn gradeColor(g: f32) -> vec3<f32> {
  if (g < 0.5) { return vec3<f32>(0.82, 0.94, 1.0); }   // clear ice white
  if (g < 1.5) { return vec3<f32>(0.0, 0.52, 1.0); }    // electric sea blue
  if (g < 2.5) { return vec3<f32>(0.64, 0.06, 1.0); }   // vivid violet
  if (g < 3.5) { return vec3<f32>(1.0, 0.70, 0.0); }    // saturated gold
  return vec3<f32>(1.0, 0.02, 0.05);                    // pure crimson
}

fn rainbow(h: f32) -> vec3<f32> {
  return vec3<f32>(0.5) + 0.5 * cos(6.2831853 * (vec3<f32>(h) + vec3<f32>(0.0, 0.3333, 0.6667)));
}
