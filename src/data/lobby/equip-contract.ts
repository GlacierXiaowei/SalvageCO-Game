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
// World Y/Z centres: the crowbar stands beside two rows of tools and three accessory bays.
const slots=[[2.09,-7.32],[2.62,-5.99],[1.76,-5.99],[2.62,-4.25],[1.76,-4.25],
  [2.68,-3.11],[2.10,-3.11],[1.52,-3.11]];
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
const panel='worn-steel', frame='instrument-steel', trim='wall-rib', fabric='survey-floor';
chunk('gear-grid',[-15,0,-5.18],p=>{
  p.cbox([-.16,1.08,-2.38],[.052,3.08,2.4],.045,frame,true);
  p.cbox([.04,1.12,-2.34],[.105,3.04,2.36],.033,panel,false);
  // Three removable steel panels, with recessed fasteners along the two joins.
  for(const z of [-1.65,1.47]){
    p.block([.07,1.16,z-.013],[.112,3.0,z+.013],frame,false);
    for(const y of [1.24,2.89])
      p.drum(0,[.11,y,z+.071],.032,.018,'marine-steel');
  }
  for(const z of [-2.27,2.29])for(const y of [1.20,2.96])
    p.drum(0,[.107,y,z],.034,.027,trim);
  for(const [i,m] of LOBBY_MOUNTS.entries()){
    const z=slots[i][1]+5.18,y=slots[i][0];
    for(const d of [-1,1]){
      const spread=Math.min(.23,(m.max[2]-m.min[2])*.32);
      p.block([.102,y-.06,z+d*spread-.04],[.282,y+.035,z+d*spread+.04],black,false);
      p.block([.24,y-.02,z+d*spread-.052],[.278,y+.054,z+d*spread+.052],frame,false);
    }
  }
});
chunk('gear-bench',[-14.67,0,-5.14],p=>{
  p.cbox([-.42,.84,-2.47],[.72,1.02,2.46],.065,trim,true);
  // Inset rubber work mat and the exposed edge of the folded stainless top.
  p.cbox([-.24,1.005,-1.88],[.53,1.038,.67],.058,black,false);
  p.cbox([-.19,1.024,-1.81],[.48,1.047,.60],.048,'pilot-enamel',false);
  for(const z of [-1.72,-1.61,-1.50])
    p.block([-.12,1.04,z],[.41,1.062,z+.032],black,false);
  p.block([.68,.953,-2.35],[.725,.99,2.35],'marine-steel',false);
  // A shallow magnetic parts tray keeps washers away from the clamp.
  p.cbox([-.23,1.022,.77],[.34,1.11,1.23],.05,'marine-steel',true);
  p.carve([-.18,1.066,.83],[.29,1.15,1.17]);
  p.block([-.18,1.04,.83],[.29,1.065,1.17],panel,false);
  for(const z of [.92,1.08])p.ring(1,[.09,1.079,z],.055,.018,'busbar-copper');
  for(const z of [-1.85,1.76]){
    p.cbox([-.38,.12,z-.43],[.50,.84,z+.43],.066,'pilot-enamel',true);
    for(let i=0;i<3;i++){
      const y=.19+i*.21;
      p.cbox([.49,y,z-.37],[.54,y+.17,z+.37],.03,'steamer-enamel',false);
      p.block([.53,y+.06,z-.22],[.555,y+.139,z+.22],dark,false);
      p.bar([.57,y+.12,z-.21],[.57,y+.12,z+.21],.029,'marine-steel');
      p.block([.53,y+.045,z+.26],[.557,y+.105,z+.32],'survey-floor',false);
    }
    for(const d of [-.29,.29])p.block([-.3,0,z+d-.054],[.49,.125,z+d+.054],black,true);
  }
  p.block([-.32,.21,-1.4],[.30,.29,1.36],trim,true);
  for(const z of [-.83,-.18,.47]){
    p.rbox([-.25,.30,z-.24],[.31,.56,z+.24],.055,dark,true);
    p.block([.30,.40,z-.101],[.335,.47,z+.101],fabric,false);
  }
  // Vise screw with sliding tommy bar, raised on a bolted shoe.
  p.drum(1,[.28,1.06,1.68],.23,.043,dark,true);
  p.cbox([.12,1.09,1.44],[.45,1.30,1.87],.04,'item-midnight-enamel',true);
  for(const z of [1.42,1.84])p.block([.13,1.28,z],[.46,1.39,z+.07],'marine-steel',true);
  p.drum(2,[.29,1.17,1.92],.080,.05,'key-copper',true);
  p.drum(2,[.29,1.17,1.98],.045,.13,trim,true);
  p.bar([.29,1.03,2.09],[.29,1.31,2.09],.025,trim);
});
chunk('gear-suit',[-14.76,0,-8.20],p=>{
  p.cbox([-.52,.0,-.63],[.65,.20,.63],.095,dark,true);
  p.block([-.51,.17,-.58],[-.40,2.79,.58],frame,true);
  for(const z of [-.59,.59])p.block([-.47,.18,z-.046],[.58,2.78,z+.046],trim,true);
  p.carve([-.32,.35,-.68],[.43,2.58,.68],([,y])=>y>.45);
  p.cbox([-.50,2.76,-.64],[.52,2.87,.64],.051,frame,true);
  p.block([.30,2.73,-.18],[.40,2.77,.18],trim,false);
  for(const side of [-1,1]){
    const z=side*.185;
    p.cbox([-.10,.22,z-.14],[.35,.42,z+.13],.06,black,true);
    p.bar([.03,.41,z],[.02,1.06,z*.85],.135,fabric,true);
    for(const y of [.48,.69,.77])p.drum(1,[.025,y,z],.132,.033,black);
    p.bar([.01,1.77,side*.29],[.11,1.26,side*.414],.128,fabric,true);
    p.drum(1,[.10,1.25,side*.41],.125,.055,black);
    p.rbox([-.010,1.05,side*.41-.099],[.215,1.24,side*.41+.099],.06,dark,true);
  }
  p.rbox([-.20,.99,-.32],[.20,1.82,.32],.12,fabric,true);
  p.cbox([.18,1.28,-.27],[.29,1.65,.27],.079,dark,true);
  dial(p,.295,1.51,-.085,.084,1);p.drum(0,[.31,1.48,.138],.050,.031,trim);
  p.drum(1,[0,1.80,0],.262,.075,trim,true);
  p.model.shapes.push(ell([.023,2.075,0],[.266,.281,.278],fabric),ell([.155,2.087,0],[.19,.173,.214],glass));
  p.solids.push({min:[-.24,1.82,-.28],max:[.35,2.36,.28]});
  p.ring(0,[.222,2.087,0],.222,.033,trim);
  p.bar([-.17,1.88,.17],[-.28,1.31,.20],.055,black);
},true);
chunk('gear-oxygen',[-14.80,0,-2.06],p=>{
  p.cbox([-.49,.02,-.57],[.54,.15,.64],.08,frame,true);
  for(const z of [-.26,.32]){
    p.lathe([0,.14,z],1.39,.236,y=>y<.10?.18+y*.52:y<1.12?.236:Math.max(.077,.236-(y-1.12)*.60),fabric,true);
    for(const y of [.49,.575,.96])p.drum(1,[0,y,z],.244,.032,black);
    p.drum(1,[0,1.58,z],.076,.079,trim,true);
    p.ring(1,[0,1.74,z],.10,.024,trim);
    dial(p,.082,1.59,z,.081,1);
    p.bar([-.09,1.58,z],[-.31,1.33,z],.037,black);
  }
  // Wall-mounted spare hard hats beside the charging manifold.
  p.block([-.44,1.90,-.59],[-.37,2.63,.64],frame,true);
  for(const z of [-.30,.32]){
    p.bar([-.38,2.08,z],[.05,2.08,z],.06,trim,true);
    p.model.shapes.push(ell([.04,2.25,z],[.231,.209,.221],fabric),ell([.15,2.24,z],[.157,.137,.172],glass));
    p.drum(1,[.035,2.086,z],.189,.045,black,true);
    p.solids.push({min:[-.19,2.04,z-.23],max:[.32,2.47,z+.23]});
  }
},true);
chunk('gear-travelling-hoist',[-14.32,0,-5.16],p=>{
  for(const y of [3.57,3.80])p.block([-.15,y,-.40],[.16,y+.062,2.22],panel,true);
  p.block([-.045,3.61,-.38],[.047,3.82,2.2],panel,true);
  for(const z of [-.30,2.12]){
    p.bar([-.13,3.70,z],[-1.08,4.39,z],.082,frame,true);
    p.block([-1.28,4.30,z-.23],[-.97,4.56,z+.23],trim,true);
  }
  p.cbox([-.28,3.31,.89],[.29,3.60,1.48],.062,dark,true);
  for(const z of [.975,1.39])p.drum(0,[.22,3.58,z],.125,.085,trim,true);
  p.drum(2,[0,3.23,1.17],.145,.23,fabric,true);
  for(const z of [1.10,1.25])p.bar([.0,3.17,z],[.0,2.89,z],.026,black);
  p.ring(2,[0,2.79,1.175],.105,.030,trim);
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
