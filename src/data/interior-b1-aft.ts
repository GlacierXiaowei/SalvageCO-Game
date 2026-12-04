import type { RoomParts } from './room-models.ts';
import type { B1JunctionId } from './room-modules.ts';
import { VOXEL_UNIT, type V3 } from './voxel-shapes.ts';

const U = VOXEL_UNIT.standard;

// Chair-local +Z is the backrest. Coordinates are in 1/32 m cells.
function aftChair(p:RoomParts,x:number,z:number,facing:'north'|'west'|'south'){
  const point=(a:number,h:number,b:number):V3=>{
    if(facing==='west')return [x+b*U,h*U,z-a*U];
    if(facing==='south')return [x-a*U,h*U,z-b*U];
    return [x+a*U,h*U,z+b*U];
  };
  function pad(a:number,h:number,b:number,c:number,k:number,d:number,paint:string){
    const lo=point(a,h,b),hi=point(c,k,d);
    p.rbox([Math.min(lo[0],hi[0]),lo[1],Math.min(lo[2],hi[2])],
      [Math.max(lo[0],hi[0]),hi[1],Math.max(lo[2],hi[2])],2*U,paint,true);
  }
  for(const [a,b] of [[0,-9],[9,-3],[5,7],[-5,7],[-9,-3]]){
    p.drum(facing==='west'?2:0,point(a,1.5,b),1.5*U,U,'console-ink',true);
    p.spike(point(0,6,0),point(a,3,b),1.6*U,U,'instrument-steel',true);
  }
  p.lathe(point(0,4,0),10*U,2.5*U,y=>y<4*U?2.5*U:1.6*U,'instrument-steel',true);
  pad(-8,13,-7,8,15,7,'console-ink');
  pad(-8,15,-8,8,16,7,'seat-charcoal');
  for(const a of [-5,5])p.bar(point(a,14,4),point(a,25,8),U,'instrument-steel',true);
  pad(-7,21,6,7,31,9,'seat-charcoal');
  for(const a of [-8,8]){
    p.bar(point(a,15,2),point(a,22,2),U,'instrument-steel',true);
    pad(a-1,21,-4,a+1,23,4,'console-ink');
  }
}

function tallyOffice(p: RoomParts) {
  // Integer cell coordinates match the bottom rail of each 29-cell sidelight.
  const at = (x:number,y:number,z:number): [number,number,number] => [x/32,y/32,z/32];
  const slab = (x:number,y:number,z:number,X:number,Y:number,Z:number,paint:string,solid=true) =>
    p.block(at(x,y,z),at(X,Y,Z),paint,solid);
  const edge = (x:number,y:number,z:number,X:number,Y:number,Z:number,paint:string) =>
    p.cbox(at(x,y,z),at(X,Y,Z),1/32,paint,true);
  const ink='console-ink', fascia='console-fascia', steel='instrument-steel', white='file-paper';

  for(const left of [-59,32]) {
    // The two uprights leave the footwell open. Narrow steel soles spread the load.
    for(const leg of [left+2,left+22]) {
      edge(leg-1,0,-48,leg+4,2,-35,steel);
      slab(leg,2,-47,leg+3,23,-39,'pilot-enamel');
      slab(leg,20,-39,leg+3,23,-35,steel);
    }
    slab(left+2,9,-48,left+25,12,-46,ink);
    edge(left,23,-49,left+27,26,-33,'pilot-enamel');
    slab(left,26,-49,left+27,27,-33,fascia);
    slab(left+3,23,-33,left+23,25,-32,ink);
  }
  // Suspended-load meter, cold four-digit readout and mechanical controls.
  edge(-57,27,-47,-42,33,-39,ink);
  slab(-56,28,-39,-43,32,-38,fascia);
  slab(-49,29,-38,-44,31,-37,'crt-off');
  p.drum(2,at(-53,30,-38),2.1/32,1/32,white,true);
  slab(-53,30,-37,-52,32,-36,'instrument-red');
  for(const x of [-49,-45]) slab(x,27,-39,x+2,28,-36,'seat-charcoal');
  // Radio in its charging shoe, with side-mounted PTT and short whip aerial.
  edge(-40,27,-46,-33,29,-39,steel);
  p.rbox(at(-39,29,-45),at(-34,35,-41),1/32,'overall-navy',true);
  slab(-39,34,-45,-38,36,-44,ink);
  slab(-35,34,-45,-34,36,-44,steel);
  slab(-38,32,-41,-35,34,-40,'crt-off');
  slab(-39,30,-41,-36,31,-40,fascia);
  // Clipboard and a low folded inspection light on the writing wing.
  slab(33,27,-46,44,28,-34,'locker-blue');
  slab(34,28,-45,43,29,-35,white);
  slab(37,29,-46,41,30,-44,steel);
  for(const z of [-42,-39]) slab(35,29,z,42,30,z+1,'chart-ink',false);
  p.drum(1,at(54,28,-45),3/32,1/32,steel,true);
  p.bar(at(54,29,-45),at(54,33,-44),1.05/32,ink,true);
  p.bar(at(54,33,-44),at(50,35,-41),1.05/32,steel,true);
  p.lathe(at(50,32,-41),3/32,3.2/32,y=>(3.2-.55*y*32)/32,'pilot-enamel',true);
  p.drum(1,at(50,32,-41),1.8/32,.65/32,'projection-silver',false);
  aftChair(p,-1.40625,-.625,'north');

  // Full-width loading diagram: fore-to-aft stow above, four hold sections and a legend below.
  for(const x of [-32,32]) for(const y of [55,82]) slab(x-2,y,47,x+2,y+3,50,steel);
  edge(-56,51,45,56,88,47,ink);
  slab(-55,52,44,55,87,45,fascia);
  slab(-53,54,43,53,85,44,white);
  slab(-53,80,42,53,85,43,'chart-ink');
  slab(-48,82,41,-23,83,42,white,false);
  for(const x of [21,29,37,45]) slab(x,82,41,x+4,83,42,'chart-water',false);
  const cargo=['cargo-blue','safety-yellow','archive-green','instrument-red'];
  const mark=(x:number,y:number,w:number,h:number,paint:string) => slab(x,y,42,x+w,y+h,43,paint,false);
  mark(-44,66,81,2,'chart-ink'); mark(-48,68,88,1,'chart-ink');
  mark(-49,69,5,2,'chart-ink'); mark(38,69,5,2,'chart-ink');
  mark(31,69,6,6,'locker-blue'); mark(30,75,8,1,'chart-ink');
  for(const [bay,tiers] of [1,2,3,2,2,3,2,3,2,1].entries()) {
    for(let tier=0;tier<tiers;tier++) mark(-43+bay*7,69+tier*3,6,2,cargo[(bay+tier*3)%4]);
  }
  for(let bay=0;bay<4;bay++) {
    const x=-47+bay*20;
    mark(x+3,55,10,1,'chart-ink');
    for(let row=0;row<2;row++) for(let col=row===0?1:0;col<(row===0?3:4);col++)
      mark(x+col*4,56+row*3,3,2,cargo[(bay+col+row)%4]);
    mark(x+5,63,6,1,'chart-ink');
  }
  for(let i=0;i<4;i++) {
    mark(35,56+i*2,3,1,cargo[i]); mark(39,56+i*2,9-i,1,'chart-ink');
  }
  // Open file rack with two rows of standing ring binders, spine labels and finger holes.
  for(const x of [-57,-1]) edge(x,0,36,x+2,36,49,'pilot-enamel');
  slab(-55,2,47,-1,36,49,steel);
  for(const y of [3,19,35]) edge(-56,y,35,0,y+2,48,fascia);
  const covers=['locker-blue','archive-green','instrument-red','pilot-enamel','overall-navy'];
  for(const [row,base] of [5,21].entries()) {
    for(let n=0;n<10;n++) {
      const x=-54+5*n,height=10+(n+row)%3,cover=covers[(n+row*2)%covers.length];
      edge(x,base,37,x+4,base+height,46,cover);
      slab(x+1,base+height-1,39,x+3,base+height,45,white,false);
      slab(x+1,base+4,36,x+3,base+8,37,white,false);
      slab(x+1,base+1,36,x+3,base+2,37,ink,false);
    }
    slab(-3,base,36,-2,base+9,47,steel);
  }
  // Weighbridge terminal on a steel stand with a printed ticket curling over its lip.
  for(const x of [5,25]) slab(x,0,37,x+2,25,48,steel);
  edge(3,25,34,29,28,49,'pilot-enamel');
  edge(6,28,36,26,38,47,fascia);
  p.carve(at(8,30,35),at(22,34,39));
  slab(8,30,38,22,34,39,ink,false);
  slab(10,31,34,20,32,38,white);
  slab(10,29,33,20,32,34,white);
  slab(12,30,32,18,31,33,'chart-ink',false);
  slab(9,38,39,19,39,43,'crt-off');
  for(const x of [21,24]) slab(x,38,40,x+1,39,42,ink);

  // Wall-mounted PPE rail, with a molded hard hat and separate shoulder straps on the vest.
  slab(31,40,48,58,43,50,'pilot-enamel');
  for(const x of [36,51]) {
    slab(x,40,44,x+2,42,48,steel);
    slab(x,41,43,x+2,44,45,steel);
  }
  p.drum(1,at(36,37,45),5/32,1/32,'safety-yellow',true);
  p.lathe(at(36,37,45),5/32,4.6/32,y=>Math.sqrt(Math.max(0,1-(y*32/5)**2))*4.6/32,'med-amber',true);
  edge(35,40,42,37,43,47,'med-amber');
  p.bar(at(52,42,45),at(46,38,46),.85/32,steel,true);
  p.bar(at(52,42,45),at(57,38,46),.85/32,steel,true);
  edge(45,21,44,58,36,47,'recorder-orange');
  slab(46,35,44,50,39,47,'recorder-orange');
  slab(54,35,44,57,39,47,'recorder-orange');
  for(const y of [25,29]) slab(45,y,43,58,y+1,44,'projection-silver');
  for(const x of [47,55]) slab(x,30,43,x+1,38,44,'projection-silver');
  slab(51,21,43,52,35,44,'pilot-enamel');
}

function washroom(p: RoomParts) {
  // Grid units are 1/32 m. The shower trays start at z=11, opposite fittings ending at -33.
  const u = 1 / 32;
  type Point = [number,number,number];
  const at = (x:number,y:number,z:number):Point => [x*u,y*u,z*u];
  const tile='wash-porcelain', panel='wash-partition', inox='galley-inox', trim='galley-brushed';
  const plate = (x:number,y:number,z:number,X:number,Y:number,Z:number,paint:string) =>
    p.block(at(x,y,z),at(X,Y,Z),paint);
  const rounded = (x:number,y:number,z:number,X:number,Y:number,Z:number,r:number,paint:string,solid=true) =>
    p.rbox(at(x,y,z),at(X,Y,Z),r*u,paint,solid);
  const disc = (axis:0|1|2,x:number,y:number,z:number,r:number,half:number,paint:string) =>
    p.drum(axis,at(x,y,z),r*u,half*u,paint,true);
  const rod = (a:Point,b:Point,r:number,paint:string) => p.bar(at(...a),at(...b),r*u,paint,true);

  const height=69;
  for (const [x,front] of [[-87,13],[-46,13],[-5,13],[37,12],[79,12]]) {
    for (const z of [front+2,47]) {
      plate(x-2,0,z-2,x+2,1,z+2,inox);
      plate(x-1,1,z-1,x+1,8,z+1,trim);
    }
    p.cbox(at(x-1,7,front+1),at(x+1,height,50),u,panel,true);
    plate(x-1,7,front,x+1,height,front+1,inox);
    plate(x-1,height,front,x+1,height+1,50,inox);
    for (const y of [14,height-8]) plate(x-1,y,50,x+1,y+2,52,trim);
  }

  for (const [index,x] of [-67,-26].entries()) {
    p.lathe(at(x,0,37),8*u,6*u,h=>(h<1.5*u?6:h<5*u?4.5:5.5)*u,tile,true);
    rounded(x-7,6,29,x+7,14,45,4,tile);
    rounded(x-8,12,27,x+8,15,46,4,tile);
    rounded(x-8,15,27,x+8,17,46,4,'super-white');
    p.carve(at(x-6,10,29),at(x+6,18,44),q=>{
      const depth=Math.min(1,.48+(q[1]/u-10)*.11);
      return ((q[0]/u-x)/6)**2+((q[2]/u-36.5)/7.5)**2<depth;
    });
    disc(1,x,10,37,2,1,trim);
    rounded(x-8,15,44,x+8,28,50,2,tile);
    rounded(x-9,28,43,x+9,30,50,1,'super-white');
    plate(x+3,25,42,x+7,26,44,inox);
    rod([x,16,47],[x,7,47],1.2,inox);
    plate(x+17,19,33,x+19,27,38,trim);
    rod([x+18,24,35],[x+14,24,35],1,inox);
    disc(0,x+15,24,35,3,2,'file-paper');
    plate(x+13,19,32,x+17,24,33,'file-paper');

    // The differently angled doors park inside their stalls. Stair-stepped
    // solids follow each leaf all the way through to the handle.
    const hinge=x-18, dx=index===0?8:25, dz=index===0?25:8, steps=Math.max(dx,dz);
    for (let n=0;n<steps;n++) {
      const x0=hinge+Math.round(n*dx/steps), z0=15+Math.round(n*dz/steps);
      plate(x0-1,7,z0-1,x0+2,64,z0+2,panel);
      plate(x0-1,64,z0-1,x0+2,65,z0+2,inox);
    }
    for (const y of [13,58]) disc(1,hinge-1,y,15,1.2,2,'valve-bronze');
    plate(hinge+dx-2,31,12+dz,hinge+dx+1,34,15+dz,trim);
    plate(x+12,7,14,x+19,64,16,panel);
    plate(x+12,64,14,x+19,65,16,inox);
  }

  for (const x of [16,58]) {
    // The steel rail seats in both partitions. The curtain gathers
    // against the far jamb, leaving 22 of the 40 clear cells open for entry.
    rod([x-20,67,16],[x+20,67,16],1,inox);
    for(const side of [-1,1]) disc(0,x+side*19.5,67,16,2,0.5,trim);
    for(let fold=0;fold<3;fold++){
      const start=x+2+6*fold;
      p.ring(0,at(start+3,65,16),2*u,u,inox,true);
      for(const [offset,depth] of [0,1,2,2,1,0].entries()){
        plate(start+offset,5+Number(depth===2),13+depth,start+offset+1,64,15+depth,'shower-curtain');
      }
    }
    // Slotted grate over a recessed channel in the raised shower pan.
    plate(x-19,0,11,x+19,2,28,'pot-lip');
    plate(x-19,0,34,x+19,2,49,'pot-lip');
    plate(x-19,0,28,x-9,2,34,'pot-lip');
    plate(x+9,0,28,x+19,2,34,'pot-lip');
    plate(x-9,0,28,x+9,1,34,'cast-iron');
    for(let a=-9;a<9;a+=3) plate(x+a,1,28,x+a+1,2,34,inox);
    p.relief(at(x-17,2,35),at(x+17,3,47),[0,2],
      (a,b)=>Math.round((a+b)/u)%6===0 && Math.round(b/u)%3===0,trim);
    for (const y of [29,59]) {
      disc(2,x,y,51,2.5,1,inox);
      rod([x,y,50],[x,y,47],1.2,trim);
    }
    rod([x,29,47],[x,66,47],1.15,inox);
    rod([x,66,47],[x,68,44],1.15,inox);
    rod([x,68,44],[x,68,38],1.15,inox);
    p.spike(at(x,68,38),at(x,65,36),1.4*u,4.2*u,inox,true);
    disc(1,x,65,36,3.8,.75,'pot-lip');
    rod([x-5,30,47],[x+5,30,47],1.4,inox);
    for (const side of [-1,1]) {
      disc(2,x+side*4,30,46,1.8,1.25,trim);
      plate(x+side*4-1,30,44,x+side*4+1,32,46,side===1?'instrument-red':'chart-ink');
    }
    plate(x+9,33,49,x+17,43,51,trim);
    plate(x+8,33,43,x+17,35,50,inox);
    rounded(x+10,35,45,x+15,40,49,1,'tin-azure');
    plate(x+11,40,46,x+14,42,48,'label-white');
    rod([x+9,36,43],[x+16,36,43],.9,inox);
  }

  // Folding towel shelf on two wall hinges and triangular stays.
  for (const z of [23,42]) {
    plate(90,36,z-1,92,51,z+1,trim);
    rod([91,38,z],[81,48,z],1,inox);
    rod([91,48,z],[81,48,z],1,inox);
  }
  for (const a of [81,85,89]) rod([a,48,22],[a,48,43],1,inox);
  for (const [h,c] of [[49,'file-paper'],[51,panel],[53,'file-paper']] as const)
    rounded(81,h,25,90,h+2,40,1,c);

  for (const x of [-77,-47]) {
    plate(x-5,18,-51,x+5,39,-48,trim);
    rounded(x-7,17,-48,x+7,40,-43,3,tile);
    rounded(x-7,17,-46,x+7,25,-34,3,tile);
    p.carve(at(x-5,20,-45),at(x+5,38,-32),q=>{
      const h=q[1]/u, a=(q[0]/u-x)/5, b=(q[2]/u+39.5)/5;
      return h<26 ? a*a+b*b<Math.min(1,(h-19)/4) : Math.abs(a)<.88;
    });
    disc(1,x,21,-40,2,.75,trim);
    rod([x,39,-46],[x,48,-46],1.1,'copper-pipe');
    rod([x,48,-46],[x,48,-51],1.1,'copper-pipe');
    disc(2,x,45,-46,2,1.5,'valve-bronze');
    rod([x,45,-45],[x+3,46,-45],1,inox);
  }
  for(const x of [-62,-32]){
    rounded(x-1,16,-49,x+1,48,-33,1,panel);
    for (const y of [20,40]) plate(x-2,y,-52,x+2,y+3,-49,trim);
  }

  // Two recessed basins on a wall-hung vanity, each with its own exposed trap.
  for (const a of [39,83]) {
    plate(a-1,14,-52,a+1,28,-49,trim);
    rod([a,15,-49],[a,26,-35],1.3,inox);
  }
  rounded(36,25,-49,87,28,-33,1,tile,false);
  for(const z of [-49,-36]) plate(36,25,z,87,28,z+3,tile);
  for(const x of [36,59,83]) plate(x,25,-46,x+4,28,-36,tile);
  for(const x of [49,74]) {
    rounded(x-10,21,-47,x+10,27,-34,3,tile);
    p.carve(at(x-8,22,-46),at(x+8,29,-35),q=>{
      const scale=Math.min(1,.4+(q[1]/u-22)*.1);
      return ((q[0]/u-x)/8)**2+((q[2]/u+40.5)/5.5)**2<scale;
    });
    disc(1,x,22,-41,2,.75,trim);
    rod([x,21,-41],[x,11,-41],1.2,inox);
    rod([x,11,-41],[x,9,-44],1.2,inox);
    rod([x,9,-44],[x,12,-47],1.2,inox);
    rod([x,12,-47],[x,12,-51],1.2,inox);
    disc(1,x,28,-47,2,1,inox);
    rod([x,28,-47],[x,34,-47],1.2,inox);
    rod([x,34,-47],[x,34,-41],1.2,inox);
    rod([x,34,-41],[x,32,-41],1.2,inox);
    rod([x,31,-47],[x+3,32,-47],1,inox);
  }
  for (const x of [39,81]) plate(x,42,-52,x+3,65,-47,trim);
  p.cbox(at(36,40,-47),at(87,67,-45),u,trim,true);
  plate(37,41,-45,86,66,-44,'mirror-silver');
  p.relief(at(38,42,-44),at(85,65,-43),[0,1],(x,y)=>
    Math.abs(x-.75*y+.27)<.03 || Math.abs(x-.75*y+.14)<.018,'frost-ice');
  plate(90,34,-42,92,48,-33,trim);
  rounded(84,34,-42,90,48,-33,2,panel);
  plate(83,35,-40,85,37,-34,'rubber-carbon');
  plate(83,31,-39,84,36,-35,'file-paper');
}


function ecrConsole(p:RoomParts) {
  const u=p.model.unit, top=27*u, ink='console-ink', shell='pilot-enamel', fascia='console-fascia';
  // The pedestal is set back for the operators' knees. The work surface meets the
  // upper steel edge of the sill, one grid level for all five instrument bays.
  p.cbox([-2.375,0,-2.375],[-2.03125,.15625,2.5625],u,ink,true);
  p.cbox([-2.4375,.15625,-2.40625],[-1.96875,.6875,2.59375],u,shell,true);
  p.cbox([-2.4375,.6875,-2.4375],[-1.59375,.8125,2.625],u,ink,true);
  p.block([-2.4375,.8125,-2.4375],[-1.59375,top,2.625],fascia);
  for (const z of [-1.875,-.875,.125,1.125,2.125]) {
    p.rbox([-1.96875,.25,z-.375],[-1.9375,.625,z+.375],u,'instrument-steel',true);
    for (let i=0;i<3;i++) p.block([-1.9375,.3125+i*.09375,z-.25],[-1.90625,.34375+i*.09375,z+.125],ink);
    p.block([-2.40625,top,z+.4375],[-1.625,top+u,z+.46875],shell);
  }
  // One paired white-faced pyrometer and oil gauge per cylinder.
  for (let cylinder=0;cylinder<8;cylinder++) {
    const z=-2.265625+cylinder*.21875;
    for (const [row,x] of [-2.234375,-1.921875].entries()) {
      p.drum(1,[x,top+u/2,z],.109375,u/2,ink,true);
      p.drum(1,[x,top+1.5*u,z],.078125,u/2,'projection-silver',true);
      const a=(cylinder*.62+row*1.2)-1.5;
      p.bar([x,top+2*u,z],[x+.061*Math.sin(a),top+2*u,z+.061*Math.cos(a)],.022,'instrument-red');
    }
  }
  // Twin engine order levers in graduated slots, with shaped hand grips.
  p.cbox([-2.36,top,-.625],[-1.71875,top+2*u,.0625],u,shell,true);
  for (const [i,z] of [-.4375,-.125].entries()) {
    p.block([-2.28125,top+2*u,z-u],[-1.84375,top+3*u,z+u],ink);
    for(let n=0;n<5;n++)p.block([-2.25+n*.09375,top+2*u,z+.0625],
      [-2.21875+n*.09375,top+3*u,z+.09375],fascia);
    const tipX=-2.09375+i*.125;
    p.spike([-2.0625,top+3*u,z],[tipX,1.125,z],.042,.03125,'marine-steel',true);
    p.drum(2,[tipX,1.125,z],.0625,.09375,i===0?'instrument-red':ink,true);
  }
  // A short stepped incline, raised side cheeks and a visor per dead CRT.
  for(const z of [.421875,1.015625,1.609375]) {
    for(let n=0;n<4;n++) {
      const x=-2.375+n*.125, y=top+(5-n)*u;
      p.block([x,top,z-.265625],[x+.125,y,z+.265625],ink);
      p.block([x,y-u,z-.203125],[x+.125,y,z+.203125],'crt-off',false);
      for(const sign of [-1,1]){
        const edge=z+sign*.234375;
        p.block([x,y,edge-u],[x+.125,y+u,edge+u],shell);
      }
    }
    p.block([-2.375,top+5*u,z-.265625],[-2.25,top+7*u,z+.265625],shell);
    for (let key=0;key<4;key++)p.block([-1.8125,top,z-.1875+key*.09375],
      [-1.75,top+u,z-.125+key*.09375],key===3?'instrument-red':'instrument-steel');
  }
  // The sound-powered handset rests across two cradles beside the emergency controls.
  p.rbox([-2.34375,top,1.96875],[-2,top+.09375,2.46875],u,ink,true);
  for(const z of [2.03125,2.40625]){
    p.block([-2.28125,top+.09375,z-.0625],[-2.15625,top+.15625,z+.0625],fascia);
    p.drum(1,[-2.21875,top+.1875,z],.09375,u,'rubber-carbon',true);
  }
  p.bar([-2.21875,top+.21875,2.03125],[-2.21875,top+.21875,2.40625],.042,ink,true);
  for(const [i,z] of [2.0625,2.34375].entries()){
    p.drum(1,[-1.8125,top+u,z],.09375,u,'safety-yellow',true);
    p.lathe([-1.8125,top+2*u,z],.09375,.078125,y=>y<u?.042:.078125,i?'instrument-red':'rubber-carbon',true);
  }
  p.cbox([-1.59375,0,-2.3125],[-.53125,u,2.25],u,'rubber-carbon',true);
  p.relief([-1.5625,0,-2.28125],[-.5625,u,2.21875],[0,2],
    (x,z)=>(Math.round((z+Math.abs(x)*.5)/u)%6===0),'seat-charcoal');
  p.translated([0,u,0],q=>{
    aftChair(q,-1.09375,-1.25,'west');
    aftChair(q,-1.09375,.96875,'west');
  });
}

function ecrSwitchboard(p:RoomParts) {
  const u=p.model.unit, front=2.15625, z0=-2.9375, width=.90625, count=6, end=z0+count*width;
  const shell='pilot-enamel', ink='console-ink', fascia='console-fascia';
  p.cbox([2.25,0,z0],[2.8125,.1875,end],u,ink,true);
  p.block([front,.1875,z0],[2.8125,2.375,end],ink);
  for(let bay=0;bay<count;bay++){
    const z=z0+(bay+.5)*width;
    p.cbox([front-.0625,.21875,z-width/2+u],[front,2.375,z+width/2-u],u,shell,true);
    // The inspection doors carry generator meters and hand-racked feeder breakers.
    p.rbox([2.0625,1.5625,z-.375],[front-.0625,2.25,z+.375],u,fascia,true);
    p.block([2.03125,2.09375,z-.25],[2.0625,2.15625,z+.25],'label-white');
    for(const [i,offset] of [-.171875,.171875].entries()){
      const mz=z+offset;
      p.drum(0,[2.03125,1.859375,mz],.140625,u,ink,true);
      p.drum(0,[1.984375,1.859375,mz],.109375,u/2,'projection-silver',true);
      const angle=.4+(bay+i)*.34;
      p.bar([1.96875,1.859375,mz],[1.96875,1.859375+Math.cos(angle)*.079,mz+Math.sin(angle)*.079],.022,'instrument-red');
    }
    p.block([2.0625,.59375,z-.375],[front-.0625,1.40625,z+.375],'instrument-steel');
    p.cbox([2,.84375,z-.21875],[2.0625,1.25,z+.21875],u,ink,true);
    p.drum(0,[1.96875,1.046875,z],.09375,u,'marine-steel',true);
    p.bar([1.9375,1.046875,z],[1.9375,.9375,z+.125],u,'rubber-carbon',true);
    p.drum(0,[1.90625,.9375,z+.125],.047,u,'seat-charcoal',true);
    for(let phase=0;phase<3;phase++){
      const dz=z-.234375+phase*.1875;
      p.block([2.03125,1.4375,dz],[2.09375,1.5,dz+.125],['instrument-red','safety-yellow','chart-ink'][phase]);
    }
    p.relief([2.0625,.28125,z-.3125],[2.09375,.53125,z+.3125],[2,1],
      (_s,y)=>Math.round(y/u)%3===0,ink);
  }
  p.cbox([2.125,2.375,z0],[2.84375,2.46875,end],u,'instrument-steel',true);
  p.cbox([2.40625,2.46875,z0+.09375],[2.71875,2.71875,end-.09375],u,fascia,true);
  for(const z of [-1.96875,1.65625]){
    p.block([2.40625,2.71875,z-.15625],[2.71875,3.75,z+.15625],'instrument-steel');
    for(const y of [2.75,3.25,3.6875])p.block([2.375,y,z-.1875],[2.75,y+.0625,z+.1875],fascia);
  }
}

function ecrWatchStation(p:RoomParts) {
  const u=p.model.unit, ink='console-ink', shell='pilot-enamel', trim='instrument-steel';
  // The port pedestal carries the drawers, the far end is an open steel trestle.
  p.cbox([-1.25,0,2.75],[-.78125,.15625,3.28125],u,ink,true);
  p.cbox([-1.3125,.15625,2.6875],[-.71875,.71875,3.3125],u,shell,true);
  for(let i=0;i<2;i++){
    const y=.21875+.25*i;
    p.block([-1.25,y,2.65625],[-.78125,y+.1875,2.6875],'console-fascia');
    p.block([-1.15625,y+.09375,2.625],[-.875,y+.125,2.65625],ink);
  }
  for(const z of [2.78125,3.21875]){
    p.block([.40625,0,z],[.53125,.71875,z+.09375],trim);
    p.block([.375,0,z-u],[.5625,.0625,z+.125],ink);
  }
  p.block([-.71875,.625,3.1875],[.46875,.71875,3.25],trim);
  p.cbox([-1.34375,.71875,2.625],[.59375,.8125,3.34375],u,ink,true);
  p.block([-1.34375,.8125,2.625],[.59375,.875,3.34375],'console-fascia');
  p.block([-.84375,.875,2.75],[.125,.90625,3.21875],'chart-ink');
  // Two turbine sections and a dimension line on the engineers' blueprint.
  p.relief([-.8125,.90625,2.78125],[.09375,.9375,3.1875],[0,2],(x,z)=>
    Math.abs(z+.14)<.018 || Math.abs(z)<.018 || (Math.abs(x)<.31&&Math.abs(Math.abs(z)-.09)<.017)
      || (Math.abs(z)<.11&&Math.round(x/u)%5===0),'file-paper');
  p.drum(2,[-.875,.921875,2.984375],.046875,.25,'file-paper',true);
  p.cbox([.21875,.875,2.90625],[.4375,1.0625,3.0625],u,ink,true);
  p.block([.25,.9375,2.875],[.40625,1.03125,2.90625],trim);
  p.bar([.390625,1.03125,3.015625],[.390625,1.21875,3.015625],.027,ink,true);
  aftChair(p,-.28125,2.1875,'south');

  // Three-sided sound shield: freestanding front opening and faceted roof,
  // with acoustic foam on the back and handset inside at standing height.
  const cx=1.375;
  p.block([cx-.4375,1.0625,3.21875],[cx+.4375,2.21875,3.3125],shell);
  p.relief([cx-.375,1.125,3.1875],[cx+.375,2.15625,3.21875],[0,1],
    (x,y)=>(Math.round((x+y)/u)%4+4)%4<2,'seat-charcoal');
  for(const x of [cx-.5,cx+.40625]){
    p.cbox([x,1.0625,2.6875],[x+.09375,2.25,3.3125],u,shell,true);
    p.block([x,1.0625,2.65625],[x+.09375,2.1875,2.6875],'console-fascia');
  }
  p.cbox([cx-.5,2.21875,2.65625],[cx+.5,2.34375,3.3125],u,trim,true);
  p.block([cx-.25,1.28125,3.125],[cx+.25,1.8125,3.21875],'console-fascia');
  for(const y of [1.375,1.6875]){
    p.block([cx-.15625,y,3.0625],[cx,y+.09375,3.125],ink);
    p.drum(2,[cx-.09375,y+.03125,3.03125],.09375,u,'rubber-carbon',true);
  }
  p.bar([cx-.09375,1.40625,3],[cx-.09375,1.71875,3],.04,ink,true);
  for(let i=0;i<3;i++)p.block([cx+.0625,1.34375+i*.09375,3.09375],
    [cx+.1875,1.375+i*.09375,3.125],i===0?'instrument-red':shell);
  p.bar([cx-.09375,1.34375,3.03125],[cx-.125,.96875,3.0625],u,ink,true);
  p.bar([cx-.125,.96875,3.0625],[cx+.09375,1.28125,3.125],u,ink,true);

  // PPE rail beside the alcove. Shell, brim and crest make the hat readable edge-on.
  p.block([-.6875,1.5625,3.25],[.28125,1.71875,3.34375],trim);
  for(const x of [-.46875,.0625])p.bar([x,1.640625,3.25],[x,1.640625,3.0625],.036,ink,true);
  p.lathe([-.46875,1.625,3.0625],.1875,.171875,y=>y<u?.171875:Math.sqrt(Math.max(0,1-((y-u)/.15625)**2))*.140625,'safety-yellow',true);
  p.block([-.5,1.78125,2.96875],[-.4375,1.84375,3.15625],'deck-line-yellow');
  p.bar([-.03125,1.5,3.0625],[0,1.6875,3.0625],u,ink,true);
  p.bar([0,1.6875,3.0625],[.125,1.6875,3.0625],u,ink,true);
  p.bar([.125,1.6875,3.0625],[.15625,1.5,3.0625],u,ink,true);
  for(const x of [-.03125,.15625])p.rbox([x-.0625,1.40625,3],[x+.0625,1.5625,3.125],u,'instrument-red',true);
}

function engineControl(p:RoomParts) {
  ecrConsole(p);
  ecrSwitchboard(p);
  ecrWatchStation(p);
}

export function furnishB1Aft(p:RoomParts,id:B1JunctionId){
  if(id==='tallyOffice')tallyOffice(p);
  if(id==='washroom')washroom(p);
  if(id==='engineControl')engineControl(p);
}
