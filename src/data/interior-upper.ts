import type { RoomParts } from './room-models.ts';
import { VOXEL_UNIT, type V3 } from './voxel-shapes.ts';

const U = VOXEL_UNIT.standard;
const enamel = 'pilot-enamel', ink = 'console-ink', brass = 'helm-brass', timber = 'chart-cherry';
const face = 'projection-silver', trim = 'wall-rib', rubber = 'rubber-carbon', navy = 'chart-ink';

// A case stands on a narrower kick plate. Door seams, retaining screws and
// louvres are the final coat on the front, leaving the body and its feet readable.
function radioCabinet(p: RoomParts, x: number, channels: number) {
  const left=x-.48, right=x+.48, front=.66;
  p.cbox([left+.06,0,front+.06],[right-.06,.16,1.24],U,ink,true);
  p.cbox([left,.16,front],[right,2.05,1.26],2*U,enamel,true);
  for(let row=0;row<3;row++){
    const y=.24+row*.58;
    p.rbox([left+.06,y,front-2*U],[right-.06,y+.53,front],U,ink,true);
    p.block([left+.12,y+.31,front-3*U],[x+.08,y+.44,front-2*U],face,false);
    p.relief([left+.12,y+.33,front-4*U],[x+.08,y+.41,front-3*U],[0,1],
      (u,v)=>Math.round(u/U)%3===0 && v>-.03,navy);
    p.bar([x-.14,y+.32,front-3*U],[x-.08+row*U,y+.42,front-3*U],U,'paint-red');
    for(let k=0;k<channels;k++)
      p.drum(2,[left+.16+k*.17,y+.16,front-3*U],k===0?.09:.052,2*U,k===0?brass:trim,true);
    for(let k=0;k<3;k++)p.block([x+.19,y+.25+k*.08,front-3*U],[right-.1,y+.28+k*.08,front-2*U],trim,false);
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
  p.bar(at(0,0,3*U),at(Math.sin(angle)*r*.72,Math.cos(angle)*r*.72,3*U),U,'paint-red');
  p.drum(axis,at(0,0,3*U),U,U,ink);
}

function consoleBase(p:RoomParts,z:number,half:number,height:number){
  p.cbox([-2.15,0,z-half+.08],[-1.57,.14,z+half-.08],U,ink,true);
  p.cbox([-2.19,.14,z-half+.06],[-1.59,height-.1,z+half-.06],2*U,enamel,true);
  p.cbox([-2.25,height-.1,z-half],[-1.5,height,z+half],U,ink,true);
  for(const dz of [-1,1])p.block([-1.59,.21,z+dz*(half-.16)-U],[-1.56,height-.16,z+dz*(half-.16)+U],trim,false);
}

// The axle faces aft. Grips, spokes and rim share the same angles so the
// eight open sectors remain visible against the pedestal.
function wheel(p:RoomParts){
  const axle=-1.38, y=.65;
  p.drum(0,[-1.54,y,0],.13,.17,brass,true);
  p.ring(0,[axle,y,0],.32,1.5*U,brass,true);
  for(let n=0;n<8;n++){
    const a=n*Math.PI/4, point=(r:number):V3=>[axle,y+r*Math.cos(a),r*Math.sin(a)];
    p.spike(point(.08),point(.33),1.25*U,U,brass,true);
    p.spike(point(.34),point(.445),1.65*U,1.15*U,timber,true);
  }
  p.drum(0,[axle+.04,y,0],.11,2*U,ink,true);
  p.drum(0,[axle+.10,y,0],.065,U,brass,true);
}

function telegraph(p:RoomParts,z:number){
  consoleBase(p,z,.51,.60);
  for(const dz of [-.2,.2]){
    p.drum(2,[-1.86,.67,z+dz],.20,.095,brass,true);
    for(let n=-2;n<=2;n++){
      const a=n*.40;
      p.bar([-1.86+.15*Math.sin(a),.67+.15*Math.cos(a),z+dz+.095],
        [-1.86+.19*Math.sin(a),.67+.19*Math.cos(a),z+dz+.095],U*.65,ink);
    }
    const tip:V3=[-1.85+dz,.974,z+dz];
    p.bar([-1.86,.70,z+dz],tip,1.1*U,trim,true);
    p.drum(2,tip,.07,.095,timber,true);
  }
}

function bridgeChair(p:RoomParts){
  p.cbox([-.31,0,-.32],[.31,.09,.32],U,ink,true);
  p.lathe([0,.09,0],.61,.14,h=>h<.1?.14:.09,trim,true);
  // The bent upper spindle still bears the displaced seat.
  p.bar([0,.67,0],[.15,.89,.06],.09,enamel,true);
  p.rbox([-.18,.86,-.24],[.49,1,.36],2*U,ink,true);
  for(const z of [-.18,.29])p.bar([.39,.93,z],[.54,1.40,z+.04],1.4*U,trim,true);
  p.rbox([.47,1.21,-.19],[.63,1.52,.37],2*U,enamel,true);
  p.ring(1,[0,.36,0],.25,U,trim,true);
}

export function buildBridgeInterior(p:RoomParts){
  consoleBase(p,0,.64,.84);
  wheel(p);
  // A stepped inclined instrument binnacle, and the VHF handset on its clip.
  for(let i=0;i<3;i++)p.block([-2.08+i*.12,.84,-.34],[-1.96+i*.12,1.03-i*.0625,.24],ink);
  p.drum(1,[-2,.997,-.05],.16,.05,face,true);
  p.bar([-2,1.047,-.15],[-1.94,1.047,.03],U,'paint-red');
  p.rbox([-2.10,.84,.31],[-1.86,.98,.50],U,rubber,true);
  for(let i=0;i<3;i++)p.block([-2.05+i*.06,.98,.34],[-2.02+i*.06,1.01,.46],trim,false);
  p.bar([-1.89,.88,.43],[-1.68,.83,.51],U,rubber);
  telegraph(p,-1.55); telegraph(p,1.55);
  consoleBase(p,-3.08,.66,.73);
  p.rbox([-2.17,.73,-3.54],[-1.72,.99,-2.62],2*U,enamel,true);
  p.drum(0,[-1.72,.86,-3.08],.125,U,'crt-off',true);
  p.block([-2.02,.99,-3.53],[-1.57,1.0625,-2.63],ink);
  for(const z of [-3.52,-2.69])p.block([-1.72,.78,z],[-1.57,.99,z+.06],ink);
  for(const z of [-3.45,-2.72])p.drum(1,[-1.61,.75,z],.058,.032,brass,true);
  p.cbox([-1.30,0,-2.17],[-.60,U,2.17],U,rubber,true);
  p.relief([-1.25,U,-2.10],[-.65,2*U,2.10],[0,2],(x,z)=>Math.round((x+z)/U)%5===0,ink);
  p.translated([.48,0,.78],bridgeChair);

  p.cbox([2.55,.9,-1.56],[2.88,2.20,-.03],2*U,enamel,true);
  for(let i=0;i<3;i++){
    const z=-1.28+i*.46;
    dial(p,0,[2.55,1.83,z],.18,i*.6-.6,-1);
    p.rbox([2.48,1.18,z-.12],[2.55,1.47,z+.12],U,ink,true);
    p.block([2.45,1.31,z-.08],[2.48,1.38,z+.08],i===2?'paint-red':brass);
  }
  p.block([2.49,1.99,-1.38],[2.55,2.12,-.24],brass);
  p.relief([2.46,2,-1.38],[2.49,2.11,-.24],[2,1],(u,v)=>Math.round((u+v)/U)%6<2,ink);
  // Buoy straps cross the tube only, preserving the hole.
  p.block([2.65,1.49,.62],[2.88,1.65,.85],trim);
  p.ring(0,[2.63,1.34,.74],.30,.085,'med-coral',true);
  for(const a of [0,Math.PI/2,Math.PI,3*Math.PI/2]){
    const point=(r:number):V3=>[2.63,1.34+r*Math.cos(a),.74+r*Math.sin(a)];
    p.bar(point(.235),point(.36),.07,face);
  }
  p.block([2.47,.98,1.32],[2.88,1.08,1.84],timber);
  for(const z of [1.45,1.67])p.drum(0,[2.64,1.19,z],.11,.14,ink,true);
  p.bar([2.63,1.19,1.45],[2.63,1.19,1.67],U,brass);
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
  p.rbox([-.23,.5,-.22],[.23,.62,.22],2*U,ink,true);
  p.bar([0,.55,.15],[.04,.97,.30],1.5*U,trim,true);
  p.rbox([-.20,.80,.22],[.27,1.05,.34],2*U,enamel,true);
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
  // A wall roll with a weighted hem, mounted in front of the ribs on two ears.
  for(const x of [-1.28,1.28])p.block([x-.08,2.56,-1.96875],[x+.08,2.74,-1.72],trim);
  p.cbox([-1.40625,1.125,-1.875],[1.40625,2.6875,-1.75],U,ink,true);
  p.block([-1.34,1.19,-1.75],[1.34,2.60,-1.72],face);
  p.drum(0,[0,2.69,-1.78],.085,1.46,ink,true);
  p.drum(0,[0,1.15,-1.74],.046,1.39,trim,true);
  p.relief([-1.27,1.25,-1.72],[1.27,2.54,-1.69],[0,1],
    (u,v)=>Math.round(u/U)%13===0 || Math.round(v/U)%11===0,'deck-tread');
  const leg=(x:number,y:number,a:number,b:number,paint:string)=>
    p.bar([x,y,-1.67],[a,b,-1.67],.025,paint);
  const route=[[-1.10,1.47],[-.70,1.80],[-.38,1.74],[.13,2.21],[1.08,2.38]];
  for(let i=0;i<route.length;i++){
    const [x,y]=route[i];
    if(i){const [a,b]=route[i-1];leg(a,b,x,y,navy);}
    p.drum(2,[x,y,-1.66],.0625,U,'med-coral');
  }
  const hull=[[.12,1.65],[1.14,1.65],[.98,1.48],[.26,1.48],[.12,1.65]];
  for(let i=1;i<hull.length;i++)leg(hull[i-1][0],hull[i-1][1],hull[i][0],hull[i][1],ink);
  p.block([.72,1.65,-1.69],[.98,1.77,-1.65],navy,false);

  p.cbox([1.73,1.32,-1.96875],[3.22,2.30,-1.78],U,trim,true);
  p.block([1.79,1.38,-1.78],[3.16,2.24,-1.75],face);
  p.relief([1.81,1.42,-1.75],[3.12,2.18,-1.72],[0,1],
    (u,v)=>Math.round(u/U)%13===0 || Math.round(v/U)%6===0,navy);
  for(const [x,y] of [[2,2.10],[2.47,1.89],[2.86,1.67]])p.block([x,y,-1.72],[x+.19,y+.06,-1.69],'med-coral',false);
}

function meetingSeat(p:RoomParts,x:number,z:number,sign:number,angle:number){
  const pos=(u:number,y:number,v:number):V3=>[x+u*Math.cos(angle)-v*Math.sin(angle),y,z+u*Math.sin(angle)+v*Math.cos(angle)];
  // Turn the whole seat, legs and back around the same vertical axis.
  for(const u of [-.20,.20])for(const v of [-.15,.15])
    p.bar(pos(u*1.10,.035,v*1.10),pos(u,.46,v),1.2*U,trim,true);
  // The horizontal slats keep both the rotation and the narrow gaps on the back.
  for(let i=-2;i<=2;i++)p.bar(pos(-.20,.48,i*.076),pos(.20,.48,i*.076),.065,enamel,true);
  for(const u of [-.18,.18])p.bar(pos(u,.46,sign*.15),pos(u,.95,sign*.23),U,trim,true);
  for(const y of [.75,.89])p.bar(pos(-.20,y,sign*.22),pos(.20,y,sign*.22),.068,enamel,true);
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
  const z=.625;
  bench(p,0,z,5,1.35,.875);
  p.relief([-2.43,.875,z-.62],[2.43,.90625,z+.62],[0,2],(_,v)=>Math.round(v/U)%10===0,'wood-walnut');
  // Sea chart, dividers, clasped folder and thermos on the actual tabletop.
  p.block([-.94,.875,.18],[.50,.90625,.99],face);
  p.relief([-.90,.90625,.22],[.46,.9375,.94],[0,2],
    (u,v)=>Math.round(u/U)%9===0||Math.abs(v-.16*Math.sin(6*u))<U,navy);
  p.bar([-.81,.94,.78],[-.55,.94,.55],U,brass);
  p.bar([-.55,.94,.55],[-.63,.94,.85],U,brass);
  p.cbox([.81,.875,.41],[1.41,.96875,.90],U,enamel,true);
  p.block([.85,.96875,.45],[.91,1,.86],ink,false);
  flask(p,-1.81,.875,.75);cup(p,-1.44,.875,.53);cup(p,1.85,.875,.68);
  for(const [i,x] of [-1.72,-.58,.60,1.74].entries()){
    meetingSeat(p,x,-.24-(i===2?.08:0),-1,i===2?.16:0);
    meetingSeat(p,x,1.53+(i===0?.04:0),1,i===0?-.17:0);
  }
  routeChart(p);
  p.cbox([-.18,height-.09,-.12],[.18,height,.12],U,ink,true);
  p.drum(1,[0,height-.27,0],.065,.19,trim,true);
  p.rbox([-.33,height-.68,-.23],[.33,height-.45,.24],2*U,face,true);
  p.drum(2,[0,height-.56,-.25],.106,.09,ink,true);
  p.drum(2,[0,height-.56,-.34],.07,U,'crt-off',true);
  for(let i=0;i<4;i++)p.block([.15,height-.63+i*U,.23],[.27,height-.61+i*U,.26],ink,false);
  briefingSideboard(p);
}
