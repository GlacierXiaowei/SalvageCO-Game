// Offline only: Node 24+; node scripts/icon-studio.mjs <output-dir> <id> [<id>-antique ...]
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { deflateSync, crc32 } from 'node:zlib';
import { COLLECTIBLE_BY_ID } from '../src/data/collectible-models.ts';
import { ITEMS } from '../src/data/config.ts';
import { GAME_MESHES, LAB_MODELS, SHELL_PACK_MESH } from '../src/data/game-models.ts';
import { meshVoxels } from '../src/logic/voxel-mesh.ts';
import { voxelizeModel } from '../src/logic/voxelize.ts';
import { TREASURE_CSS_VARIABLES } from '../assets/ui/tokens/treasure.ts';

const tools = ['crowbar','lance','harpoon','shotgun','saw','shockMine','repair','goggles'];
const grades = ['blue','purple','purple','gold','red','purple','blue','gold'];
// Object poses only. The orthographic camera always looks straight at the backdrop.
const poses = {
  heart: [180,0,0], porcelain: [165,12,0], drone: [158,34,0], watch: [168,58,-12],
  crowbar: [-90,0,43], lance: [-42,24,40], harpoon: [-74,-48,34],
  shotgun: [-104,13,26], saw: [-90,0,24], repair: [-90,0,32],
  shellPack: [153,17,-9],
};
const rad = d => d * Math.PI / 180;
function rotate([x,y,z], [yaw=0,pitch=0,roll=0]) {
  const [a,b,c] = [yaw,pitch,roll].map(rad);
  [x,z] = [x*Math.cos(a)+z*Math.sin(a), -x*Math.sin(a)+z*Math.cos(a)];
  [y,z] = [y*Math.cos(b)-z*Math.sin(b), y*Math.sin(b)+z*Math.cos(b)];
  return [x*Math.cos(c)-y*Math.sin(c), x*Math.sin(c)+y*Math.cos(c),z];
}
function subject(id) {
  if (Object.hasOwn(ITEMS,id)) {
    const item = COLLECTIBLE_BY_ID[id];
    return { grade:item.grade, parts:item.parts.map(({model,rotor,crystal,backFaceZ}) => ({
      model, offset:[0,rotor?.height ?? 0,0], crystal, backFaceZ,
      pose:rotor ? [0,rotor.tilt * 180/Math.PI,rotor.bank * 180/Math.PI] : [],
    })) };
  }
  if (id === 'shellPack') return { grade:'gold',parts:[{model:GAME_MESHES[SHELL_PACK_MESH]}] };
  const i = tools.indexOf(id);
  if (i < 0) throw new Error('Unknown item: '+ id);
  const {key,parts} = LAB_MODELS[i];
  return { grade:grades[i], parts:[{model:GAME_MESHES[key]}, ...parts.map(({key,at})=>({
    model:GAME_MESHES[key],offset:at,
  }))] };
}

const byte = x => Math.round(Math.min(255,Math.max(0,x)));
const rgb = hex => [1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
const mix = (a,b,t) => a.map((v,i) => v*(1-t)+b[i]*t);
const spectrum = ['#fd8075','#ffd471','#97dc9d','#62c7ef','#ad91f5','#ef8abc'].map(rgb);
function wallAt(wall,grade,antique,x,y){
  const edge=1-.12*((x-.52)**2+(y-.46)**2);
  const firstLight=(1-.17*((x-.40)**2+(y-.39)**2))*(1.08-.14*y);
  const diagonal=(x+y)/2;
  if(antique && Math.abs(diagonal-.50)>.125){
    const hue=Math.min(4.999,diagonal*5), i=Math.floor(hue);
    return mix(mix(spectrum[i],spectrum[i+1],hue-i),[35,41,56],.34).map(v=>v*firstLight);
  }
  return wall.map(v=>v*(grade==='blue'||grade==='purple'?firstLight:edge));
}
const unit = a => a.map(v=>v/Math.hypot(...a));
const keyLight = unit([-.57,.83,.48]), fill = unit([.88,.12,.31]), half = unit([-.57,.83,1.48]);
const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const size=256, aa=4, hi=size*aa;
function render(id, antique) {
  const {grade,parts} = subject(id);
  const pose = poses[id] ?? [];
  const lo=[Infinity,Infinity], max=[-Infinity,-Infinity];
  const batches = [];
  for (const part of parts) {
    const {model,offset=[0,0,0],pose:local=[],crystal,backFaceZ} = part;
    const mesh = meshVoxels(voxelizeModel(model));
    const verts=[];
    for(let i=0;i<mesh.positions.length;i+=3){
      const v = rotate(rotate(mesh.positions.subarray(i,i+3),local).map((v,j)=>v+offset[j]),pose);
      v[1] = -v[1];
      for(let j=0;j<2;j++){lo[j]=Math.min(lo[j],v[j]); max[j]=Math.max(max[j],v[j]);}
      verts.push(v);
    }
    batches.push({mesh, verts, crystal, backFaceZ, local});
  }
  const scale=(hi-2*aa*10)/Math.max(max[0]-lo[0],max[1]-lo[1]);
  const center=lo.map((v,i)=>(v+max[i])/2);
  const depth = new Float32Array(hi*hi).fill(-Infinity);
  const frame = new Uint8Array(hi*hi*3);
  const glassDepth = new Float32Array(hi*hi).fill(-Infinity);
  const glass = new Uint8Array(hi*hi*3);
  for(const {mesh,verts,crystal,backFaceZ,local} of batches){
    const screen=verts.map(([x,y,z])=>[(x-center[0])*scale+hi/2,(y-center[1])*scale+hi/2,z]);
    for(const [mat,indices] of Object.entries(mesh.groups)){
      for(let i=0;i<indices.length;i+=3){
        const j=indices[i], n=rotate(rotate(mesh.normals.subarray(j*3,j*3+3),local),pose);
        if(n[2]<=1e-6 || (mat==='gloss' && mesh.normals[j*3+2]===1 && mesh.positions[j*3+2]===backFaceZ))continue;
        const [a,b,c]=[screen[j],screen[indices[i+1]],screen[indices[i+2]]];
        const albedo = mesh.colors.subarray(j*4,j*4+3);
        const lighting = mat==='glow' ? 1.09 : .43+.68*Math.max(0,dot(n,keyLight))+.26*Math.max(0,dot(n,fill));
        const highlight = (id==='lance' && mat==='metal' ? 74 : ({gloss:57,metal:33,matte:7,glow:4})[mat])
          *Math.max(0,dot(n,half))**(mat==='gloss'?14:8);
        const [r,g,bl]=Array.from(albedo,v=>byte(v*255*lighting+highlight+5));
        const translucent=crystal && Math.abs(mesh.normals[j*3+2])>.5;
        const target=translucent?glass:frame, zbuffer=translucent?glassDepth:depth;
        const divisor=(b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1]);
        if(Math.abs(divisor)<1e-8)continue;
        for(let y=Math.max(0,Math.floor(Math.min(a[1],b[1],c[1])));y<Math.min(hi,Math.ceil(Math.max(a[1],b[1],c[1])));y++){
          for(let x=Math.max(0,Math.floor(Math.min(a[0],b[0],c[0])));x<Math.min(hi,Math.ceil(Math.max(a[0],b[0],c[0])));x++){
            const u=((b[1]-c[1])*(x+.5-c[0])+(c[0]-b[0])*(y+.5-c[1]))/divisor;
            const v=((c[1]-a[1])*(x+.5-c[0])+(a[0]-c[0])*(y+.5-c[1]))/divisor;
            const w=1-u-v;
            if(Math.min(u,v,w)<-1e-6) continue;
            const k=y*hi+x, z=u*a[2]+v*b[2]+w*c[2];
            if(z<=zbuffer[k]) continue;
            zbuffer[k]=z;
            target[k*3]=r; target[k*3+1]=g; target[k*3+2]=bl;
          }
        }
      }
    }
  }
  const base = rgb(TREASURE_CSS_VARIABLES['--fx-treasure-'+grade+'-color']);
  const wall = grade==='blue'||grade==='purple' ? mix(base,[25,32,49],.51)
    : grade==='red' ? mix(base,[90,46,53],.11) : grade==='gold' ? mix(base,[122,80,16],.085) : base;
  const mask = new Uint8Array(size*size);
  const out = Buffer.alloc(size*(1+size*3));
  let occupied=0;
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const accum=[0,0,0];
    for(let dy=0;dy<aa;dy++)for(let dx=0;dx<aa;dx++){
      const hx=x*aa+dx,hy=y*aa+dy,k=hy*hi+hx;
      const blocked = depth[k]!==-Infinity, gloss=glassDepth[k]>depth[k];
      const color = blocked ? undefined : wallAt(wall,grade,antique,hx/(hi-1),hy/(hi-1));
      if(blocked||gloss){occupied++; mask[y*size+x]=255;}
      let occlusion=0;
      if(blocked){
        const threshold=2.5/scale;
        for(const s of [-5*hi,-3,3,5*hi]) if(depth[k+s]>depth[k]+threshold) occlusion++;
      }
      for(let i=0;i<3;i++){
        let col = blocked ? frame[3*k+i]*(1-occlusion*.047) : color[i];
        if(gloss) col=col*.46+glass[3*k+i]*.54;
        accum[i]+=col*col;
      }
    }
    const at = y*(1+size*3)+1+x*3;
    for(let i=0;i<3;i++)out[at+i]=byte(Math.sqrt(accum[i]/(aa*aa)));
  }
  const usedX=[], usedY=[];
  for(let y=0;y<size;y++)for(let x=0;x<size;x++)if(mask[y*size+x]){usedX.push(x); usedY.push(y);}
  return {out, bounds:[Math.max(...usedX)-Math.min(...usedX)+1,Math.max(...usedY)-Math.min(...usedY)+1],
    coverage:(100*occupied/(hi*hi)).toFixed(1)};
}
function chunk(type,bytes){
  const data=Buffer.concat([Buffer.from(type),bytes]), head=Buffer.alloc(4), tail=Buffer.alloc(4);
  head.writeUInt32BE(bytes.length); tail.writeUInt32BE(crc32(data));
  return Buffer.concat([head,data,tail]);
}
function png(rows){
  const header=Buffer.alloc(13);
  header.writeUInt32BE(size); header.writeUInt32BE(size,4); header[8]=8; header[9]=2;
  const stride=1+size*3;
  for(let y=size-1;y>=0;y--){
    const at=y*stride;
    rows[at]=1;
    for(let i=stride-1;i>=4;i--) rows[at+i]-=rows[at+i-3];
  }
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),
    chunk('IDAT',deflateSync(rows,{level:9})),chunk('IEND',Buffer.alloc(0))]);
}
const [output,...items] = process.argv.slice(2);
if(!output||!items.length) throw new Error('Usage: node scripts/icon-studio.mjs <output-dir> <id> [<id>-antique ...]');
mkdirSync(output,{recursive:true});
for(const key of items){
  const antique=key.endsWith('-antique'), id=key.replace(/-antique$/,'');
  if(antique && !ITEMS[id]?.antique) throw new Error('No antique version: '+id);
  const {out,bounds,coverage}=render(id,antique);
  const bytes=png(out);
  writeFileSync(resolve(output,key+'.png'),bytes);
  console.log(key+': '+bounds.join('x')+' px silhouette bounds; '+coverage+'% silhouette area; '+bytes.length+' B');
}
