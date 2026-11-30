import { RoomParts } from './room-models.ts';
import { VOXEL_UNIT, type V3 } from './voxel-shapes.ts';

const U = VOXEL_UNIT.standard;
const frame = 'door-frame', steel = 'marine-steel', dark = 'wall-skirt';
const paint = 'safety-yellow', scab = 'oxide-red-primer';
const metres = (x: number, y: number, z: number): V3 => [x*U, y*U, z*U];

// The fabrication dimensions below are integer cells. Mirroring the crane in X keeps its
// windows, winding drum, boom feet and broken rigging on the same carriage.
function fittings(p: RoomParts, xSign = 1, zSign = 1, yOffset = 0) {
  const at = ([x,y,z]: V3) => metres(x*xSign,y+yOffset,z*zSign);
  const bounds = (a: V3, b: V3): [V3,V3] => {
    const l = at(a), r = at(b);
    return [[Math.min(l[0],r[0]),Math.min(l[1],r[1]),Math.min(l[2],r[2])],
            [Math.max(l[0],r[0]),Math.max(l[1],r[1]),Math.max(l[2],r[2])]];
  };
  return {
    bounds, at,
    plate: (a: V3,b: V3,color: string) => p.block(...bounds(a,b),color),
    casing: (a: V3,b: V3,n: number,color: string) => p.cbox(...bounds(a,b),n*U,color,true),
    tube: (a: V3,b: V3,r: number,color: string) => p.bar(at(a),at(b),r*U,color,true),
    journal: (axis: 0|1|2,a: V3,r: number,half: number,color: string) =>
      p.drum(axis,at(a),r*U,half*U,color,true),
  };
}

// A flight of 1-cell strips follows the circular flange even at deck level. Adjacent
// strips with the same chord share a single collider instead of filling the square corners.
function pedestalTier(p: RoomParts, bottom: number, top: number, radius: number, color: string) {
  p.lathe(metres(0,bottom,0),(top-bottom)*U,radius*U,()=>radius*U,color);
  let start = -radius, width = 0;
  for(let z=-radius; z<=radius; z++) {
    const chord = z===radius ? 0 : Math.floor(Math.sqrt(radius**2-(z+.5)**2)+.5);
    if(chord!==width) {
      if(width) p.solids.push({ min:metres(-width,bottom,start), max:metres(width,top,z) });
      start=z;
      width=chord;
    }
  }
}

function cranePedestal(p: RoomParts) {
  pedestalTier(p,0,6,64,dark);
  pedestalTier(p,6,9,62,'worn-steel');
  pedestalTier(p,9,16,49,'wall-mid');
  pedestalTier(p,16,37,43,'wall-mid');
  pedestalTier(p,37,41,46,'worn-steel');
  pedestalTier(p,41,46,41,'rubber-carbon');
  pedestalTier(p,46,52,48,'machine-ochre');
  pedestalTier(p,52,55,49,paint);
  const kit=fittings(p);
  for(let i=0;i<16;i++) {
    const th=i*Math.PI/8;
    const polar=(r: number,y: number): V3=>[Math.round(r*Math.cos(th)), y, Math.round(r*Math.sin(th))];
    kit.journal(1,polar(56,10),2,1,'marine-steel');
    if(i%2===0) kit.tube(polar(50,10),polar(41,30),2,'door-frame');
  }
}

function craneCab(p: RoomParts, k: ReturnType<typeof fittings>, number: 1|2) {
  // 26 × 35 cells (0.8125 × 1.09375 m) at the outboard side of the slew platform.
  k.plate([-17,54,21],[30,58,49],dark);
  k.casing([-13,58,21],[22,73,47],2,'enamel-cream');
  k.plate([-12,73,22],[21,75,46],dark);
  // Separate faces retain a recess behind the gaskets. Only two edges of #2's aft pane remain.
  k.plate([-11,75,23],[20,95,25],'marine-glass');
  k.plate([-11,75,43],[20,95,45],'marine-glass');
  k.plate([19,75,23],[21,95,45],'marine-glass');
  const aft=k.bounds([-12,75,23],[-10,95,45]);
  p.block(...aft,'marine-glass',number===1);
  if(number===2) {
    p.carve(...k.bounds([-12,77,26],[-10,95,45]));
    for(const region of [
      k.bounds([-12,75,23],[-10,77,45]),
      k.bounds([-12,77,23],[-10,95,26]),
    ]) p.solids.push({min:region[0],max:region[1]});
  }
  for(const x of [-13,20]) for(const z of [21,45]) k.plate([x,73,z],[x+2,97,z+2],frame);
  for(const z of [21,45]) k.plate([4,74,z],[6,97,z+2],'worn-steel');
  k.plate([-12,95,22],[21,98,46],dark);
  k.casing([-15,98,19],[24,103,49],2,'enamel-cream');
  k.plate([-10,67,46],[15,70,48],number===1?'cargo-blue':scab);
  k.tube([-13,62,32],[-13,68,32],1,steel);
  k.tube([21,76,26],[21,89,40],1,'rubber-carbon');
  // Toe rail and two handrails at the forward service step. Leave the access end open.
  k.plate([23,54,13],[42,58,44],frame);
  for(const z of [15,28,42]) k.tube([40,58,z],[40,81,z],1.5,paint);
  for(const h of [69,81]) k.tube([40,h,15],[40,h,42],1.5,h===81?paint:'galvanized-pipe');
  const [lo,hi]=k.bounds([-9,60,46],[11,66,47]);
  p.relief(lo,hi,[0,1],(x,y)=>Math.abs(y)<U && Math.abs(x)<8*U,'worn-steel');
}

function craneWorks(p: RoomParts, k: ReturnType<typeof fittings>) {
  // Behind the boom heel: stacked ballast, drive enclosure, winding drum and bearings.
  k.casing([-43,54,-18],[11,62,23],2,frame);
  for(const y of [62,69,76]) k.casing([-43,y,-17],[-22,y+6,18],2,'machine-graphite');
  p.rbox(...k.bounds([-22,59,-13],[2,80,15]),2*U,'machine-petrol',true);
  for(const x of [-19,-15,-11,-7]) k.plate([x,63,14],[x+2,75,16],dark);
  for(const z of [-20,17]) k.casing([2,55,z],[21,72,z+3],2,frame);
  k.journal(2,[11,70,-1],7,18,'copper-pipe');
  for(const z of [-18,-12,-6,0,6,12,18]) k.journal(2,[11,70,z],z===-18||z===18?10:8,1,dark);
  for(const z of [-16,9]) {
    k.casing([16,54,z],[41,63,z+7],2,'worn-steel');
    k.tube([19,60,z+3],[30,83,z+3],4,paint);
    k.tube([37,61,z+3],[30,83,z+3],4,paint);
  }
  k.journal(2,[30,82,-1],5,21,'marine-steel');
}

// The heading comes from the pivot-to-tip line on the signed-off L0 board (+/-X, -Z).
// Four chords share the same joints until the kink. Past it the broken ends separate.
function brokenBoom(p: RoomParts,k: ReturnType<typeof fittings>, number: 1|2) {
  const stations = number===1
    ? [[30,83,11,12],[64,105,12,21],[99,130,12,22],[135,157,11,21],[168,179,10,18],[196,176,8,14],[219,167,7,10]]
    : [[30,83,11,12],[62,102,12,21],[98,124,12,22],[132,147,10,20],[159,155,9,16],[181,143,7,10]];
  const node = (i: number,side: number,upper: number): V3 => {
    const [x,h,w,depth]=stations[i];
    return [x+Math.round(side*w*.47),h+upper*depth,Math.round(-(x-30)*.53)+side*w];
  };
  const last=stations.length-1;
  for(let i=0;i<last;i++) {
    for(const side of [-1,1]) {
      for(const up of [0,1]) k.tube(node(i,side,up),node(i+1,side,up),2.5,i>=last-1?scab:paint);
      k.tube(node(i,side,i%2),node(i+1,side,1-i%2),1.5,'machine-ochre');
      k.tube(node(i,side,0),node(i,side,1),1.5,paint);
    }
    for(const up of [0,1]) k.tube(node(i,-1,up),node(i,1,up),1.5,'machine-ochre');
    k.tube(node(i,-1,1),node(i+1,1,1),1.5,paint);
  }
  // The sheave is retained by the last complete crosshead, not floating in the fracture.
  const head=node(last-1,0,0);
  k.tube(node(last-1,-1,0),node(last-1,1,0),2.5,dark);
  k.journal(2,head,7,3,'machine-graphite');
  for(const offset of [-4,4]) k.journal(2,[head[0],head[1],head[2]+offset],8,1,steel);
  for(const side of [-1,1]) {
    const end=node(last,side,side===1?1:0);
    const torn: V3=[end[0]+(side===1?19:10),end[1]-(side===1?9:19),end[2]+side*7-4];
    p.spike(k.at(end),k.at(torn),2.5*U,U,'oxidized-steel',true);
  }
  // Stiff-legged backstay above the winding drum; paired stays sag down to the crosshead.
  for(const side of [-1,1]) {
    const high: V3=[-8,121,side*8];
    k.tube([-32,72,side*13],high,2.5,'machine-ochre');
    k.tube([17,63,side*13],high,2.5,paint);
    const end=node(last-2,side,1);
    const sag: V3=[Math.round((end[0]-8)/2), Math.round((121+end[1])/2)-8,Math.round((side*8+end[2])/2)];
    k.tube(high,sag,1.25,'galvanized-pipe');
    k.tube(sag,end,1.25,'galvanized-pipe');
  }
  k.tube([-8,121,-8],[-8,121,8],2,steel);
  const tailY=number===1?98:75;
  k.tube([head[0]+6,head[1],head[2]],[head[0]+6,tailY,head[2]],1.25,'galvanized-pipe');
  k.casing([head[0]+2,tailY-9,head[2]-4],[head[0]+10,tailY+1,head[2]+4],1,scab);
  const hook=(x:number,y:number):V3=>[head[0]+x,tailY+y,head[2]];
  for(const [a,b] of [[hook(6,-8),hook(6,-16)],[hook(6,-16),hook(13,-20)],[hook(13,-20),hook(18,-15)]])
    k.tube(a,b,2,'worn-steel');
}

function crane(number: 1|2) {
  const p=new RoomParts('l0-crane-'+number), k=fittings(p,number===1?1:-1);
  cranePedestal(p);
  craneWorks(p,k);
  craneCab(p,k,number);
  brokenBoom(p,k,number);
  return p;
}

// Both halves use the same placement: [7.5, deckY, 0]. The opening is entirely
// empty between Z=-2 and +2.5; each cantilever stands on its own 0.5 m landing.
function bridge(north: boolean) {
  const p=new RoomParts(north?'l0-bridge-north':'l0-bridge-south');
  const side=north?1:-1, foot=fittings(p,1,side);
  const lift=160, k=fittings(p,1,side,lift);
  const tip=north?-64:-80, firstTorn=tip-16;
  for(const x of [-14,7]) {
    foot.casing([x,0,-160],[x+7,3,-144],1,'worn-steel');
    for(const z of [-157,-147]) {
      foot.journal(1,[x+3,4,z],3,1,steel);
      foot.plate([x+1,3,z-2],[x+5,lift+17,z+2],frame);
    }
  }
  // Four deck-mounted posts are tied in both planes. All tower feet and braces
  // stay inside the half-metre landing at the outside end of each span.
  for(const z of [-157,-147]) {
    for(let bay=0;bay<4;bay++) {
      const y=6+bay*40, next=y+40;
      foot.tube([-11,y,z],[10,y,z],1.5,'worn-steel');
      foot.tube([bay%2?-11:10,y,z],[bay%2?10:-11,next,z],2,'wall-rib');
      if(bay===3) foot.tube([-11,next,z],[10,next,z],2,'worn-steel');
    }
  }
  for(const x of [-11,10]) {
    for(let bay=0;bay<4;bay++) {
      const y=6+bay*40;
      foot.tube([x,y,-157],[x,y,-147],1.5,frame);
      foot.tube([x,y,bay%2?-147:-157],[x,y+40,bay%2?-157:-147],1.5,'worn-steel');
    }
    // A tapered cantilever picks up the inner edge at its last intact panel.
    const middle=Math.round((-147+firstTorn)/2);
    foot.tube([x,lift-21,-147],[x,lift-7,middle],2.5,frame);
    foot.tube([x,lift-7,middle],[x,lift+13,firstTorn],2,'worn-steel');
    foot.tube([x,lift+13,-147],[x,lift-7,middle],1.5,'wall-rib');
    foot.tube([x,lift-7,middle],[x,lift+13,middle],1.5,frame);
  }
  for(const x of [-13,12]) {
    // Flanges project either side of a recessed web. The fork at the ripped end
    // twists independently on each side, with a deliberate height and length mismatch.
    for(const y of [8,15]) k.plate([x-2,y,-155],[x+2,y+2,firstTorn],frame);
    k.plate([x-1,10,-155],[x+1,15,firstTorn],'worn-steel');
    const endZ=tip-(x<0?2:8);
    const endX=x+(x<0?4:-5);
    k.tube([x,9,firstTorn],[endX,3,endZ],2,scab);
    k.tube([x,16,firstTorn],[endX,11,endZ-3],1.5,'oxidized-steel');
    k.tube([x,16,firstTorn],[endX,4,endZ-3],1,steel);
  }
  // The hinges and tread plate form a short landing over the pedestals.
  k.casing([-16,17,-160],[16,21,-144],1,'deck-plate-a');
  for(let z=-141;z<firstTorn;z+=5)
    k.plate([-15,17,z],[15,20,Math.min(z+3,firstTorn)],'galvanized-pipe');
  for(const x of [-14,0,14]) k.plate([x-1,15,-145],[x+1,18,firstTorn],'door-frame');
  for(const x of [-14,14]) {
    const color=x<0?'worn-steel':paint;
    const posts=[-155,-133,firstTorn-4];
    for(const z of posts) {
      k.plate([x-2,19,z-2],[x+2,22,z+2],frame);
      k.tube([x,21,z],[x,46,z],1.5,color);
    }
    for(const h of [33,46]) k.tube([x,h,posts[0]],[x,h,posts[2]],1.5,color);
    if(x<0) {
      k.tube([x,46,posts[2]],[x+2,43,firstTorn+6],1.5,color);
      k.tube([x+2,43,firstTorn+6],[x+7,33,tip-4],1.5,'oxidized-steel');
    } else {
      k.tube([x,33,posts[2]],[x-3,27,firstTorn+6],1.5,scab);
    }
  }
  return p;
}

export const riggingModels: Record<string,()=>RoomParts> = {
  'l0-crane-1':()=>crane(1),
  'l0-crane-2':()=>crane(2),
  'l0-bridge-north':()=>bridge(true),
  'l0-bridge-south':()=>bridge(false),
};
