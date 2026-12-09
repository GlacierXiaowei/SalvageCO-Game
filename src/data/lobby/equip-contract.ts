import { GAME_MESHES, LAB_MODELS } from '../game-models.ts';
import { RoomParts } from '../room-models.ts';
import { modelBounds } from '../../logic/voxelize.ts';
import { ell, type V3 } from '../voxel-shapes.ts';

const dark='survey-basalt', teal='survey-teal-steel', silver='survey-silver', white='survey-white',
  yellow='survey-yellow', black='rubber-carbon', glass='survey-glass', lamp='survey-lamp', red='survey-red';
type ZoneChunk={id:string;build:()=>RoomParts;pos:V3};
export const equipChunks:ZoneChunk[]=[];
function chunk(id:string,pos:V3,draw:(p:RoomParts)=>void,fine=false){
  equipChunks.push({id,pos,build:()=>{
    const p=new RoomParts(id);
    if(fine)p.model.unit=1/64;
    draw(p);return p;
  }});
}
const slots=[[1.95,-7.30],[2.63,-5.97],[1.77,-6.08],[2.65,-4.23],[1.66,-4.38],
  [2.71,-3.13],[2.09,-3.14],[1.51,-3.11]];
// Fit each hung assembly using the SAME pivot and child offsets as the render meshes.
export const LOBBY_MOUNTS=LAB_MODELS.map((m,i)=>{
  const parts=[{key:m.key,at:[0,0,0] as V3},...m.parts];
  const lo=[Infinity,Infinity,Infinity],hi=lo.map(n=>-n);
  for(const p of parts){
    const model=GAME_MESHES[p.key],[a,b]=modelBounds(model);
    for(let k=0;k<3;k++){
      const shift=p.at[k]-(model.pivot?.[k]??0),pad=model.unit*.53;
      lo[k]=Math.min(lo[k],a[k]+shift-pad);hi[k]=Math.max(hi[k],b[k]+shift+pad);
    }
  }
  const pos:V3=[-14.71-lo[0],slots[i][0]-(lo[1]+hi[1])/2,slots[i][1]-(lo[2]+hi[2])/2];
  const move=(v:readonly number[]):V3=>[pos[0]+v[0],pos[1]+v[1],pos[2]+v[2]];
  return {key:m.key,pos,yaw:0,min:move(lo),max:move(hi),parts:parts.map(p=>({key:p.key,pos:move(p.at)}))};
});
function dial(p:RoomParts,x:number,y:number,z:number,r:number,face:number){
  p.drum(0,[x,y,z],r,.043,dark);
  p.drum(0,[x+face*.045,y,z],r*.82,.025,white);
  p.bar([x+face*.08,y,z],[x+face*.08,y+r*.39,z-r*.48],.017,red);
}
chunk('gear-grid',[-15,0,-5.18],p=>{
  p.cbox([-.16,1.08,-2.38],[.04,3.08,2.4],.065,teal,true);
  p.block([.03,1.17,-2.29],[.10,2.99,2.31],dark,false);
  // Slotted extruded rails with alternating keyholes and captive end screws.
  for(let y=1.25;y<3;y+=.268){
    p.block([.095,y,-2.25],[.137,y+.059,2.26],silver,false);
    p.relief([.13,y,-2.17],[.161,y+.031,2.18],[2,1],z=>Math.cos(z*24)>.38,black);
  }
  for(const z of [-2.30,2.32])for(const y of [1.20,2.05,2.93])p.drum(0,[.087,y,z],.045,.056,silver);
  for(const [i,m] of LOBBY_MOUNTS.entries()){
    const z=slots[i][1]+5.18,y=slots[i][0];
    for(const d of [-1,1]){
      const spread=Math.min(.23,(m.max[2]-m.min[2])*.32);
      p.block([.137,y-.06,z+d*spread-.04],[.282,y+.035,z+d*spread+.04],black,false);
      p.block([.24,y-.02,z+d*spread-.052],[.278,y+.054,z+d*spread+.052],yellow,false);
    }
  }
  p.cbox([-.11,3.06,-2.48],[.18,3.22,2.49],.052,teal,true);
  p.block([.15,3.055,-2.28],[.20,3.10,2.28],lamp,false);
});
chunk('gear-bench',[-14.67,0,-5.14],p=>{
  p.cbox([-.42,.84,-2.47],[.72,1.02,2.46],.065,silver,true);
  p.block([.42,.997,-2.04],[.62,1.031,.85],black,false);
  for(const z of [-1.85,1.76]){
    p.cbox([-.38,.12,z-.43],[.50,.84,z+.43],.066,teal,true);
    for(let i=0;i<3;i++){
      const y=.19+i*.21;p.block([.49,y,z-.37],[.53,y+.17,z+.37],dark,false);
      p.bar([.57,y+.118,z-.21],[.57,y+.118,z+.21],.029,silver);
    }
    for(const d of [-.29,.29])p.block([-.3,0,z+d-.054],[.49,.125,z+d+.054],black,true);
  }
  p.block([-.32,.21,-1.4],[.30,.29,1.36],silver,true);
  for(const z of [-.83,-.18,.47]){
    p.rbox([-.25,.30,z-.24],[.31,.56,z+.24],.055,dark,true);
    p.block([.30,.40,z-.101],[.335,.47,z+.101],yellow,false);
  }
  // Vise screw with sliding tommy bar, raised on a bolted shoe.
  p.drum(1,[.28,1.06,1.68],.23,.043,dark,true);
  p.cbox([.12,1.09,1.44],[.45,1.30,1.87],.04,teal,true);
  for(const z of [1.42,1.84])p.block([.13,1.28,z],[.46,1.39,z+.07],silver,true);
  p.drum(2,[.29,1.17,1.98],.045,.13,silver,true);
  p.bar([.29,1.03,2.09],[.29,1.31,2.09],.025,silver);
});
chunk('gear-suit',[-14.76,0,-8.20],p=>{
  p.cbox([-.52,.0,-.63],[.65,.20,.63],.095,dark,true);
  p.block([-.51,.17,-.58],[-.40,2.79,.58],teal,true);
  for(const z of [-.59,.59])p.block([-.47,.18,z-.046],[.58,2.78,z+.046],silver,true);
  p.carve([-.32,.35,-.68],[.43,2.58,.68],([,y])=>y>.45);
  p.cbox([-.52,2.76,-.64],[.63,2.95,.64],.075,yellow,true);
  p.block([.33,2.73,-.46],[.53,2.78,.46],lamp,false);
  for(const side of [-1,1]){
    const z=side*.185;
    p.cbox([-.10,.22,z-.14],[.35,.42,z+.13],.06,black,true);
    p.bar([.03,.41,z],[.02,1.06,z*.85],.135,yellow,true);
    for(const y of [.48,.69,.77])p.drum(1,[.025,y,z],.132,.033,black);
    p.bar([.01,1.77,side*.29],[.11,1.26,side*.414],.128,yellow,true);
    p.drum(1,[.10,1.25,side*.41],.125,.055,black);
    p.rbox([-.010,1.05,side*.41-.099],[.215,1.24,side*.41+.099],.06,dark,true);
  }
  p.rbox([-.20,.99,-.32],[.20,1.82,.32],.12,yellow,true);
  p.cbox([.18,1.28,-.27],[.29,1.65,.27],.079,dark,true);
  dial(p,.295,1.51,-.085,.084,1);p.drum(0,[.31,1.48,.138],.050,.031,red);
  p.drum(1,[0,1.80,0],.262,.075,silver,true);
  p.model.shapes.push(ell([.023,2.075,0],[.266,.281,.278],yellow),ell([.155,2.087,0],[.19,.173,.214],glass));
  p.solids.push({min:[-.24,1.82,-.28],max:[.35,2.36,.28]});
  p.ring(0,[.222,2.087,0],.222,.033,silver);
  p.bar([-.17,1.88,.17],[-.28,1.31,.20],.055,black);
},true);
chunk('gear-oxygen',[-14.80,0,-2.06],p=>{
  p.cbox([-.49,.02,-.57],[.54,.15,.64],.08,teal,true);
  for(const z of [-.26,.32]){
    p.lathe([0,.14,z],1.39,.236,y=>y<.10?.18+y*.52:y<1.12?.236:Math.max(.077,.236-(y-1.12)*.60),yellow,true);
    for(const y of [.49,.575,.96])p.drum(1,[0,y,z],.244,.032,black);
    p.drum(1,[0,1.58,z],.076,.079,'marine-brass',true);
    p.ring(1,[0,1.74,z],.10,.024,red);
    dial(p,.082,1.59,z,.081,1);
    p.bar([-.09,1.58,z],[-.31,1.33,z],.037,black);
  }
  // Wall-mounted spare hard hats beside the charging manifold.
  p.block([-.44,1.90,-.59],[-.37,2.63,.64],teal,true);
  for(const z of [-.30,.32]){
    p.bar([-.38,2.08,z],[.05,2.08,z],.06,silver,true);
    p.model.shapes.push(ell([.04,2.25,z],[.231,.209,.221],yellow),ell([.15,2.24,z],[.157,.137,.172],glass));
    p.drum(1,[.035,2.086,z],.189,.045,black,true);
    p.solids.push({min:[-.19,2.04,z-.23],max:[.32,2.47,z+.23]});
  }
},true);
chunk('gear-travelling-hoist',[-14.32,0,-5.16],p=>{
  for(const y of [3.54,3.88])p.block([-.23,y,-3.53],[.24,y+.10,3.53],yellow,true);
  p.block([-.078,3.64,-3.51],[.079,3.89,3.51],yellow,true);
  for(const z of [-3.26,3.22]){
    p.bar([-.13,3.70,z],[-1.08,4.39,z],.13,teal,true);
    p.block([-1.28,4.30,z-.23],[-.97,4.56,z+.23],silver,true);
  }
  p.cbox([-.28,3.31,.89],[.29,3.60,1.48],.062,dark,true);
  for(const z of [.975,1.39])p.drum(0,[.22,3.58,z],.125,.085,silver,true);
  p.drum(2,[0,3.23,1.17],.145,.23,yellow,true);
  for(const z of [1.10,1.25])p.bar([.0,3.17,z],[.0,2.89,z],.026,black);
  p.ring(2,[0,2.79,1.175],.105,.030,silver);
});

// The shell's actual daylight port at z=-6.625 stays clear to the left of the board.
chunk('dispatch-board',[15.18,0,-4.42],p=>{
  p.cbox([-.03,.92,-1.58],[.17,3.15,1.62],.085,silver,true);
  p.cbox([-.10,1.02,-1.49],[.03,3.05,1.53],.065,dark,true);
  for(const y of [1.02,3.05])for(let i=0;i<8;i++)p.drum(0,[-.062,y,-1.39+i*.405],.043,.057,silver);
  for(const z of [-1.50,1.54])for(const y of [1.46,2.02,2.60])p.drum(0,[-.064,y,z],.043,.058,silver);
  const sheets=[[-.95,2.36,.49,.68],[-.28,2.34,.53,.69],[.62,2.25,.73,.78],[-.74,1.63,.69,.45],[.18,1.55,.47,.43]];
  for(const [z,y,w,h] of sheets){
    p.block([-.144,y-h/2,z-w/2],[-.095,y+h/2,z+w/2],white,false);
    p.drum(0,[-.161,y+h/2-.051,z],.047,.023,red);
    p.block([-.168,y+.14*h,z-w*.32],[-.141,y+.21*h,z+w*.26],teal,false);
    for(const d of [-.20,-.06])p.block([-.170,y+d*h,z-w*.32],[-.142,y+d*h+.03,z+w*.19],silver,false);
  }
  for(const z of [-1.16,1.16])p.spike([.52,3.36,z],[-.45,3.45,z],.085,.060,silver,true);
  p.cbox([-.64,3.34,-1.38],[-.35,3.54,1.38],.075,teal,true);
  p.block([-.57,3.31,-1.25],[-.39,3.37,1.25],lamp,false);
  p.block([.18,.36,-1.58],[.57,.80,1.61],teal,true);
});
chunk('dispatch-console',[14.85,0,-2.06],p=>{
  p.cbox([-.41,.02,-.60],[.48,.17,.60],.08,dark,true);
  p.cbox([-.31,.16,-.46],[.37,1.08,.47],.065,teal,true);
  p.cbox([-.56,1.04,-.63],[.43,1.22,.66],.077,silver,true);
  p.cbox([-.44,1.20,-.59],[.35,1.32,.58],.065,dark,true);
  p.rbox([-.20,1.30,-.45],[.16,1.35,.12],.05,glass,false);
  for(const z of [.27,.44])p.drum(1,[-.11,1.36,z],.065,.035,z>.4?yellow:red);
  for(let j=0;j<4;j++)p.block([-.335,.35+j*.11,-.26],[-.302,.40+j*.11,.26],black,false);
  for(const z of [.64,.89]){
    p.bar([.44,.03,z],[.44,3.88,z],.094,white,true);
    p.bar([.44,3.88,z],[.74,4.17,z],.094,white,true);
    for(const y of [.26,.95,2.13,3.65])p.drum(1,[.44,y,z],.122,.05,teal);
  }
  p.ring(0,[.28,1.97,.64],.14,.032,red);
  for(const a of [0,Math.PI/3,Math.PI*2/3])p.bar([.28,1.97+.14*Math.sin(a),.64+.14*Math.cos(a)],
    [.28,1.97-.14*Math.sin(a),.64-.14*Math.cos(a)],.023,red);
},true);
chunk('dispatch-port-reveal',[15.70,0,-6.625],p=>{
  p.ring(0,[0,3.28,0],1.18,.065,teal);
  for(let i=0;i<12;i++){
    const a=i*Math.PI/6,y=3.28+1.24*Math.cos(a),z=1.24*Math.sin(a);
    p.drum(0,[-.035,y,z],.061,.055,silver);
  }
  for(const z of [-.84,.84])p.bar([-.081,1.66,z],[.12,1.80,z],.063,teal,true);
  p.cbox([-.25,1.61,-1.12],[.14,1.72,1.12],.047,silver,true);
});
