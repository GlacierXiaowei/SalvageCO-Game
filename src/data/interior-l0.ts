import type { RoomParts } from './room-models.ts';
import { VOXEL_UNIT, type V3 } from './voxel-shapes.ts';

const U = VOXEL_UNIT.standard;
const steel = 'galley-inox', brushed = 'galley-brushed', iron = 'range-iron';
const casting = 'pump-casting', fin = 'pump-rib', red = 'fire-enamel';
const paper = 'label-white', brass = 'valve-bronze', rubber = 'rubber-carbon';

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
  s.fold(-176,5,-73,48,29,-37,2,iron);
  s.plate(-176,29,-73,48,32,-36,steel);
  for (const x of [-158,-125,-92,-59,-26,7]) {
    s.fold(x-14,8,-38,x+14,24,-35,1,brushed);
    s.plate(x-11,11,-35,x+11,20,-34,iron);
    s.rod(x-8,22,-34,x+8,22,-34,1,steel);
    s.disc(2,x,27,-36,2,1,rubber);
    s.disc(1,x,33,-55,12,1,rubber);
    for (const dx of [-6,6]) s.plate(x+dx-1,34,-63,x+dx+1,35,-47,brushed);
  }
  for (const x of [-125,-59]) {
    s.spun(x,35,-55,15,11,y=>Math.min(11,8+y),steel);
    s.disc(1,x,51,-55,12,1,'pot-lip');
    s.spun(x,52,-55,3,10,y=>10-2*y,brushed);
    s.disc(1,x,56,-55,2,1,rubber);
    for (const dx of [-13,13]) s.rod(x+dx,46,-59,x+dx,46,-51,2,rubber);
  }
  // Steam oven at the line end: gasket, two inset doors and lever latches.
  s.fold(21,32,-73,48,61,-40,2,'steamer-enamel');
  for (const y of [34,47]) {
    s.plate(23,y,-40,46,y+11,-39,iron);
    s.plate(24,y+1,-39,45,y+10,-38,'steamer-enamel');
    s.plate(40,y+4,-38,45,y+6,-36,rubber);
  }
  // Folded canopy, dark filter recess and individual washable baffle banks.
  s.fold(-176,77,-74,48,80,-33,1,'extractor-filter');
  for (const z of [-74,-35]) s.plate(-176,73,z,48,77,z+2,'extractor-shell');
  for (const x of [-176,46]) s.plate(x,73,-72,x+2,77,-35,'extractor-shell');
  for (let x=-169;x<46;x+=8) s.plate(x,76,-70,x+3,78,-36,brushed);
  for (let course=0;course<5;course++)
    s.plate(-174+course,80+course*2,-73,46-course,82+course*2,-35-course*3,'extractor-shell');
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
  // A grated drip tray fits between the rubber feet and carries an upturned lip.
  s.fold(-29,0,-16,31,2,17,1,iron);
  for (const z of [-16,15]) s.plate(-29,2,z,31,4,z+2,brushed);
  for (const x of [-29,29]) s.plate(x,2,-14,x+2,4,15,brushed);
  for (let x=-26;x<29;x+=4) s.plate(x,2,-14,x+1,3,15,'pipe-clamp');
  // Floating motor bed on four isolators. The coupling sits between the two castings.
  for (const x of [-24,22]) for (const z of [-11,9]) {
    s.plate(x,0,z,x+5,2,z+5,brushed);
    s.disc(1,x+2,4,z+2,3,2,rubber);
  }
  s.fold(-28,6,-14,30,10,15,2,iron);
  s.fold(-25,10,-9,2,16,10,1,casting);
  s.disc(0,-12,23,0,11,15,casting);
  for (let x=-23;x<=-4;x+=4) s.disc(0,x,23,0,12,1,fin);
  s.disc(0,-27,23,0,9,2,fin);
  s.fold(-17,34,-6,-6,40,6,1,casting);
  s.disc(0,7,23,0,5,5,brass);
  s.fold(11,10,-9,28,18,10,2,casting);
  s.disc(0,20,22,0,11,8,casting);
  s.disc(0,28,22,0,9,1,fin);
  for (const z of [-6,6]) for (const y of [18,26]) s.disc(0,30,y,z,1.5,1,steel);
  s.rod(19,30,0,19,48,0,2,brass);
  s.disc(2,19,50,1,6,2,iron);
  s.disc(2,19,50,3,5,1,paper);
  s.rod(19,49,4,16,52,4,1,red);
  // Return riser and two flanges. Both risers feed the common header.
  const pipe='hydraulic-return';
  s.rod(19,24,-8,19,24,-13,3,pipe);
  s.rod(19,24,-13,19,72,-13,3,pipe);
  for (const y of [35,61]) s.disc(1,19,y,-13,5,1.5,'pipe-clamp');
  // This branch meets the common return header at the top of the riser.
  s.rod(19,40,-13,19,40,-5,2,brass);
  p.ring(2,at(19,40,-4),4*U,1.25*U,red,true);
  s.rod(15,40,-4,23,40,-4,1,red);
}

function hydraulicBank(s:Shop) {
  const pipe='hydraulic-return', clamp='pipe-clamp';
  // Both pump discharges enter one header. A bolted sleeve terminates it at the liner.
  s.rod(-68,72,-56,68,72,-56,2,pipe);
  s.rod(47,72,-56,47,72,-60,3,pipe);
  s.disc(2,47,72,-59,5,1,clamp);
  // Vertical reservoir on a skirt, with a removable bolted lid and guarded sight gauge.
  s.disc(1,68,2,-44,15,2,iron);
  s.spun(68,4,-44,56,14,y=>Math.min(14,11+y),casting);
  s.disc(1,68,60,-44,15,2,clamp);
  for (const [dx,dz] of [[-10,-7],[10,-7],[-10,7],[10,7],[0,12],[0,-12]])
    s.disc(1,68+dx,63,-44+dz,1.5,1,iron);
  s.rod(68,62,-44,68,72,-44,2,pipe);
  s.rod(68,72,-44,68,72,-56,2,pipe);
  for (const y of [15,48]) s.rod(68,y,-32,68,y,-27,2,clamp);
  s.rod(68,15,-27,68,48,-27,1.5,'cabinet-glazing');
  s.rod(68,16,-27,68,34,-27,1.5,brass);
  for (const x of [64,72]) s.rod(x,14,-30,x,49,-30,1,clamp);
  // Two vertical accumulators strapped above the western motor on a wall bracket.
  s.plate(-85,45,-60,-45,48,-35,brushed);
  for (const x of [-76,-54]) {
    s.rod(x,33,-59,x,45,-37,1.5,clamp);
    s.spun(x,48,-47,35,7,y=>Math.min(7,3+y*.8,2+(35-y)*.8),fin);
    for (const y of [55,70]) {
      s.disc(1,x,y,-47,7.5,1,clamp);
      s.plate(x-2,y-1,-60,x+2,y+1,-52,clamp);
    }
    s.disc(1,x,84,-47,2,1,brass);
    s.rod(x,50,-50,x,50,-56,2,pipe);
    s.rod(x,50,-56,x,72,-56,2,pipe);
  }
  s.rod(-76,72,-56,-68,72,-56,2,pipe);
  // Four valve sections share a pressure gallery and individually removable handles.
  s.fold(-26,53,-60,8,65,-51,2,brushed);
  for (const x of [-22,-14,-6,2]) {
    s.rod(x,64,-55,x,72,-55,1.5,pipe);
    s.disc(2,x,59,-50,3,2,brass);
    s.rod(x,59,-48,x+2,65,-45,1,iron);
    s.disc(2,x+2,65,-45,1.5,1,red);
  }
}

function fireCabinet(p:RoomParts,s:Shop) {
  // Looking at the south bulkhead, the hose bay is on the left (+X).
  s.plate(-81,17,55,3,78,59,red);
  for (const x of [-81,-41,0]) s.plate(x,17,40,x+3,78,55,red);
  for (const y of [17,74]) s.plate(-78,y,40,0,y+4,56,red);
  for (const x of [-75,-35,-5]) s.plate(x,23,59,x+4,71,60,iron);
  s.plate(-78,21,54,0,74,55,iron);
  for (const x of [-80,-38]) {
    // Narrow glazing at the hinge edge leaves the equipment visible through each door.
    for (const edge of [x,x+37]) s.plate(edge,19,38,edge+2,76,40,red);
    for (const y of [19,73]) s.plate(x+2,y,38,x+37,y+3,40,red);
    s.plate(x+2,22,39,x+6,73,40,'cabinet-glazing');
    s.plate(x+31,42,36,x+33,51,39,brushed);
  }
  s.disc(2,-19,48,51,16,3,red);
  for (const r of [4,8,12,15]) p.ring(2,at(-19,48,46),r*U,1.6*U,'flour-sacking',true);
  s.disc(2,-19,48,43,3,2,brass);
  s.rod(-34,44,46,-34,27,46,2,'flour-sacking');
  s.cone(-34,27,46,-27,24,46,2,1,brass);
  // Helmet brim, crown and centre ridge; below it, a respirator and twin filters.
  s.plate(-62,30,50,-58,64,55,brushed);
  s.disc(1,-60,58,48,10,1,'oil-gold');
  s.spun(-60,59,48,8,8,y=>Math.max(3,8-y*.55),'oil-gold');
  s.round(-61,64,44,-59,69,52,1,'oil-gold');
  s.round(-67,34,45,-53,49,52,3,rubber);
  s.fold(-66,41,43,-54,48,46,2,'cabinet-glazing');
  s.disc(2,-60,37,44,3,2,brushed);
  for (const x of [-68,-52]) s.disc(0,x,36,48,3,2,'pipe-clamp');
}

function fireCart(s:Shop) {
  for (const x of [61,81]) {
    s.disc(0,x,10,47,7,2,rubber);
    s.disc(0,x,10,47,3,2.5,brushed);
    s.rod(x,11,48,x,45,55,1.5,iron);
  }
  s.rod(61,45,55,81,45,55,1.5,rubber);
  s.plate(61,9,40,82,12,53,iron);
  s.spun(71,12,46,29,8,y=>Math.min(8,4+y,3+(29-y)*.7),red);
  s.disc(1,71,25,46,8,2,paper);
  s.disc(1,71,42,46,3,1,brass);
  s.rod(71,43,46,76,44,44,1.5,iron);
  s.rod(76,44,44,80,37,42,1.5,rubber);
  s.rod(80,37,42,80,19,42,1.5,rubber);
  s.cone(80,19,42,77,15,42,1.5,2,brushed);
}

export function buildFireStation(p:RoomParts) {
  const s=fabrication(p);
  for (const x of [-54,14]) p.translated(at(x,0,-43),pumpUnit);
  hydraulicBank(s);
  s.fold(-82,0,33,85,3,59,1,iron);
  p.relief(at(-80,2,34),at(83,3,40),[0,2],(x,z)=>
    (Math.round((x+z)/U)+160)%12<6,'safety-yellow');
  fireCabinet(p,s);
  for (const [i,x] of [10,23,36,49].entries()) {
    const co2=i>=2, height=co2?31:26;
    s.spun(x,3,47,height,5,y=>Math.min(5,4+y,2+(height-y)*.6),co2?'co2-oxblood':red);
    s.plate(x-3,14,42,x+3,21,43,paper);
    s.disc(1,x,height+4,47,2,1,brass);
    s.rod(x-2,height+6,47,x+3,height+7,47,1,iron);
    s.rod(x+3,height+6,47,x+5,height-3,45,1,rubber);
    s.cone(x+5,height-3,45,x+5,height-11,45,1,co2?3:1.5,rubber);
  }
  fireCart(s);
  // Mount the tools above the portable bottles and the medical kit above the cart.
  s.plate(11,44,56,51,79,60,iron);
  for (const x of [21,43]) s.plate(x,50,53,x+3,53,57,brass);
  s.rod(21,47,54,30,72,53,1.8,'board-maple');
  s.cone(25,71,53,35,74,53,4,2,red);
  s.plate(23,67,51,26,75,55,steel);
  s.rod(41,47,53,44,69,53,1.5,brushed);
  s.rod(44,69,53,48,73,53,1.5,brushed);
  s.rod(48,73,53,50,71,53,1.5,brushed);
  s.round(60,56,53,83,75,60,2,paper);
  s.plate(69,60,52,73,71,53,casting);
  s.plate(65,64,52,77,67,53,casting);
}
