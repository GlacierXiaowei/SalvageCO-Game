import type { RoomParts } from './room-models.ts';
import { VOXEL_UNIT, type V3 } from './voxel-shapes.ts';

const U = VOXEL_UNIT.standard;
const steel = 'galley-inox', brushed = 'galley-brushed', iron = 'range-iron';
const blue = 'pump-ultramarine', fin = 'pump-rib', red = 'fire-enamel';
const paper = 'label-white', brass = 'marine-brass', rubber = 'rubber-carbon';

// Dimensions below are 1/32 m shop drawings. Bounds are the outer faces.
const at = (x:number, y:number, z:number):V3 => [x*U,y*U,z*U];
function fabrication(p:RoomParts) {
  return {
    plate:(x:number,y:number,z:number,X:number,Y:number,Z:number,c:string) =>
      p.block(at(x,y,z),at(X,Y,Z),c),
    fold:(x:number,y:number,z:number,X:number,Y:number,Z:number,b:number,c:string) =>
      p.cbox(at(x,y,z),at(X,Y,Z),b*U,c,true),
    round:(x:number,y:number,z:number,X:number,Y:number,Z:number,r:number,c:string) =>
      p.rbox(at(x,y,z),at(X,Y,Z),r*U,c,true),
    disc:(axis:0|1|2,x:number,y:number,z:number,r:number,half:number,c:string) =>
      p.drum(axis,at(x,y,z),r*U,half*U,c,true),
    rod:(x:number,y:number,z:number,X:number,Y:number,Z:number,r:number,c:string) =>
      p.bar(at(x,y,z),at(X,Y,Z),r*U,c,true),
    cone:(x:number,y:number,z:number,X:number,Y:number,Z:number,r:number,R:number,c:string) =>
      p.spike(at(x,y,z),at(X,Y,Z),r*U,R*U,c,true),
    spun:(x:number,y:number,z:number,h:number,r:number,profile:(y:number)=>number,c:string) =>
      p.lathe(at(x,y,z),h*U,r*U,y=>profile(y/U)*U,c,true),
  };
}
type Shop = ReturnType<typeof fabrication>;

function hotLine(s:Shop, ceiling:number) {
  s.plate(-174,0,-71,46,5,-39,iron);
  s.fold(-176,5,-73,48,29,-37,2,brushed);
  s.plate(-176,29,-73,48,32,-36,steel);
  for (const x of [-158,-125,-92,-59,-26,7]) {
    s.fold(x-14,8,-38,x+14,24,-35,1,iron);
    s.plate(x-11,11,-35,x+11,20,-34,brushed);
    s.rod(x-8,22,-34,x+8,22,-34,1,steel);
    s.disc(2,x,27,-36,2,1,rubber);
    s.disc(1,x,33,-55,12,1,iron);
    for (const dx of [-6,6]) s.plate(x+dx-1,34,-63,x+dx+1,35,-47,brushed);
  }
  for (const x of [-173,-69,45]) s.rod(x,32,-39,x,39,-39,1,steel);
  s.rod(-173,39,-39,45,39,-39,1,steel);
  for (const x of [-125,-59]) {
    s.spun(x,35,-55,15,11,y=>Math.min(11,8+y),steel);
    s.disc(1,x,51,-55,12,1,brushed);
    s.spun(x,52,-55,3,10,y=>10-2*y,steel);
    s.disc(1,x,56,-55,2,1,iron);
    for (const dx of [-13,13]) s.rod(x+dx,46,-59,x+dx,46,-51,2,iron);
  }
  // Steam oven at the line end: gasket, two inset doors and lever latches.
  s.fold(21,32,-73,48,61,-40,2,steel);
  for (const y of [34,47]) {
    s.plate(23,y,-40,46,y+11,-39,iron);
    s.plate(24,y+1,-39,45,y+10,-38,brushed);
    s.plate(40,y+4,-38,45,y+6,-36,rubber);
  }
  // Folded canopy, dark filter recess and individual washable baffle banks.
  s.fold(-176,77,-74,48,80,-33,1,steel);
  for (const z of [-74,-35]) s.plate(-176,73,z,48,77,z+2,steel);
  for (const x of [-176,46]) s.plate(x,73,-72,x+2,77,-35,steel);
  for (let x=-169;x<46;x+=8) s.plate(x,76,-70,x+3,78,-36,brushed);
  for (let course=0;course<5;course++)
    s.plate(-174+course,80+course*2,-73,46-course,82+course*2,-35-course*3,brushed);
  const top=ceiling/U;
  for (const x of [-124,-10]) {
    s.plate(x-13,90,-70,x+13,top,-53,brushed);
    for (const y of [90,104,top-2]) s.plate(x-14,y,-71,x+14,y+2,-52,steel);
  }
}

function washAndPrep(s:Shop) {
  for (const x of [-147,-73,1,61]) for (const z of [46,70])
    s.plate(x,0,z,x+3,30,z+3,brushed);
  s.plate(-148,8,46,65,10,73,brushed);
  // Continuous front/back lip; the three bowl openings have no solid worktop across them.
  s.plate(-148,28,44,65,31,47,steel);
  s.plate(-148,28,69,65,31,74,steel);
  for (const x of [-148,-121,-94,-67]) s.plate(x,19,47,x+3,31,69,steel);
  for (const x of [-145,-118,-91]) {
    s.plate(x,19,47,x+24,21,69,brushed);
    s.plate(x,21,47,x+24,29,49,steel);
    s.plate(x,21,67,x+24,29,69,steel);
    s.disc(1,x+12,21,58,2,1,iron);
  }
  for (const x of [-125,-84]) {
    s.disc(1,x,31,71,3,1,brushed);
    s.rod(x,32,71,x,47,71,1.5,steel);
    s.rod(x,47,71,x+3,50,67,1.5,steel);
    s.rod(x+3,50,67,x+8,50,59,1.5,steel);
    s.rod(x+8,50,59,x+8,46,58,1.5,steel);
    s.rod(x-4,34,71,x+3,34,71,1,iron);
  }
  s.plate(-64,28,47,65,31,69,steel);
  // Rack with upright plates and open wire sides.
  for (const z of [49,66]) {
    s.rod(-63,33,z,-39,33,z,1,brushed);
    s.rod(-63,38,z,-39,38,z,1,steel);
    for (const x of [-63,-39]) s.rod(x,31,z,x,38,z,1,brushed);
  }
  for (let x=-60;x<=-42;x+=4) s.disc(0,x,38,57,7,1,paper);
  s.fold(-36,31,48,-2,34,68,1,'board-maple');
  s.plate(-31,34,52,-19,38,54,steel);
  s.plate(-19,35,52,-11,38,54,iron);
  s.fold(-35,31,69,-8,37,73,1,'board-maple');
  for (const x of [-30,-22,-14]) s.plate(x,37,70,x+3,43,72,iron);
  s.spun(7,31,58,7,9,y=>4+y*.7,brushed);
  // Shallow open produce crates, with distinct silhouettes as well as colours.
  for (const [index,x] of [18,34,50].entries()) {
    s.plate(x,31,47,x+15,33,69,'board-maple');
    for (const z of [47,67]) s.plate(x,33,z,x+15,37,z+2,'board-maple');
    for (const edge of [x,x+14]) s.plate(edge,33,49,edge+1,37,67,'board-maple');
    for (const dx of [4,10]) for (const z of [53,61]) {
      if (index===0) {
        s.round(x+dx-3,33,z-3,x+dx+3,40,z+3,2,'tomato-skin');
        s.plate(x+dx-1,40,z-1,x+dx+1,41,z+1,'garden-leaf');
      } else if (index===1) {
        s.cone(x+dx,33,z,x+dx-2,41,z-2,1,3,'garden-leaf');
        s.cone(x+dx,34,z,x+dx+2,42,z+1,1,2,'garden-leaf');
      } else s.cone(x+dx-2,34,z-3,x+dx+1,39,z+3,1,2.5,'carrot-skin');
    }
  }
}

function pantry(s:Shop) {
  for (const x of [106,195]) for (const z of [46,70]) s.plate(x,0,z,x+3,89,z+3,brushed);
  for (const y of [6,28,50,72]) {
    s.fold(105,y,45,199,y+3,74,1,steel);
    s.rod(107,y+8,46,197,y+8,46,1,steel);
  }
  for (const x of [121,151,181]) {
    s.round(x-13,9,49,x+13,23,71,4,'flour-sacking');
    s.plate(x-11,22,58,x+11,24,61,'board-maple');
    s.plate(x-6,12,49,x+6,19,50,paper);
    s.fold(x-11,31,49,x+11,46,71,3,'oil-gold');
    s.plate(x-6,36,49,x+6,42,50,'tin-azure');
    s.disc(1,x+5,47,56,3,1,'tomato-skin');
    s.rod(x-6,46,63,x+2,46,63,2,iron);
  }
  for (const [i,x] of [114,127,140,153,166,179,192].entries()) for (const z of [53,65]) {
    const label=['tin-azure','tomato-skin','garden-leaf'][i%3];
    s.disc(1,x,59,z,5,6,label);
    s.disc(1,x,55,z,5,1,paper);
    s.disc(1,x,65,z,5,1,steel);
    s.spun(x,75,z,10,4,y=>y<7?4:2,'stash-teak');
    s.disc(1,x,79,z,4,2,i%2?paper:'oil-gold');
    s.disc(1,x,86,z,2,1,red);
  }
  // Utility rail between the food stores and the cutting board.
  for (const x of [71,99]) s.plate(x,65,69,x+2,68,76,brushed);
  s.rod(70,67,69,102,67,69,1,steel);
  for (const [i,x] of [73,83,96].entries()) {
    s.rod(x,67,69,x,51,67,1.3,steel);
    s.disc(2,x,48,67,i===2?6:3,2,i===2?iron:brushed);
  }
}

export function buildGalley(p:RoomParts, ceiling:number) {
  const shop=fabrication(p);
  hotLine(shop,ceiling);
  washAndPrep(shop);
  p.carve(at(-1,33,50),at(15,39,66),([x,y,z])=>
    Math.hypot(x/U-7,z/U-58)<3+(y/U-33)*.75);
  pantry(shop);
}

function pumpUnit(p:RoomParts) {
  const s=fabrication(p);
  // Floating motor bed on four isolators. The coupling sits between the two castings.
  for (const x of [-24,22]) for (const z of [-11,9]) {
    s.plate(x,0,z,x+5,2,z+5,brushed);
    s.disc(1,x+2,4,z+2,3,2,rubber);
  }
  s.fold(-28,6,-14,30,10,15,2,iron);
  s.fold(-25,10,-9,2,16,10,1,blue);
  s.disc(0,-12,23,0,11,15,blue);
  for (let x=-23;x<=-4;x+=4) s.disc(0,x,23,0,12,1,fin);
  s.disc(0,-27,23,0,9,2,fin);
  s.fold(-17,34,-6,-6,40,6,1,blue);
  s.disc(0,7,23,0,5,5,brass);
  s.fold(11,10,-9,28,18,10,2,blue);
  s.disc(0,20,22,0,11,8,blue);
  s.disc(0,28,22,0,9,1,fin);
  for (const z of [-6,6]) for (const y of [18,26]) s.disc(0,30,y,z,1.5,1,steel);
  s.rod(19,30,0,19,48,0,2,brass);
  s.disc(2,19,50,1,6,2,iron);
  s.disc(2,19,50,3,5,1,paper);
  s.rod(19,49,4,16,52,4,1,red);
  // Return riser and two flanges. The outlet flange ends at the wall liner.
  const pipe='hydraulic-return';
  s.rod(19,24,-8,19,24,-13,3,pipe);
  s.rod(19,24,-13,19,72,-13,3,pipe);
  for (const y of [35,61]) s.disc(1,19,y,-13,5,1.5,brass);
  s.rod(19,72,-13,19,72,-18,3,pipe);
  s.disc(2,19,72,-17,5,1,brushed);
  s.rod(19,40,-13,19,40,-5,2,brass);
  p.ring(2,at(19,40,-4),4*U,1.25*U,red,true);
  s.rod(15,40,-4,23,40,-4,1,red);
}

function fireCabinet(p:RoomParts,s:Shop) {
  // Folded red cabinet, glazed sliding leaf parked on the right half of the reel.
  s.plate(-77,14,53,-26,72,57,red);
  for (const x of [-77,-29]) s.plate(x,14,39,x+3,72,54,red);
  for (const y of [14,68]) s.plate(-74,y,39,-29,y+4,54,red);
  s.plate(-74,18,52,-29,68,53,iron);
  for (const x of [-71,-34]) s.plate(x,18,57,x+4,67,60,iron);
  s.disc(2,-53,44,49,17,3,red);
  for (const r of [5,9,13,16]) p.ring(2,at(-53,44,45),r*U,1.7*U,'flour-sacking',true);
  s.disc(2,-53,44,43,3,2,brass);
  s.rod(-68,39,45,-68,26,45,2,'flour-sacking');
  s.cone(-68,26,45,-63,22,45,2,1,brass);
  s.plate(-49,20,38,-32,66,39,'cabinet-glazing');
  for (const x of [-50,-32]) s.plate(x,18,37,x+2,68,40,red);
  for (const y of [18,65]) s.plate(-48,y,37,-32,y+3,40,red);
  s.rod(-46,51,38,-36,61,38,1,steel);
  s.plate(-49,40,35,-47,48,38,brushed);
}

export function buildFireStation(p:RoomParts) {
  const s=fabrication(p);
  for (const x of [-54,14]) p.translated(at(x,0,-43),pumpUnit);
  // Stripe the surface cells of the safety plinth, keeping its collision flush.
  s.fold(-81,0,34,55,3,59,1,iron);
  p.relief(at(-79,2,35),at(53,3,41),[0,2],(x,z)=>
    (Math.round((x+z)/U)+160)%12<6,'safety-yellow');
  fireCabinet(p,s);
  for (const [i,x] of [-16,-2,12].entries()) {
    const c=i===2?iron:red;
    s.spun(x,3,47,27,5,y=>y<2?4:y<21?5:Math.max(2,5-(y-21)*.7),c);
    s.disc(1,x,16,47,5,3,i===2?'tin-azure':paper);
    s.disc(1,x,31,47,2,1,brass);
    s.rod(x-2,33,47,x+4,34,47,1,iron);
    s.rod(x+3,33,47,x+6,23,47,1,rubber);
    s.cone(x+6,24,47,x+6,20,47,1,i===2?3:1.5,rubber);
  }
  s.plate(22,24,55,52,67,59,iron);
  for (const x of [25,46]) s.plate(x,31,53,x+4,34,56,brass);
  s.rod(26,28,54,36,61,53,1.8,'board-maple');
  s.cone(31,59,53,41,62,53,4,2,red);
  s.plate(29,55,51,32,63,55,steel);
  s.rod(44,28,53,47,58,53,1.5,brushed);
  s.rod(47,58,53,50,61,53,1.5,brushed);
  s.rod(50,61,53,52,59,53,1.5,brushed);
}
