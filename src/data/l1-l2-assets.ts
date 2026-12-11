import { remainingPane, RoomParts, type Fracture, type RoomSolid } from './room-models.ts';
import { SHIP_SHELLS } from './room-modules.ts';
import type { HullPiece } from './freighter-model.ts';
import type { V3 } from './voxel-shapes.ts';
import { quatMul, turnY, type Quat } from '../logic/placement.ts';
import { TUNING } from './config.ts';
import { applyL0ExteriorContour } from './l0-deck-assets.ts';

const U=1/32;
const steel='door-frame', rim='wall-rib', foot='wall-skirt', enamel='super-white';
const playerDiameter=2*TUNING.playerRadius;
export const upperLegacySolids=new WeakMap<RoomParts,RoomParts['solids']>();

type UpperSolid=RoomSolid & {quat?:Quat};
const bounds=(min:V3,max:V3):RoomSolid=>({min,max});
function oriented([x,y,z]:V3,[a,b,c]:V3,quat:Quat):UpperSolid {
  return {min:[x-a,y-b,z-c],max:[x+a,y+b,z+c],quat};
}
function useContour(p:RoomParts,solids:RoomSolid[]) {
  upperLegacySolids.set(p,p.solids);
  p.solids=solids;
}
function union(solids:RoomSolid[]):RoomSolid {
  const lo=(i:number)=>Math.min(...solids.map(b=>b.min[i]));
  const hi=(i:number)=>Math.max(...solids.map(b=>b.max[i]));
  return bounds([lo(0),lo(1),lo(2)],[hi(0),hi(1),hi(2)]);
}
function railContour(x1:number,z1:number,x2:number,z2:number):RoomSolid {
  const a=Math.min(x1,x2),b=Math.max(x1,x2),c=Math.min(z1,z2),d=Math.max(z1,z2);
  return bounds([a-(a===b?2*U:0),0,c-(c===d?2*U:0)],
    [b+(a===b?2*U:0),1.0625+1.5*U,d+(c===d?2*U:0)]);
}

// The toe board, two rails and stanchions each carry their own narrow collider.
function guard(p:RoomParts,x1:number,z1:number,x2:number,z2:number) {
  const length=Math.hypot(x2-x1,z2-z1), alongX=x2!==x1;
  const a=Math.min(x1,x2),b=Math.max(x1,x2),c=Math.min(z1,z2),d=Math.max(z1,z2);
  p.block([a-(alongX?0:U),0,c-(alongX?U:0)],[b+(alongX?0:U),.1875,d+(alongX?U:0)],'cargo-blue');
  for(const y of [.5625,1.0625])p.bar([x1,y,z1],[x2,y,z2],y===.5625?U:1.5*U,'galvanized-pipe',true);
  const bays=Math.ceil(length/2);
  for(let n=0;n<=bays;n++){
    const x=x1+(x2-x1)*n/bays,z=z1+(z2-z1)*n/bays;
    p.block([x-2*U,.1875,z-2*U],[x+2*U,1.0625,z+2*U],rim);
    p.block([x-3*U,0,z-3*U],[x+3*U,.1875,z+3*U],steel);
  }
}

export const BRIDGE_WINDOW_HEADER_DEPTH=7*U;

function bridgeWindow(p:RoomParts) {
  // Return the inner baseboard into the side walls. The coaming and mullions
  // stop at the ceiling and do not own any of the upper deck plate.
  const z=5.875;
  p.block([0,0,-z+2*U],[.1875,7*U,z-2*U],foot);
  p.block([0,7*U,-z],[.1875,1,z],'wall-mid');
  p.block([0,1,-z],[.25,1.125,z],steel);
  p.block([0,3.5625,-z],[.1875,3.75,z],'wall-top');
  p.block([0,3.4375,-z],[BRIDGE_WINDOW_HEADER_DEPTH,3.5625,z],steel);
  const jambs=[-5.8125,-3.5,-1.125,1.25,3.625,5.8125];
  for(const center of jambs){
    // End jambs butt against the two courses of wider side-wall trim.
    const bands=Math.abs(center)>5?[[1.125,1.22,z],[1.22,1.31,z-2*U],[1.31,3.4375,z]]:[[1.125,3.4375,z]];
    for(const [bottom,top,edge] of bands){
      p.block([0,bottom,Math.max(-edge,center-.0625)],[.1875,top,Math.min(edge,center+.0625)],steel);
      p.block([.0625,bottom,Math.max(-edge,center-.09375)],[.125,top,Math.min(edge,center+.09375)],rim);
    }
  }
  // Paint just the seaward voxel of the existing coaming and jambs.
  for(const [lo,hi,paint] of [[0,.21875,'super-trim'],[.21875,1,'super-white'],[1,1.125,'super-trim'],
    [3.4375,3.5625,'super-trim'],[3.5625,3.75,'super-white']] as const)
    p.block([0,lo,-z+(lo===0?2*U:0)],[U,hi,z-(lo===0?2*U:0)],paint,false);
  for(const j of jambs)p.block([0,1.3125,j-2*U],[U,3.4375,j+2*U],'super-white',false);
  const sill=1.125,head=3.4375,face=2*U;
  // Port light: laminated sheet still held on all four sides. The branching
  // stress lines recolour the glass cells without changing its thickness.
  p.block([face,sill,jambs[0]+3*U],[face+2*U,head,jambs[1]-3*U],'frost-ice');
  const cracks=[
    [[1.125,-5.34],[1.64,-5.12],[2.03,-5.19],[2.46,-4.91],[2.77,-4.94],[3.43,-4.47]],
    [[2.46,-4.91],[2.55,-4.64],[2.49,-4.42],[2.71,-4.18]],
    [[2.03,-5.19],[2.14,-5.41],[2.37,-5.58]],
  ];
  for(const line of cracks){
    for(let i=1;i<line.length;i++){
      const [y0,z0]=line[i-1],[y1,z1]=line[i];
      p.bar([face+U,y0,z0],[face+U,y1,z1],U,'med-white');
    }
  }
  // The diagonal sheet is seated on the sill. The three other lights retain
  // opposing corners and one full-height jamb sliver around their swim lanes.
  const profiles: {sill:Fracture;head?:Fracture}[]=[
    {sill:[[0,2.3125],[.21,2.3125],[.34,2.03],[.49,1.91],[.55,1.59],[.64,1.72],[.81,1.02],[.90,.93],[1,.49]]},
    {sill:[[0,1.55],[.10,1.13],[.16,1.22],[.26,.37],[.30,.0625],[.46,0],[.56,.0625],[.66,0],[1,0]],
     head:[[0,0],[.48,0],[.63,.22],[.73,.16],[.87,.69],[1,1.06]]},
    {sill:[[0,0],[.20,0],[.32,.15],[.43,.08],[.67,.43],[.74,.33],[.82,.82],[.87,.73],[1,1.31]],
     head:[[0,1.81],[.09,1.53],[.14,.98],[.19,1.09],[.27,.43],[.49,.32],[.63,.19],[.74,0],[1,0]]},
    {sill:[[0,2.3125],[.075,2.3125],[.12,1.23],[.16,1.31],[.24,.41],[.39,.36],[.55,.22],[.62,.33],[.79,0],[1,0]],
     head:[[0,0],[.52,0],[.68,.29],[.76,.18],[.90,.57],[1,.89]]},
  ];
  for(const [i,profile] of profiles.entries()){
    const left=jambs[i+1]+3*U,right=jambs[i+2]-3*U;
    remainingPane(p,'x',face,left,right,sill,false,profile.sill);
    if(profile.head)remainingPane(p,'x',face,left,right,head,true,profile.head);
  }
  // Keep the thin mullions and step each broken pane independently. The
  // diagonal port pane needs more steps at its low end to leave a swim lane.
  const outline=[
    bounds([0,0,-z],[.1875,1,z]),bounds([0,1,-z],[.25,sill,z]),
    bounds([0,head,-z],[BRIDGE_WINDOW_HEADER_DEPTH,3.75,z]),
    ...jambs.map(center=>bounds([0,sill,Math.max(-z,center-3*U)],
      [.1875,head,Math.min(z,center+3*U)])),
    bounds([face,sill,jambs[0]+3*U],[face+2*U,head,jambs[1]-3*U]),
  ];
  const pane=(z0:number,z1:number,y:number,hangs=false)=>
    bounds([face,hangs?y:sill,z0],[face+2*U,hangs?head:y,z1]);
  outline.push(
    pane(-3.40625,-2.28125,3.4375),pane(-2.28125,-1.96875,2.84375),
    pane(-1.96875,-1.90625,2.71875),pane(-1.90625,-1.21875,2.59375),
    pane(-1.03125,-.40625,2.625),pane(-.40625,.34375,1.1875),
    pane(.03125,.65625,3.1875,true),pane(.65625,1.15625,2.40625,true),
    pane(1.78125,3.03125,1.5625),pane(3.03125,3.53125,2.375),
    pane(1.34375,1.90625,1.6875,true),pane(1.90625,2.96875,3,true),
    pane(3.71875,4.15625,3.4375),pane(4.15625,5.28125,1.59375),
    pane(4.78125,5.34375,3.15625,true),pane(5.34375,5.71875,2.59375,true),
  );
  // The coaming and its cap share one short change of thickness at y=1.
  // Keep both heights but let the intact glass and its two jambs share a box.
  const glazing=union([outline[3],outline[4],outline[9]]);
  useContour(p,[...outline.slice(0,3),glazing,...outline.slice(5,9),...outline.slice(10)]);
}

function davitBoat(p:RoomParts,side:number) {
  // Sample the outer mould at shared frames. Each plate spans both frame
  // widths; its inner edge also bears on the course immediately below.
  const frame=(x:number,y:number)=>{
    const t=Math.abs(x)/3, breadth=2+30*(1-t**2.5);
    const keel=Math.round(14*t**4);
    if(y<keel)return 0;
    const flare=Math.min(1,(y-keel)/(30-keel));
    return Math.max(1,Math.round(breadth*(.42+.58*flare)));
  };
  for(let i=0;i<32;i++){
    const x=-3+i*.1875, next=x+.1875;
    for(let y=0;y<34;y+=2){
      const widths=[frame(x,y),frame(next,y),frame(x,y+2),frame(next,y+2)];
      const outer=Math.max(...widths);
      if(!outer)continue;
      const inner=i===0||i===31?0:Math.max(0,Math.min(...widths,frame(x,y-2),frame(next,y-2))-3);
      const paint=y>=30?'rubber-carbon':y<6?'oxide-red-primer':y>=20&&y<24?'enamel-cream':'med-coral';
      if(!inner)p.block([x,y*U,-outer*U],[next,(y+2)*U,outer*U],paint);
      else for(const sign of [-1,1]){
        const a=sign*inner*U,b=sign*outer*U;
        p.block([x,y*U,Math.min(a,b)],[next,(y+2)*U,Math.max(a,b)],paint);
      }
    }
  }
  const benches=p.solids.length;
  for(const x of [-2.375,-.75,.75,2.375]){
    const span=frame(x,23)*U;
    p.cbox([x-.125,.65625,-span],[x+.125,.75,span],U,'bench-ash',true);
  }
  const contour:UpperSolid[]=p.solids.slice(benches);
  // Keep an open interior. Floors and sloped side plates meet at the keel;
  // only the narrow taper beyond the end benches closes into solid bows.
  const skin=(x0:number,x1:number,midZ:number,slope:number,flare:number)=>{
    for(const sign of [-1,1]){
      const yaw=turnY(-Math.atan(sign*slope));
      const halfAngle=Math.atan(sign*flare/Math.hypot(1,slope))/2;
      contour.push(oriented([(x0+x1)/2,.5625,sign*midZ],
        [(x1-x0)/2*Math.hypot(1,slope)+U,.5*Math.hypot(1,flare),.09375],
        quatMul(yaw,[Math.sin(halfAngle),0,0,Math.cos(halfAngle)])));
    }
  };
  contour.push(bounds([-2.4375,0,-.46875],[2.4375,.125,.46875]));
  skin(-1.3125,1.3125,.65625,0,.5625);
  for(const end of [-1,1]){
    const x0=Math.min(end*1.3125,end*2.4375),x1=Math.max(end*1.3125,end*2.4375);
    skin(x0,x1,.46875,-end*.28,.40625);
    const tip0=Math.min(end*2.4375,end*2.8125),tip1=Math.max(end*2.4375,end*2.8125);
    const cap0=Math.min(end*2.8125,end*3),cap1=Math.max(end*2.8125,end*3);
    contour.push(bounds([tip0,.125,-.375],[tip1,.5625,.375]),
      bounds([tip0,.5625,-.4375],[tip1,1.0625,.4375]),
      bounds([cap0,.3125,-.1875],[cap1,1.0625,.1875]));
  }
  for(const x of [-2.375,2.375]){
    const inboard=-side*.9375,lift=-side*.25;
    const footEnd=-side*1.1875;
    const mount=p.solids.length;
    p.block([x-.125,0,Math.min(inboard,footEnd)-.0625],[x+.125,.1875,Math.max(inboard,footEnd)+.0625],foot);
    p.bar([x,.09375,inboard],[x,1.9375,inboard],.09375,'super-trim',true);
    contour.push(union(p.solids.slice(mount)));
    const arm=p.solids.length;
    p.bar([x,1.875,inboard],[x,2.3125,lift],.09375,enamel,true);
    p.bar([x,1.25,inboard],[x,2.125,lift],.0625,'super-trim',true);
    p.drum(0,[x,2.1875,lift],.125,.125,'marine-brass',true);
    contour.push(union(p.solids.slice(arm)));
    const rope=p.solids.length;
    p.bar([x,2.1875,lift],[x,.8125,lift],U,'rubber-carbon',true);
    p.block([x-.125,.75,lift-.09375],[x+.125,.875,lift+.09375],'worn-steel');
    contour.push(union(p.solids.slice(rope)));
  }
  useContour(p,contour);
}

// Coordinates start at the supporting wall or rail. The two folded straps
// catch the ring below its centre; the open middle stays open in collision.
function lifebuoy(p:RoomParts,endWall:boolean,normal:number,compact=false) {
  const at=(along:number,y:number,depth:number):V3=>endWall?[normal*depth,y,along]:[along,y,normal*depth];
  const point=(angle:number,r:number,depth:number)=>at(Math.cos(angle)*r,Math.sin(angle)*r,depth);
  for(let i=0;i<32;i++){
    const a=i*Math.PI/16,b=(i+1)*Math.PI/16;
    const paint=i%8===3||i%8===4?'super-white':'med-coral';
    p.bar(point(a,.34375,.1875),point(b,.34375,.1875),.09375,paint,true);
    p.bar(point(a,.484375,.1875),point(b,.484375,.1875),U,'rubber-carbon',true);
    if(i%8===4)p.bar(point(a,.40625,.1875),point(a,.484375,.1875),U,'rubber-carbon',true);
  }
  for(const x of [-.21875,.21875]){
    p.bar(at(x,.1875,.03125),at(x,-.3125,.03125),.046875,steel,true);
    p.bar(at(x,-.3125,.03125),at(x,-.3125,.25),.046875,steel,true);
    p.bar(at(x,-.3125,.25),at(x,-.21875,.25),U,rim,true);
  }
  const innerDiameter=2*(.34375-.09375);
  if(compact&&innerDiameter<playerDiameter){
    const contour:RoomSolid[]=[];
    for(const [low,high] of [[-.515625,-.375],[-.375,-.1875],[-.1875,.1875],
      [.1875,.375],[.375,.515625]]){
      const slice=union(p.solids.filter(b=>b.max[1]>low&&b.min[1]<high));
      contour.push(bounds([slice.min[0],low,slice.min[2]],[slice.max[0],high,slice.max[2]]));
    }
    useContour(p,contour);
  }
}

function boardingGate(p:RoomParts) {
  // Local Z=0 is the inboard face of the bulwark. The closed leaf drops
  // its bolt into a deck socket so the other leaf can swing independently.
  for(const sign of [-1,1]){
    const hinge=sign*58*U, pivotZ=-6*U;
    const jamb=sign*(2-2*U);
    p.block([jamb-2*U,0,-12*U],[jamb+2*U,31*U,0],'hull-steel-alt');
    p.block([jamb-2*U,31*U,-12*U],[jamb+2*U,36*U,0],'hull-white');
    for(const y of [7,26]){
      p.block([Math.min(hinge,jamb),y*U,-8*U],[Math.max(hinge,jamb),(y+3)*U,-4*U],steel);
      p.drum(1,[hinge,(y+1.5)*U,pivotZ],3*U,3.5*U,'galvanized-pipe',true);
    }
    // The aft leaf turns in at atan(2/3). Each voxel column owns the
    // matching strip of collision, including the free space behind it.
    const open=sign>0, reach=open?48:58;
    const depth=(i:number)=>pivotZ+(open?Math.round(i*2/3)*U:0);
    for(let i=0;i<reach;){
      const z=depth(i),stripe=Math.floor(i/5)%2===0?'safety-yellow':foot;
      let end=i+1;
      while(end<reach && depth(end)===z && Math.floor(end/5)===Math.floor(i/5))end++;
      const a=hinge-sign*i*U,b=hinge-sign*end*U,x0=Math.min(a,b),x1=Math.max(a,b);
      p.block([x0,0,z-3*U],[x1,31*U,z+3*U],'hull-steel');
      p.block([x0,31*U,z-4*U],[x1,36*U,z+4*U],'hull-white');
      p.block([x0,20*U,z-3*U],[x1,23*U,z+3*U],stripe,false);
      if(i===0 || end===reach || i===25)
        p.block([x0,3*U,z+3*U],[x1,30*U,z+4*U],rim);
      i=end;
    }
  }
  const x=-5*U;
  p.block([x-3*U,0,-3*U],[x+3*U,3*U,2*U],steel);
  for(const y of [6,15])p.block([x-3*U,y*U,-3*U],[x+3*U,(y+3)*U,U],steel);
  p.drum(1,[x,11*U,0],1.5*U,10*U,'galvanized-pipe',true);
  p.bar([x,21*U,0],[x-7*U,21*U,0],1.5*U,'marine-brass',true);
}

function lookout(p:RoomParts) {
  p.cbox([-.5,0,-.75],[.5,.1875,.75],.09375,steel,true);
  p.lathe([0,.1875,0],.75,.34375,h=>.21875+.125*(1-h/.75),'cargo-blue',true);
  p.drum(1,[0,.96875,0],.34375,.0625,'marine-brass',true);
  p.rbox([-.25,1.03125,-.1875],[.25,1.34375,.1875],.0625,enamel,true);
  for(const z of [-.09375,.09375])p.drum(0,[-.25,1.25,z],.09375,.125,foot,true);
}

function wingKnees(p:RoomParts,side:number) {
  const inside=-side*2.5;
  const band=(x0:number,x1:number,y0:number,y1:number,start:number,end:number,paint:string)=>{
    const a=inside+side*start,b=inside+side*end;
    p.block([x0,y0,Math.min(a,b)],[x1,y1,Math.max(a,b)],paint);
  };
  // The forward edge girder returns to the real corner at local X=1.
  band(-3,1.375,-.50,-.25,0,.125,steel);
  band(-3,1.375,-.5625,-.50,0,.25,rim);
  for(let i=0;i<8;i++){
    const x=-1+i*.25,bottom=-.5625-(i+1)*.09375;
    band(x,x+.25,bottom,-.5625,0,.125,steel);
    band(x,x+.25,bottom-.0625,bottom,0,.1875,rim);
  }
  band(1,1.375,-1.375,-.25,0,.125,rim);
  for(const x of [1.25,2.75]){
    band(x-.1875,x+.1875,-.96875,-.25,0,.125,rim);
    for(const dx of [-.125,.125])for(const y of [-.875,-.375])
      p.drum(2,[x+dx,y,inside+side*.125],1.5*U,U,'galvanized-pipe',true);
    for(let i=0;i<10;i++){
      const z0=inside+side*i*.5,z1=z0+side*.5;
      const y=-.25-(10-i)*.0625;
      p.block([x-.0625,y,Math.min(z0,z1)],[x+.0625,-.25,Math.max(z0,z1)],steel);
      p.block([x-.125,y-.0625,Math.min(z0,z1)],[x+.125,y,Math.max(z0,z1)],rim);
    }
  }
}

function wingContour(side:number):RoomSolid[] {
  const outer=side*2.40625,inner=-outer,seat=-side*2.5;
  const strip=(x0:number,x1:number,y0:number,y1:number,z0:number,z1:number)=>
    bounds([x0,y0,Math.min(z0,z1)],[x1,y1,Math.max(z0,z1)]);
  const contour=[
    railContour(-2.90625,outer,2.90625,outer),
    ...[-2.90625,2.90625].map(x=>railContour(x,inner,x,outer)),
    strip(-3,1.375,-.5625,-.25,seat,seat+side*.25),
    strip(1,1.375,-1.375,-.5625,seat,seat+side*.125),
  ];
  for(const [x0,x1,bottom] of [[-1,-.5,-.8125],[-.5,0,-1],
    [0,.5,-1.1875],[.5,1,-1.375]]){
    contour.push(strip(x0,x1,bottom,-.5625,seat,seat+side*.1875));
  }
  for(const x of [1.25,2.75]){
    contour.push(strip(x-.1875,x+.1875,-.96875,-.25,seat,seat+side*.1875));
    // Each tapered knee is under the deck; the two knees remain separated.
    for(let i=0;i<5;i++){
      const z0=seat+side*i,z1=z0+side;
      contour.push(strip(x-.125,x+.125,-.9375+i*.125,-.25,z0,z1));
    }
  }
  return contour;
}

function funnel(p:RoomParts) {
  // The clear shaft reaches the weather deck. The uptake then steps in
  // above its coaming, inside the 4 m envelope shared with the bridge.
  // Flanged feet rest on the radar deck on its three exposed sides. The
  // bridge bulkhead meets the fourth side at X=34, underneath the rim.
  for(const side of [-1,1]){
    const a=side*2,b=side*2.125;
    p.block([-2,0,Math.min(a,b)],[2,.25,Math.max(a,b)],steel);
  }
  p.block([2,0,-2],[2.125,.25,2],steel);
  for(const [lo,hi,depth,paint] of [[.125,.375,.25,steel],[.375,2.25,.1875,'hull-red'],
    [2.25,3.5,.1875,'super-white'],[3.5,4.1875,.21875,'hull-red'],[4.1875,4.375,.3125,steel]] as const){
    for(const s of [-1,1]){
      const a=Math.min(s*2,s*(2-depth)), b=Math.max(s*2,s*(2-depth));
      p.block([a,lo,-2],[b,hi,2],paint);
      p.block([-2+depth,lo,a],[2-depth,hi,b],paint);
    }
  }
  // Keeping all the strengthening strips on the uptake face prevents them
  // intersecting the adjacent bridge bulkhead at X=34.
  for(const s of [-1,1])for(const x of [-1.625,-.75,.75,1.625]){
    const a=s*1.96875,b=s*1.8125;
    p.block([x-.0625,.375,Math.min(a,b)],[x+.0625,4.1875,Math.max(a,b)],rim);
  }
  for(const side of [-1,1]){
    const z=side*2;
    p.relief([-.625,2.46875,z-(side>0?U:0)],[.625,3.28125,z+(side<0?U:0)],[0,1],
      (u,v)=>Math.abs(Math.abs(u)*.625+v-.125)<.0625||
        Math.abs(u)<.0625&&v>0||v<-.15625&&v>-.25&&Math.abs(u)<.34375,enamel);
  }
  for(const z of [-1.3125,-.875,-.4375,0,.4375,.875,1.3125])
    p.block([-1.6875,4.1875,z-.03125],[1.6875,4.28125,z+.03125],foot);
  const contour:RoomSolid[]=[];
  for(const [lo,hi,depth] of [[.125,.375,.25],[.375,3.5,.1875],
    [3.5,4.1875,.21875],[4.1875,4.375,.3125]]){
    contour.push(bounds([-2,lo,-2],[-2+depth,hi,2]),bounds([2-depth,lo,-2],[2,hi,2]),
      bounds([-2+depth,lo,-2],[2-depth,hi,-2+depth]),
      bounds([-2+depth,lo,2-depth],[2-depth,hi,2]));
  }
  // Preserve the hollow shaft below the grille and its own top surface.
  contour.push(...p.solids.slice(0,3),bounds([-1.6875,4.1875,-1.34375],[1.6875,4.28125,1.34375]));
  useContour(p,contour);
}

function radarBase(p:RoomParts) {
  p.cbox([-1,0,-1],[1,.1875,1],.125,steel,true);
  p.cbox([-.6875,.1875,-.6875],[.6875,1.0625,.6875],.125,'wall-mid',true);
  for(const x of [-.8125,.8125])for(const z of [-.8125,.8125])
    p.drum(1,[x,.21875,z],.09375,.03125,'marine-brass');
  p.lathe([0,1.0625,0],.6875,.5,h=>h<.125||h>.5?.5:.34375,foot,true);
}

function radarScanner(p:RoomParts) {
  p.drum(1,[0,.125,0],.40625,.125,rim,true);
  for(const s of [-1,1]){
    p.bar([s*.1875,.1875,0],[s*.6875,.6875,0],.09375,steel,true);
    p.rbox([s<0?-1.625:0,.6875,-.1875],[s<0?0:1.625,.96875,.1875],.09375,enamel,true);
  }
  for(let i=-6;i<7;i++)
    p.block([i*.21875,.75,-.21875],[i*.21875+.0625,.90625,-.1875],'cargo-blue',false);
}

function signalMast(p:RoomParts) {
  p.cbox([-.75,0,-.75],[.75,.1875,.75],.125,steel,true);
  const splay=(y:number)=>.5625-y*.08125;
  for(const x of [-1,1])for(const z of [-1,1]){
    p.spike([x*splay(.1875),.1875,z*splay(.1875)],[x*splay(4.75),4.75,z*splay(4.75)],.09375,.0625,'wall-rib',true);
    for(let tier=0;tier<4;tier++){
      const low=.375+tier, high=low+1;
      const a=splay(low),b=splay(high);
      const end:V3=x*z>0?[-x*b,high,z*b]:[x*b,high,-z*b];
      p.bar([x*a,low,z*a],end,.046875,steel,true);
    }
  }
  p.block([-.3125,4.5,-.3125],[.3125,4.75,.3125],'cargo-blue');
  p.spike([0,4.75,0],[0,6.25,0],.09375,.03125,rim,true);
  p.bar([0,4.9375,-1.375],[0,4.9375,1.375],.0625,enamel,true);
  for(const s of [-1,1])p.bar([0,4.5,s*.1875],[0,4.9375,s*1.125],.03125,steel,true);
  const contour=p.solids.slice(0,1);
  // X bracing divides the taper into openings smaller than the player.
  const tiers=[.1875,1.375,2.375,3.375,4.75];
  for(let i=1;i<tiers.length;i++){
    const lo=tiers[i-1],hi=tiers[i],half=splay(lo)+.09375;
    contour.push(bounds([-half,lo,-half],[half,hi,half]));
  }
  const top=p.solids.filter(b=>b.min[1]>=4.5);
  contour.push(bounds([-.09375,4.75,-.09375],[.09375,5.5,.09375]),
    bounds([-.0625,5.5,-.0625],[.0625,6.25,.0625]),
    union(top.filter(b=>b.min[1]>4.85&&b.max[1]<5.1&&b.max[2]-b.min[2]>2)));
  for(const s of [-1,1]){
    const z0=s*.1875,z1=s*1.125,dy=.4375,dz=z1-z0;
    const angle=Math.atan2(dz,dy)/2;
    contour.push(oriented([0,4.71875,(z0+z1)/2],[U,Math.hypot(dy,dz)/2+U,U],
      [Math.sin(angle),0,0,Math.cos(angle)]));
  }
  useContour(p,contour);
}

export function upperHullPieces():HullPiece[] {
  const result:HullPiece[]=[];
  const l1=SHIP_SHELLS['L+1'].floor,l2=SHIP_SHELLS['L+2'].floor;
  function place(key:string,pos:V3,draw:(p:RoomParts)=>void) {
    const parts=new RoomParts(key);
    draw(parts);
    if(key.startsWith('l0-'))applyL0ExteriorContour(key,parts);
    result.push({key,pos,group:'topsides',parts});
  }
  // Outer shell plating ends at the six real weather doors. The broken
  // panorama owns the forward bridge face and is coloured in bridgeWindow.
  for(const [level,y,x0,x1,z0,z1] of [[0,-28,16,50,-8,8],[1,l1,18,48,-6,6],[2,l2,14,34,-6,6]]){
    for(const side of ['port','starboard','bow','stern'] as const){
      const end=side==='bow'||side==='stern',sign=side==='bow'||side==='port'?-1:1;
      if(level===2&&side==='bow')continue;
      const door=level===0?(side==='bow'?0:null):level===1?
        ({port:31,starboard:41,bow:null,stern:-3}[side]):({port:17,starboard:17,bow:null,stern:-4}[side]);
      const face=end?(sign<0?x0:x1):(sign<0?z0:z1),from=end?z0:x0,to=end?z1:x1;
      for(let v=from;v<to;v+=4){
        const stop=Math.min(v+4,to);
        place('house-'+level+'-'+side+'-'+(v+12),end?[face,y,v]:[v,y,face],p=>{
          const panel=(a:number,b:number,lo:number,hi:number,depth:number,paint:string)=>{
            if(b<=a)return;
            const edge=sign*depth,m=Math.min(0,edge),n=Math.max(0,edge);
            p.block(end?[m,lo,a-v]:[a-v,lo,m],end?[n,hi,b-v]:[b-v,hi,n],paint,false);
          };
          for(const [lo,hi,depth,paint] of [[0,.3125,2*U,'super-trim'],[.3125,3.625,U,'super-white'],
            [3.625,3.8125,2*U,'super-trim'],[3.8125,3.875,U,'super-white']] as const){
            if(door===null||lo>=2.625)panel(v,stop,lo,hi,depth,paint);
            else{
              panel(v,Math.min(stop,door-1.1875),lo,hi,depth,paint);
              panel(Math.max(v,door+1.1875),stop,lo,hi,depth,paint);
              if(hi>2.625)panel(Math.max(v,door-1.1875),Math.min(stop,door+1.1875),2.625,hi,depth,paint);
            }
          }
          if(level>0&&!end && stop-(v+2)>=1.25 && (door===null||Math.abs(v+2-door)>1.75)){
            const center:V3=[2,2.125,sign*2*U];
            p.drum(2,center,.34375,2*U,'super-trim',true);
            p.drum(2,[2,2.125,sign*4*U],.25,U,'marine-glass',true);
          }
        });
      }
    }
  }
  for(const s of [-1,1]){
    const side=s<0?'port':'starboard';
    place('l1-side-rail-'+side,[33,l1,s*7.90625],p=>{
      guard(p,-16.90625,0,16.90625,0);
      useContour(p,[railContour(-16.90625,0,16.90625,0)]);
    });
    place('l1-boat-'+side,[43,l1,s*9],p=>davitBoat(p,s));
    place('l2-wing-'+side,[17,l2,s*8.5],p=>{
      const outer=s*2.40625,inner=-s*2.40625;
      guard(p,-2.90625,outer,2.90625,outer);
      for(const x of [-2.90625,2.90625])guard(p,x,inner,x,outer);
      wingKnees(p,s);
      useContour(p,wingContour(s));
    });
    place('l2-lookout-'+side,[15,l2,s*9.25],lookout);
    place('l2-radar-rail-'+side,[40,l2,s*5.90625],p=>guard(p,-5.90625,0,5.90625,0));
  }
  place('l0-buoy-west',[16-U,-26.625,3],p=>lifebuoy(p,true,-1));
  place('l0-boarding-gate',[-20,-28,-11],boardingGate);
  for(const [name,x,z,normal] of [
    ['gate-forward',-23.5,-11,1],['gate-aft',-16.5,-11,1],
    ['cross-lane',-15.5,11,-1],
  ] as const)place('l0-buoy-'+name,[x,-27.375,z],p=>lifebuoy(p,false,normal));
  for(const [number,x,sign] of [[1,-33,-1],[2,4,1]]){
    place('l0-buoy-crane-'+number,[x,-28+30*U,-1+sign*50*U],p=>{
      // Stand the two hooks off the curved 43-cell pedestal, inside its foot flange.
      for(const dx of [-7*U,7*U]){
        const z=-sign*8*U;
        p.block([dx-2*U,-7*U,Math.min(z,0)],[dx+2*U,5*U,Math.max(z,0)],steel);
      }
      lifebuoy(p,false,sign);
    });
  }
  for(const sign of [-1,1]){
    const side=sign<0?'port':'starboard';
    place('l0-buoy-house-'+side,[25,-26.625,sign*(8+U)],p=>lifebuoy(p,false,sign));
    place('l0-buoy-bulwark-'+side,[-32,-27.375,sign*11],p=>lifebuoy(p,false,-sign));
    place('l1-buoy-'+side,[sign<0?32:42,l1+.8125,sign*7.90625],p=>lifebuoy(p,false,-sign,true));
    place('l2-buoy-'+side,[18,l2+.8125,sign*10.90625],p=>lifebuoy(p,false,-sign,true));
  }
  for(const [side,x] of [['bow',16.09375],['stern',49.90625]] as const)
    place('l1-cross-rail-'+side,[x,l1,0],p=>guard(p,0,-7.90625,0,7.90625));
  place('l2-aft-rail',[45.90625,l2,0],p=>guard(p,0,-5.90625,0,5.90625));
  place('l2-panorama',[14,l2,0],bridgeWindow);
  place('l2-fore-girders',[15,l2,0],p=>{
    // The walk on L+1 is open to the sky here. Continue the underside up
    // to X=18, where the officers' deckhouse ceiling takes over.
    p.block([-1,-.25,-6],[3,-.125,6],'deck-plate-b');
    for(const z of [-5.75,-3.75,-1.75,.25,2.25,4.25,5.75]){
      for(let i=0;i<4;i++){
        const x=-1+i*.5,y=-.25-(i+1)*U;
        p.block([x,y,z-U],[x+.5,-.25,z+U],steel);
        p.block([x,y-U,z-.09375],[x+.5,y,z+.09375],rim);
      }
    }
    const contour=[p.solids[0]];
    for(const z of [-5.75,-3.75,-1.75,.25,2.25,4.25,5.75]){
      contour.push(bounds([-1,-.3125,z-.09375],[0,-.25,z+.09375]),
        bounds([0,-.375,z-.09375],[1,-.25,z+.09375]));
    }
    useContour(p,contour);
  });
  place('l2-funnel',[36,l2,0],funnel);
  place('l2-radar-base',[42.5,l2,-3],radarBase);
  place('l2-radar-scanner',[42.5,l2+1.75,-3],radarScanner);
  place('l2-signal-mast',[42.25,l2,2.75],signalMast);
  // Lower room ceilings own the first four cells. These outer plates finish
  // the 0.25 m slab and are exposed on the compass deck and aft roof strip.
  place('l1-aft-roof',[47,l2,0],p=>p.block([-1,-.125,-6],[1,0,6],'deck-plate-b'));
  for(let i=0;i<5;i++)place('l2-compass-'+i,[16+i*4,l2+4,0],p=>{
    p.block([-2,-.125,-6],[2,0,6],i%2?'deck-plate-a':'deck-plate-b');
    for(const s of [-1,1]){
      const a=s*5.875,b=s*6;
      p.block([-2,0,Math.min(a,b)],[2,.34375,Math.max(a,b)],'super-white');
      p.block([-2,.34375,Math.min(a,b)],[2,.40625,Math.max(a,b)],rim);
    }
    if(i===0||i===4){
      const a=i===0?-2:1.875;
      p.block([a,0,-5.875],[a+.125,.34375,5.875],'super-white');
      p.block([a,.34375,-5.875],[a+.125,.40625,5.875],rim);
    }
  });
  return result;
}
