import { RoomParts } from '../room-models.ts';
import { box, cbox, custom, cyl, ell, relief, rod, VOXEL_UNIT, type V3 } from '../voxel-shapes.ts';

const yellow='survey-yellow';
const dnaWall='dna-wall-panel', dnaLight='dna-pillar-light', dnaDark='dna-trim-dark', dnaPad='dna-floor-pad',
  dnaCore='dna-core-white', dnaGlow='dna-cyan-glow', dnaScreen='dna-screen-blue',
  dnaBlue='dna-steel-blue', dnaPipe='dna-pipe-grey';
type ZoneChunk={id:string;build:()=>RoomParts;pos:V3};
const chunks:ZoneChunk[]=[];
const slot:V3=[12,0,3], lab:V3=[-11.8,0,2.55];
function chunk(id:string,pos:V3,draw:(p:RoomParts)=>void,fine=false){
  chunks.push({id,pos,build:()=>{
    const p=new RoomParts(id);
    if(fine)p.model.unit=VOXEL_UNIT.detail;
    draw(p);
    return p;
  }});
}
const red='slot-red', trim='slot-red-trim', white='slot-porcelain', silver='slot-silver',
  steel='slot-steel', clamp='slot-pipe-clamp', charcoal='slot-charcoal', gold='slot-gold';
const G=VOXEL_UNIT.detail;
const front=(p:RoomParts,x:number,y:number,z:number,depth:number,height:number,width:number,paint:string|null)=>{
  // The slot uses the detail grid; RoomParts.block snaps to the room grid.
  p.model.shapes.push(box([x*G,y*G,z*G],[(x+depth-1)*G,(y+height-1)*G,(z+width-1)*G],paint));
};
export const SLOT_ANCHOR=slot;
export const SLOT_PIVOT:V3=[-.43,1.57,1.24];

chunk('treasure-cabinet',slot,p=>{
  // The rubber foot tucks inside the steel shoe; the silver lip is its top slice.
  const shoe=cbox([-.78125,G,-1.09375],[.75,.25,1.09375],.09375,steel) as Extract<ReturnType<typeof cbox>,{kind:'custom'}>;
  p.model.shapes.push(shoe);
  p.solids.push({min:shoe.min,max:[.75+G,.25+G,1.09375+G]});
  p.model.shapes.push(custom([-.78125,.25,-1.09375],[.75,.25,1.09375],shoe.inside,silver));
  p.model.shapes.push(cbox([-.78125+2*G,0,-1.09375+2*G],[.75-2*G,0,1.09375-2*G],.09375,charcoal));
  p.solids.push({min:[-.78125+2*G,0,-1.09375+2*G],max:[.75-G,G,1.09375-G]});

  p.rbox([-.625,.25,-.93],[.625,1.25,.93],.09375,red,true);
  p.cbox([-.642,.28,-.94],[-.53,1.25,.94],.09,trim);
  front(p,-42,24,-52,4,53,104,red);
  front(p,-43,27,-45,6,47,90,null);
  front(p,-41,27,-45,4,47,90,charcoal);
  front(p,-43,28,-44,3,45,88,white);
  front(p,-42,76,-53,4,1,106,charcoal);
  for(const z of [-40,40])for(const y of [31,69])
    p.model.shapes.push(ell([-44*G,y*G,z*G],[.75*G,1.5*G,1.5*G],charcoal));
  // Cut through two face courses, then lay four single-course blades over the dark back.
  front(p,-43,36,-32,2,14,64,null);
  front(p,-41,36,-32,1,14,64,charcoal);
  for(let i=0;i<4;i++){
    const y=38+3*i;
    front(p,-42,y,-31,1,1,62,steel);
    front(p,-41,y,-31,1,1,62,silver);
  }
  // The cheeks grow forward at the brow and at the control shelf.
  p.cbox([-.43,1.22,-.96],[.67,3.04,.96],.12,red,true);
  for(const side of [-1,1]){
    const z=side*.95;
    p.cbox([-.73,1.35,z-.10],[.60,3.03,z+.10],.05,trim,true);
    p.cbox([-.68,1.39,z-.10],[.54,2.99,z+.10],.048,red);
    for(let i=0;i<3;i++)p.bar([.10+i*.13,2.27,z+side*.10],[.30+i*.13,2.50,z+side*.10],.026,white);
  }
  p.cbox([-.90,2.99,-1.07],[.64,3.33,1.07],.10,trim,true);
  p.cbox([-.87,3.02,-1.04],[.63,3.32,1.04],.075,red);
  front(p,-62,193,-48,8,19,96,white);
  front(p,-62,194,-47,2,17,94,null);
  front(p,-60,194,-47,4,17,94,charcoal);

  const star=['.......##.......','.......##.......','......####......','......####......',
    '.....######.....','################','################','.##############.',
    '...##########...','...##########...','..#####..#####..','..####....####..'];
  p.model.shapes.push(relief([-61*G,196*G,-8*G],[-60*G,207*G,7*G],[2,1],(z,y)=>
    star[Math.round(5.5-y/G)][Math.round(7.5+z/G)]==='#',gold));
  for(const side of [-1,1])for(let i=0;i<3;i++){
    const z=side*(17+11*i)*G;
    p.model.shapes.push(ell([-60*G,202*G,z],[G,3*G,3*G],i===1?white:gold));
  }
},true);
chunk('treasure-screen',slot,p=>{
  p.cbox([-.78125,1.53,-.96],[-.39,3.01,.96],.12,white,true);
  front(p,-51,108,-54,23,77,108,null);
  front(p,-48,108,-54,18,77,108,charcoal);
  front(p,-48,111,-50,18,70,100,null);
  for(const z of [-.89,.89])for(const y of [1.65,2.90])p.drum(0,[-.783,y,z],.031,.022,silver);
},true);
chunk('treasure-console',slot,p=>{
  p.cbox([-1.03,1.20,-1.08],[-.37,1.55,1.08],.095,trim,true);
  p.cbox([-1.03,1.28,-1.05],[-.40,1.55,1.05],.06,red);
  p.cbox([-.99,1.52,-.95],[-.56,1.59,.95],.055,white,true);
  for(const z of [-.73,-.45]){
    p.drum(1,[-.82,1.59,z],.104,.035,charcoal);
    p.drum(1,[-.82,1.642,z],.079,.023,z<-.5?gold:red);
  }
  p.rbox([-.92,1.56,.29],[-.69,1.643,.75],.028,charcoal);
  front(p,-52,103,24,2,4,20,null);
  const [x,y]=SLOT_PIVOT;
  p.drum(2,[x,y,1.07],.233,.13,white,true);
  p.drum(2,[x,y,1.19],.18,.055,silver,true);
  p.ring(2,[x,y,1.23],.145,.019,charcoal);
  p.rbox([x-.36,y-.08,1.13],[x-.25,y+.035,1.30],.035,white,true);
},true);
chunk('treasure-lever',slot,p=>{
  // Mesh origin is the axle; the bracket belongs to the stationary console.
  p.drum(2,[0,0,.018],.122,.063,silver);
  p.spike([0,0,.052],[-.085,.33,.11],.113,.073,silver);
  p.bar([-.085,.30,.11],[-.25,.958,.16],.054,silver);
  p.model.shapes.push(ell([-.28,1.085,.16],[.156,.17,.156],gold));
  p.model.shapes.push(cyl(1,[-.25,59*G,.16],.074,G/2,charcoal));
},true);
// Local X is depth (the camera is on -X); local Z is width.
function crate(p:RoomParts,at:V3,yaw:number){
  const [cx,cy,cz]=at,c=Math.cos(yaw),s=Math.sin(yaw);
  function bounds(lo:V3,hi:V3):[V3,V3]{
    const dx=(hi[0]-lo[0])/2,dz=(hi[2]-lo[2])/2;
    const x=cx+c*(lo[0]+dx)-s*(lo[2]+dz),z=cz+s*(lo[0]+dx)+c*(lo[2]+dz);
    const ex=Math.abs(c)*dx+Math.abs(s)*dz,ez=Math.abs(s)*dx+Math.abs(c)*dz;
    return [[x-ex,cy+lo[1],z-ez],[x+ex,cy+hi[1],z+ez]];
  }
  function part(lo:V3,hi:V3,paint:string,bevel=0,cut?:(q:V3)=>boolean){
    const shape=cbox(lo,hi,bevel,paint) as Extract<ReturnType<typeof cbox>,{kind:'custom'}>;
    const [min,max]=bounds(lo,hi);
    p.model.shapes.push(custom(min,max,([x,y,z])=>{
      const q:V3=[c*(x-cx)+s*(z-cz),y-cy,-s*(x-cx)+c*(z-cz)];
      return shape.inside(q)&&(!cut||cut(q));
    },paint));
  }
  function solid(lo:V3,hi:V3){
    const [min,max]=bounds(lo,hi);
    p.solids.push({min,max});
  }
  return {part,solid};
}

chunk('treasure-props',slot,p=>{
  // Use physical cell centers so adjacent box tops and bottoms share a grid face.
  p.model.pivot=[-G/2,-G/2,-G/2];
  const supply=(at:V3,yaw:number,w:number,d:number,h:number)=>{
    const {part,solid}=crate(p,at,yaw),x=d/2,z=w/2;
    part([-x,0,-z],[x,h-G,z],white,2*G);
    solid([-x,0,-z],[x,h,z]);
    part([-x,.56*h,-z],[x,.73*h,z],red,G);
    for(const side of [-1,1]){
      const a=side*(z-2*G);
      part([-x,0,a-G],[x,h-G,a+G],red,G);
      for(const end of [-1,1]){
        const b=end*(x-2*G);
        part([b-2*G,0,a-2*G],[b+2*G,4*G,a+2*G],silver,G);
      }
      const lock=side*z*.54;
      part([-x-G,.52*h,lock-2*G],[-x+G,.80*h,lock+2*G],silver,G);
    }
  };
  const baseX=-.29,baseZ=-1.66;
  supply([baseX,0,baseZ],0,.62,.52,.46);
  supply([baseX+.10,.46,baseZ+.055],.06,.46,.40,.34);
  // Tickets and cup are fixed ornaments supported by the upper crate.
  const top=.80;
  for(let i=0;i<3;i++)front(p,-20+i,Math.round(top/G)+i,-110,9,1,7,white);
  p.lathe([-.12,top,-1.52],.124,.054,y=>.037+y*.135,red);
  p.ring(1,[-.12,top+.108,-1.52],.048,G,red);
  p.model.shapes.push(cyl(1,[-.12,top+.101,-1.52],.032,G/2,null));

  // h is the wrapped bearing surface. Bows sit above it; an occupied lid
  // carries its bow on the exposed front shoulder, clear of the next box.
  const gift=(at:V3,yaw:number,w:number,d:number,h:number,paper:string,lid:string,stacked=false)=>{
    const {part,solid}=crate(p,at,yaw),x=d/2,z=w/2;
    const lip=h-4*G,cap=h-G,band=1.6*G;
    part([-x+G,0,-z+G],[x-G,lip,z-G],paper,G);
    solid([-x+G,0,-z+G],[x-G,lip,z-G]);
    part([-x,lip,-z],[x,cap,z],lid,G);
    solid([-x,lip,-z],[x,h,z]);
    for(const sign of [-1,1]){
      const xx=sign*(x-G),zz=sign*(z-G);
      part([xx-G,0,-band],[xx+G,cap,band],gold);
      part([-band,0,zz-G],[band,cap,zz+G],gold);
    }
    part([-x,cap,-band],[x,h,band],gold);
    part([-band,cap,-z],[band,h,z],gold);
    const knotX=stacked?-x+2.5*G:0;
    // Each loop is a thick elliptical ribbon around an open hole, extruded in X.
    for(const sign of [-1,1]){
      const mid=sign*2.7*G;
      part([knotX-G,h,mid-3*G],[knotX+G,h+3.5*G,mid+3*G],gold,0,([,y,z0])=>{
        const u=(z0-mid)/(3*G),v=(y-h-1.65*G-sign*(z0-mid)*.19)/(1.65*G);
        return u*u+v*v<=1 && u*u+v*v>=.19;
      });
    }
    part([knotX-1.4*G,h,-G],[knotX+1.4*G,h+2.5*G,G],gold,G/2);
  };
  gift([-.73,0,-1.80],.09,.32,.30,.26,white,red);
  gift([-.78,0,-1.45],-.08,.26,.24,.22,red,red);
  gift([baseX-.23,.46,baseZ-.16],0,.24,.22,.20,trim,trim);

  // Five independent floor contacts, then four smaller gifts on their lids.
  gift([-.19,0,1.38],.035,.46,.44,.36,white,red,true);
  gift([-.23,0,1.85],-.055,.40,.38,.32,red,red,true);
  gift([-.66,0,1.35],-.055,.36,.36,.30,trim,trim,true);
  gift([-.70,0,1.75],.07,.34,.32,.28,white,white,true);
  gift([-.77,0,2.12],-.07,.32,.30,.26,white,red);
  gift([-.13,.36,1.38],-.075,.22,.22,.18,red,red);
  gift([-.175,.32,1.85],.04,.26,.24,.22,white,white);
  gift([-.598,.30,1.35],.025,.28,.28,.24,white,red);
  gift([-.638,.28,1.75],-.045,.24,.24,.20,trim,trim);
},true);

// Wide 140° panoramic 3-wall alcove spanning ~8.3 m, carried all the way up to the hall ceiling
// (7.0 m forward of z=4.0, 8.5 m aft of z=4.0) with zero industrial green.
type P2=readonly [number,number];
const hexVerts:readonly P2[]=[[3.45,3.70],[-0.30,4.60],[-3.55,2.15],[-3.55,-2.25]];
type SegFrame={mid:P2;len:number;tx:number;tz:number;nx:number;nz:number};
function makeSeg(a:P2,b:P2):SegFrame{
  const dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);
  const tx=dx/len,tz=dz/len;
  const mid:P2=[(a[0]+b[0])/2,(a[1]+b[1])/2];
  let nx=-tz,nz=tx;
  if(nx*(-mid[0])+nz*(-mid[1])<0){nx=-nx;nz=-nz;}
  return {mid,len,tx,tz,nx,nz};
}
const wallSegs=([0,1,2] as const).map(i=>makeSeg(hexVerts[i],hexVerts[i+1]));
function segSlab(p:RoomParts,anchor:P2,tx:number,tz:number,nx:number,nz:number,
  u:number,y:number,inset:number,w:number,h:number,d:number,color:string,solid=false,aftOnly=false){
  const cx=anchor[0]+tx*u+nx*inset,cz=anchor[1]+tz*u+nz*inset;
  const rx=(Math.abs(tx)*w+Math.abs(nx)*d)/2,rz=(Math.abs(tz)*w+Math.abs(nz)*d)/2;
  const lo:V3=[cx-rx,y-h/2,cz-rz],hi:V3=[cx+rx,y+h/2,cz+rz];
  p.model.shapes.push(custom(lo,hi,([x,,z])=>{
    if(aftOnly&&z+lab[2]<4.0)return false;
    const dx=x-cx,dz=z-cz;
    return Math.abs(tx*dx+tz*dz)<=w/2&&Math.abs(nx*dx+nz*dz)<=d/2;
  },color));
  if(solid){
    const n=Math.abs(tx*tz)>.1?10:1;
    for(let k=0;k<n;k++){
      const uk=u+w*((k+.5)/n-.5);
      const vx=anchor[0]+tx*uk+nx*inset,vz=anchor[1]+tz*uk+nz*inset;
      const ex=(Math.abs(tx)*w/n+Math.abs(nx)*d)/2,ez=(Math.abs(tz)*w/n+Math.abs(nz)*d)/2;
      p.solids.push({min:[vx-ex,y-h/2,vz-ez],max:[vx+ex,y+h/2,vz+ez]});
    }
  }
}
for(const [i,seg] of wallSegs.entries()){
  chunk('research-bay-'+(i+1),[lab[0]+seg.mid[0],0,lab[2]+seg.mid[1]],p=>{
    const o:P2=[0,0],{tx,tz,nx,nz,len}=seg;
    const draw=(u:number,y:number,inset:number,w:number,h:number,d:number,color:string,solid=false,aftOnly=false)=>
      segSlab(p,o,tx,tz,nx,nz,u,y,inset,w,h,d,color,solid,aftOnly);
    // Main wall + outer pilaster frame + recessed reveal.
    draw(0,3.50,0,len,7.00,.18,dnaWall,true);
    for(const s of [-1,1])draw(s*(len*.46),3.50,.11,len*.08,7.00,.14,dnaLight);
    draw(0,3.50,.09,len*.84,5.60,.04,dnaDark);
    draw(0,3.50,.115,len*.78,5.44,.04,dnaWall);
    // Multi-layered dado skirt & deep steel-blue service band.
    draw(0,.14,.12,len,.28,.16,dnaDark);
    draw(0,.48,.11,len,.44,.14,dnaLight);
    draw(0,.84,.14,len*.92,.28,.10,dnaBlue);
    draw(0,1.04,.16,len*.94,.12,.14,dnaPipe);
    // Twin vertical louver vent bays + titanium conduit pipes + diagnostic telemetry bar (vertically centered).
    for(const s of [-1,1]){
      const vu=s*(len*.23);
      draw(vu,3.45,.14,.56,2.10,.08,dnaDark);
      for(let k=0;k<7;k++)draw(vu,2.62+k*.27,.18,.44,.07,.06,dnaPipe);
      const pu=s*(len*.37);
      draw(pu,3.45,.18,.09,4.45,.09,dnaPipe);
      for(const cy of [1.80,2.90,4.00,5.10])draw(pu,cy,.18,.15,.08,.13,dnaDark);
    }
    draw(0,3.45,.15,.72,.66,.08,dnaDark);
    draw(0,3.45,.19,.58,.46,.04,dnaBlue);
    for(let b=-2;b<=2;b++)draw(b*.10,3.40+(b%2)*.05,.21,.055,.16+Math.abs(b)*.03,.03,dnaScreen);
    draw(.22,3.62,.21,.10,.045,.03,yellow);
    // Upper stepped voxel corbel cornice & recessed ceiling light strip at y=6.45.
    draw(0,5.75,.18,len,.46,.28,dnaDark);
    draw(0,6.22,.28,len,.50,.48,dnaLight,true);
    draw(0,6.74,.38,len,.52,.66,dnaDark);
    draw(0,6.44,.52,len*.44,.09,.12,dnaCore);
    // Seal segments behind z=4.0 cleanly up to the 8.5 m aft ceiling.
    if(i<2){
      draw(0,7.75,.04,len,1.50,.22,dnaWall,false,true);
      for(const ru of [-len*.25,0,len*.25])draw(ru,7.75,.16,.16,1.46,.14,dnaDark,false,true);
    }
  });
}
chunk('research-piers',lab,p=>{
  for(const [idx,v] of hexVerts.entries()){
    const len=Math.hypot(v[0],v[1]);
    const nx=-v[0]/len,nz=-v[1]/len;
    const tx=-nz,tz=nx;
    const pier=(u:number,y:number,inset:number,w:number,h:number,d:number,color:string,solid=false,aftOnly=false)=>
      segSlab(p,v,tx,tz,nx,nz,u,y,inset,w,h,d,color,solid,aftOnly);
    pier(0,3.50,.18,.68,7.00,.54,dnaLight,true);
    pier(0,.28,.24,.78,.56,.64,dnaDark);
    for(const s of [-1,1])pier(s*.29,3.30,.24,.10,5.00,.42,dnaBlue);
    for(const cy of [1.20,3.60,5.55])pier(0,cy,.24,.76,.18,.62,dnaDark);
    pier(0,6.12,.34,.82,.64,.74,dnaLight);
    pier(0,6.72,.44,.90,.56,.86,dnaDark);
    if(idx===1||idx===2){
      pier(0,1.65,.47,.36,.16,.06,dnaDark);
      for(const du of [-.10,0,.10])pier(du,1.65,.50,.055,.07,.03,dnaScreen);
    }
    if(idx===0||idx===1){
      pier(0,7.75,.18,.68,1.50,.54,dnaLight,false,true);
      pier(0,8.32,.26,.76,.36,.64,dnaDark,false,true);
    }
  }
});
chunk('research-dais',lab,p=>{
  // Complete circular floor pad clipped only behind the 3 enclosing backdrop walls.
  const padRadius=3.30;
  p.model.shapes.push(custom([-padRadius,0,-padRadius],[padRadius,.045,padRadius],([x,y,z])=>{
    if(y<0||y>.045||Math.hypot(x,z)>padRadius)return false;
    for(let i=0;i<wallSegs.length;i++){
      const a=hexVerts[i],seg=wallSegs[i];
      if((x-a[0])*seg.nx+(z-a[1])*seg.nz<-.06)return false;
    }
    return true;
  },dnaPad));
  const stripeR=2.52,baseAngle=-40*Math.PI/180;
  for(let k=0;k<6;k++){
    const a0=baseAngle+k*Math.PI/3,a1=a0+Math.PI/3;
    const p0x=stripeR*Math.cos(a0),p0z=stripeR*Math.sin(a0);
    const p1x=stripeR*Math.cos(a1),p1z=stripeR*Math.sin(a1);
    for(let d=0;d<7;d++){
      const t0=(d+.15)/7,t1=(d+.72)/7;
      p.bar([p0x+(p1x-p0x)*t0,.048,p0z+(p1z-p0z)*t0],[p0x+(p1x-p0x)*t1,.048,p0z+(p1z-p0z)*t1],.045,yellow);
    }
  }
  p.lathe([0,.04,0],.16,1.52,y=>y<.08?1.52:1.42,dnaDark,true);
  p.lathe([0,.20,0],.28,1.26,y=>1.26-y*.28,dnaLight,true);
  p.lathe([0,.48,0],.40,1.06,y=>y<.14?1.06:y<.30?1.00:.92,dnaLight,true);
  p.ring(1,[0,.49,0],1.06,.042,dnaDark);
  p.ring(1,[0,.74,0],.96,.040,dnaDark);
  p.ring(1,[0,.90,0],.82,.042,dnaGlow);
  p.drum(1,[0,.88,0],.66,.04,dnaCore);
  for(let i=0;i<12;i++){
    const a=i*Math.PI/6,c=Math.cos(a),s=Math.sin(a);
    p.drum(1,[1.12*c,.42,1.12*s],.052,.04,dnaDark);
    if(i%3===0){
      p.block([.98*c-.07,.56,.98*s-.07],[.98*c+.07,.65,.98*s+.07],dnaDark,false);
      p.block([1.03*c-.035,.58,1.03*s-.035],[1.03*c+.035,.62,1.03*s+.035],dnaScreen,false);
    }
  }
});
chunk('research-pressure-vessel',lab,p=>{
  p.drum(1,[0,3.49,0],.86,.085,dnaDark,true);
  p.ring(1,[0,3.46,0],.81,.042,dnaGlow);
  p.drum(1,[0,3.47,0],.64,.04,dnaCore);
  p.lathe([0,3.57,0],.52,1.06,y=>y<.18?1.06:y<.34?1.00:.92,dnaLight,true);
  p.lathe([0,4.09,0],.46,.96,y=>y<.20?.96:.88,dnaDark,true);
  p.ring(1,[0,3.82,0],1.01,.042,dnaDark);
  for(let i=0;i<8;i++){
    const a=i*Math.PI/4,c=Math.cos(a),s=Math.sin(a);
    p.block([.96*c-.06,3.92,.96*s-.06],[.96*c+.06,4.06,.96*s+.06],i%2===0?yellow:dnaDark,false);
  }
  // Ribbed service column rising solidly into the 7.0 m ceiling (center y=5.45, half=0.90 -> 4.55..6.35).
  p.drum(1,[0,5.45,0],.80,.90,dnaDark,true);
  p.ring(1,[0,5.42,0],.92,.14,dnaBlue);
  for(let i=0;i<8;i++){
    const a=i*Math.PI/4,c=Math.cos(a),s=Math.sin(a);
    p.bar([.82*c,4.56,.82*s],[.82*c,6.36,.82*s],.075,dnaPipe,true);
    if(i%2===1)p.bar([.85*c,4.68,.85*s],[.85*c,6.24,.85*s],.028,dnaGlow);
  }
  p.lathe([0,6.35,0],.65,1.38,y=>y<.24?1.12+y*1.08:1.38,dnaLight,true);
  p.ring(1,[0,6.78,0],1.34,.12,dnaDark);
  for(let i=0;i<4;i++){
    const a=i*Math.PI/2,c=Math.cos(a),s=Math.sin(a);
    p.block([1.22*c-.08,6.50,1.22*s-.08],[1.22*c+.08,6.68,1.22*s+.08],yellow,false);
  }
  // Chord slices preserve the round circulation aisle around the translucent containment tank.
  for(let i=0;i<12;i++){
    const x=-.82+i*(1.64/12),w=Math.sqrt(Math.max(0,.82**2-(x+1.64/24)**2));
    p.solids.push({min:[x,.92,-w],max:[x+1.64/12,3.48,w]});
  }
});
chunk('research-helix',lab,p=>{
  const steps=64,at=(n:number,phase:number):V3=>[.33*Math.cos(phase+n*.215),1.04+n*.036,.33*Math.sin(phase+n*.215)];
  for(let n=0;n<steps;n++){
    for(const [phase,paint] of [[0,dnaGlow],[Math.PI,dnaCore]] as const){
      p.model.shapes.push(rod(at(n,phase),at(n+1,phase),.046,paint));
    }
    if(n%3===0){
      const a=at(n,0),b=at(n,Math.PI);
      const mid:V3=[(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2];
      p.model.shapes.push(
        rod(a,mid,.026,dnaGlow),
        rod(mid,b,.026,dnaCore),
        ell(a,[.060,.060,.060],dnaCore),
        ell(b,[.060,.060,.060],dnaGlow),
      );
    }
  }
},true);
chunk('research-instruments',lab,p=>{
  // Compact architectural server/diagnostic consoles tucked neatly beside the inner piers, outside the floor ring.
  for(const idx of [1,2] as const){
    const v=hexVerts[idx],len=Math.hypot(v[0],v[1]);
    const nx=-v[0]/len,nz=-v[1]/len,tx=-nz,tz=nx;
    const side=idx===1?1:-1;
    const anchor:P2=[v[0]*.84+tx*(side*.62),v[1]*.84+tz*(side*.62)];
    const placeLocal=(u:number,y:number,inset:number,w:number,h:number,d:number,color:string,solid=false)=>
      segSlab(p,anchor,tx,tz,nx,nz,u,y,inset,w,h,d,color,solid);
    placeLocal(0,.58,0,.58,1.16,.44,dnaLight,true);
    placeLocal(0,.10,.02,.62,.20,.48,dnaDark);
    placeLocal(0,1.22,.01,.50,.14,.38,dnaDark);
    placeLocal(.12,1.31,.01,.16,.07,.16,yellow);
    placeLocal(0,.82,.23,.40,.34,.03,dnaDark);
    for(const row of [.74,.84,.92])placeLocal(0,row,.25,.30,.04,.02,dnaScreen);
    placeLocal(side*.50,.42,.08,.34,.84,.32,dnaDark,true);
    placeLocal(side*.50,.60,.25,.22,.22,.02,dnaScreen);
  }
});
export const treasureChunks:readonly ZoneChunk[]=chunks;
