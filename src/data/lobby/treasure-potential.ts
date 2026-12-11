import { RoomParts } from '../room-models.ts';
import { box, cbox, cyl, custom, ell, rod, type V3 } from '../voxel-shapes.ts';

const dark='survey-basalt', steel='survey-silver', teal='survey-teal-steel', yellow='survey-yellow',
  white='survey-white', crt='survey-crt', signal='survey-indicator';
const dnaWall='dna-wall-panel', dnaLight='dna-pillar-light', dnaDark='dna-trim-dark', dnaPad='dna-floor-pad',
  dnaCore='dna-core-white', dnaGlow='dna-cyan-glow', dnaScreen='dna-screen-blue',
  dnaBlue='dna-steel-blue', dnaPipe='dna-pipe-grey';
type ZoneChunk={id:string;build:()=>RoomParts;pos:V3};
const chunks:ZoneChunk[]=[];
const slot:V3=[12,0,3], lab:V3=[-11.8,0,2.55];
function chunk(id:string,pos:V3,draw:(p:RoomParts)=>void,fine=false){
  chunks.push({id,pos,build:()=>{
    const p=new RoomParts(id);
    if(fine)p.model.unit=1/64;
    draw(p);
    return p;
  }});
}
const coral='slot-coral', ivory='slot-ivory', navy='slot-navy';
export const SLOT_ANCHOR=slot;
export const SLOT_PIVOT:V3=[-.43,1.57,1.24];

chunk('treasure-cabinet',slot,p=>{
  p.cbox([-.79,.03,-1.09],[.74,.28,1.09],.10,navy,true);
  p.cbox([-.69,.28,-.96],[.64,.39,.96],.07,coral,true);
  p.rbox([-.53,.39,-.82],[.57,1.31,.82],.10,navy,true);
  p.cbox([-.565,.49,-.65],[-.51,1.13,.65],.07,'fore-plate');
  for(let i=0;i<5;i++)p.block([-.586,.58+i*.092,-.46],[-.55,.62+i*.092,.46],navy,false);
  // The cheeks grow forward at the brow and at the control shelf.
  p.cbox([-.43,1.22,-.96],[.67,3.04,.96],.12,coral,true);
  for(const side of [-1,1]){
    const z=side*.95;
    p.cbox([-.73,1.35,z-.10],[.60,3.03,z+.10],.11,coral,true);
    for(let i=0;i<3;i++)p.bar([.10+i*.13,2.27,z+side*.10],[.30+i*.13,2.50,z+side*.10],.026,ivory);
  }
  p.cbox([-.90,2.99,-1.07],[.64,3.33,1.07],.10,coral,true);
  p.cbox([-.926,3.035,-.71],[-.875,3.285,.71],.035,navy);
  // Three-column enamel stencil, read left to right across the bow face.
  const rows=['100111111000111111','100100100000101101','100110110110111111','100100100000101101','111111111000111111'];
  for(let r=0;r<5;r++)for(let c=0;c<18;c++)if(rows[r][c]==='1'){
    const z=(c-9)*.058,y=3.07+(4-r)*.038;
    p.block([-.952,y,z],[-.92,y+.036,z+.05],ivory,false);
  }
},true);
chunk('treasure-screen',slot,p=>{
  p.cbox([-.78,1.53,-.96],[-.39,3.01,.96],.12,ivory,true);
  p.carve([-.82,1.68,-.835],[-.48,2.88,.835]);
  p.rbox([-.705,1.685,-.83],[-.475,2.875,.83],.045,navy);
  for(const z of [-.89,.89])for(const y of [1.65,2.90])p.drum(0,[-.783,y,z],.031,.022,steel);
},true);
chunk('treasure-console',slot,p=>{
  p.cbox([-1.03,1.20,-1.08],[-.37,1.55,1.08],.095,coral,true);
  p.cbox([-.99,1.52,-.95],[-.56,1.59,.95],.055,ivory,true);
  p.cbox([-1.046,1.27,-.84],[-1.01,1.36,.84],.03,navy);
  for(const z of [-.73,-.45]){
    p.drum(1,[-.82,1.59,z],.104,.035,navy);
    p.drum(1,[-.82,1.642,z],.079,.023,z<-.5?yellow:coral);
  }
  p.rbox([-.92,1.59,.29],[-.69,1.67,.75],.028,navy);
  p.block([-.815,1.67,.37],[-.775,1.69,.67],steel,false);
  const [x,y]=SLOT_PIVOT;
  p.drum(2,[x,y,1.07],.233,.13,navy,true);
  p.drum(2,[x,y,1.19],.18,.055,steel,true);
  p.ring(2,[x,y,1.23],.145,.027,coral);
  p.rbox([x-.36,y-.08,1.13],[x-.25,y+.035,1.30],.035,navy,true);
},true);
chunk('treasure-lever',slot,p=>{
  // Mesh origin is the axle; the bracket belongs to the stationary console.
  p.drum(2,[0,0,.018],.122,.063,navy);
  p.spike([0,0,.052],[-.085,.33,.11],.113,.073,coral);
  p.bar([-.085,.30,.11],[-.25,.958,.16],.054,steel);
  p.spike([-.235,.89,.157],[-.27,1.03,.16],.079,.076,navy);
  p.model.shapes.push(ell([-.28,1.085,.16],[.156,.17,.156],yellow));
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
