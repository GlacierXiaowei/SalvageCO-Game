// Orthographic sections use local integer cell coordinates. All panels retain 6 px/U.
import { writeFileSync as writeCT } from 'node:fs';
import { deflateSync as deflateCT, crc32 as crcCT } from 'node:zlib';

type CTCell = {color:number; kind:string; conflict:boolean};
type CTCut = {axis:'x'|'z'; u:number};
const ctFont:Record<string,string> = {
  A:'ehhvhhh',B:'uhhuhhu',C:'fgggggf',D:'uhhhhhu',E:'vgguggv',F:'vgguggg',
  G:'fggnhhf',H:'hhhvhhh',I:'e44444e',J:'71111ie',K:'hikokih',L:'ggggggv',
  M:'hrllhhh',N:'hpljhhh',O:'ehhhhhe',P:'uhhuggg',Q:'ehhhlif',R:'uhhukih',
  S:'fgg e11u'.replace(/ /g,''),T:'v444444',U:'hhhhhhe',V:'hhhhha4',W:'hhhllla',
  X:'hha4ahh',Y:'hha4444',Z:'v1248gv','0':'ehjlphe','1':'4c4444e','2':'eh1248v',
  '3':'u11611u','4':'26ai v22'.replace(/ /g,''),'5':'vggu11u','6':'eggu hhe'.replace(/ /g,''),
  '7':'v124888','8':'ehhehhe','9':'ehhf11e','-':'000v000','.':'0000066','/':'112448g',
  '+':'004e400','=':'00v0v00',':':'0660660',',':'0000664','(':'2488842',')':'8422248',
};

function renderRoomCT(file:string,id:string,phase:string,lo:readonly number[],hi:readonly number[],
  sample:(x:number,y:number,z:number)=>CTCell,cuts:readonly CTCut[]=[{axis:'x',u:0},{axis:'z',u:0}],
  conflicts?:Iterable<readonly number[]>):void {
  const magnify=6, margin=24, header=134, left=60, top=50, foot=32;
  const paper=0x11202b, panel=0x1d303b, empty=0x293f48, white=0xeef4f3, muted=0xaec2c9;
  const pink=0xff00ff, yellow=0xffdb46, green=0x58f08a, cyan=0x53d6f6, orange=0xffa36b;
  const xSpan=hi[0]-lo[0],zSpan=hi[2]-lo[2];
  const footprint=new Set<number>();
  if(conflicts) for(const [x,,z] of conflicts) footprint.add(x-lo[0]+xSpan*(z-lo[2]));
  type Slice={title:string,axis:'x'|'y'|'z',u:number,projection?:boolean};
  const slices:Slice[]=[.35,1.25,2.05,2.60].map(m=>({title:'Y = '+m.toFixed(2)+' M',axis:'y',u:Math.floor(m*32)}));
  if(id==='CON-04') for(const u of [-1,0,1]) slices.push({title:'SEAM Y = '+u+' U',axis:'y',u});
  for(const {axis,u} of cuts) slices.push({title:'SECTION '+axis.toUpperCase()+' = '+(u/32).toFixed(3)+' M',axis,u});
  if(conflicts) slices.push({title:'CONFLICTS / ALL HEIGHTS',axis:'y',u:40,projection:true});

  function panelSize(s:Slice):[number,number] {
    return [left+(s.axis==='x'?zSpan:xSpan)*magnify+24,top+(s.axis==='y'?zSpan:hi[1]-lo[1])*magnify+foot];
  }
  const colWidth=Math.max(...slices.map(s=>panelSize(s)[0]));
  const width=Math.max(1150,colWidth*2+margin*3),rows:number[]=[];
  for(let i=0;i<slices.length;i+=2)rows.push(Math.max(...slices.slice(i,i+2).map(s=>panelSize(s)[1])));
  const height=header+rows.reduce((a,b)=>a+b+margin,0);
  const stride=width*3+1, raw=Buffer.alloc(stride*height);
  function rect(x:number,y:number,w:number,h:number,color:number){
    for(let row=y;row<y+h;row++){
      let b=row*stride+1+x*3;
      for(let i=0;i<w;i++){raw[b++]=color>>16;raw[b++]=color>>8;raw[b++]=color;}
    }
  }
  function text(x:number,y:number,word:string,color:number,size=2){
    for(const c of word.toUpperCase()){
      const glyph=ctFont[c];
      if(glyph)for(let row=0;row<7;row++){
        const bits=parseInt(glyph[row],32);
        for(let bit=0;bit<5;bit++)if(bits&(16>>bit))rect(x+bit*size,y+row*size,size,size,color);
      }
      x+=size*6;
    }
  }
  rect(0,0,width,height,paper);
  text(margin,18,id+' / '+phase+' / VOXEL CT',white,4);
  text(margin,58,'ORTHOGRAPHIC   6 PX/U   32 U/M   GRID 0.50 M / 1.00 M   LOCAL AXES',muted);
  let legendX=margin;
  for(const [name,col] of [['CONFLICT',pink],['STRUCTURE',cyan],['DOOR SWING',yellow],['LOOT',green],['SPAWN',orange]] as const){
    rect(legendX,92,18,14,col); text(legendX+26,92,name,white);
    legendX+=name.length*12+55;
  }
  let panelY=header;
  for(let i=0;i<slices.length;i++){
    const s=slices[i], elev=s.axis!=='y', along=s.axis==='x'?2:0, vertical=elev?1:2;
    const ox=margin+(i%2)*(colWidth+margin),gx=ox+left,gy=panelY+top;
    const nx=hi[along]-lo[along],ny=hi[vertical]-lo[vertical];
    const [pw,ph]=panelSize(s);
    rect(ox,panelY,pw,ph,panel);
    text(ox+16,panelY+15,s.title,white);
    const outline=new Uint32Array(nx*ny),hot=new Uint8Array(nx*ny);
    for(let v=0;v<ny;v++)for(let h=0;h<nx;h++){
      const a=lo[along]+h,b=elev?hi[vertical]-1-v:lo[vertical]+v;
      const x=s.axis==='x'?s.u:a, y=elev?b:s.u, z=s.axis==='x'?a:s.axis==='z'?s.u:b;
      const {color,kind,conflict}=sample(x,y,z);
      const at=v*nx+h,hit=s.projection?footprint.has(x-lo[0]+xSpan*(z-lo[2])):conflict;
      const category=/door.swing/.test(kind)?yellow:/loot/.test(kind)?green:/spawn/.test(kind)?orange:
        /pillar|rib|wainscot|beam|gusset|frame/.test(kind)?cyan:0;
      outline[at]=s.projection?0:category; hot[at]=+hit;
      rect(gx+6*h,gy+6*v,6,6,hit?pink:color||empty);
    }
    for(let v=0;v<ny;v++)for(let h=0;h<nx;h++){
      const at=v*nx+h,x=gx+h*6,y=gy+v*6,edge=outline[at];
      if(hot[at]) continue;
      const a=h+lo[along],b=elev?hi[vertical]-v:v+lo[vertical];
      if(a%16===0)rect(x,y,1,6,a%32===0?0x83969d:0x536971);
      if(b%16===0)rect(x,y,6,1,b%32===0?0x83969d:0x536971);
      if(edge){
        if(h===0||outline[at-1]!==edge)rect(x,y,2,6,edge);
        if(h===nx-1||outline[at+1]!==edge)rect(x+4,y,2,6,edge);
        if(v===0||outline[at-nx]!==edge)rect(x,y,6,2,edge);
        if(v===ny-1||outline[at+nx]!==edge)rect(x,y+4,6,2,edge);
      }
    }
    for(let u=Math.ceil(lo[along]/16)*16;u<=hi[along];u+=16){
      const x=gx+(u-lo[along])*6;rect(x,gy+ny*6,1,5,muted);
      if(u%32===0)text(x-6,gy+ny*6+9,String(u/32),muted);
    }
    for(let u=Math.ceil(lo[vertical]/16)*16;u<=hi[vertical];u+=16){
      const y=gy+(elev?hi[vertical]-u:u-lo[vertical])*6;rect(gx-5,y,5,1,muted);
      if(u%32===0)text(gx-43,y-6,String(u/32),muted);
    }
    text(gx+nx*6-64,panelY+15,(along===0?'X':'Z')+'/'+(elev?'Y':'Z')+' M',muted);
    if(i%2===1)panelY+=rows[Math.floor(i/2)]+margin;
  }
  writePng(file,width,height,raw);
}
function writePng(file:string,width:number,height:number,raw:Buffer){
  function chunk(tag:string,data:Buffer){
    const name=Buffer.from(tag),length=Buffer.alloc(4),crc=Buffer.alloc(4);
    length.writeUInt32BE(data.length);crc.writeUInt32BE(crcCT(data,crcCT(name)));
    return Buffer.concat([length,name,data,crc]);
  }
  const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(width);ihdr.writeUInt32BE(height,4);
  ihdr[8]=8;ihdr[9]=2;
  writeCT(file,Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),
    chunk('IDAT',deflateCT(raw)),chunk('IEND',Buffer.alloc(0))]));
}

import {mkdirSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {registerHooks,createRequire} from 'node:module';
import type {RoomParts as Parts,RoomSolid} from '../src/data/room-models.ts';
import type {AuditedCeilingPipe} from '../src/data/room-kit.ts';

// The pinned model has no audit hooks. Insert only labels at its original source
// lines, in memory, so --before needs neither a checkout nor a dirty-tree reset.
const baselineMarkers:Record<string,[number,string[]][]>={
  "src/data/room-models.ts":[
    [18, ["declare auditMark?: (kind:string,name:string)=>void;", "declare auditReplaceSolid?: (before:RoomSolid,after:RoomSolid[])=>void;"]],
    [579, ["p.auditMark?.('facility','entry-divider');"]],
    [589, ["p.auditMark?.('facility','washbasin');"]],
    [609, ["p.auditMark?.('facility','mirror-cabinet');"]],
    [616, ["p.auditMark?.('facility','towel-rail');"]],
    [620, ["p.auditMark?.('facility','waste-bin');"]],
    [623, ["p.auditMark?.('facility','bunk');"]],
    [647, ["p.auditMark?.('facility','bunk-niches');"]],
    [658, ["p.auditMark?.('facility','locker');"]],
    [682, ["p.auditMark?.('facility','cabin-lamp');"]],
    [688, ["p.auditMark?.('facility','desk');"]],
    [702, ["p.auditMark?.('facility','desk-chair');"]],
    [705, ["p.auditMark?.('facility','bookshelf');"]],
    [713, ["p.auditMark?.('facility','porthole');"]],
    [1425, ["p.auditMark?.('pillar',`pillar-${sx}-${sz}`);"]],
    [1441, ["p.auditMark?.('facility',`pillar-equipment-${sx}-${sz}`);"]],
    [1479, ["p.auditMark?.('shell-cut','ceiling-vent-recess');"]],
    [1480, ["p.auditMark?.('facility',`vent-${sx}-${sz}`);"]],
    [1484, ["p.auditMark?.('beam',`hub-beam-${axis}-${s}`);"]],
    [1507, ["p.auditMark?.('facility','distributor');"]],
    [1541, ["p.auditReplaceSolid?.(p.solids[i],strips);"]],
    [1551, ["p.auditMark?.('facility',`branch-${side}`);"]],
    [1574, ["p.auditMark?.('shell-cut',`blind-recess-${side}`);"]],
    [1576, ["p.auditMark?.('facility',`upper-niche-${side}`);"]],
    [1591, ["p.auditMark?.('facility',`hose-reel-${side}`);"]],
    [1604, ["p.auditMark?.('facility',`riser-${side}-${a}`);"]],
    [1657, ["p.auditMark?.('shell-cut',`landing-notch-${side}`);"]],
    [1670, ["p.auditReplaceSolid?.(b,pieces);"]],
    [1694, ["p.auditMark?.('base','landing-grate');"]],
    [1700, ["p.auditMark?.('beam',`landing-channel-${side}-${s}`);"]],
    [1727, ["p.auditMark?.('facility',`rail-${x0}-${z0}-${x1}-${z1}`);"]],
    [1741, ["p.auditMark?.('facility','ladder');"]],
    [1745, ["p.auditMark?.('facility',a===pipe?'riser-main':'riser-hydraulic');"]],
    [1762, ["p.auditMark?.('facility','riser-main');"]],
    [1774, ["p.auditMark?.('facility','cable-tray');"]],
    [1813, ["p.auditMark?.('facility','depth-scale');"]],
    [1820, ["p.auditMark?.('facility','lifering');"]],
    [1867, ["p.auditMark?.('facility','watch-station');"]],
    [1881, ["p.auditMark?.('facility',`rope-drum-${x}`);"]],
    [1899, ["p.auditMark?.('facility','winch');"]],
    [1904, ["p.auditMark?.('facility','floor-coil');"]],
    [1921, ["p.auditMark?.('facility','tool-fence');"]],
    [1924, ["p.auditMark?.('facility','long-tool-rack');"]],
    [1933, ["p.auditMark?.('facility','tool-drawers');"]],
    [1937, ["p.auditMark?.('facility','stores-rack');"]],
    [1981, ["p.auditMark?.('facility','vise-bench');"]],
    [1993, ["p.auditMark?.('facility','tool-board');"]],
    [3841, ["p.auditMark?.('base','floor');"]],
    [3849, ["p.auditMark?.('base','ceiling');"]]
  ],
  "src/data/room-kit.ts":[
    [82, ["p.auditMark?.('beam',`roof beam x=${x}`);"]],
    [94, ["p.auditMark?.('gusset',`roof knee x=${x} z=${sign*hz}`);"]],
    [104, ["p.auditMark?.('beam',`roof beam x=${x}`);"]],
    [151, ["p.auditMark?.('service','ceiling pipe and clamps');"]],
    [158, ["p.auditMark?.('service',`ceiling grille x=${planned}`);"]],
    [170, ["p.auditMark?.('base','ceiling plate');"]],
    [231, ["p.auditMark?.('service','ceiling lamp');"]],
    [249, ["p.auditMark?.('base','deck plate');"]],
    [576, ["p.auditMark?.('base',`${side} wall plate`);"]],
    [596, ["p.auditMark?.('wainscot',`${side} skirting`);"]],
    [597, ["p.auditMark?.('wainscot',`${side} waist rail`);"]],
    [611, ["p.auditMark?.('rib',`${side} rib at ${r}`);"]],
    [676, ["p.auditMark?.('frame',`${side} door frame at ${d.mid}`);"]]
  ]
};
const phase=process.argv.includes('--before')?'before':'after';
const snapshot=process.argv.includes('--snapshot-b5fb35d');
if(phase==='before'||snapshot){
  const project=new URL('../',import.meta.url),ts=createRequire(import.meta.url)('typescript') as typeof import('typescript');
  const files=['src/data/room-kit.ts','src/data/room-models.ts','assets/freighter-preview.pack.ts','src/data/room-modules.ts'];
  registerHooks({load(url,ctx,next){
    const file=files.find(f=>url.split('?')[0]===new URL(f,project).href);
    if(!file)return next(url,ctx);
    const ref=phase==='before'?'20fa1dbb53472c8d89957b5ca9be7bad467fb99f':'b5fb35d';
    const lines=execFileSync('git',['show',ref+':'+file],{cwd:fileURLToPath(project),encoding:'utf8'}).split(/\r?\n/);
    if(phase==='before')for(const [line,labels] of [...(baselineMarkers[file]??[])].reverse())lines.splice(line-1,0,...labels);
    const source=ts.transpileModule(lines.join('\n'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
    return {format:'module',source,shortCircuit:true};
  }});
}
const {RoomParts}=await import('../src/data/room-models.ts');
const {ROOM_MODULES}=await import('../src/data/room-modules.ts');
const {voxelize}=await import('../src/logic/voxelize.ts');
const {finaleInspectionLayout}=await import('../assets/freighter-preview.pack.ts');
import type {V3} from '../src/data/voxel-shapes.ts';

if(process.argv.includes('--room-lab=ship')){
  const input=process.argv.find(a=>a.startsWith('--seed='))?.slice(7)??'4,7,42';
  const seeds=input.split(',').map(s=>{
    if(!/^-?\d+$/.test(s)||!Number.isSafeInteger(Number(s)))throw new Error('Invalid ship audit seed: '+s);
    return Number(s);
  });
  let failed=false;
  for(const seed of seeds)if(await auditShip(seed))failed=true;
  process.exit(failed?1:0);
}

type Marker={kind:string;name:string;at:number;solid:number};
const marks=new WeakMap<Parts,Marker[]>(), owners=new WeakMap<RoomSolid,Marker>();
RoomParts.prototype.auditMark=function(kind,name){
  let list=marks.get(this);
  if(!list){list=[];marks.set(this,list);}
  const prev=list.at(-1);
  if(prev)for(const box of this.solids.slice(prev.solid))if(!owners.has(box))owners.set(box,prev);
  list.push({kind,name,at:this.model.shapes.length,solid:this.solids.length});
};
RoomParts.prototype.auditReplaceSolid=function(before,after){
  const m=owners.get(before);
  if(m)for(const box of after)owners.set(box,m);
};
const layout=finaleInspectionLayout(4), U=1/32;
type Room=typeof layout.rooms[number];
type Piece=typeof layout.pieces[number];
type Vec=[number,number,number];
const rot=([x,y,z]:V3,t:number):Vec=>{
  switch((t+4)%4){case 1:return [-z,y,x];case 2:return [-x,y,-z];case 3:return [z,y,-x];default:return [x,y,z];}
};
const plus=(a:V3,b:V3):Vec=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const minus=(a:V3,b:V3):Vec=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const key=(x:number,y:number,z:number)=>((y+256)*512+z+256)*512+x+256;
const unpack=(n:number):Vec=>[(n%512)-256,Math.floor(n/262144)-256,(Math.floor(n/512)%512)-256];
const out=fileURLToPath(new URL(snapshot?'../../artifacts/room-audit-2.5f/b5fb35d/':'../../artifacts/room-audit-2.5f/',import.meta.url));
mkdirSync(out,{recursive:true});
type AuditBox={lo:Vec;hi:Vec};
type Group={kind:string;name:string;cells:Set<number>;lo:number[];hi:number[];boxes:AuditBox[]};
type Finding={room:string;a:string;b:string;localU:number[][];worldM:number[][];cells:number;depthU:number;cm:number};
const issues:Finding[]=[];
for(const room of layout.rooms.filter((r,i)=>i!==2)){
  const shaft=room.id==='CON-04', parts=shaft?[room,layout.rooms[2]]:[room];
  const hz=ROOM_MODULES[room.id].size[2]/(2*U),hx=ROOM_MODULES[room.id].size[0]/(2*U);
  const neighbor=(g:Group)=>g.name.startsWith('adjacent/');
  const crop:AuditBox={lo:[-hx,shaft?-158:-4,-hz],hi:[hx,shaft?132:128,hz]};
  const groups=new Map<string,Group>(),colors=new Map<number,number>(),kinds=new Map<number,string>(),red=new Set<number>();
  const get=(kind:string,name:string)=>{
    let group=groups.get(name);
    if(!group){group={kind,name,cells:new Set(),lo:[Infinity,Infinity,Infinity],hi:[-Infinity,-Infinity,-Infinity],boxes:[]};groups.set(name,group);}
    return group;
  };
  const put=(g:Group,x:number,y:number,z:number,color?:number)=>{
    if(neighbor(g)&&(x<crop.lo[0]||x>=crop.hi[0]||y<crop.lo[1]||y>=crop.hi[1]||z<crop.lo[2]||z>=crop.hi[2]))return;
    const k=key(x,y,z);g.cells.add(k);
    if(color!==undefined)colors.set(k,color);
    if(g.kind!=='facility'&&g.kind!=='base')kinds.set(k,g.kind);
    if(x<g.lo[0])g.lo[0]=x;if(y<g.lo[1])g.lo[1]=y;if(z<g.lo[2])g.lo[2]=z;
    if(x>g.hi[0])g.hi[0]=x;if(y>g.hi[1])g.hi[1]=y;if(z>g.hi[2])g.hi[2]=z;
  };
  const local=(w:V3)=>rot(minus(w,room.pos),-room.turns);
  const world=(v:V3)=>plus(rot(v,room.turns),room.pos);
  // Store exact collision bounds in voxel units. A box thinner than one voxel can
  // straddle a cell boundary and miss both centres.
  function addBox(g:Group,a:V3,b:V3){
    const lo=a.map((v,i)=>Math.min(v,b[i])/U) as Vec,hi=a.map((v,i)=>Math.max(v,b[i])/U) as Vec;
    if(neighbor(g)){
      for(let i=0;i<3;i++){lo[i]=Math.max(lo[i],crop.lo[i]);hi[i]=Math.min(hi[i],crop.hi[i]);}
      if(lo.some((v,i)=>v>=hi[i]))return;
    }
    g.boxes.push({lo,hi});
    for(let i=0;i<3;i++){
      g.lo[i]=Math.min(g.lo[i],Math.floor(lo[i]+1e-7));
      g.hi[i]=Math.max(g.hi[i],Math.ceil(hi[i]-1e-7)-1);
    }
  }
  function ingest(piece:Piece,index:number,tag:string,external=false){
    const p=piece.parts(), model=p.model, list=marks.get(p)??[];
    const cap=piece.key==='plate'&&p.model.id==='shaft-cap';
    const fallback={kind:external?'frame':cap?'base':piece.key.includes('lamp')||piece.key==='plate'?'facility':'base',
      name:external?'frame-'+index:cap?'shaft-cap':piece.key,at:0,solid:0};
    const ranges=[fallback,...list], toRoom=(v:V3)=>local(plus(piece.pos,rot(v,piece.turns)));
    const component=(m:Marker)=>get(m.kind,tag+'/'+(list.length?piece.key+'/':'')+m.name);
    const mapCell=(v:V3)=>toRoom(v).map(t=>Math.floor(t/U+1e-7)) as Vec;
    for(let i=0;i<ranges.length;i++){
      const m=ranges[i],shapes=model.shapes.slice(m.at,ranges[i+1]?.at??model.shapes.length);
      if(m.kind==='shell-cut'||!shapes.some(s=>s.kind==='pattern'||s.material!==null))continue;
      // Shell pockets subtract from the preceding substrate even across ownership boundaries.
      for(let j=i+1;j<ranges.length;j++)if(ranges[j].kind==='shell-cut')
        shapes.push(...model.shapes.slice(ranges[j].at,ranges[j+1]?.at??model.shapes.length).filter(s=>s.kind!=='pattern'&&s.material===null));
      const g=component(m),grid=voxelize({...model,shapes},U),[nx,ny]=grid.size;
      const palette=grid.palette.map(c=>c.color.slice(0,3).reduce((n,k)=>(n<<8)+Math.round(k*255),0));
      const first=mapCell(plus(grid.origin,[U/2,U/2,U/2])),turns=piece.turns-room.turns;
      for(let n=0;n<grid.cells.length;n++){
        const c=grid.cells[n];if(!c)continue;
        const d=rot([n%nx,Math.floor(n/nx)%ny,Math.floor(n/(nx*ny))],turns);
        put(g,first[0]+d[0],first[1]+d[1],first[2]+d[2],palette[c-1]);
      }
    }
    for(const [i,b] of p.solids.entries()){
      const m=owners.get(b)??ranges.findLast(r=>r.solid<=i)??fallback,g=component(m);
      const a=toRoom(b.min),c=toRoom(b.max);
      addBox(g,a,c);
      const low=a.map((v,i)=>Math.ceil(Math.min(v,c[i])/U-.5-1e-7)),high=a.map((v,i)=>Math.ceil(Math.max(v,c[i])/U-.5-1e-7));
      for(let y=low[1];y<high[1];y++)for(let z=low[2];z<high[2];z++)for(let x=low[0];x<high[0];x++)put(g,x,y,z);
    }
  }
  for(const r of parts){
    const tag=r===room?'main':'lower';
    r.pieces.forEach((p,i)=>ingest(p,i,tag));
    const def=ROOM_MODULES[r.id],dy=Math.round((r.pos[1]-room.pos[1])/U);
    const reserve=(kind:string,i:number,pos:V3,half:V3)=>{
      const g=get(kind,tag+'/'+kind+'-'+i);
      const center=plus(pos,[0,dy*U,0]);
      addBox(g,minus(center,half),plus(center,half));
      for(let y=Math.ceil((pos[1]-half[1])/U-.5);y<(pos[1]+half[1])/U-.5;y++)
        for(let z=Math.ceil((pos[2]-half[2])/U-.5);z<(pos[2]+half[2])/U-.5;z++)
          for(let x=Math.ceil((pos[0]-half[0])/U-.5);x<(pos[0]+half[0])/U-.5;x++)put(g,x,y+dy,z);
    };
    def.chests.forEach((c,i)=>{const half:Vec=r.id.startsWith('CON')?[.373,.183,.222]:[.48,.37,.32];reserve('loot',i,plus(c.pos,[0,half[1],0]),half);});
    def.spawns.forEach((s,i)=>reserve('spawn',i,s.pos,[U/2+.00001,U/2+.00001,U/2+.00001]));
    if(shaft){
      reserve('shaft-opening',0,[0,-2*U,0],[.475,2*U,.475]);
      reserve('boarding-notch',0,[0,.4375,-1.15625],[.5,.5625,.0625]);
    }
  }
  const extra=layout.pieces.filter(p=>!layout.rooms.some(r=>r.pieces.includes(p)));
  for(const [i,p] of extra.entries()){
    const v=local(p.pos),half=ROOM_MODULES[room.id].size;
    if(Math.abs(v[0])>half[0]/2+.1||Math.abs(v[2])>half[2]/2+.1||p.key==='control-chest')continue;
    if(p.opened===undefined){ingest(p,i,'shared',true);continue;}
    // The runtime opens +90 degrees around the local negative-Z hinge.
    const swing=get('door-swing','door-swing-'+i),door=p.parts(),grid=voxelize(door.model,U);
    const [nx,ny]=grid.size, shells=new Map<number,Set<number>>();
    for(let n=0;n<grid.cells.length;n++)if(grid.cells[n]){
      const y=Math.floor(n/nx)%ny,x=n%nx,z=Math.floor(n/(nx*ny));
      let profile=shells.get(y);if(!profile){profile=new Set();shells.set(y,profile);}
      profile.add(z*nx+x);
    }
    const cache=new Map<string,number[]>();
    for(const [row,profile] of shells){
      const signature=[...profile].join(','),y=grid.origin[1]+(row+.5)*U;
      let footprint=cache.get(signature);
      if(!footprint){const cells=new Set<number>();
        for(const n of profile){
          const x=grid.origin[0]+(n%nx+.5)*U,z=grid.origin[2]+(Math.floor(n/nx)+.5)*U+.8;
          for(let k=0;k<=128;k++){const a=k*Math.PI/256;
            const q=local(plus(p.pos,rot([x*Math.cos(a)+z*Math.sin(a),0,-x*Math.sin(a)+z*Math.cos(a)-.8],p.turns)));
            cells.add(key(Math.floor(q[0]/U),0,Math.floor(q[2]/U)));
          }
        } footprint=[...cells];cache.set(signature,footprint);
      }
      for(const k of footprint){const [x,,z]=unpack(k);put(swing,x,Math.floor((v[1]+y)/U),z);}
    }
  }
  function report(a:string,b:string,points:number[],depth:number,exact?:AuditBox){
    const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
    for(const n of points){red.add(n);unpack(n).forEach((v,i)=>{lo[i]=Math.min(lo[i],v);hi[i]=Math.max(hi[i],v+1);});}
    const bounds=exact?[exact.lo,exact.hi]:[lo,hi];
    const p=world(bounds[0].map(x=>x*U) as Vec),q=world(bounds[1].map(x=>x*U) as Vec);
    const finding={room:room.id,a,b,localU:bounds,worldM:[p.map((v,i)=>Math.min(v,q[i])),p.map((v,i)=>Math.max(v,q[i]))],cells:points.length,depthU:depth,cm:depth*3.125,source:exact?'solid-aabb':'voxel'};
    issues.push(finding);console.log(JSON.stringify(finding));
  }
  for(const [index,r] of layout.rooms.entries()){
    if(parts.includes(r))continue;
    r.pieces.forEach((piece,i)=>ingest(piece,i,'adjacent/'+r.id+'-'+index));
  }
  const all=[...groups.values()].filter(g=>g.cells.size||g.boxes.length);
  for(let i=0;i<all.length;i++)for(const b of all.slice(i+1)){
    const a=all[i],reserved=(g:Group)=>['loot','spawn','shaft-opening','boarding-notch'].includes(g.kind);
    if(neighbor(a)&&neighbor(b))continue;
    const crossRoom=neighbor(a)||neighbor(b);
    const column=a.kind==='pillar'?b:b.kind==='pillar'?a:undefined;
    const pillarWall=column&&['rib','wainscot','base'].includes(column.kind);
    if(!crossRoom&&!pillarWall&&a.kind!=='facility'&&b.kind!=='facility'&&!reserved(a)&&!reserved(b))continue;
    // The common frame and door swing intentionally occupy both sides of a joining socket.
    if(crossRoom&&(a.name.startsWith('shared/')||b.name.startsWith('shared/')||a.kind==='door-swing'||b.kind==='door-swing'))continue;
    if(a.lo.some((v,i)=>v>b.hi[i]||b.lo[i]>a.hi[i]))continue;
    const [s,l]=a.cells.size<b.cells.size?[a,b]:[b,a],hits=new Set<number>();
    for(const k of s.cells)if(l.cells.has(k))hits.add(k);
    const reported=new Set<number>();
    const other=a.kind==='facility'?b:a;
    const minimum=crossRoom||pillarWall||reserved(a)||reserved(b)?0:other.kind==='base'||other.kind==='facility'?2:0;
    while(hits.size){
      const start=hits.values().next().value!,block=[start];hits.delete(start);
      for(let j=0;j<block.length;j++)for(const d of [1,-1,512,-512,262144,-262144])if(hits.delete(block[j]+d))block.push(block[j]+d);
      const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
      for(const n of block)unpack(n).forEach((v,i)=>{lo[i]=Math.min(lo[i],v);hi[i]=Math.max(hi[i],v);});
      const depth=Math.min(...hi.map((v,i)=>v-lo[i]+1));
      if(depth<minimum)continue;
      for(const cell of block)reported.add(cell);
      report(a.name,b.name,block,depth);
    }
    for(const aBox of a.boxes)for(const bBox of b.boxes){
      const lo=aBox.lo.map((v,i)=>Math.max(v,bBox.lo[i])) as Vec,hi=aBox.hi.map((v,i)=>Math.min(v,bBox.hi[i])) as Vec;
      const depth=Math.min(...hi.map((v,i)=>v-lo[i]));
      if(depth<=1e-7||depth+1e-7<minimum)continue;
      const covered:number[]=[];
      for(let y=Math.floor(lo[1]+1e-7);y<Math.ceil(hi[1]-1e-7);y++)
        for(let z=Math.floor(lo[2]+1e-7);z<Math.ceil(hi[2]-1e-7);z++)
          for(let x=Math.floor(lo[0]+1e-7);x<Math.ceil(hi[0]-1e-7);x++)covered.push(key(x,y,z));
      // An analytic box frequently extends into the neighbouring partial cells
      // of an already recorded voxel block. Keep a single row for that contact.
      if(covered.some(k=>reported.has(k)))continue;
      report(a.name,b.name,covered,depth,{lo,hi});
    }
  }
  if(shaft){
    for(const label of ['riser-main','riser-hydraulic','depth-scale','cable-tray','ladder']){
      const pair=all.filter(g=>g.name.endsWith('/'+label)).sort((a,b)=>a.lo[1]-b.lo[1]);
      if(pair.length!==2)throw Error('missing stacked '+label);
      for(const [idx,g] of pair.entries()){
        const top=idx===0?0:128;const face=[...g.cells].filter(k=>unpack(k)[1]===top-1);
        if(!face.length){const last=[...g.cells].filter(k=>unpack(k)[1]===g.hi[1]);report(g.name,'open end',last,top-1-g.hi[1]);}
        else if(idx===0){
          const foot=[...pair[1].cells].filter(k=>unpack(k)[1]===0);
          const lowerFace=new Set(face.map(k=>k+262144)),upperFace=new Set(foot);
          const narrower=foot.length<=face.length?foot:[...lowerFace],wider=foot.length<=face.length?lowerFace:upperFace;
          const missed=narrower.filter(k=>!wider.has(k));
          if(missed.length)report(g.name,'misaligned joint',missed,1);
        }else{
          const cap=all.find(g=>g.name==='main/shaft-cap')!;
          const missed=face.filter(k=>!cap.cells.has(k+262144));
          if(missed.length)report(g.name,'open ceiling joint',missed,1);
        }
      }
    }
  }
  renderRoomCT(out+room.id+'-'+phase+'.png',room.id,phase,[-64,shaft?-158:-8,-hz],[64,shaft?130:128,hz],
    (x,y,z)=>{const n=key(x,y,z);return {color:colors.get(n)??0,kind:kinds.get(n)??'',conflict:red.has(n)};},
    shaft?[{axis:'z',u:56},{axis:'x',u:0}]:undefined,[...red].map(unpack));
}
writeFileSync(out+phase+'.json',JSON.stringify(issues,null,2));
console.log(issues.length+' hard conflicts ('+phase+')');
process.exitCode=issues.length?1:0;

type ShipAuditBox={min:V3;max:V3;part:number};
type ShipHit={check:string;a:string;b:string;count:number;worldM:V3};
async function auditShip(seed:number){
  const {shipLayout,doorCenterOffset}=await import('../assets/freighter-preview.pack.ts');
  const {SHIP_SHELLS,SHAFTS}=await import('../src/data/room-modules.ts');
  const {RoomParts}=await import('../src/data/room-models.ts');
  const pipeRuns=new WeakMap<Parts,AuditedCeilingPipe[]>();
  RoomParts.prototype.auditPipe=function(pipe){
    const runs=pipeRuns.get(this);
    if(runs)runs.push(pipe);
    else pipeRuns.set(this,[pipe]);
  };
  const {ship,pieces}=shipLayout(seed);
  const directory=fileURLToPath(new URL('../../artifacts/room-audit-ship/',import.meta.url));
  mkdirSync(directory,{recursive:true});
  const boxes:ShipAuditBox[]=[],bins=new Map<string,number[]>(),hits=new Map<string,ShipHit>();
  const markedLandings=new Set<string>();
  const l0ExitSigns:V3[]=[];
  const upperExits:{world:V3;normal:V3}[]=[];
  const owner=pieces.map(piece=>ship.rooms.findIndex(r=>r.pos.every((v,i)=>v===piece.pos[i])&&piece.key.startsWith(r.module.toLowerCase()+'/')));
  const label=(i:number)=>pieces[i].key+'@'+pieces[i].pos.join(',');
  const record=(check:string,a:string,b:string,worldM:V3)=>{
    const key=[check,a,b].join('|'),old=hits.get(key);
    if(old)old.count++;
    else hits.set(key,{check,a,b,count:1,worldM});
  };
  const keys=function*(b:{min:V3;max:V3}){
    for(let x=Math.floor(b.min[0]/2);x<Math.ceil(b.max[0]/2);x++)
      for(let z=Math.floor(b.min[2]/2);z<Math.ceil(b.max[2]/2);z++)
        for(let y=Math.floor(b.min[1]/4);y<Math.ceil(b.max[1]/4);y++)yield x+'/'+z+'/'+y;
  };
  const intersect=(a:{min:V3;max:V3},b:{min:V3;max:V3})=>
    a.min.every((v,i)=>Math.min(a.max[i],b.max[i])-Math.max(v,b.min[i])>1e-6);
  function* near(b:{min:V3;max:V3}){
    const seen=new Set<number>();
    for(const k of keys(b))for(const i of bins.get(k)??[]){
      if(!seen.has(i)&&intersect(b,boxes[i]))yield boxes[i];
      seen.add(i);
    }
  }
  const pos=(x:number,y:number,z:number):V3=>[x,y,z];
  const add=(a:V3,b:V3):V3=>pos(a[0]+b[0],a[1]+b[1],a[2]+b[2]);
  const turn=(v:V3,t:number):V3=>t===0?v:t===1?pos(-v[2],v[1],v[0]):t===2?pos(-v[0],v[1],-v[2]):pos(v[2],v[1],-v[0]);
  const lo=(a:V3,b:V3):V3=>pos(Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.min(a[2],b[2]));
  const hi=(a:V3,b:V3):V3=>pos(Math.max(a[0],b[0]),Math.max(a[1],b[1]),Math.max(a[2],b[2]));
  const geom=new Map<string,Parts>();
  const pipes:{part:number;src:Parts;run:AuditedCeilingPipe}[]=[];
  let degenerateSolids=0;
  const {modelBounds}=await import('../src/logic/voxelize.ts');
  const models:{part:number;min:V3;max:V3;src:Parts}[]=[];
  for(const [index,p] of pieces.entries()){
    if(p.key==='submarine')continue;
    const insert=(min:V3,max:V3)=>{
      if(min.some((v,i)=>v>=max[i])){
        degenerateSolids++;
        record('degenerate-solid',label(index),'zero thickness',min);
        return;
      }
      const b={min,max,part:index};
      for(const other of near(b)){
        const j=other.part;
        const roomPair=owner[index]>=0&&owner[j]>=0&&owner[index]!==owner[j];
        const hullPair=(owner[index]>=0&&pieces[j].outside)||(owner[j]>=0&&p.outside);
        if(roomPair||hullPair)record(roomPair?'adjacent-room':'hull-room',label(j),label(index),hi(min,other.min));
      }
      const id=boxes.push(b)-1;
      for(const k of keys(b)){
        let bucket=bins.get(k);
        if(!bucket){bucket=[];bins.set(k,bucket);}
        bucket.push(id);
      }
    };
    if(p.plates){
      for(const {pos:c,size} of p.plates)insert(pos(c[0]-size[0]/2,c[1]-size[1]/2,c[2]-size[2]/2),
        pos(c[0]+size[0]/2,c[1]+size[1]/2,c[2]+size[2]/2));
    }else{
      const instance=p.parts();
      for(const run of pipeRuns.get(instance)??[])pipes.push({part:index,src:instance,run});
      let src=geom.get(p.key);
      if(!src){src=instance;geom.set(p.key,src);}
      // Read the actual glazing and the panel beneath it, including panel ends
      // at short corners and the cut in the mid-height skin at a weather door.
      if(/^house-[12]-/.test(p.key)){
        const axis=p.key.includes('-bow-')||p.key.includes('-stern-')?2:0;
        const u=src.model.unit;
        const panels=src.model.shapes.filter(shape=>shape.kind==='box'&&shape.material==='super-white');
        for(const glass of src.model.shapes){
          if(glass.kind!=='cylinder'||glass.material!=='marine-glass')continue;
          const along=glass.center[axis]+u/2,y=glass.center[1]+u/2;
          const spans=panels.filter(plate=>plate.kind==='box'&&plate.min[1]<=y&&y<plate.max[1]+u);
          const full=panels.some(plate=>plate.kind==='box'&&plate.min[1]>y&&
            along>=plate.min[axis]+1.25&&along<=plate.max[axis]+u-1.25);
          const supported=spans.some(plate=>plate.kind==='box'&&along-glass.radius>=plate.min[axis]&&
            along+glass.radius<=plate.max[axis]+u);
          if(!full||!supported)record('upper-porthole',p.key,'corner or door clearance',add(p.pos,glass.center));
        }
      }
      // The same frame mesh can carry a different sign at each doorway.
      for(const sign of instance.decals){
        const world=add(p.pos,turn(sign.pos,p.turns));
        if(/exit/i.test(sign.decal)&&world[1]>=SHIP_SHELLS.B2.floor&&world[1]<SHIP_SHELLS.L0.floor)
          record((world[1]<SHIP_SHELLS.B1.floor?'B2':'B1')+'-internal-exit-sign',label(index),sign.decal,world);
        if(world[1]>=-28 && world[1]<-24 && /exit/i.test(sign.decal)){
          l0ExitSigns.push(world);
          if(world[0]<=16||world[0]>16.5||Math.abs(world[2])>.125 || Math.sin(sign.yaw-p.turns*Math.PI/2)>-.99)
            record('L0-exit-facing','tail entrance',label(index),world);
        }
        if(p.key==='l0-v6-companionway' && sign.decal==='deck-l0')markedLandings.add('CON-04/L0');
        const room=ship.rooms[owner[index]];
        if(room?.junction==='l1Foyer' && sign.decal==='deck-l1')markedLandings.add('CON-03/L+1');
        if(room && sign.decal!=='deck-l1' && sign.decal==='deck-'+room.deck.toLowerCase().replace('+',''))
          markedLandings.add(room.module+'/'+room.deck);
        if(/exit/i.test(sign.decal)&&world[1]>=-24){
          upperExits.push({world,normal:turn([-Math.sin(sign.yaw),0,-Math.cos(sign.yaw)],p.turns)});
        }
      }
      if(owner[index]>=0){
        const [a,b]=modelBounds(src.model),u=src.model.unit;
        const lower=add(p.pos,turn(a,p.turns)),upper=add(p.pos,turn(add(b,pos(u,u,u)),p.turns));
        models.push({part:index,min:lo(lower,upper),max:hi(lower,upper),src});
      }
      for(const box of src.solids){
        const a=add(p.pos,turn(box.min,p.turns)),b=add(p.pos,turn(box.max,p.turns));
        insert(lo(a,b),hi(a,b));
      }
    }
  }
  // Rasterize only intersecting world-space seams. Standalone room interiors
  // span millions of cells, while the shared edges are usually a few cells deep.
  const u=1/32;
  const pipeChecks={walls:0,roofEnds:0,joins:0};
  const linkedEnds=new Map<string,{part:number;direction:V3;world:V3;radius:number}[]>();
  const pipeMesh=new Map<number,Parts['model']>();
  const shapeIndices=new Map<number,Set<number>>();
  for(const {part,run} of pipes){
    let indices=shapeIndices.get(part);
    if(!indices)shapeIndices.set(part,indices=new Set());
    indices.add(run.tube);
    for(const end of run.ends)if(end.cap!==undefined)indices.add(end.cap);
  }
  for(const {part,src} of pipes)if(!pipeMesh.has(part))
    pipeMesh.set(part,{...src.model,shapes:src.model.shapes.filter((_,i)=>!shapeIndices.get(part)!.has(i))});
  function fixtureMeshAt(part:number,points:V3[]){
    const min=points.reduce(lo),max=points.reduce(hi);
    const query={min:add(min,pos(-u/2,-u/2,-u/2)),max:add(max,pos(u/2,u/2,u/2))};
    const candidates=new Set([part,...[...near(query)].map(box=>box.part)]);
    const occupied=points.map(()=>false);
    for(const index of candidates){
      const piece=pieces[index],model=pipeMesh.get(index)??geom.get(piece.key)?.model;
      if(!model)continue; // Deck plates are AABBs, not end walls or overhead headers.
      const local=points.map(v=>turn(pos(v[0]-piece.pos[0],v[1]-piece.pos[1],v[2]-piece.pos[2]),(4-piece.turns)%4));
      const low=local.reduce(lo).map(v=>Math.floor(v/u)) as Vec;
      const high=local.reduce(hi).map(v=>Math.floor(v/u)+1) as Vec;
      const grid=voxelize(model,u,{lo:low,hi:high});
      for(const [i,v] of local.entries()){
        const q=v.map((n,k)=>Math.floor((n-grid.origin[k])/u+1e-8));
        if(q.every((n,k)=>n>=0&&n<grid.size[k])&&grid.cells[(q[2]*grid.size[1]+q[1])*grid.size[0]+q[0]])
          occupied[i]=true;
      }
    }
    return occupied;
  }
  for(const {part,src,run} of pipes){
    const piece=pieces[part],room=ship.rooms[owner[part]];
    const world=(v:V3)=>add(piece.pos,turn(v,piece.turns));
    const issue=(reason:string,at:V3)=>record('ceiling-pipe',label(part),reason,world(at));
    const tube=src.model.shapes[run.tube];
    if(tube?.kind!=='cylinder'||tube.axis!==0||tube.material!=='copper-pipe'){
      record('ceiling-pipe',label(part),'missing copper tube',piece.pos);
      continue;
    }
    const [x,y,z]=add(tube.center,pos(u/2,u/2,u/2));
    if(room?.junction==='engineTurn'||room?.junction==='b1StairLobby'||room?.module==='CON-03'&&room.deck==='L+1')
      issue('removed pipe still present',pos(x,y,z));
    const snap=(v:number)=>Math.round(v/u)*u;
    const sameBounds=(a:V3,b:V3)=>src.solids.some(box=>box.min.every((v,i)=>v===a[i]&&box.max[i]===b[i]));
    const r=tube.radius,tubeMin=pos(x-tube.half,snap(y-r),snap(z-r)),tubeMax=pos(x+tube.half,snap(y+r),snap(z+r));
    if(run.solid&&!sameBounds(tubeMin,tubeMax))issue('tube collision does not match tube',pos(x,y,z));
    for(const [i,end] of run.ends.entries()){
      const sign=i===0?-1:1,tip=x+sign*tube.half,at=pos(end.x,y,z);
      if(end.kind==='join'){
        if(tip!==end.x||end.cap!==undefined)issue('join must end on seam without a cap',at);
        const endPosition=world(pos(tip,y,z)),key=endPosition.join(',');
        const entry={part,direction:turn(pos(sign,0,0),piece.turns),world:endPosition,radius:r};
        const pair=linkedEnds.get(key);
        if(pair)pair.push(entry);
        else linkedEnds.set(key,[entry]);
        continue;
      }
      const cap=end.cap===undefined?undefined:src.model.shapes[end.cap];
      if(cap?.kind!=='box'||cap.material!=='worn-steel'){
        issue('missing end cap',at);
        continue;
      }
      const max=add(cap.max,pos(u,u,u));
      if((sign<0?cap.min[0]:max[0])!==end.x||(sign<0?max[0]:cap.min[0])!==tip||
        run.solid&&!sameBounds(cap.min,max))issue('cap geometry or collision does not meet endpoint',at);
      if(end.kind==='roof'){
        pipeChecks.roofEnds++;
        const midX=(cap.min[0]+max[0])/2;
        const [header,overhang]=fixtureMeshAt(part,[
          world(pos(midX,max[1]+u/2,z)),world(pos(end.x+sign*u/2,y,z)),
        ]);
        if(!header||overhang)issue('end cap must meet its boundary header',at);
      }else{
        pipeChecks.walls++;
        // Sample both sides of the face through the cap's central contact area.
        const samples=[-u,0,u].flatMap(dy=>[-u,0,u].map(dz=>[dy,dz] as const));
        const contact=fixtureMeshAt(part,[1,-1].flatMap(side=>samples.map(([dy,dz])=>
          world(pos(end.x+sign*side*u/2,y+dy,z+dz)))));
        if(contact.slice(0,9).some(cell=>!cell)||contact.slice(9).some(Boolean))
          issue('cap is separated from or penetrates the wall',at);
      }
    }
  }
  for(const ends of linkedEnds.values()){
    const [a,b]=ends;
    if(ends.length!==2||a.part===b.part||a.radius!==b.radius||a.direction.some((v,i)=>v!==-b.direction[i]))
      record('ceiling-pipe',label(a.part),'unmatched or misaligned join',a.world);
    else pipeChecks.joins++;
  }
  if(pipeChecks.joins!==9)record('ceiling-pipe','ship','expected nine joined seams',pos(0,0,0));
  for(const [part,piece] of pieces.entries())if(piece.key.startsWith('ceiling-lamp')&&piece.pos.every((v,i)=>v===[19.46875,-20.25,0][i]))
    record('ceiling-pipe',label(part),'removed foyer lamp still present',piece.pos);

  for(const [i,a] of models.entries())for(const b of models.slice(i+1)){
    if(owner[a.part]===owner[b.part]||!intersect(a,b))continue;
    const low=hi(a.min,b.min).map(v=>Math.ceil(v/u-.5-1e-8)) as Vec;
    const high=lo(a.max,b.max).map(v=>Math.ceil(v/u-.5-1e-8)) as Vec;
    if(low.some((v,k)=>high[k]<=v))continue;
    const slice=(m:typeof a)=>{
      const piece=pieces[m.part],inv=(4-piece.turns)%4;
      const local=(v:V3)=>turn(pos(v[0]*u-piece.pos[0],v[1]*u-piece.pos[1],v[2]*u-piece.pos[2]),inv);
      const c=local(low),d=local(high);
      const grid=voxelize(m.src.model,u,{
        lo:lo(c,d).map(v=>Math.round(v/u)-1) as Vec,
        hi:hi(c,d).map(v=>Math.round(v/u)+1) as Vec});
      return (w:V3)=>{
        const p=local(w),q=p.map((v,k)=>Math.floor((v-grid.origin[k])/u+1e-8));
        return q.every((v,k)=>v>=0&&v<grid.size[k])&&grid.cells[(q[2]*grid.size[1]+q[1])*grid.size[0]+q[0]]!==0;
      };
    };
    const occupiedA=slice(a),occupiedB=slice(b);
    let found=false;
    for(let y=low[1];y<high[1]&&!found;y++)for(let z=low[2];z<high[2]&&!found;z++)for(let x=low[0];x<high[0];x++){
      const w=pos(x+.5,y+.5,z+.5);
      if(occupiedA(w)&&occupiedB(w)){
        record('voxel-seam',label(a.part),label(b.part),pos(x*u,y*u,z*u));found=true;break;
      }
    }
  }
  const probe=(check:string,name:string,min:V3,max:V3,select:(part:number)=>boolean)=>{
    for(const b of near({min,max}))if(select(b.part))record(check,name,label(b.part),hi(min,b.min));
  };
  const fixed=(i:number)=>pieces[i].opened===undefined;
  let auditedSills=0, auditedDeckLeaves=0;
  for(const [index,frame] of pieces.entries()){
    if(!/^(l0-door-frame-|watertight-frame-|beam-doorway-)/.test(frame.key))continue;
    auditedSills++;
    const half=frame.key.endsWith('-b')?32:26;
    // Check every voxel of the seal, so a groove or a missing depth course fails.
    // The lower-deck I-section frames carry their sill as a separate fitted piece.
    const members=pieces.filter(p=>p===frame||(p.key.startsWith('beam-sill-')&&p.pos.every((n,i)=>n===frame.pos[i])));
    const steel=members.flatMap(p=>geom.get(p.key)!.solids.filter(b=>b.min[1]<4*u&&b.max[1]>0).map(b=>{
      const t=(p.turns-frame.turns+4)%4, a=turn(b.min,t), c=turn(b.max,t);
      return {min:lo(a,c),max:hi(a,c)};
    }));
    sill:for(let x=-4;x<4;x++)for(let z=-half;z<half;z++)for(let y=0;y<4;y++){
      const sample=pos((x+.5)*u,(y+.5)*u,(z+.5)*u);
      if(!steel.some(b=>sample.every((n,i)=>n>b.min[i]&&n<b.max[i]))){
        record('watertight-sill',label(index),'missing steel',add(frame.pos,turn(sample,frame.turns)));
        break sill;
      }
    }
  }
  for(const [name,s] of Object.entries(SHAFTS))for(const deck of s.decks){
    const y=SHIP_SHELLS[deck].floor;
    if(name!=='V5'&&!markedLandings.has((name==='V6'?'CON-04':'CON-03')+'/'+deck))
      record('floor-plate',name,deck,pos(s.x,y+1.875,s.z));
    if(name==='V6'&&(deck==='B1'||deck==='B2')){
      for(const side of [-1,1]){
        const x=s.x+side*.56,z=s.z-1.33;
        const landing={min:pos(x-u,y-u,z-u),max:pos(x+u,y,z+u)};
        if(![...near(landing)].some(b=>fixed(b.part)))record('ladder-landing',name+' '+deck,'unsupported',landing.min);
        probe('ladder-step-off',name+' '+deck,pos(x-.13,y+.0625,z-.12),pos(x+.13,y+1.85,z+.12),fixed);
      }
    }
    if(s.kind==='stairs'&&deck!=='L+2'){
      for(let f=0;f<2;f++)for(let n=0;n<10;n++){
        const x=s.x+(f?2.24-(n+.5)*.32:-.96+(n+.5)*.32),z=s.z+(f?0:1.62);
        const step=Math.round((f*1.625+(n+1)/10*(f?2.375:1.625))*32)/32;
        probe('stair-headroom',name+' '+deck+' '+f+'/'+n,pos(x-.12,y+step+.01,z-.16),pos(x+.12,y+step+2,z+.16),fixed);
      }
    }else if(s.kind==='ladder'&&deck!=='B2'){
      probe('ladder-aperture',name+' '+deck,pos(s.x-.35,y-.25,s.z-1.50),pos(s.x+.35,y+.875,s.z-.80),fixed);
    }else if(name==='V5'&&y>=SHIP_SHELLS.L0.floor){
      probe('exhaust-aperture',name+' '+deck,pos(s.x-2,y-.125,s.z-2),pos(s.x+2,y+.06,s.z+2),fixed);
      probe('exhaust-throat',name,pos(s.x-.25,y-1.5,s.z-.25),pos(s.x+.25,y+.06,s.z+.25),fixed);
    }
  }
  const breach=ship.rooms.find(r=>r.module==='RM-L02')!;
  probe('breach-to-sea','RM-L02 port',pos(breach.pos[0]-3.75,breach.pos[1]+.5,breach.pos[2]-12),
    pos(breach.pos[0]+3.75,breach.pos[1]+2,breach.pos[2]-6),i=>pieces[i].outside);
  const floor=SHIP_SHELLS.B2.floor;
  const footprints=[
    [-42,-38,-2,2],[-38,-30,-1.5,1.5],[-34,-30,-5.5,-1.5],[-38,-32,1.5,5.5],
    [-30,-14,-7,5],[-14,2,-7,5],[2,20,-3,1],[2,8,-7,-3],[8,14,-7,-3],[14,20,-7,-3],
    [2,10,1,7],[10,14,1,7],[14,20,1,6],[20,28,-3,3],[20,28,-6,-3],[20,28,3,6],[28,44,-6,6],
  ];
  const gateTop=SHIP_SHELLS.L0.floor+1.125;
  probe('boarding-gap','swim over both leaves',pos(-22,gateTop,-13),pos(-18,gateTop+1.8,-9.625),fixed);
  for(const [leaf,x,z] of [['closed',-21,-11.1875],['inboard',-19.3125,-10.4375]] as const){
    const min=pos(x,-27.5,z),max=add(min,pos(u,u,u));
    if(![...near({min,max})].some(b=>pieces[b.part].key==='l0-boarding-gate'))
      record('boarding-leaf',leaf,'missing steel',min);
  }
  probe('boarding-leaf','sea side of ajar leaf',pos(-19.75,-27.875,-11.3),pos(-19.125,-27,-11),fixed);
  probe('scour-channel','full sill approach',pos(breach.pos[0]-4,-36.46875,-19),
    pos(breach.pos[0]+4,-34,-7.3125),i=>pieces[i].key.startsWith('seabed-'));
  // Measure the assembled deck and the independently mounted shell at each
  // station. Detect overlaps as well as unsupported strips along curved ends.
  for(let x=-57.8125;x<57.875;x+=.125)for(const sign of [-1,1]){
    const y=x< -45?-26:-28;
    const slice={min:pos(x,y-.09375,sign<0?-14:0),max:pos(x+u,y-.0625,sign<0?0:14)};
    const solids=[...near(slice)];
    const deck=solids.filter(b=>pieces[b.part].key.startsWith('weather-'));
    const wall=solids.filter(b=>pieces[b.part].key.startsWith('freeboard-'));
    const edge=Math.max(...deck.map(b=>sign<0?-b.min[2]:b.max[2]));
    const inside=Math.min(...wall.map(b=>sign<0?-b.max[2]:b.min[2]));
    if(edge!==inside)record('weather-deck-joint','edge '+sign,'gap or overlap',pos(x,y,inside));
    if(sign===-1&&x>=-22&&x< -18)continue;
    const top=[...near({min:pos(x,y+1.09375,sign<0?-14:0),max:pos(x+u,y+1.125,sign<0?0:14)})]
      .find(b=>pieces[b.part].key.startsWith('freeboard-'));
    if(!top)record('bulwark-height','edge '+sign,'missing cap support',pos(x,y+1.125,sign*edge));
  }
  for(const [ox,oz,tx,tz] of [[-20,-9.925,-20,-8.875],[-20,-8.875,-36.75,-8.875],
    [-36.75,-8.875,-36.75,3.625],[-36.75,3.625,-31.5,3.625],[-31.5,3.625,-31.5,6.125],
    [-31.5,6.125,15,6.125],[15,6.125,15,0],[15,0,15.875,0]]){
    probe('marked-deck-route','boarding to west door',pos(Math.min(ox,tx)-.30,-27.80,Math.min(oz,tz)-.30),
      pos(Math.max(ox,tx)+.30,-26.1,Math.max(oz,tz)+.30),fixed);
  }
  const b2=ship.rooms.filter(r=>r.deck==='B2');
  for(const [x0,x1,z0,z1] of footprints){
    const center=pos((x0+x1)/2,floor,(z0+z1)/2);
    if(!b2.some(r=>r.pos.every((v,i)=>v===center[i])&&r.size[0]===x1-x0&&r.size[2]===z1-z0))
      record('VRazN-footprint','B2','missing '+[x0,x1,z0,z1],center);
  }
  if(b2.length!==footprints.length)record('VRazN-room-count','B2',String(b2.length),pos(0,floor,0));
  // Intersect the built starboard hull at the rigging room's southwest corner.
  const riggingShell=[...near({min:pos(-38,floor+1,0),max:pos(-38+u,floor+1.5,10)})]
    .filter(b=>pieces[b.part].key.startsWith('b2-')&&b.min[2]>0);
  const shellInner=riggingShell.length?Math.min(...riggingShell.map(b=>b.min[2])):null;
  if(shellInner===null||shellInner<5.5)record('rigging-hull-envelope','RM-S02','starboard',pos(-38,floor+1,5.5));
  for(const [name,x,y,z] of [['V6 bottom',-40,floor,0],
    ['south turning bay',18,SHIP_SHELLS.B1.floor,4]] as const){
    const column={min:pos(x-.1,y-.5,z-.1),max:pos(x+.1,y+u,z+.1)};
    if(![...near(column)].some(b=>fixed(b.part)))record('sealed-slab',name,'missing deck',column.min);
  }
  // Door leaves can be opened. Jambs, room furniture, and deck slabs are fixed.
  for(const [x,z,acrossX] of [[-38,0,1],[-30,0,1],[-32,-1.5,0],[-35,1.5,0],[-14,-5,1],
    [-14,3,1],[2,-1,1],[6,1,0],[12,1,0],
    [20,0,1],[24,-3,0],[28,-4.5,1],[28,4.5,1]]){
    const dx=acrossX?.20:.43,dz=acrossX?.43:.20;
    probe('B2-door-clearance',x+','+z,pos(x-dx,floor+.25,z-dz),pos(x+dx,floor+1.85,z+dz),fixed);
  }
  const deckY=SHIP_SHELLS.L0.floor;
  // Five deck elevations, two boundaries. The L+1 west landing is fully open.
  for(const [deck,west,north] of [['B2',0,0],['B1',0,1],['L0',0,-1],['L+1',0,-1],['L+2',-1,1]] as const){
    const y=SHIP_SHELLS[deck].floor;
    for(const [x,z,expected] of [[20,0,west],[24,-3,north]]){
      const openWest=deck==='L+1'&&x===20;
      const at=pieces.filter(p=>p.pos[0]===x && p.pos[2]===z);
      const leaves=at.filter(p=>p.opened!==undefined && p.pos[1]===y+.125);
      const frames=at.filter(p=>p.pos[1]===y && /frame|doorway/.test(p.key) && !p.key.includes('sill'));
      if(leaves.length!==Math.max(0,expected)||frames.length!==(expected<0||openWest?0:1))
        record('V4-door',deck,frames.length+' frames / '+leaves.length+' leaves',pos(x,y,z));
      if(openWest){
        probe('V4-west-clearance',deck,pos(19.75,y+.55,-2.75),pos(20.25,y+2.75,2.75),fixed);
        for(const edge of [-3,3])
          probe('V4-side-clearance',deck,pos(19.8125,y+.55,edge-.1875),pos(21,y+2.75,edge+.1875),fixed);
      }
      if(expected<0)for(const offset of [-.046875,.046875]){
        // L+2 west faces open exterior on one side.
        if(x===20 && offset<0)continue;
        for(const side of [-.5625,0,.5625])for(const h of [.375,1.125,2]){
          const v=pos(x+(x===20?offset:side),y+h,z+(x===20?side:offset));
          if(![...near({min:v,max:add(v,pos(.005,.005,.005))})].some(b=>fixed(b.part)))
            record('V4-wall',deck,'missing infill',v);
        }
      }
    }
  }
  // Independent transcription of the two approved plan boards (x0,x1,z0,z1).
  const upperPlans={
    'L+1':[[18,20,-6,6],[20,28,-6,-3],[28,38,-6,-2],[20,28,3,6],[38,40,-6,0],[38,44,0,6],
      [28,38,2,6],[20,28,-3,3],[34,38,-2,2],[28,34,-2,2],[44,48,0,6],[40,48,-6,0]],
    'L+2':[[14,20,-6,6],[20,28,-6,-3],[28,34,-6,-2],[20,28,3,6],[20,28,-3,3],[28,34,-2,6]],
  };
  for(const deck of ['L+1','L+2'] as const){
    const y=SHIP_SHELLS[deck].floor, rooms=ship.rooms.filter(r=>r.deck===deck);
    for(const [x0,x1,z0,z1] of upperPlans[deck]){
      const center=pos((x0+x1)/2,y,(z0+z1)/2);
      if(!rooms.some(r=>r.pos.every((v,k)=>v===center[k])&&r.size[0]===x1-x0&&r.size[2]===z1-z0&&r.size[1]===4))
        record('upper-footprint',deck,'missing '+[x0,x1,z0,z1],center);
    }
    if(rooms.length!==upperPlans[deck].length)record('upper-room-count',deck,String(rooms.length),pos(24,y,0));
    for(const r of rooms)for(const d of r.doors){
      if(d.state!=='open'||d.passage==='clear')continue;
      const [x,,z]=d.pos,dx=d.normal[0]?.25:.36,dz=d.normal[2]?.25:.36;
      probe('upper-door-clearance',deck+' '+x+','+z,pos(x-dx,y+.32,z-dz),pos(x+dx,y+1.9,z+dz),fixed);
      if(pieces.filter(p=>p.opened!==undefined&&p.pos[1]===y+.125&&p.pos[0]===x&&p.pos[2]===z).length!==(deck==='L+1'&&x===20&&z===0?0:1))
        record('upper-door-leaf',deck,r.module,d.pos);
    }
  }
  for(const [x,y,z,nx,nz] of [[31,-24,-6,0,1],[41,-24,6,0,-1],[48,-24,-3,-1,0],
    [17,-20,-6,0,1],[17,-20,6,0,-1],[34,-20,-4,-1,0]]){
    const matches=upperExits.filter(({world:[px,py,pz],normal})=>{
      const depth=(px-x)*nx+(pz-z)*nz;
      return Math.abs((px-x)*nz-(pz-z)*nx)<.04&&depth>0&&depth<.6&&py>y+2.3&&py<y+3.2&&normal[0]*nx+normal[2]*nz>.99;
    });
    if(matches.length!==1)record('upper-exit-facing',y+' '+x+','+z,String(matches.length),pos(x,y+2.65,z));
  }
  if(upperExits.length!==6)record('upper-exit-count','upper decks',String(upperExits.length),pos(24,-20,0));
  probe('bridge-swim-window','sea to wheelhouse',pos(12.75,-18.75,-.34),pos(15.75,-17.55,.34),fixed);
  for(const z of [.0625,2.4375,4.71875]){
    probe('bridge-swim-window','fractured pane '+z,pos(12.75,-18.3125,z-.5),pos(15.75,-17.0625,z+.5),fixed);
  }
  for(const z of [-4.65625,-2.3125]){
    const sample=pos(14.09375,-17.6875,z);
    const glass=[...near({min:sample,max:add(sample,pos(.005,.005,.005))})];
    if(!glass.some(b=>pieces[b.part].key==='l2-panorama'))record('bridge-glass','retained pane '+z,'missing collision',sample);
  }
  for(const [name,y,x0,x1,z0,z1] of [
    ['L1 west lobby',-24,18.8,19.2,-4.55,4.55],['L1 north',-24,19,39.15,-4.7,-4.3],
    ['L1 cross',-24,38.85,39.15,-4.55,2.8],['L2 open north',-20,18,32.9,-4.7,-4.3],
  ] as const)probe('upper-through-route',name,pos(x0,y+.55,z0),pos(x1,y+1.75,z1),fixed);
  if(l0ExitSigns.length!==1)record('L0-exit-count','tail entrance',String(l0ExitSigns.length),pos(16,deckY+2.75,0));
  // The companionway's second EXIT is built out of enamel letter voxels in the accepted 2A mesh.
  const hut=pieces.filter(p=>p.key==='l0-v6-companionway' && p.pos.every((v,i)=>v===[-40,deckY,0][i]));
  if(hut.length!==1)record('L0-companionway','V6','missing integral doorway and EXIT',pos(-40,deckY,0));
  // Probe the assembled floor at cell centres, and a diver-sized column down into B1.
  for(let ix=-63;ix<64;ix++)for(let iz=-63;iz<64;iz++){
    const x=-40+(ix+.5)*u,z=(iz+.5)*u;
    const opening=ix>=-24 && ix<24 && iz>=-57 && iz< -11;
    const patch={min:pos(x-.005,deckY-.02,z-.005),max:pos(x+.005,deckY,z+.005)};
    const floor=[...near(patch)].some(b=>pieces[b.part].key==='l0-v6-companionway');
    if(floor===opening)record('L0-V6-floor','V6',opening?'blocked hatch':'missing deck',patch.min);
  }
  probe('L0-V6-dive','north ladder',pos(-40.35,-31.875,-1.49),pos(-39.65,-26.05,-.79),fixed);
  for(const [name,x,z,acrossX] of [
    ['V6 east',-38,0,1],['pump east',-39,-6,1],['main entrance',16,0,1],['V4 west',20,0,1],
    ['cold south',31,3,0],['kitchen west',20,5.5,1],['kitchen east',34,5.5,1],
    ['mess west',38,4,1],['mess north',44,0,0],
  ] as const){
    const dx=acrossX?.32:.4,dz=acrossX?.4:.32;
    const path={min:pos(x-dx,deckY+.32,z-dz),max:pos(x+dx,deckY+1.9,z+dz)};
    probe('L0-door-clearance',name,path.min,path.max,fixed);
    if(name==='V6 east')continue; // Integral open doorway.
    const matches=pieces.filter(p=>p.opened!==undefined && p.pos[0]===x && p.pos[2]===z && p.pos[1]===deckY+.125);
    if(matches.length!==(name==='V4 west'?0:1))record('L0-door-mount',name,'unexpected leaf count',path.min);
  }
  for(const [name,x0,x1,z0,z1] of [
    ['starboard lane',-31,14,5.6,6.5],
    ['north hall',18,38.5,-6.85,-6.2],
    ['aft port passage',16,51,-9.75,-8.65],['aft starboard passage',16,51,8.65,9.75],
  ] as const)probe('L0-through-route',name,pos(x0,deckY+.65,z0),pos(x1,deckY+1.9,z1),fixed);
  // Crossing the raised cover, the swim lane follows the top of its one-metre steel ribs.
  probe('L0-through-route','cross lane over hatch',pos(-16.5,deckY+1.25,-7.4),pos(-14.5,deckY+2.75,7.4),fixed);
  probe('L0-dive-shaft','4.5 m to breach hold',pos(-4.8125,-35,1.96875),pos(-.3125,-17,2.96875),fixed);
  const slots=[
    ['A2',-29,-5.5,3],['A3',-29,-3,3],['A4',-29,-.5,3],['A6',-29,2,3],['A5',-29,7.5,2],
    ['B2',-23,-5.5,3],['B3',-23,-3,3],['B4',-23,-.5,3],['B6',-23,2,3],['B5',-23,7.5,2],
    ['C1',-13.5,-10,2],['C6',-13,-6,3],['C2',-13,-3.5,3],['C3',-13,-1,3],['C4',-13,1.5,3],['C5',-14,7.5,2],
    ['D1',-7.5,-10,2],['D5',-8,7.5,2],['E1',2,-10,2],['E2',2,-7.5,3],['E6',2,7.5,2],
    ['F1',8,-8.5,2],['F2',8,-6,2],['F5',8,-3.5,1],['F3',8,-1,2],['F4',8,1.5,2],['F6',8,7.5,2],
  ] as const;
  const freight=pieces.filter(p=>p.key.startsWith('l0-freight-'));
  const special=new Set(['B2','C1','D5','D1']);
  let inward=0,highest=-Infinity,fClearance=Infinity;
  let accessible=0;
  for(const [id,left,north,layers] of slots){
    const x=left+3,z=north+1.25;
    const stack=freight.filter(p=>p.pos[0]===x && p.pos[2]===z).sort((a,b)=>a.pos[1]-b.pos[1]);
    if(stack.length!==layers)record('L0-stack-height',id,String(stack.length),pos(x,deckY,z));
    for(const box of stack){
      const index=pieces.indexOf(box), y=box.pos[1];
      for(const end of [-1,1]){
        const foot={min:pos(x+end*2.90-.09,y-.015,z-1.2),max:pos(x+end*2.90+.09,y,z+1.2)};
        if(![...near(foot)].some(b=>Math.abs(b.max[1]-y)<1e-5))record('L0-box-support',id,box.key,foot.min);
      }
      // None of the hatch's raised ribs may enter the container floor.
      probe('L0-ribs-through-box',id,pos(x-2.99,y+.005,z-1.18),pos(x+2.99,y+.20,z+1.18),
        i=>pieces[i].key.startsWith('l0-hatch-')||pieces[i].key.startsWith('l0-coaming-'));
      const roof=y+Math.max(...box.parts().solids.map(b=>b.max[1]));
      highest=Math.max(highest,roof);
      if(id.startsWith('F'))fClearance=Math.min(fClearance,-20-roof);
      if(roof>=-18.3 || id.startsWith('F') && -20-roof<2.8)
        record('L0-bridge-clearance',id,box.key,pos(x,roof,z));
      if(box.key.endsWith('-closed'))continue;
      const inside=box.key.endsWith('-inward-open');
      if(inside)inward++;
      if(box!==stack[0] || !inside && !special.has(id))record('L0-fixed-freight',id,box.key,box.pos);

      const endDoor=box.key.endsWith('-open');
      const a=add(box.pos,turn(endDoor?pos(-1,.5,-.36):pos(-.28,.8,-.45),box.turns));
      const b=add(box.pos,turn(endDoor?pos(4.4,1.9,.36):pos(.28,1.7,1.85),box.turns));
      const path={min:lo(a,b),max:hi(a,b)};
      if([...near(path)].some(b=>fixed(b.part)))probe('L0-freight-entry',id+' '+label(index),path.min,path.max,fixed);
      else accessible++;
      // Any protruding leaf or torn spur must clear adjacent cargo and the ship.
      for(const solid of box.parts().solids){
        if(solid.min[0]>=-3 && solid.max[0]<=3 && solid.min[2]>=-1.25 && solid.max[2]<=1.25)continue;
        const l=add(box.pos,turn(solid.min,box.turns)),h=add(box.pos,turn(solid.max,box.turns));
        if(inside)record('L0-inward-envelope',id,box.key,l);
        probe('L0-freight-protrusion',id,lo(l,h),hi(l,h),i=>i!==index && fixed(i));
      }
    }
  }
  if(accessible<10 || inward<10)record('L0-swimmable-quota','ground tier',String(accessible),pos(0,deckY,0));
  if(freight.length!==slots.reduce((sum,row)=>sum+row[3],0))
    record('L0-freight-count','OEcxM',String(freight.length),pos(0,deckY,0));
  const midDeck=SHIP_SHELLS.B1.floor;
  const b1=ship.rooms.filter(r=>r.deck==='B1');
  const b1Plan=[
    [-48,-42,-3.5,3.5],[-42,-38,-2,2],[-38,-30,-1.5,1.5],[-46,-35,-6.5,-3.5],[-38,-35,-3.5,-1.5],
    [-37,-30,1.5,7.5],[-30,-28,-1.5,3],[-30,-14,3,5],[-14,2,3,5],[-28,-20,5,8.5],[-8,-4,5,8.5],
    [2,8,1.5,5],[2,20,-1.5,1.5],[2,8,-5.5,-1.5],[8,14,-5.5,-1.5],[14,20,-5.5,-1.5],
    [8,14,1.5,5.5],[14,20,1.5,5.5],[2,8,5,8.5],[20,28,-3,3],[20,28,-6,-3],[20,28,-8.5,-6],
    [28,44,-6,-3],[44,49.5,-6,-3],[44,50,-3,4],[-30,2,-8.5,-7.5],[2,19.5,-8.5,-6],[8.5,19.5,6,8.5],
  ];
  for(const [x0,x1,z0,z1] of b1Plan){
    const center=pos((x0+x1)/2,midDeck,(z0+z1)/2);
    if(!b1.some(r=>r.pos.every((v,i)=>v===center[i])&&r.size[0]===x1-x0&&r.size[2]===z1-z0))
      record('qEbU8-footprint','B1','missing '+[x0,x1,z0,z1],center);
  }
  if(b1.length!==b1Plan.length)record('qEbU8-room-count','B1',String(b1.length),pos(0,midDeck,0));
  for(const [i,room] of ship.rooms.entries())if(room.deck==='B1'){
    for(const door of room.doors){
      if(!Array.isArray(door.peer)||door.peer[0]<i)continue;
      const [x,,z]=door.pos,acrossX=door.normal[0]!==0;
      const dx=acrossX?.25:.43,dz=acrossX?.43:.25;
      probe('B1-door-clearance',x+','+z,pos(x-dx,midDeck+.25,z-dz),pos(x+dx,midDeck+1.85,z+dz),fixed);
    }
  }
  const lanes=[
    ['bow corridor',-37.8,-29.75,-.35,.35],['anchor bypass',-45.1,-36.25,-5.35,-4.65],
    ['bypass turn',-36.85,-36.15,-4.8,-1.2],['cargo landing',-29.35,-28.65,0,4.32],
    ['cargo catwalk',-29,4.8,3.65,4.35],['cargo turn',4.65,5.35,-.35,4],
    ['central corridor',2.5,19.8,-.35,.35],['forward engine walkway',23.8,47,-4.85,-4.15],
  ] as const;
  for(const [name,x0,x1,z0,z1] of lanes)
    probe('B1-through-route',name,pos(x0,midDeck+.55,z0),pos(x1,midDeck+1.75,z1),fixed);
  for(const z of [-1.125,0,1.125])
    probe('swim-window','V4 east '+z,pos(26.8,-29.45,z-.35),pos(29.2,-28.71,z+.35),fixed);
  for(const x of [-7.42,-4.58])
    probe('swim-window','tally office '+x,pos(x-.27,midDeck+1.15,4.45),pos(x+.27,midDeck+2.5,5.5),fixed);
  for(const z of [-2,0,3])
    probe('swim-window','engine control '+z,pos(43.4,midDeck+1.15,z-.35),pos(44.6,midDeck+2.5,z+.35),fixed);
  // Check the two runs at regular intervals, including both sides of every module seam.
  for(const [name,x0,x1,z] of [['cargo',-29.75,1.75,4],['engine',28.25,43.75,-4.5]] as const){
    for(let x=x0;x<=x1;x+=.5){
      const sample={min:pos(x-u,midDeck-u,z-u),max:pos(x+u,midDeck,z+u)};
      if(![...near(sample)].some(b=>fixed(b.part)))record('walkway-support',name,'missing grating',sample.min);
    }
  }
  for(const [name,x0,x1,z] of [['cargo pipes',-30,2,-8.25],['north pipes',2,19.5,-7.5],
    ['south pipes',8.5,19.5,7.5]] as const){
    for(let x=x0+.25;x<x1;x+=.5)for(const y of [.5,2,3.5]){
      const sample={min:pos(x-u,midDeck+y-u,z-u),max:pos(x+u,midDeck+y+u,z+u)};
      if(![...near(sample)].some(b=>fixed(b.part)))record('pipe-band',name,'unsealed',sample.min);
    }
  }
  for(const [name,x0,x1,z0,z1] of [
    ['bow corridor',-37.8,-30.2,-.35,.35],['west corridor',2.2,19.8,-.55,.05],
    ['open south turn',14.25,19.75,.75,1.25],['south passage',19.75,27.8,4.15,4.85],
    ['north shortcut',23.65,24.35,-4.85,-3.15],['north passage',24,27.8,-4.85,-4.15],
  ] as const)
    probe('B2-through-route',name,pos(x0,floor+.55,z0),pos(x1,floor+1.75,z1),fixed);
  for(const [name,x,z,alongX,run] of [['V4 east',28,0,false,3],['north shortcut west',20,-4.5,false,1.5],
    ['V6 west',-42,0,false,2],['V6 north',-40,-2,true,2],['V6 south',-40,2,true,2]] as const){
    for(let t=-run+.25;t<run;t+=.5){
      const cx=x+(alongX?t:0),cz=z+(alongX?0:t);
      const wall={min:pos(cx-(alongX?u:.20),floor+1,cz-(alongX?.20:u)),max:pos(cx+(alongX?u:.20),floor+1.25,cz+(alongX?.20:u))};
      if(![...near(wall)].some(b=>fixed(b.part)))record('B2-closed-wall',name,'gap',wall.min);
    }
  }
  for(const room of b2.filter(r=>r.junction==='n1'||r.junction==='n2'||r.junction==='n3')){
    const [x,,z]=room.pos, door=room.doors[0], name=room.junction!;
    const leaves=pieces.filter(p=>p.opened!==undefined && p.pos.every((v,i)=>v===door.pos[i]));
    if(leaves.length!==1||leaves[0].turns!==3||leaves[0].opened!==false)
      record('B2-cabin-door',name,'expected one closed inward leaf',door.pos);
    probe('B2-cabin-entry',name,pos(x-.35,floor+.45,z+.35),pos(x+.35,floor+1.8,z+2.55),fixed);
    const mount=pos(x,floor+3.75,z);
    const lamps=pieces.filter(p=>p.key.startsWith('ceiling-lamp')&&p.pos.every((v,i)=>v===mount[i]));
    const ceiling={min:mount,max:pos(x+u,mount[1]+u,z+u)};
    if(lamps.length!==1||![...near(ceiling)].some(b=>owner[b.part]===ship.rooms.indexOf(room)&&b.min[1]===mount[1]))
      record('B2-cabin-lamp',name,'fixture or supporting ceiling missing',mount);
  }
  let tallyWalkwayClearanceM=0;
  for(const [index,p] of pieces.entries())if(p.opened!==undefined){
    const half=p.key.endsWith('-b')?1:.8125;
    const query={min:pos(p.pos[0]-2,p.pos[1]+.03125,p.pos[2]-2),max:pos(p.pos[0]+2,p.pos[1]+2.15,p.pos[2]+2)};
    const deckFrame=p.pos[1]>=deckY+.125;
    if(deckFrame && !pieces.some(f=>f.key.startsWith('l0-door-frame') && f.pos[0]===p.pos[0] && f.pos[2]===p.pos[2] && f.pos[1]===p.pos[1]-.125))
      record('deck-door-mount',label(index),'frame centre',p.pos);
    if(deckFrame){
      auditedDeckLeaves++;
      const leaf=geom.get(p.key)!.solids;
      if(!leaf.some(b=>b.min[1]===0&&b.min[2]<=-half&&b.max[2]>=half&&b.min[0]<0&&b.max[0]>0))
        record('deck-door-seal',label(index),'closed leaf misses sill',p.pos);
      // Sweep the diver through the whole jamb at its lowest clear elevation.
      const across=p.turns%2?.38:.42,along=p.turns%2?.42:.38;
      const path={min:add(p.pos,pos(-across,0,-along)),max:add(p.pos,pos(across,1.8,along))};
      probe('deck-open-passage',label(index),path.min,path.max,fixed);
      const pivot=add(p.pos,turn(doorCenterOffset(half,Math.PI/2,p.hingeDepth??0,p.flipHinge),p.turns));
      const yaw=(p.turns+(p.flipHinge?1:3))%4;
      for(const b of leaf){
        const a=add(pivot,turn(b.min,yaw)),c=add(pivot,turn(b.max,yaw));
        if(intersect(path,{min:lo(a,c),max:hi(a,c)}))
          record('deck-open-passage',label(index),'open leaf obstructs diver',p.pos);
      }
    }
    if(p.openAngle!==undefined || deckFrame){
      const obstacles=[...near(query)].filter(b=>fixed(b.part)).map(b=>{
        const mid=b.min.map((v,i)=>(v+b.max[i])/2-p.pos[i]) as Vec;
        const r=b.min.map((v,i)=>(b.max[i]-v)/2);
        return {part:b.part,center:turn(mid,(4-p.turns)%4),rx:p.turns%2?r[2]:r[0],ry:r[1],rz:p.turns%2?r[0]:r[2]};
      });
      const leaf=p.parts().solids.map(b=>({
        center:b.min.map((v,i)=>(v+b.max[i])/2),radius:b.min.map((v,i)=>(b.max[i]-v)/2),
      }));
      let minZ=Infinity;
      const sweep=p.openAngle??Math.PI/2;
      const samples=Math.ceil(sweep/(Math.PI/1440));
      for(let k=0;k<=samples;k++){
        const angle=sweep*k/samples,s=Math.sin(angle),c=Math.cos(angle),ac=Math.abs(c),as=Math.abs(s);
        const [px,,pz]=doorCenterOffset(half,angle,p.hingeDepth??0,p.flipHinge);
        for(const {center:[x,y,z],radius:[rx,ry,rz]} of leaf){
          const cx=px+x*c+z*s,cz=pz-x*s+z*c;
          if(k===samples)minZ=Math.min(minZ,p.pos[2]+turn([cx,0,cz],p.turns)[2]-(p.turns%2?rx*ac+rz*as:rx*as+rz*ac));
          for(const b of obstacles){
            const dx=b.center[0]-cx,dz=b.center[2]-cz;
            if(Math.abs(b.center[1]-y)>=ry+b.ry-1e-7||Math.abs(dx)>=b.rx+rx*ac+rz*as-1e-7||
              Math.abs(dz)>=b.rz+rx*as+rz*ac-1e-7||Math.abs(dx*c-dz*s)>=rx+b.rx*ac+b.rz*as-1e-7||
              Math.abs(dx*s+dz*c)>=rz+b.rx*as+b.rz*ac-1e-7)continue;
            record('door-swing',label(index),label(b.part),p.pos);
          }
        }
      }
      if(deckFrame)continue;
      const rail={min:pos(-8,midDeck+.35,3),max:pos(-4,midDeck+1,3.5)};
      const railEdge=Math.max(...[...near(rail)].filter(b=>pieces[b.part].key.includes('join-cargocatwalkeast')).map(b=>b.max[2]));
      tallyWalkwayClearanceM=minZ-railEdge;
      if(!Number.isFinite(tallyWalkwayClearanceM)||tallyWalkwayClearanceM<.70)
        record('open-door-walkway','tally office','required 0.70 m',p.pos);
      continue;
    }
    for(const b of near(query)){
      if(!fixed(b.part)||owner[b.part]<0&&!pieces[b.part].outside&&!/container|lamp|chest/.test(pieces[b.part].key))continue;
      // Test the actual leaf around its hinge at intervals of 1 degree. The
      // separating axes of the leaf and obstacle reject broad-phase corner hits.
      const c=turn(pos((b.min[0]+b.max[0])/2-p.pos[0],0,(b.min[2]+b.max[2])/2-p.pos[2]),(4-p.turns)%4);
      const dx=(b.max[0]-b.min[0])/2,dz=(b.max[2]-b.min[2])/2;
      const rx=p.turns%2?dz:dx,rz=p.turns%2?dx:dz;
      const openDegrees=Math.round((p.openAngle??Math.PI/2)*180/Math.PI);
      for(let degree=1;degree<=openDegrees;degree++){
        const ang=degree*Math.PI/180,s=Math.sin(ang),co=Math.cos(ang);
        const cosWidth=Math.abs(co);
        const lx=half*s,lz=-half+half*co,xx=c[0]-lx,zz=(p.flipHinge?-c[2]:c[2])-lz;
        if(Math.abs(xx)>=rx+half*s+.0625*cosWidth||Math.abs(zz)>=rz+half*cosWidth+.0625*s||
          Math.abs(xx*s+zz*co)>=half+rx*s+rz*cosWidth||Math.abs(xx*co-zz*s)>=.0625+rx*cosWidth+rz*s)continue;
        record('door-swing',label(index),label(b.part),b.min);break;
      }
    }
  }
  const findings=[...hits.values()];
  const pipeFailures=findings.filter(hit=>hit.check==='ceiling-pipe').length;
  for(const [deck,{floor}] of Object.entries(SHIP_SHELLS))writeShipCT(directory+seed+'-'+deck+'.png',floor,boxes,owner,pieces,findings,deck==='B1');
  const report={seed,roomCount:ship.rooms.length,b2Footprints:b2.length,b1Footprints:b1.length,
    l0Stacks:slots.length,l0Containers:freight.length,l0Swimmable:accessible,l0Inward:inward,l0HighestRoof:highest,l0FMinimumClearance:fClearance,floorPlates:[...markedLandings],tallyWalkwayClearanceM,riggingCornerClearanceM:shellInner===null?null:shellInner-5.5,
    upperExitSigns:upperExits,auditedSills,auditedDeckLeaves,solidCount:boxes.length,hardConflicts:findings.length,degenerateSolids,
    ceilingPipes:{...pipeChecks,failures:pipeFailures},findings};
  writeFileSync(directory+seed+'.json',JSON.stringify(report,null,2));
  console.log(JSON.stringify({seed,rooms:ship.rooms.length,hardConflicts:findings.length,degenerateSolids,ceilingPipes:report.ceilingPipes,directory}));
  return findings.length;
}

function writeShipCT(file:string,floor:number,boxes:ShipAuditBox[],owner:number[],pieces:{outside:boolean}[],hits:ShipHit[],b1:boolean){
  const scale=14,width=120*scale,planHeight=48*scale,height=planHeight+(b1?24*scale:0),stride=width*3+1,data=Buffer.alloc(stride*height);
  const rect=(x0:number,z0:number,x1:number,z1:number,color:number)=>{
    for(let y=Math.max(0,Math.floor(z0));y<Math.min(height,Math.ceil(z1));y++){
      let n=y*stride+1+3*Math.max(0,Math.floor(x0));
      for(let x=Math.max(0,Math.floor(x0));x<Math.min(width,Math.ceil(x1));x++){
        data[n++]=color>>16;data[n++]=color>>8;data[n++]=color;
      }
    }
  };
  rect(0,0,width,height,0x18323c);
  // Two plan sections: top is the slab immediately below FFL; bottom is eye height.
  for(const [panel,y] of [floor-.04,floor+1.4].entries()){
    const offset=(12+panel*24)*scale;
    for(const b of boxes)if(b.min[1]<=y&&y<b.max[1]){
      const color=pieces[b.part].outside?0x648ba5:owner[b.part]>=0?0xbbd2cd:0xe9a541;
      rect((60+b.min[0])*scale,offset+b.min[2]*scale,(60+b.max[0])*scale,offset+b.max[2]*scale,color);
    }
    for(const hit of hits)if(Math.abs(hit.worldM[1]-y)<.25){
      const x=(60+hit.worldM[0])*scale,z=offset+hit.worldM[2]*scale;rect(x-2,z-2,x+2,z+2,0xff398a);
    }
  }
  rect(0,planHeight/2-1,width,planHeight/2+1,0x6c9caa);
  // B1 longitudinal sections cross both cargo holds and the engine room, from B2 to L0.
  if(b1)for(const [index,z] of [0,4].entries()){
    const panelTop=planHeight+index*12*scale,yMin=floor-4.5,yMax=floor+5;
    for(const b of boxes){
      if(b.min[2]>z||b.max[2]<=z||b.max[1]<=yMin||b.min[1]>=yMax)continue;
      const color=pieces[b.part].outside?0x648ba5:owner[b.part]>=0?0xbbd2cd:0xe9a541;
      rect((60+b.min[0])*scale,panelTop+(yMax-Math.min(b.max[1],yMax))*scale,
        (60+b.max[0])*scale,panelTop+(yMax-Math.max(b.min[1],yMin))*scale,color);
    }
    const title='X/Y  Z='+z+' M   B2 / B1';
    for(const [letter,c] of [...title].entries()){
      const glyph=ctFont[c];
      if(glyph)for(let row=0;row<7;row++){
        const bits=parseInt(glyph[row],32);
        for(let bit=0;bit<5;bit++)if(bits&(16>>bit)){
          const x=14+letter*12+bit*2,y=panelTop+10*scale+row*2;
          rect(x,y,x+2,y+2,0xaec2c9);
        }
      }
    }
    rect(0,panelTop,width,panelTop+1,0x6c9caa);
  }
  writePng(file,width,height,data);
}
