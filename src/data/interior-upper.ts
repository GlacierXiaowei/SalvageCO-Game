import type { RoomParts } from './room-models.ts';
import { VOXEL_UNIT, type V3 } from './voxel-shapes.ts';

const U = VOXEL_UNIT.standard;
const enamel = 'pilot-enamel', ink = 'console-ink', brass = 'helm-brass', timber = 'chart-walnut';
const face = 'projection-silver', trim = 'instrument-steel', rubber = 'rubber-carbon', navy = 'chart-ink';
const fascia = 'console-fascia', red = 'instrument-red', cushion = 'seat-charcoal';

// A case stands on a narrower kick plate. Door seams, retaining screws and
// louvres are the final coat on the front, leaving the body and its feet readable.
function radioCabinet(p: RoomParts, x: number, channels: number) {
  const left=x-.48, right=x+.48, front=.66;
  p.cbox([left+.06,0,front+.06],[right-.06,.16,1.24],U,ink,true);
  p.cbox([left,.16,front],[right,2.05,1.26],2*U,enamel,true);
  for(let row=0;row<3;row++){
    const y=.24+row*.58;
    p.rbox([left+.06,y,front-2*U],[right-.06,y+.53,front],U,fascia,true);
    p.block([left+.12,y+.31,front-3*U],[x+.08,y+.44,front-2*U],face,false);
    p.relief([left+.12,y+.33,front-4*U],[x+.08,y+.41,front-3*U],[0,1],
      (u,v)=>Math.round(u/U)%3===0 && v>-.03,navy);
    p.bar([x-.14,y+.32,front-3*U],[x-.08+row*U,y+.42,front-3*U],U*.7,red);
    for(let k=0;k<channels;k++){
      const knob=left+.17+k*.15;
      p.drum(2,[knob,y+.15,front-3*U],k===0?.0625:.047,U,ink,true);
      p.block([knob,y+.15,front-4*U],[knob+U,y+.15+U,front-3*U],trim,false);
    }
    for(let k=0;k<4;k++)p.block([x+.05+k*.08,y+.13,front-3*U],
      [x+.11+k*.08,y+.19,front-2*U],k===3&&row===0?red:trim);
    for(let k=0;k<3;k++)p.block([x+.19,y+.25+k*.08,front-3*U],[right-.1,y+.28+k*.08,front-2*U],ink,false);
    for(const sx of [left+.09,right-.09])p.drum(2,[sx,y+.47,front-2*U],U,U,trim);
  }
}

function dial(p:RoomParts,axis:0|2,c:V3,r:number,angle:number,sign:1|-1){
  const h=axis===0?2:0;
  const at=(u:number,v:number,depth:number):V3=>{
    const q:[number,number,number]=[...c]; q[axis]+=sign*depth; q[h]+=u; q[1]+=v; return q;
  };
  p.drum(axis,c,r,2*U,ink,true);
  p.drum(axis,at(0,0,2*U),r-U,U,face,true);
  for(let k=0;k<12;k++){
    const a=k*Math.PI/6;
    p.bar(at(Math.sin(a)*(r-3*U),Math.cos(a)*(r-3*U),3*U),
      at(Math.sin(a)*(r-2*U),Math.cos(a)*(r-2*U),3*U),U*.64,navy);
  }
  p.bar(at(0,0,3*U),at(Math.sin(angle)*r*.72,Math.cos(angle)*r*.72,3*U),U,red);
  p.drum(axis,at(0,0,3*U),U,U,ink);
}

const counterTop = 28*U;

// The centre bay is recessed for the helmsman. Both wings fold aft along
// one continuous edge. Change section only where that edge crosses a voxel.
function consoleEdge(z:number){
  return -67*U + U*Math.round(Math.max(0,Math.abs(z)-.65)*.18/U);
}
function bridgeConsole(p:RoomParts){
  const end=121;
  for(let row=-end;row<end;){
    const edge=consoleEdge((row+.5)*U);
    let next=row+1;
    while(next<end && consoleEdge((next+.5)*U)===edge)next++;
    const lo=row*U,hi=next*U,back=-2.6875;
    p.block([back+2*U,0,lo],[edge-.375,.15625,hi],ink);
    p.block([back,.15625,lo],[edge-.3125,.6875,hi],enamel);
    p.block([back,.6875,lo],[edge,.84375,hi],ink);
    p.block([back,.84375,lo],[edge,counterTop,hi],fascia);
    row=next;
  }
  for(const z of [-3,-1.5,0,1.5,3]){
    const edge=consoleEdge(z);
    p.block([edge-.3125,.29,z-.22],[edge-.28125,.55,z+.22],ink);
    for(let i=0;i<3;i++)p.block([edge-.28125,.34+i*2*U,z-.16],[edge-.25,.37+i*2*U,z+.16],trim,false);
  }
}

function wheel(p:RoomParts){
  const axle=-1.984375,y=.8125;
  // Gearbox under the edge of the worktop joins the wheel to the casing.
  p.cbox([-2.4375,.6875,-.16],[-2.09375,.875,.16],U,enamel,true);
  p.drum(0,[-2.0625,y,0],.085,.09,trim,true);
  p.ring(0,[axle,y,0],.22,U,trim,true);
  for(let n=0;n<8;n++){
    const a=n*Math.PI/4,point=(r:number):V3=>[axle,y+r*Math.cos(a),r*Math.sin(a)];
    p.spike(point(.055),point(.23),U,.024,brass,true);
    p.spike(point(.225),point(.28125),.037,U,timber,true);
  }
  p.drum(0,[axle+U,y,0],.085,U,ink,true);
}

function telegraph(p:RoomParts,z:number){
  const x=consoleEdge(z)-.23;
  p.cbox([x-.19,counterTop,z-.25],[x+.15,counterTop+2*U,z+.25],U,enamel,true);
  for(const dz of [-.125,.125]){
    p.block([x-.13,counterTop+2*U,z+dz-U],[x+.10,counterTop+3*U,z+dz+U],ink);
    const tip:V3=[x+dz*.55,1.0625,z+dz];
    p.bar([x,.953125,z+dz],tip,U,trim,true);
    p.drum(2,tip,.046875,.078125,rubber,true);
  }
}

function recessedDisplay(p:RoomParts,z:number,radar:boolean){
  const back=-2.625,half=.4375;
  // Sloped dark glass between raised side cheeks and the visor lip.
  for(let i=0;i<4;i++){
    const x=back+i*3*U,top=counterTop+(5-i)*U;
    p.block([x,counterTop,z-half],[x+3*U,top,z+half],ink);
    p.block([x,top-U,z-half+2*U],[x+3*U,top,z+half-2*U],'crt-off',false);
    for(const s of [-1,1]){
      const side=z+s*(half-U);
      p.block([x,top,side-U],[x+3*U,top+U,side+U],enamel);
    }
  }
  p.block([back,counterTop+5*U,z-half],[back+3*U,counterTop+7*U,z+half],ink);
  const front=back+13*U;
  for(let n=0;n<(radar?2:4);n++)
    p.block([front,counterTop,z-.32+n*.125],[front+2*U,counterTop+U,z-.25+n*.125],trim);
  p.drum(1,[front,counterTop+U,z+.28],.055,U,brass,true);
}

function bridgeChair(p:RoomParts, faceNorth=false){
  const at=(x:number,y:number,z:number):V3=>faceNorth?[z,y,x]:[x,y,z];
  p.cbox(at(-.21,0,-.23),at(.21,.0625,.23),U,ink,true);
  p.lathe(at(0,.0625,0),.34,.10,h=>h<.10?.10:.065,trim,true);
  p.bar(at(0,.375,0),at(.03,.47,0),.075,enamel,true);
  p.rbox(at(-.25,.40625,-.265625),at(.1875,.53125,.265625),2*U,cushion,true);
  for(const z of [-.17,.17])p.bar(at(.10,.51,z),at(.21875,.86,z),U,trim,true);
  p.rbox(at(.125,.625,-.25),at(.25,1.0,.25),2*U,cushion,true);
}

function watchTable(p:RoomParts){
  const x=.625;
  for(const z of [-1.18,1.18]){
    p.cbox([.22,0,z-.16],[1.03,.09,z+.16],U,ink,true);
    p.cbox([.39,.09,z-.10],[.86,.79,z+.10],U,enamel,true);
  }
  p.cbox([.15625,.78,-1.56],[1.09375,.875,1.56],U,ink,true);
  p.cbox([.15625,.875,-1.56],[1.09375,.9375,1.56],U,timber,true);
  p.block([.29,.9375,-1.24],[.96,.96875,.34],face);
  p.relief([.32,.96875,-1.2],[.93,1,.30],[0,2],
    (u,v)=>Math.round(v/U)%11===0 || Math.abs(u-.16*Math.sin(6*v))<U,navy);
  p.cbox([.38,.9375,.65],[.86,1.03125,1.29],U,enamel,true);
  p.block([x-.18,1.03125,.71],[x-.12,1.0625,1.22],trim,false);
}

function aftInstruments(p:RoomParts){
  // The inner wall skin is x=2.875. All faces and fittings stay inside the
  // last seven voxels measured even from the outer bulkhead datum x=3.
  const wall=2.875,front=2.84375;
  p.block([front,.97,-1.57],[wall,2.19,-.03],enamel);
  for(let i=0;i<3;i++){
    const z=-1.30+i*.47;
    p.drum(0,[front-U/2,1.82,z],.16,U/2,fascia,true);
    p.bar([front-U,1.76,z-.06],[front-U,1.90,z+.05-i*.035],.023,red);
    p.block([front-U,1.25,z-.10],[front,1.47,z+.10],ink);
    p.block([front-2*U,1.34,z-.065],[front-U,1.40,z+.065],i===2?red:trim);
  }
  p.block([front-U,2.02,-1.39],[front,2.12,-.21],trim);
  p.block([front,1.57,.65],[wall,1.71,.83],trim);
  p.ring(0,[front,1.35,.74],.29,2*U,'med-coral',true);
  for(const a of [0,Math.PI/2,Math.PI,3*Math.PI/2]){
    const point=(r:number):V3=>[front,1.35+r*Math.cos(a),.74+r*Math.sin(a)];
    p.bar(point(.25),point(.33),.05,face);
  }
  // Upright binoculars in a shallow retaining bracket beside the ring.
  p.block([front-2*U,1.00,1.32],[wall,1.0625,1.75],trim);
  for(const z of [1.43,1.62])p.drum(1,[front,1.18,z],.0625,.125,ink,true);
  p.bar([front,1.17,1.43],[front,1.17,1.62],U,trim);
}

export function buildBridgeInterior(p:RoomParts){
  bridgeConsole(p);
  wheel(p);
  telegraph(p,-1.12); telegraph(p,1.12);
  for(const z of [-3.18,-2.12,2.12,3.18])recessedDisplay(p,z,Math.abs(z)>3);
  p.cbox([-2.61,counterTop,-.44],[-2.26,1,-.03],U,ink,true);
  p.drum(1,[-2.43,1,-.24],.15,U,fascia,true);
  p.bar([-2.48,1.04,-.33],[-2.40,1.04,-.18],U,red);
  p.rbox([-2.48,counterTop,.22],[-2.29,1.0,.58],U,rubber,true);
  for(let i=0;i<3;i++)p.block([-2.44,1,.28+i*.06],[-2.33,1+U,.31+i*.06],trim,false);
  p.bar([-2.35,.96,.55],[-2.23,counterTop,.68],U,rubber);
  p.cbox([-1.94,0,-1.55],[-.82,U,1.55],U,rubber,true);
  p.relief([-1.89,U,-1.49],[-.88,2*U,1.49],[0,2],(x,z)=>Math.round((x+z)/U)%5===0,ink);
  p.translated([-1.5625,U,0],bridgeChair);
  p.translated([-1.5625,0,-3.125],bridgeChair);
  watchTable(p);
  // At the end of the chart table the chair clears both longitudinal aisles.
  p.translated([.625,0,1.9375],q=>bridgeChair(q,true));
  aftInstruments(p);
}

function bench(p:RoomParts,x:number,z:number,length:number,depth:number,top:number){
  for(const dx of [-1,1])for(const dz of [-1,1]){
    const a=x+dx*(length/2-.15), b=z+dz*(depth/2-.13);
    p.block([a-.08,0,b-.08],[a+.08,.07,b+.08],ink);
    p.block([a-.05,.07,b-.05],[a+.05,top-.12,b+.05],trim);
  }
  p.cbox([x-length/2,top-.12,z-depth/2],[x+length/2,top,z+depth/2],U,timber,true);
}

function radioDesk(p:RoomParts){
  bench(p,-.22,-.92,3.81,.78,.88);
  // The key arm pivots between copper cheeks. Its mushroom grip sits above
  // the contact, with daylight under the other end of the lever.
  p.cbox([-.71,.88,-.92],[-.13,.95,-.58],U,ink,true);
  for(const z of [-.85,-.70])p.block([-.53,.95,z],[-.44,1.07,z+.06],'key-copper');
  p.bar([-.63,1.04,-.74],[-.24,1.09,-.74],U,brass,true);
  p.drum(1,[-.24,1.12,-.74],.075,.05,rubber,true);
  p.drum(1,[-.26,.98,-.74],.05,.032,brass,true);
  p.drum(1,[-1.68,.91,-1.1],.15,U,ink,true);
  p.bar([-1.68,.92,-1.1],[-1.68,1.50,-1.1],1.5*U,trim,true);
  p.bar([-1.68,1.5,-1.1],[-1.43,1.5,-1.1],1.5*U,trim,true);
  const arc=(a:number):V3=>[-1.45+.16*Math.cos(a),1.37+.16*Math.sin(a),-1.10];
  for(let n=0;n<8;n++)p.bar(arc(n*Math.PI/8),arc((n+1)*Math.PI/8),U,rubber,true);
  for(const x of [-1.61,-1.29])p.rbox([x-.06,1.24,-1.18],[x+.06,1.4,-1.02],U,ink,true);

  p.cbox([.42,.88,-1.24],[1.34,1.18,-.60],2*U,enamel,true);
  p.block([.50,1.18,-1.14],[1.24,1.25,-.91],ink);
  p.drum(0,[.83,1.27,-1.05],.108,.29,face,true);
  p.block([.51,1.08,-.61],[1.16,1.15,-.57],ink);
  p.block([.55,1.08,-.58],[1.09,1.11,-.48],face);
  p.block([.55,.72,-.51],[1.09,1.08,-.48],face);
  p.drum(0,[.82,.72,-.46],.055,.27,face,true);
  p.relief([.58,.76,-.48],[1.06,1.05,-.45],[0,1],
    (x,y)=>Math.abs(y-.065*Math.sin(20*x))<U,navy);
  p.drum(1,[1.21,1.20,-.72],.06,U,brass,true);
}

function radioChair(p:RoomParts){
  for(let i=0;i<5;i++){
    const a=i*2*Math.PI/5,x=.28*Math.cos(a),z=.28*Math.sin(a);
    p.bar([0,.17,0],[x,.105,z],1.25*U,trim,true);
    p.drum(2,[x,.07,z],.07,.042,rubber,true);
  }
  p.lathe([0,.12,0],.38,.085,h=>h<.15?.085:.06,trim,true);
  p.rbox([-.23,.5,-.22],[.23,.62,.22],2*U,cushion,true);
  p.bar([0,.55,.15],[.04,.97,.30],1.5*U,trim,true);
  p.rbox([-.20,.80,.22],[.27,1.05,.34],2*U,cushion,true);
}

const glyph:Record<string,readonly string[]>={
  D:['110','101','101','101','110'], S:['111','100','111','001','111'],
  C:['111','100','100','100','111'], '7':['111','001','010','010','010'],
};
function callSign(p:RoomParts){
  p.block([.32,1.82,-1.44],[1.48,2.18,-1.31],enamel);
  for(const [i,ch] of [...'DSC7'].entries())
    for(const [row,line] of glyph[ch].entries())for(let col=0;col<3;col++)if(line[col]==='1'){
      const x=.39+(i*4+col)*2*U,y=2.15-(row+1)*2*U;
      p.block([x,y,-1.31],[x+2*U,y+2*U,-1.28],face,false);
    }
}

export function buildRadioInterior(p:RoomParts){
  for(const [i,x] of [-1.75,-.75,.25,1.25].entries())radioCabinet(p,x,i%2+2);
  for(let i=0;i<3;i++){
    const y=2.14+i*.09375;
    p.bar([-1.76,y,1.13],[2.32,y,1.13],U,ink,true);
    p.bar([2.32,y,1.13],[2.55,1.78+i*.08,1.13],U,ink,true);
    p.bar([2.55,1.78+i*.08,1.13],[2.55,1.56,1.13],U,ink,true);
  }
  for(const x of [-1.75,.25,1.25])p.block([x-.0625,2.03,1.07],[x+.0625,2.39,1.20],trim);
  radioDesk(p);
  p.translated([-.47,0,-.27],radioChair);
  // Both clocks read the same minute. The hour hands are in different zones.
  for(const [x,hour] of [[-1.58,-.9],[-.87,1.35]]){
    p.block([x-.14,1.92,-1.47],[x+.14,2.12,-1.34],trim);
    dial(p,2,[x,2.06,-1.32],.26,hour,1);
    p.bar([x,2.06,-1.20],[x+.14,2.15,-1.20],U,ink);
  }
  callSign(p);
  // Open battery rack, with isolators and a strapped pair on each shelf.
  for(const x of [2.10,3.57])for(const z of [.58,1.22])
    p.block([x,0,z],[x+.08,1.66,z+.08],trim);
  for(const y of [.16,.94]){
    p.block([2.10,y,.58],[3.65,y+.09,1.30],ink);
    for(const x of [2.27,2.97]){
      p.cbox([x,y+.09,.68],[x+.53,y+.53,1.20],U,'battery-cobalt',true);
      p.block([x,y+.53,.68],[x+.53,y+.60,1.20],rubber);
      for(const dx of [.09,.44])p.drum(1,[x+dx,y+.64,.81],.05,.04,brass,true);
      p.block([x+.21,y+.12,.65],[x+.30,y+.55,.68],trim,false);
    }
    p.bar([2.71,y+.68,.81],[3.06,y+.68,.81],U,'key-copper',true);
  }
  // End-wall aerial coupler with ceramic feed-throughs.
  p.cbox([3.38,.84,-1.10],[3.88,1.88,.30],2*U,enamel,true);
  dial(p,0,[3.37,1.57,-.63],.19,.74,-1);
  for(let i=0;i<4;i++)p.drum(0,[3.34,1.09,-.88+i*.28],.075,2*U,face,true);
}


function routeChart(p:RoomParts){
  const wall=-1.875, front=wall+2*U;
  // Two flush panels fit between the north-wall ribs. All markings recolour
  // the last voxel of the face so lines and waypoint symbols add no thickness.
  for(const [left,right] of [[-2.625,.1875],[.8125,2.625]]){
    p.block([left,1.375,wall],[right,2.46875,front],rubber);
    p.block([left+U,1.375+U,front-U],[right-U,2.46875-U,front],face,false);
  }
  p.relief([-2.53,1.47,front-U],[.09,2.375,front],[0,1],
    (u,v)=>Math.round(u/U)%12===0 || Math.round(v/U)%8===0,fascia);
  const points=[[-2.40,1.56],[-1.96,1.82],[-1.57,1.74],[-.97,2.16],[-.22,2.25]];
  for(const [i,[x,y]] of points.entries()){
    if(i){
      const [a,b]=points[i-1];
      const left=Math.round(a/U)*U,right=Math.round(x/U)*U;
      for(let col=left;col<right;col+=U){
        const h=Math.round((b+(y-b)*(col+U/2-a)/(x-a))/U)*U;
        p.block([col,h,front-U],[col+U,h+U,front],navy,false);
      }
    }
    p.block([x-U,y-U,front-U],[x+U,y+U,front],red,false);
  }
  p.block([.94,2.16,front-U],[2.5,2.32,front],navy,false);
  for(let i=0;i<3;i++){
    const y=1.56+i*.21875;
    p.block([.97,y,front-U],[1.06,y+.09,front],i===2?red:navy,false);
    p.block([1.19,y+U,front-U],[2.31-i*.16,y+2*U,front],trim,false);
  }
}

function meetingSeat(p:RoomParts,x:number,z:number,sign:number,angle:number){
  const cs=Math.cos(angle),sn=Math.sin(angle);
  const at=(u:number,y:number,v:number):V3=>[x+u*cs-v*sn,y,z+u*sn+v*cs];
  for(let i=0;i<5;i++){
    const a=i*2*Math.PI/5,foot=at(.25*Math.cos(a),.0625,.25*Math.sin(a));
    p.bar(at(0,.15,0),foot,.034,trim,true);
    p.drum(1,foot,.052,.0625,rubber,true);
  }
  p.lathe([x,.125,z],.34375,.09,h=>h<.11?.09:.0625,trim,true);

  // Cross-sections of one upholstered shell: a dished seat folds up into a
  // narrower, raked back. Both the silhouette and the collider turn with it.
  const band=(y0:number,y1:number,half:number,depth:number,offset:number)=>{
    const dz=sign*offset;
    const c=at(0,0,dz),ex=Math.abs(cs)*half+Math.abs(sn)*depth,ez=Math.abs(sn)*half+Math.abs(cs)*depth;
    const min:V3=[c[0]-ex,y0,c[2]-ez],max:V3=[c[0]+ex,y1,c[2]+ez];
    p.model.shapes.push({kind:'custom',min:[min[0]-U/2,y0,min[2]-U/2],max:[max[0],y1-U,max[2]],
      material:cushion,inside:([px,,pz])=>{
        const dx=px+U/2-c[0],dz=pz+U/2-c[2];
        const u=Math.abs(dx*cs+dz*sn),v=Math.abs(-dx*sn+dz*cs);
        const radius=Math.min(2*U,depth);
        return Math.hypot(Math.max(0,u-half+radius),Math.max(0,v-depth+radius))<=radius;
      }});
    p.solids.push({min,max});
  };
  band(.4375,.50,.234375,.21875,0);
  band(.50,.5625,.25,.234375,0);
  band(.5625,.6875,.21875,.078125,.15625);
  band(.6875,.84375,.234375,.0625,.1875);
  band(.84375,.96875,.21875,.0625,.21875);
  band(.96875,1,.1875,.046875,.21875);
}

function flask(p:RoomParts,x:number,y:number,z:number){
  p.lathe([x,y,z],.38,.105,h=>h<.03?.08:h<.27?.105:h<.32?.07:.085,trim,true);
  p.drum(1,[x,y+.365,z],.082,U,ink,true);
}

function cup(p:RoomParts,x:number,y:number,z:number){
  p.drum(1,[x,y+.08,z],.085,.08,face,true);
  p.carve([x-.05,y+.10,z-.05],[x+.05,y+.17,z+.05]);
  p.ring(2,[x+.08,y+.09,z],.045,.024,face,true);
}

function briefingSideboard(p:RoomParts){
  // Two low cabinets sit along the south wall, beyond the west door sweep.
  bench(p,3.45,1.54,1.29,.50,.88);
  p.cbox([2.89,.15,1.33],[4.01,.76,1.77],U,enamel,true);
  p.block([3.41,.22,1.30],[3.47,.68,1.33],ink,false);
  flask(p,3.21,.88,1.52); cup(p,3.65,.88,1.53);
  // Five boards leave a real open front around the miniature ship and cup.
  p.block([2.95,1.1875,1.56],[4,1.28125,1.875],timber);
  p.block([2.95,1.78125,1.56],[4,1.875,1.875],timber);
  for(const x of [2.95,3.90625])p.block([x,1.28125,1.56],[x+.09375,1.78125,1.875],timber);
  p.block([3.04,1.28125,1.84375],[3.90625,1.78125,1.875],enamel);
  p.lathe([3.22,1.28125,1.73],.37,.115,h=>h<.06?.10:h<.18?.04:.06+(h-.18)*.28,brass,true);
  for(const sign of [-1,1])p.ring(2,[3.22+sign*.10,1.55,1.73],.06,.025,brass);
  p.cbox([3.44,1.28125,1.65],[3.86,1.39,1.81],U,ink,true);
  p.block([3.59,1.39,1.68],[3.76,1.48,1.77],face);
  p.bar([3.63,1.47,1.73],[3.63,1.65,1.73],U,brass,true);
  // Freestanding stand in the opposite corner clears the eastern door.
  p.lathe([4.42,0,-1.40],.14,.24,h=>.24-h*.6,ink,true);
  p.drum(1,[4.42,.96,-1.40],.055,.83,timber,true);
  for(let i=0;i<4;i++){
    const a=i*Math.PI/2,tip:V3=[4.42+.20*Math.cos(a),1.83,-1.40+.20*Math.sin(a)];
    p.bar([4.42,1.55,-1.40],tip,U,brass,true);p.drum(1,tip,.05,U,timber,true);
  }
}

export function buildBriefingInterior(p:RoomParts,height:number){
  bench(p,0,0,4.6,1.15,.875);
  p.block([-.94,.875,-.41],[.50,.90625,.40],face);
  p.relief([-.90,.90625,-.37],[.46,.9375,.35],[0,2],
    (u,v)=>Math.round(u/U)%9===0||Math.abs(v-.16*Math.sin(6*u))<U,navy);
  p.bar([-.81,.94,.19],[-.55,.94,-.04],U,brass);
  p.bar([-.55,.94,-.04],[-.63,.94,.26],U,brass);
  p.cbox([.81,.875,-.18],[1.41,.96875,.31],U,enamel,true);
  p.block([.85,.96875,-.14],[.91,1,.27],ink,false);
  flask(p,-1.81,.875,.16);cup(p,-1.44,.875,-.06);cup(p,1.85,.875,.09);
  for(const x of [-1.6875,-.5625,.5625,1.6875]){
    meetingSeat(p,x,-.71875,-1,0);
    meetingSeat(p,x,.71875,1,0);
  }
  meetingSeat(p,-2.6875,0,1,Math.PI/2);
  routeChart(p);

  const x=2.75,bottom=2.25,top=bottom+34*U,halfWidth=37*U;
  const west=x-2*U,east=x+2*U;
  p.cbox([west,bottom,-halfWidth],[east,top,halfWidth],U,rubber,true);
  p.block([west,bottom+2*U,-halfWidth+U],[west+U,top-U,halfWidth-U],'crt-off',false);
  p.rbox([west,top,-.25],[east,top+2*U,.25],U,ink,true);
  p.drum(0,[west-U/2,top+U,0],U,U/2,trim,true);
  for(const z of [-.71875,.71875]){
    p.cbox([x-.125,height-2*U,z-.125],[x+.125,height,z+.125],U,ink,true);
    p.block([x-U,top,z-U],[x+U,height-2*U,z+U],ink);
    p.block([x,top-6*U,z-2*U],[east+U,top,z+2*U],enamel);
  }
  for(const z of [-.42,.42]){
    p.block([east,top-.31,z-.25],[east+U,top-.125,z+.25],enamel);
    p.relief([east,top-.31,z-.25],[east+U,top-.125,z+.25],[2,1],
      (u)=>Math.round(u/U)%3===0,rubber);
  }
  briefingSideboard(p);
}
