import { RoomParts } from '../room-models.ts';
import { box, cbox, cyl, custom, ell, rod, type V3 } from '../voxel-shapes.ts';

const dark='survey-basalt', steel='survey-silver', teal='survey-teal-steel', yellow='survey-yellow',
  white='survey-white', glass='survey-glass', crt='survey-crt', signal='survey-indicator', lit='survey-lamp', dna='survey-dna';
type ZoneChunk={id:string;pos:V3;build:()=>RoomParts};
const chunks:ZoneChunk[]=[];
const slot:V3=[12,0,3], lab:V3=[-12,0,3];
function chunk(id:string,pos:V3,draw:(p:RoomParts)=>void,fine=false){
  chunks.push({id,pos,build:()=>{
    const p=new RoomParts(id);
    if(fine)p.model.unit=1/64;
    draw(p);
    return p;
  }});
}
function faceBolt(p:RoomParts,x:number,y:number,z:number,front:1|-1,r=.047){
  p.model.shapes.push(cyl(0,[x,y,z],r,.035,steel),
    box([x+front*.038-.012,y-.012,z-.021],[x+front*.038+.012,y+.012,z+.021],dark));
}

chunk('treasure-cabinet',slot,p=>{
  p.cbox([-.79,.03,-1.12],[.79,.27,1.12],.10,dark,true);
  p.cbox([-.74,.26,-1.06],[.68,.39,1.06],.05,yellow,true);
  p.relief([-.765,.26,-1.0],[-.724,.39,1.0],[2,1],(z,y)=>Math.cos((z-y)*23)>0,dark);
  p.cbox([-.61,.38,-.99],[.63,1.22,.99],.105,teal,true);
  p.cbox([-.56,1.14,-1.0],[.71,3.27,1.0],.14,dark,true);
  for(const z of [-.91,.91]){
    p.cbox([-.70,.43,z-.075],[.59,1.22,z+.075],.05,steel);
    p.cbox([-.71,1.24,z-.115],[.70,3.20,z+.115],.075,yellow,true);
    p.block([-.735,1.31,z-.054],[-.68,3.05,z+.054],dark,false);
  }
  p.cbox([-.77,3.12,-1.07],[.71,3.34,1.07],.08,yellow,true);
  p.rbox([-.64,3.27,-.78],[.47,3.49,.78],.095,dark,true);
  for(let i=-3;i<=3;i++){
    p.block([-.66,3.32,i*.17-.052],[-.62,3.40,i*.17+.052],i===0?signal:steel,false);
  }
  p.cbox([-.76,.50,-.63],[-.56,1.08,.33],.062,steel,true);
  p.carve([-.79,.59,-.55],[-.68,.91,.25]);
  p.block([-.683,.60,-.54],[-.64,.90,.24],dark,false);
  for(let i=0;i<4;i++)
    p.bar([-.73,.635+i*.059,-.50],[-.73,.635+i*.059,.20],.024,steel);
  p.cbox([-.78,.94,.47],[-.58,1.12,.78],.045,yellow);
  p.block([-.80,1.01,.505],[-.76,1.056,.735],dark,false);
  p.block([-.54,.42,1.01],[.42,1.12,1.055],steel,false);
  for(let i=0;i<7;i++)p.block([-.45,.51+i*.075,1.053],[.29,.546+i*.075,1.088],dark,false);
});
chunk('treasure-screen',slot,p=>{
  // The front of the CRT is a single uninterrupted plane for the UI roller.
  p.cbox([-.75,1.44,-.94],[-.42,3.12,.94],.115,yellow,true);
  p.carve([-.80,1.58,-.81],[-.54,2.995,.81]);
  p.model.shapes.push(cbox([-.602,1.60,-.795],[-.535,2.965,.795],.036,teal),
    cbox([-.633,1.648,-.746],[-.58,2.917,.746],.028,crt));
  for(const z of [-.86,.86])for(const y of [1.565,2.27,3.00])faceBolt(p,-.755,y,z,-1);
  for(const z of [-.82,.82]){
    p.rbox([-.797,1.83,z-.027],[-.74,2.63,z+.027],.019,steel);
    p.block([-.78,2.75,z-.03],[-.74,2.88,z+.03],signal,false);
  }
},true);
chunk('treasure-console',slot,p=>{
  p.cbox([-1.03,1.155,-1.07],[-.48,1.46,1.07],.09,dark,true);
  p.cbox([-.98,1.45,-.92],[-.56,1.50,.92],.042,steel,true);
  for(const side of [-1,1]){
    const z=side*.70;
    p.drum(1,[-.82,1.51,z],.112,.044,dark,true);
    p.drum(1,[-.82,1.565,z],.083,.038,side<0?yellow:signal);
    for(const y of [1.22,1.36]) faceBolt(p,-1.025,y,side*.88,-1,.032);
  }
  p.cbox([-.955,1.49,-.36],[-.68,1.62,.37],.047,dark,true);
  for(let i=0;i<4;i++)p.block([-.91,1.62,-.26+i*.15],[-.77,1.65,-.173+i*.15],i===0?signal:teal,false);
},true);
chunk('treasure-lever',slot,p=>{
  const x=.045,y=1.54;
  p.drum(2,[x,y,1.14],.235,.19,steel,true);
  p.drum(2,[x,y,1.33],.215,.095,dark,true);
  for(let i=0;i<14;i++){
    const a=i*Math.PI/7,b=a+.19;
    p.model.shapes.push(rod([x+.228*Math.cos(a),y+.228*Math.sin(a),1.36],
      [x+.228*Math.cos(b),y+.228*Math.sin(b),1.36],.043,steel));
  }
  p.ring(2,[x,y,1.39],.176,.035,yellow);
  p.spike([x,y,1.40],[-.18,2.13,1.49],.129,.089,yellow,true);
  p.bar([-.18,2.13,1.49],[-.43,2.69,1.51],.068,steel,true);
  p.model.shapes.push(ell([-.45,2.73,1.51],[.158,.173,.156],yellow));
  p.solids.push({min:[-.61,2.56,1.35],max:[-.29,2.91,1.67]});
  for(let i=0;i<5;i++)
    p.drum(1,[-.12-.027*i,2.00+.065*i,1.48],.094,.018,dark);
},true);
chunk('treasure-service',slot,p=>{
  for(let i=0;i<3;i++){
    const x=.62+i*.35;
    p.bar([x,.1,-2.13],[x,2.91-i*.38,-2.13],.08+i*.012,steel,true);
    p.bar([x,2.91-i*.38,-2.13],[x,2.91-i*.38,-1.39],.08+i*.012,steel,true);
    for(const y of [.51,1.90])p.drum(1,[x,y,-2.13],.123,.04,teal);
  }
  p.ring(0,[.49,1.43,-2.13],.18,.036,yellow);
  for(let i=0;i<4;i++){const a=i*Math.PI/2;p.bar([.49,1.43,-2.13],[.49,1.43+.17*Math.cos(a),-2.13+.17*Math.sin(a)],.025,yellow);}
  for(const [x,z] of [[-.15,-1.69],[.41,2.19]]){
    p.lathe([x,.03,z],.91,.37,h=>h<.07||h>.84?.37:.335,teal,true);
    for(const y of [.15,.69,.88])p.ring(1,[x,y,z],.332,.031,steel);
    p.drum(1,[x+.12,.95,z+.095],.075,.028,yellow);
  }
});

// Seven octagonal bulkhead bays leave the central aisle open. Each panel is
// cooked separately, so the empty air between panels never enters its voxel grid.
for(let i=1;i<=7;i++){
  const a=i*Math.PI/4,c=Math.cos(a),s=Math.sin(a);
  chunk('research-bay-'+i,[lab[0]+2.65*c,0,lab[2]+2.65*s],p=>{
    const point=(u:number,y:number,inset:number):V3=>[-s*u-c*inset,y,c*u-s*inset];
    function slab(u:number,y:number,offset:number,width:number,height:number,depth:number,color:string,solid=false){
      const mid=point(u,y,offset);
      const rx=(Math.abs(s)*width+Math.abs(c)*depth)/2,rz=(Math.abs(c)*width+Math.abs(s)*depth)/2;
      const lo:V3=[mid[0]-rx,y-height/2,mid[2]-rz],hi:V3=[mid[0]+rx,y+height/2,mid[2]+rz];
      p.model.shapes.push(custom(lo,hi,([x,,z])=>{
        const dx=x-mid[0],dz=z-mid[2];
        return Math.abs(-s*dx+c*dz)<=width/2&&Math.abs(c*dx+s*dz)<=depth/2;
      },color));
      if(solid){
        const n= Math.abs(c*s)>.1?12:1;
        for(let k=0;k<n;k++){
          const v=point(u+width*((k+.5)/n-.5),y,offset);
          const ex=(Math.abs(s)*width/n+Math.abs(c)*depth)/2,ez=(Math.abs(c)*width/n+Math.abs(s)*depth)/2;
          p.solids.push({min:[v[0]-ex,y-height/2,v[2]-ez],max:[v[0]+ex,y+height/2,v[2]+ez]});
        }
      }
    }
    slab(0,2.21,0,2.23,4.42,.14,white,true);
    slab(0,.72,.105,2.22,1.28,.12,teal);
    slab(0,1.34,.172,2.20,.10,.08,steel);
    slab(0,3.84,.14,2.24,.45,.28,dark,true);
    slab(0,4.28,.24,2.24,.23,.52,steel,true);
    for(const u of [-1.00,1.0]){
      slab(u,2.0,.11,.15,3.94,.22,steel,true);
      slab(u,2.26,.226,.067,2.92,.035,teal);
    }
    slab(0,3.70,.32,1.38,.20,.075,teal);
    slab(0,3.70,.372,1.21,.087,.045,lit);
    if(i===3||i===5){
      for(const u of [-.48,-.16,.45]){
        const a=point(u,.39,.30),b=point(u,3.43,.30);
        p.bar(a,b,u<0?.08:.13,steel,true);
        for(const y of [.62,2.45,3.15])p.drum(1,point(u,y,.30),u<0?.11:.155,.05,teal);
      }
    }else{
      slab(0,2.39,.095,1.47,1.19,.09,steel);
      slab(0,2.39,.153,1.34,1.04,.04,i===4?glass:white);
      if(i===4)for(let j=0;j<8;j++)slab(-.51+j*.145,2.20+.080*Math.cos(j),.19,.101,.09+.21*Math.abs(Math.sin(j)),.032,signal);
      else for(let j=0;j<5;j++)slab(0,2.2+j*.13,.191,.96,.028,.031,dark);
    }
  });
}
chunk('research-dais',lab,p=>{
  p.lathe([0,.032,0],.205,1.36,y=>y<.095?1.36:1.27,dark,true);
  p.ring(1,[0,.102,0],1.32,.037,yellow);
  p.lathe([0,.23,0],.23,1.13,y=>1.14-y*.50,steel,true);
  p.lathe([0,.45,0],.36,.98,y=>y<.12?.94:y<.28?.97:.87,teal,true);
  p.ring(1,[0,.64,0],.95,.047,steel);
  p.ring(1,[0,.77,0],.90,.040,signal);
  for(let i=0;i<16;i++){
    const a=i*Math.PI/8,c=Math.cos(a),s=Math.sin(a);
    p.drum(1,[1.02*c,.43,1.02*s],.052,.043,dark);
    if(i%2===0){
      const a0=a-.075,a1=a+.075;
      p.bar([1.58*Math.cos(a0),.043,1.58*Math.sin(a0)],[1.58*Math.cos(a1),.043,1.58*Math.sin(a1)],.038,yellow);
    }
  }
});
chunk('research-pressure-vessel',lab,p=>{
  p.drum(1,[0,.86,0],.825,.082,dark,true);
  p.drum(1,[0,3.42,0],.83,.11,dark,true);
  p.lathe([0,3.50,0],.365,.93,y=>y<.14?.93:y<.28?.89:.76,steel,true);
  p.ring(1,[0,3.64,0],.89,.052,teal);
  for(const y of [.92,3.32])p.ring(1,[0,y,0],.756,.034,dna);
  for(const a of [-2.24,2.24,-1.28,1.28]){
    const c=Math.cos(a),s=Math.sin(a);
    p.bar([.75*c,.93,.75*s],[.75*c,3.31,.75*s],.048,steel,true);
  }
  // Curved tinted rear shell + very thin reflected streaks on front glazing.
  // The open negative space preserves the actual three-dimensional DNA silhouette.
  p.model.shapes.push(custom([-.747,.94,-.747],[.747,3.32,.747],([x,,z])=>{
    const r=x*x+z*z;return x<-.37&&r<.747*.747&&r>.699*.699;
  },glass));
  for(const s of [-1,1]){
    const rail=(a:number,y:number):V3=>[.73*Math.cos(a),y,s*.73*Math.sin(a)];
    p.bar(rail(.81,1.24),rail(.83,2.35),.020,'survey-cyan');
    p.bar(rail(1.07,2.72),rail(1.02,3.09),.017,'survey-cyan');
  }
  // Chord slices preserve the round circulation aisle at the glass perimeter.
  for(let i=0;i<12;i++){
    const x=-.75+i*.125,w=Math.sqrt(.75**2-(x+.0625)**2);
    p.solids.push({min:[x,.93,-w],max:[x+.125,3.33,w]});
  }
});
chunk('research-helix',lab,p=>{
  const steps=56,at=(n:number,phase:number):V3=>[.34*Math.cos(phase+n*.181),1.00+n*.040,.34*Math.sin(phase+n*.181)];
  for(let n=0;n<steps;n++){
    for(const [phase,paint] of [[0,dna],[Math.PI,'survey-cyan']] as const)
      p.model.shapes.push(rod(at(n,phase),at(n+1,phase),.046,paint));
    if(n%3===0){
      const a=at(n,0),b=at(n,Math.PI);
      p.model.shapes.push(rod(a,b,.027,n%2?white:dna),ell(a,[.063,.062,.062],dna),ell(b,[.059,.061,.061],'survey-cyan'));
    }
  }
},true);
chunk('research-instruments',lab,p=>{
  for(const s of [-1,1]){
    const z=s*1.53;
    p.cbox([-.86,.05,z-.36],[.45,.26,z+.36],.073,dark,true);
    p.cbox([-.69,.25,z-.27],[.26,.97,z+.27],.064,steel,true);
    p.cbox([-.81,.96,z-.37],[.50,1.16,z+.37],.075,teal,true);
    p.cbox([-.31,1.12,z-.28],[.22,1.60,z+.28],.063,dark,true);
    p.block([.213,1.23,z-.20],[.252,1.51,z+.19],crt,false);
    for(let i=0;i<4;i++)p.bar([.267,1.28+i*.048,z-.14],[.267,1.28+i*.048,z+.10-(i%2)*.079],.015,dna);
    for(const d of [-.14,0,.14])p.drum(1,[.39,1.18,z+d],.046,.026,d===0?signal:yellow);
    p.bar([-.38,.26,.93*s],[-.38,.26,z],.094,steel,true);
    p.bar([-.63,.25,z],[-1.73,.25,z],.097,teal,true);
    p.bar([-1.73,.25,z],[-1.73,1.37,z],.097,teal,true);
    p.drum(0,[-1.61,1.36,z],.14,.071,steel,true);
    p.drum(0,[-1.52,1.36,z],.11,.027,white);
    p.bar([-1.48,1.36,z],[-1.48,1.42,z+.05],.019,dark);
  }
});
export const treasureChunks:readonly ZoneChunk[]=chunks;
