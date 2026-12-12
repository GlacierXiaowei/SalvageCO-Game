import { RoomParts } from './room-models.ts';
import { waterplane, type HullPiece } from './freighter-model.ts';
import type { V3 } from './voxel-shapes.ts';

export const seabedLegacySolids = new WeakMap<RoomParts,RoomParts['solids']>();

const floor=-36.5, tile=32, cell=.25;
const noise=(x:number,z:number)=>Math.sin(x*.14+z*.035)+.6*Math.cos(z*.19-x*.031);
const snap=(v:number)=>Math.round(v/cell)*cell;

function terrain(x:number,z:number,breach:number):[number,string]{
  const gap=Math.abs(x-breach), channel=z< -6&&z> -21+1.35*Math.cos(x*.42)&&gap<5.25;
  if(channel)return [-.5,'seabed-mud'];
  const w=waterplane(Math.min(44,Math.max(-44,x)),floor+.5);
  const offshore=Math.hypot(Math.max(0,Math.abs(x)-44)*.75,Math.max(0,Math.abs(z)-w));
  const swell=noise(x,z);
  if(Math.abs(x)<60&&Math.abs(z)<16 && (Math.abs(z)>w||Math.abs(x)>44)){
    const along=Math.abs(x)>44?Math.hypot((Math.abs(x)-44)*.23,z):Math.abs(z)-w;
    const taper=Math.max(0,1-Math.max(0,Math.abs(x)-54)/6);
    const ridge=Math.max(0,1-Math.abs(along-1.1)/3.5);
    const scour=z<0?Math.min(1,(gap-5.25)/3):1;
    const height=snap((1.15+.42*swell)*ridge*taper*Math.max(0,scour));
    if(height>0){
      // Soundings represent whole metre-wide cells. Keep the berm surface
      // outside the lining beside the damaged hold, including the inboard edge.
      let top=height;
      if(z<0&&gap<10)while(top>0&&Math.abs(z)-.5<waterplane(x,floor+top))top-=cell;
      return [top,top>0?'seabed-berm':'seabed-mud'];
    }
  }
  if(offshore<3)return [0,'seabed-mud'];
  const gravel=swell>.93;
  return [snap(-.5+Math.max(0,swell+.25)*(gravel?.65:.24)),gravel?'seabed-gravel':'seabed-mud'];
}

// One bottom solid under every column. Adjacent equal shelves share a collider.
export function seabedPieces(breach:number):HullPiece[]{
  const result:HullPiece[]=[];
  for(let ox=-160;ox<160;ox+=tile)for(let oz=-160;oz<160;oz+=tile){
    const key='seabed-'+(ox+160)+'-'+(oz+160),p=new RoomParts(key);
    p.model.unit=cell;p.model.pivot=[-cell/2,-cell/2,-cell/2];
    const rows=new Map<string,{min:readonly [number,number,number];max:readonly [number,number,number]}>();
    for(let z=0;z<tile;z++){
      let start=0,[height,paint]=terrain(ox+.5,oz+z+.5,breach);
      for(let x=1;x<=tile;x++){
        const [next,color]=terrain(ox+x+.5,oz+z+.5,breach);
        if(x<tile&&next===height&&paint===color)continue;
        const id=[start,x,height].join('/'),prev=rows.get(id);
        p.block([start,-2,z],[x,height,z+1],paint,false);
        if(prev&&prev.max[2]===z)prev.max=[x,height,z+1];
        else{const solid={min:[start,-2,z] as const,max:[x,height,z+1] as const};rows.set(id,solid);p.solids.push(solid);}
        start=x;height=next;paint=color;
      }
    }
    seabedLegacySolids.set(p,p.solids);
    p.solids=[];
    result.push({key,group:ox< -32?'bow':ox>=32?'stern':'mid',pos:[ox,floor,oz],parts:p});
  }
  // Eight level plates cover the dive bounds. Own each plate in a nearby
  // visual tile so the existing tile loading range covers every plate corner.
  for(let x=-80;x<80;x+=40)for(let z=-64;z<32;z+=48){
    const ox=Math.round((x+20)/tile)*tile,oz=Math.round((z+24)/tile)*tile;
    const parts=result.find(p=>p.pos[0]===ox&&p.pos[2]===oz)!.parts;
    parts.solids.push({min:[x-ox,-2,z-oz],max:[x+40-ox,0,z+48-oz]});
  }
  // Broken basalt outcrops slope into gravel, with kelp growing at their feet.
  const sites=[[-14,-23],[12,17],[-33,22],[40,-18],[-53,-11],[59,8],[-32,-40],[5,-53],[28,38],[-65,28],[73,-33]];
  for(const [i,[x,z]] of sites.entries()){
    const p=new RoomParts('reef'),ground=terrain(x,z,breach)[0];
    const contours:RoomParts['solids']=[];
    for(let j=0;j<3+i%3;j++){
      const first=p.solids.length;
      const a=j*2.39+i,r=j*.63,dx=r*Math.cos(a),dz=r*Math.sin(a);
      const h=.55+1.45/(1+j*.39),w=.56+1/(1+j*.45);
      // Oblique fracture planes on individual basalt blocks produce irregular
      // crowns and steep flanks; each occupied column supports the diver.
      const step=.125,extent=Math.ceil(w/step);
      for(let ix=-extent;ix<extent;ix++){
        let start=0,last=0;
        for(let iz=-extent;iz<=extent;iz++){
          const rx=(ix+.5)*step/w,rz=(iz+.5)*step/w;
          const face=Math.max(Math.abs(rx+.35*rz),Math.abs(rz*1.32-.22*rx),.78*Math.abs(rx-rz));
          const crown=1-.27*rx+.13*rz;
          const height=iz===extent?0:Math.round(Math.min(crown,2.7*(1-face))*h/step)*step;
          if(height===last)continue;
          if(last>0)p.block([dx+ix*step,-.5,dz+start*step],[dx+(ix+1)*step,last,dz+iz*step],'seabed-reef');
          start=iz;last=height;
        }
      }
      const rock=p.solids.slice(first);
      const min=[0,1,2].map(axis=>Math.min(...rock.map(b=>b.min[axis]))) as unknown as V3;
      const max=[0,1,2].map(axis=>Math.max(...rock.map(b=>b.max[axis]))) as unknown as V3;
      contours.push({min,max});
    }
    for(let j=0;j<9;j++){
      const dx=1.7+Math.sin(j*4)*.53,dz=Math.cos(j*2)*.54,h=.55+(j%4)*.21;
      p.spike([dx,-.25,dz],[dx+.13,h*.5,dz+.06],.09,.075,'seabed-weed');
      p.spike([dx+.13,h*.5,dz+.06],[dx+.29,h,dz-.10],.075,.024,'seabed-weed');
    }
    if(i===1||i===6)for(let k=0;k<4;k++)p.drum(1,[2.1+k*.12,.04,k%2*.14],.09,.04,'seabed-shell');
    if(i%3===0)for(let k=0;k<4;k++)
      p.block([-2.5+k*.5,-.375,-1.25],[-2+k*.5,.09375+k*.0625,-.625+(k%2)*.25],k===2?'hull-red':'hull-steel');
    seabedLegacySolids.set(p,p.solids);
    p.solids=contours;
    result.push({key:'reef-'+i,parts:p,group:'mid',pos:[x,floor+ground,z]});
  }
  for(const [i,x] of [-36,-20,12,32].entries()){
    const z=(i%2?1:-1)*10,p=new RoomParts('kelp');
    for(let j=0;j<7;j++)p.spike([j*.125,-.25,0],[j*.125+.25,.53+(j%3)*.19,(j%3)*.125],.105,.022,'seabed-weed');
    result.push({key:'keel-weed-'+i,parts:p,group:'mid',pos:[x,floor+terrain(x,z,breach)[0],z]});
  }
  return result;
}
