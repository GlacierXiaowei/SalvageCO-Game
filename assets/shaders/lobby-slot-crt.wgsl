#define_import_path salvage_lobby::slot_crt
#import forgeax_material::surface_v1::{SurfaceInput, SurfaceData, surfaceEmissionOnly}
#import forgeax_material::parameters::{material}

// Seven-pixel silhouettes: anchor, faceted gem and ship.
fn symbol(p: vec2<i32>, kind: i32) -> bool {
  if (any(p < vec2<i32>(0)) || any(p > vec2<i32>(6))) { return false; }
  let anchor = array<u32,7>(8u,20u,8u,28u,73u,62u,8u);
  let gem = array<u32,7>(0u,62u,85u,127u,62u,28u,8u);
  let ship = array<u32,7>(8u,12u,14u,8u,127u,62u,0u);
  let row = select(select(anchor[p.y],gem[p.y],kind==1),ship[p.y],kind==2);
  return ((row >> u32(p.x)) & 1u) != 0u;
}

fn evaluate_surface(input: SurfaceInput) -> SurfaceData {
  let uv=vec2<f32>(input.uv0.x,1.0-input.uv0.y);
  let cell=vec2<i32>(floor(uv*vec2<f32>(96.0,64.0)));
  let edge=min(cell,vec2<i32>(95,63)-cell);
  let col=clamp((cell.x-6)/28,0,2);
  let x=cell.x-6-col*28;
  var lit=false;
  var dim=false;
  if(cell.y>=15 && cell.y<50 && x>=0 && x<27){
    dim=x==0 || x==26 || cell.y==15 || cell.y==49;
    if(!dim){
      let stepY=48;
      let phase=cell.y-32+stepY/2+i32(floor(material.travel[col]*f32(stepY)));
      let kind=(phase/stepY+col)%3;
      // Inclusive ink rows in the seven-row masks above. All span columns 0..6.
      let firstRow=select(0,1,kind==1);
      let lastRow=select(6,5,kind==2);
      let inkHeight=3*(lastRow-firstRow+1);
      let inkY=phase%stepY-stepY/2+inkHeight/2;
      if(x>=3 && x<24 && inkY>=0 && inkY<inkHeight){
        lit=symbol(vec2<i32>((x-3)/3,inkY/3+firstRow),kind);
      }
    }
  }
  dim=dim || (min(edge.x,edge.y)==2) || (cell.y==55 && cell.x>10 && cell.x<85);
  lit=lit || (cell.y>=7 && cell.y<=9 && cell.x>7 && cell.x<27 && cell.x%5!=0);
  let green=mix(vec3<f32>(.009,.053,.036),vec3<f32>(.11,.39,.17),select(0.0,1.0,dim));
  let rgb=mix(green,vec3<f32>(.53,.98,.46),select(0.0,1.0,lit));
  return surfaceEmissionOnly(input,rgb*(.91+.09*cos(uv.y*402.12)),1.0);
}
