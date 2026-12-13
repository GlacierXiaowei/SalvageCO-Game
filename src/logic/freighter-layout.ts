import { assembleShip, type ShipVariant } from './ship-assembler.ts';
import { B1_JUNCTIONS, L0_JUNCTIONS, type L0JunctionId, type B1JunctionId, SHIP_SHELLS, ROOM_MODULES, type RoomModuleId } from '../data/room-modules.ts';
import { b2LampSites, b1LampSites, l0LampSites, upperLampSites, makePart, partKey, placedSpecs } from '../data/freighter-parts.ts';
import { L1_JUNCTIONS, L2_JUNCTIONS, type L1JunctionId, type L2JunctionId } from '../data/room-modules.ts';
import { deckPlates, hullPieces, type HullGroup } from '../data/freighter-model.ts';
import { l0DeckModels, l0ShipDeck } from '../data/l0-deck-assets.ts';
import { beamSillKey } from '../data/l0-bow.ts';
import { RoomParts, buildCeilingUvLamp, buildStairUvLamp, labReducer, watertightFrame } from '../data/room-models.ts';
import { onWall } from '../data/decals.ts';
import { type V3 } from '../data/voxel-shapes.ts';
import type { ContainerKind } from '../data/config.ts';
import type { ContainerPart } from '../data/game-models.ts';
import type { Quat } from './placement.ts';
import { INSPECTION_DOOR_KEYS, FRAME_COUNT, frameKey, beamDoorFrame, wideFrame, inspectionDoor } from '../../assets/room-lab.pack.ts';
import { buildCeilingLamp, buildFreightContainer, holdRandom, rollHoldContainers } from '../data/room-models.ts';

export const rotate=(p:V3,t:number):V3=>{
  let [x,y,z]=p;
  for(let i=0;i<t;i++) [x,z]=[-z,x];
  return [x,y,z];
};
export const add=(a:V3,b:V3):V3=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
export type Piece={key:string; pos:V3; turns:number; parts:()=>RoomParts; outside:boolean; yaw?:number;
  diveShadowCaster?:boolean;
  group?:HullGroup;
  exhibit?:{kind:ContainerKind;part:ContainerPart}; meshQuat?:Quat; deckSize?:V3;
  framePos?:V3; plates?:ReturnType<typeof deckPlates>; opened?:boolean; flipHinge?:boolean; openAngle?:number; hingeDepth?:number;
  fixedSwing?:boolean; swingDirection?:1|-1};
export function doorCenterOffset(half:number,angle:number,hingeDepth:number,flip=false):V3 {
  const sin=Math.sin(angle),cos=Math.cos(angle);
  return [hingeDepth*(1-cos)+half*sin,0,(flip?-1:1)*(hingeDepth*sin+half*(cos-1))];
}
export type View={eye:V3; look:V3};
export const modelIds=Object.keys(ROOM_MODULES) as RoomModuleId[];

export function sharedFramePiece(style:number,pos:V3,turns:number,wide=false):Piece {
  return {key:frameKey(style,wide),pos,turns,parts:()=>wide?wideFrame(style):watertightFrame(style),outside:false};
}
export function mountPassageLamp(pieces:Piece[],id:'CON-02'|'CON-04',origin:V3,turns:number,broken:boolean){
  const shaft=id==='CON-04';
  // Hub: the strip of flat ceiling between the axial pipe and the corner grilles.
  // Shaft: the negative-X bay on the ladder wall, below the shortest deck's overhead gussets.
  const site:V3=shaft?[-1,2.59375,-1.59375]:[1.125,2.75,.53125];
  const pos=add(origin,rotate(site,turns)),lamp=shaft?buildCeilingUvLamp():buildCeilingLamp(broken);
  const mount=new RoomParts('lamp-mount'),plates:NonNullable<Piece['plates']>=[];
  function block(min:V3,max:V3){
    mount.block(min,max,'worn-steel');
    const center:V3=[(min[0]+max[0])/2,(min[1]+max[1])/2,(min[2]+max[2])/2];
    const size:V3=[max[0]-min[0],max[1]-min[1],max[2]-min[2]];
    plates.push({pos:add(pos,rotate(center,turns)),size:turns%2?[size[2],size[1],size[0]]:size});
  }
  for(const x of [-.375,.375]){
    if(shaft){
      // The upright's rear face bears on the bulkhead skin. Its folded shelf meets the lamp housing.
      block([x-.0625,-.1875,-.28125],[x+.0625,.0625,-.21875]);
      block([x-.0625,0,-.21875],[x+.0625,.0625,.09375]);
    }else block([x-.09375,0,-.09375],[x+.09375,.0625,.09375]);
  }
  pieces.push({key:'plate',pos,turns,outside:false,parts:()=>mount,plates},
    {key:lamp.model.id,pos,turns,outside:false,parts:()=>lamp});
}
type Layout = ReturnType<typeof buildLayout>;
export function shipLayout(seed:number,variant?:'full'):Layout & {ship: {breach:NonNullable<Layout['ship']['breach']>;catwalk:NonNullable<Layout['ship']['catwalk']>}};
export function shipLayout(seed:number,variant:ShipVariant):Layout;
export function shipLayout(seed:number,variant:ShipVariant='full'):Layout {
  return buildLayout(seed,variant);
}
function buildLayout(seed:number,variant:ShipVariant) {
  const sealed=variant==='deck';
  const ship=assembleShip(seed,sealed?'C':'A'), pieces:Piece[]=[],views:View[]=[
    ship.breach?{eye:[ship.breach[0]-2,-33.8,-10.7],look:[ship.breach[0]+.8,-34.3,-4]}:
      {eye:[-5,-15,-14],look:[-4,-25,-1]}];
  const hull=hullPieces(undefined,sealed);
  for(const h of hull){
    if(h.key.startsWith('shaft-')||h.key.startsWith('door-')||h.key.endsWith('-collar'))continue;
    const yaw=h.key==='submarine'?Math.atan2(31,-6):0;
    const smallAttachment=/^(reef-|keel-weed-|l[012]-buoy-|l0-boarding-gate$|l[12]-.*rail|l2-lookout-|l2-radar-(base|scanner)$)/.test(h.key);
    pieces.push({key:h.key,group:h.group,pos:h.pos,turns:0,yaw,parts:()=>h.parts,outside:true,diveShadowCaster:!smallAttachment});
  }
  for(const piece of l0ShipDeck(seed,sealed)){
    const smallAttachment=/^l0-(windlass-|mooring-winch$|spare-anchor$|liferaft-cradle$|fire-cabinet$|cable-spool$|strapped-crate$|stern-bitts$|hatch-(mark-|bearers$))/.test(piece.key);
    pieces.push({...piece,diveShadowCaster:!smallAttachment});
  }
  for(const room of ship.rooms){
    if((room.module!=='CON-03'&&room.module!=='CON-04')||room.junction)continue;
    for(const door of room.doors){
      if(door.state!=='open')continue;
      // The L+1 west landing has no lintel after the S4 opening: mount twin UV strip lamps
      // on the north/south interior walls right inside the west opening boundary (x=21.5, z=±2.875).
      if(room.module==='CON-03'&&room.deck==='L+1'&&door.normal[0]<0){
        for(const [zSign,turns] of [[-1,1],[1,3]] as const){
          const lamp=buildStairUvLamp(true);
          pieces.push({key:lamp.model.id,pos:[door.pos[0]+1.5,room.pos[1]+2.78125,room.pos[2]+zSign*2.875],
            turns,framePos:door.pos,outside:false,parts:()=>lamp});
        }
        continue;
      }
      const weatherHouse=room.module==='CON-04'&&room.deck==='L0';
      const inward=weatherHouse?door.normal:door.normal.map(n=>-n);
      // The weather house uses the outer lintel face so the interior EXIT stays visible.
      const wallInset=weatherHouse?0:.125;
      const pos:V3=[door.pos[0]+inward[0]*wallInset,room.pos[1]+(weatherHouse?2.46875:2.78125),
        door.pos[2]+inward[2]*wallInset];
      const turns=inward[0]>0?0:inward[2]>0?1:inward[0]<0?2:3;
      const lamp=buildStairUvLamp();
      pieces.push({key:lamp.model.id,pos,turns,framePos:door.pos,outside:weatherHouse,parts:()=>lamp});
    }
  }
  const empty=new RoomParts('deck');
  const plateGroups=new Map<string,Piece>();
  if(!sealed)for(const plate of deckPlates(ship.rooms).filter(p=>p.pos[1]+p.size[1]/2< -28)){
    const x=8*Math.floor(plate.pos[0]/8)+4, group=`${x}/${plate.pos[1]}`;
    let piece=plateGroups.get(group);
    if(!piece){
      piece={key:'plate',pos:[x,plate.pos[1],0],turns:0,parts:()=>empty,outside:true,plates:[]};
      plateGroups.set(group,piece);pieces.push(piece);
    }
    piece.plates!.push(plate);
  }
  let doorNumber=0;
  for(const [i,room] of ship.rooms.entries()){
    for(const [d,door] of room.doors.entries()){
      if(door.state!=='open')continue;
      const peer=Array.isArray(door.peer)?ship.rooms[door.peer[0]]:undefined;
      if(Array.isArray(door.peer)&&door.peer[0]<=i)continue;
      if(door.passage==='clear'){
        // Keep the seeded engine control door variant after removing the lounge door.
        if(room.junction==='b1StairLobby'&&peer?.junction==='crewLounge')doorNumber++;
        continue;
      }
      const b2Cabin=room.deck==='B2' && [room,peer].find(r=>r?.junction==='n1'||r?.junction==='n2'||r?.junction==='n3');
      if(room.deck==='B2' && !b2Cabin && peer && !room.module.startsWith('RM') && !peer.module.startsWith('RM') &&
        !['CON-03','CON-04'].includes(room.module) && !['CON-03','CON-04'].includes(peer.module))continue;
      const ordinal=b2Cabin?0x4d00+b2Cabin.pos[0]:doorNumber++, turns=door.normal[0]===0?1:0;
      // Keep the navigation link through the open landing and the seed order for all other doors.
      if(room.deck==='L+1'&&room.module==='CON-03'&&peer?.junction==='l1Foyer')continue;
      const sill=add(door.pos,[0,-.125,0]);
      const style=Math.floor(holdRandom((seed+ordinal)^0xad75)()*FRAME_COUNT);
      const wide=door.type==='B';
      const peerWide=Array.isArray(door.peer)&&ship.rooms[door.peer[0]].doors[door.peer[1]].type==='B';
      const upper=room.deck==='L+1'||room.deck==='L+2';
      const deckFrameDoor=upper||room.deck==='L0';
      const fullWidth=wide&&peerWide || deckFrameDoor&&door.width===2;
      const controlDoor=room.junction==='engineControl'||peer?.junction==='engineControl';
      const tallyDoor=room.junction==='tallyOffice'||peer?.junction==='tallyOffice';
      // Flush jambs keep the ribs and the tally office's broken panes clear.
      const deckFrame=fullWidth?'l0-door-frame-b':'l0-door-frame-a';
      const frame=deckFrameDoor?{key:deckFrame,parts:l0DeckModels[deckFrame],pos:sill,turns,outside:false}
        : room.deck==='B2'||controlDoor||tallyDoor
        ? {...beamDoorFrame(fullWidth),pos:sill,turns,outside:false}
        : sharedFramePiece(style,sill,turns,fullWidth);
      pieces.push(frame);
      const sillKey=beamSillKey(fullWidth,tallyDoor||controlDoor);
      const beamSill=frame.key.startsWith('beam-doorway-')
        ? {key:sillKey,parts:l0DeckModels[sillKey],pos:sill,turns,outside:false}:undefined;
      if(beamSill)pieces.push(beamSill);
      const stair=room.module==='CON-03'||peer?.module==='CON-03';
      if(stair && (room.deck==='B2'||door.normal[0]!==0))continue;
      if(wide!==peerWide && door.peer!=='deck'){
        const sign=wide?door.normal:door.normal.map(n=>-n);
        pieces.push({key:'ship-reducer',pos:sill,turns:sign[0]>0?0:sign[0]<0?2:sign[2]>0?1:3,
          outside:false,parts:()=>labReducer(true)});
      }
      const leaf=inspectionDoor(Math.floor(holdRandom((seed+ordinal)^0x9bd3)()*INSPECTION_DOOR_KEYS.length),fullWidth);
      // The tally door swings out past 90 degrees to keep the catwalk clear.
      const cabin=[room,peer].find(r=>r?.module==='RM-S01'||r?.junction &&
        ['anchorLocker','paintLocker','damageControl','tallyOffice','washroom','engineControl'].includes(r.junction));
      const b1SwingRoom=tallyDoor
        ? [room,peer].find(r=>r?.junction==='cargoCatwalkEast')
        : cabin;
      const inward=upper?(door.peer==='deck'?room:[room,peer].find(r=>r?.module.startsWith('RM')||r?.junction==='l1Briefing'||r?.junction==='l2Radio')):
        room.junction==='l0Entrance'&&door.peer==='deck'?room:room.deck==='B1'?b1SwingRoom:room.deck==='B2'
        ? (b2Cabin || [room,peer].find(r=>r?.module==='RM-L02')) ?? [room,peer].find(r=>r?.module.startsWith('RM'))
        : undefined;
      const reverse=inward===room || (!inward && door.peer==='catwalk') ||
        (!inward && peer?.module==='CON-03');
      const swing=reverse?door.normal.map(n=>-n):door.normal;
      const leafTurns=swing[0]>0?0:swing[0]<0?2:swing[2]>0?1:3;
      if(deckFrameDoor)frame.turns=leafTurns;
      if(beamSill)beamSill.turns=leafTurns;
      if(upper&&door.peer==='deck'){
        // +X is the inward swing direction in the frame's local coordinates.
        frame.parts=()=>{
          const parts=l0DeckModels[deckFrame]();
          parts.decals.push(onWall('lab-exit-intact','+x',.25,0,fullWidth?2.75:2.625));
          return parts;
        };
      }
      // Recess the hinge barrel into the cabin at the two tight passage returns.
      const recessed=cabin?.junction==='anchorLocker'||controlDoor;
      const mountDepth=tallyDoor||controlDoor?.1875:recessed?.0625:0;
      const leafPos=add(door.pos,rotate([mountDepth,0,0],leafTurns));
      const flipHinge=recessed||[room,peer].some(r=>r?.module==='RM-L03');
      pieces.push({key:leaf.model.id,pos:leafPos,framePos:door.pos,turns:leafTurns,flipHinge,fixedSwing:tallyDoor||controlDoor,
        openAngle:tallyDoor?5*Math.PI/6:undefined,hingeDepth:deckFrameDoor?.0625:tallyDoor?1/32:0,parts:()=>leaf,outside:false,opened:false});
    }
  }
  const rooms=ship.rooms;
  const viewIds=modelIds.filter(id=>rooms.some(r=>r.module===id));
  for(const id of viewIds){
    const room=rooms.find(r=>r.module===id&&r.deck==='B2')??rooms.find(r=>r.module===id)!;
    const sight=(v:V3)=>add(room.pos,rotate(v,room.turns));
    const [l,,w]=ROOM_MODULES[id].size;
    views.push(id==='RM-S02'?{eye:sight([-1,1.25,0]),look:sight([-3,1.25,0])}:
      id==='CON-04'?{eye:add(room.pos,[-.12,1.3,0]),look:add(room.pos,[-.13,-2,0])}:
      id==='RM-L03'?{eye:sight([-6.9,4.8,4.72]),look:sight([.72,3.51,-.15])}:
      {eye:sight([-l*.38,1.45,w*.26]),look:sight([l*.15,1.34,0])});
  }
  for(const [index,room] of rooms.entries())for(const spec of placedSpecs(room,rooms)){
    const id=room.module;
    const piece={key:partKey(spec),parts:()=>makePart(spec)};
    const turns=room.turns;
    pieces.push({...piece,pos:room.pos,turns,outside:false});
    if(!room.junction&&spec.side==='interior'&&(id==='CON-02'||id==='CON-04'))
      mountPassageLamp(pieces,id,room.pos,turns,holdRandom((seed+index)^0x462ae)()<.35);
  }
  for(const [index,room] of ship.rooms.entries()){
    const {module:id,pos,turns}=room;
    const containerDoors=holdRandom(seed^0x8242a);
    if(id==='RM-L01')for(const slot of rollHoldContainers(4)){
      const prop=buildFreightContainer(slot.color,containerDoors()<.5);
      pieces.push({key:prop.model.id,pos:add(pos,rotate([slot.x,0,slot.z],turns)),
        turns:(turns+slot.turns)%4,parts:()=>prop,outside:false});
    }
    if(room.deck==='B2' && room.junction){
      const rng=holdRandom(seed+index);
      for(const site of b2LampSites(room.junction)){
        const lamp=buildCeilingLamp(rng()<.35);
        pieces.push({key:lamp.model.id,pos:add(pos,site),turns:0,outside:false,parts:()=>lamp});
      }
    }
    if(room.junction && Object.hasOwn(L0_JUNCTIONS,room.junction)){
      const rng=holdRandom(seed+index);
      for(const site of l0LampSites(room.junction as L0JunctionId)){
        const lamp=buildCeilingLamp(rng()<.33);
        pieces.push({key:lamp.model.id,pos:add(pos,site),turns:0,outside:false,parts:()=>lamp});
      }
    }
    if(room.junction && (Object.hasOwn(L1_JUNCTIONS,room.junction)||Object.hasOwn(L2_JUNCTIONS,room.junction))){
      const rng=holdRandom(seed+index);
      const turns=room.junction==='l1Foyer'||room.junction==='l1Cross'?1:0;
      for(const site of upperLampSites(room.junction as L1JunctionId|L2JunctionId)){
        const lamp=buildCeilingLamp(rng()<.33);
        pieces.push({key:lamp.model.id,pos:add(pos,site),turns,outside:false,parts:()=>lamp});
      }
      continue;
    }
    if(room.junction && Object.hasOwn(B1_JUNCTIONS,room.junction)){
      const rng=holdRandom(seed+index);
      for(const site of b1LampSites(room.junction as B1JunctionId)){
        const lamp=buildCeilingLamp(rng()<.33);
        pieces.push({key:lamp.model.id,pos:add(pos,site),turns:0,outside:false,parts:()=>lamp});
      }
    }
    if(id==='CON-02'||id==='CON-04')continue;
    const rng=holdRandom(seed+index);
    const large=id.startsWith('RM-L');
    const sites:V3[]=id==='RM-L02'?[[-4,7.75,-2.75],[-4,7.75,2.75],[0,7.75,-4.875],[4,7.75,-4.875]]:large?[-4,4].flatMap(x=>[-2.75,2.75].map(z=>[x,7.75,z] as V3)):
      [[id==='CON-03'?-3:id==='CON-01'?.625:.75,3.75,0]];
    for(const site of sites){
      const lamp=buildCeilingLamp(id!=='CON-01'&&rng()<.35);
      pieces.push({key:lamp.model.id,pos:add(pos,rotate(site,turns)),turns,outside:false,parts:()=>lamp});
    }
  }
  if(ship.catwalk && ship.breach){
    // Keep the lamp brackets in the bays between transverse frames. Each run
    // uses the same disconnected fixtures as the finished cabins.
    const lampWear=holdRandom(seed^0x462ae);
    for(const [z,stations] of [
      [0,[-35,-31.5]],[-1,[5.75,10.75,15.25,17.5]],[3.5,[16.75]],
      [-4.5,[23.25,27.25]],[4.5,[23.25,27.25]],
    ] as const){
      for(const x of stations){
        const lamp=buildCeilingLamp(lampWear()<.35);
        pieces.push({key:lamp.model.id,pos:[x,SHIP_SHELLS.B2.floor+3.75,z],turns:0,parts:()=>lamp,outside:false});
      }
    }
    const breachRoom=ship.rooms[ship.catwalk.room];
    views.push(
      {eye:[23.1,-26.35,-1.9],look:[24,-31.6,.65]},
      {eye:[22,-30.6,-1.8],look:[25,-32.5,.6]},
      {eye:[26.9,-34.3,-1.85],look:[23,-34,.9]},
      {eye:[-37.2,-34.15,.2],look:[-40,-33.4,-1.6]},
      {eye:add(breachRoom.pos,[1.1,5.1,3.3]),look:add(breachRoom.pos,[0,4.05,5.85])},
      {eye:[27.68,-30.51,-1.52],look:[35,-32.6,-.55]},
      {eye:[12.7,-34.5,-.25],look:[19,-34.3,2.8]},
      {eye:[ship.breach[0]-6,-24,-24],look:ship.breach}
    );
  }
  const stations:Record<string,View>={
    polishV6:{eye:[-38.65,-26.65,.7],look:[-40,-25.43,0]},
    polishWing:{eye:[13,-23.15,11.8],look:[17.5,-20.52,7.45]},
    polishBoat:{eye:[43,-18.8,11.65],look:[43,-23.5,9]},
    polishBoatKeel:{eye:[40,-25.55,12.8],look:[43,-23.5,9]},
    polishStern:{eye:[50.6,-21.7,-8.4],look:[46.5,-21.9,-6]},
    polishMedicLight:{eye:[42.9,-22.35,-3.35],look:[41.1,-21.15,-4.8]},
    polishMedicGas:{eye:[45.1,-22.35,-2.1],look:[47.45,-21.9,-.5]},
    polishL0Buoy:{eye:[22.6,-26.4,-10.1],look:[25,-26.625,-8]},
    polishL1Buoy:{eye:[39.5,-22.45,6.65],look:[42,-23.18,7.91]},
    breachJoint:{eye:[-2.94,-34.82,-7.45],look:[1,-35.05,-7.43]},
    portJoint:{eye:[12.99,-19.01,-9.36],look:[12.99,-28,-9.58]},
    portCargoLines:{eye:[-.68,-17.29,-9.90],look:[-.46,-28,-9.90]},
    starboardCargoLines:{eye:[1.11,-20.50,5.28],look:[.89,-28,5.28]},
    portRailEye:{eye:[12.99,-26.5,-9.36],look:[18,-27,-11]},
    markedBoarding:{eye:[-20,-26.7,-12],look:[-20,-26.7,-8]},
    hullPort:{eye:[-9,-10,-77],look:[0,-30,0]},
    hullStarboard:{eye:[10,-10,77],look:[0,-30,0]},
    hullBow:{eye:[-68,-26,-15],look:[-43,-32,0]},
    hullStern:{eye:[64,-31,-11],look:[50,-33,0]},
    hullBreach:{eye:[-6,-34.5,-17],look:[-6,-34.5,-6]},
    hullBoarding:{eye:[-24,-25.5,-15],look:[-18,-28,-8]},
    weatherWalk:{eye:[14.6,-26.65,-6.9],look:[15,-28,1]},
    weatherUpper:{eye:[21,-15.5,-12],look:[30,-23,-6]},
    closeFacade:{eye:[26,-21.9,-7.65],look:[26,-21.9,-6]},
    closeStripe:{eye:[-14,-30.75,-12.35],look:[-14,-30.75,-9]},
    bottomReef:{eye:[-17,-34.75,-18],look:[-13,-36.5,-23]},
    b1Ladder:{eye:[-38.35,-30.58,.68],look:[-40.05,-31.88,-1.49]},
    b2Ladder:{eye:[-38.34,-34.59,.71],look:[-40.21,-34.03,-1.52]},
    b1Dorm:{eye:[6.38,-30.48,-2.05],look:[4.82,-30.6,-4.68]},
    b1Hall:{eye:[3.02,-31.44,-.44],look:[16,-30.05,.66]},
    b1Beams:{eye:[12.2,-30.91,-.33],look:[15.3,-28.33,1.18]},
    b1Grate:{eye:[-23,-29.06,3.99],look:[-28.67,-32.05,2.55]},
    b1Tally:{eye:[-6.86,-30.51,3.40],look:[-5.68,-30.37,6.63]},
    b1Stair:{eye:[26.82,-29.12,0],look:[34.18,-29.12,0]},
    b1StairSign:{eye:[23.3,-30.56,-1.6],look:[20.1,-30.15,-1.73]},
    b2StairSign:{eye:[23.3,-34.56,-1.6],look:[20.1,-34.15,-1.73]},
    b1Control:{eye:[47.91,-30.34,1.16],look:[41.25,-30.35,.3]},
    b1Engine:{eye:[41.05,-29.3,-4.58],look:[47.22,-30.33,-2.76]},
    b1BowSeam:{eye:[-28.17,-30.45,.35],look:[-30.5,-28.25,0]},
    b1LandingRail:{eye:[-29.13,-30.26,-3.53],look:[-29,-31.4,-1.4]},
    b1TallyFront:{eye:[-5.79,-29.83,2.15],look:[-6,-30.21,5]},
    b1TallyJamb:{eye:[-8.81,-29.74,3.04],look:[-6,-30.55,5.04]},
    b1TallySwing:{eye:[-6.3,-30.65,3.75],look:[-6,-30.65,5.02]},
    b1EngineWestPortal:{eye:[29.48,-31.33,-4.58],look:[27.35,-28.53,-4.55]},
    b1EngineEastPortal:{eye:[42.19,-30.91,-4.25],look:[44.65,-28.62,-4.46]},
    b1HallWest:{eye:[3.35,-30.3,.45],look:[2,-29.18,1.55]},
    b1HallEast:{eye:[17.45,-30.46,.12],look:[20.55,-29.5,.04]},
    b1Anchor:{eye:[-42.66,-29.72,.32],look:[-47.43,-30.44,0]},
    b1ChainWell:{eye:[-44.97,-29.28,.60],look:[-47.18,-31.11,2.13]},
    b1ChainPipe:{eye:[-45.66,-30.86,-.54],look:[-47.63,-29.05,-2.08]},
    b1Paint:{eye:[-33.30,-29.89,2.08],look:[-33.75,-30.43,6.79]},
    b1PaintBench:{eye:[-33.89,-30.16,5.36],look:[-30.83,-30.88,3.02]},
    b1PaintStock:{eye:[-32.71,-31.01,3.75],look:[-36.35,-30.02,4.81]},
    b1Damage:{eye:[-24.9,-29.77,5.49],look:[-21.20,-30.48,7.48]},
    b1DamageStores:{eye:[-22.72,-29.75,5.65],look:[-26.94,-30.62,7.31]},
    b1RescueWall:{eye:[-23.74,-30.73,5.45],look:[-24.34,-30.15,8.17]},
    b1CrewLounge:{eye:[24,-29.95,-3.47],look:[24,-31.0,-7.42]},
    b1CargoEastSeam:{eye:[2.26,-29.89,3.34],look:[2,-29.80,1.5]},
    b1CargoMidSeam:{eye:[-13.32,-29.57,1.97],look:[-14.1,-29,4.94]},
    b1StairGlazing:{eye:[25.16,-29.69,-2.41],look:[28,-30.2,0]},
    b1ControlGlazing:{eye:[39.78,-29.57,-.46],look:[44,-30.04,.42]},
    b1ControlTurn:{eye:[44.6,-29.1,-4.7],look:[49,-31.09,-4.45]},
    engineServiceJoin:{eye:[30.58,-29.68,-1.18],look:[33.5,-32.2,-2.64]},
    engineServiceSteps:{eye:[33.5,-30.37,-4.85],look:[33.5,-32.35,-2.63]},
    engineServiceLadder:{eye:[28.9,-34.05,-2.0],look:[31.6,-33.56,-2.21]},
    engineServiceOpposite:{eye:[30.4,-30.45,4.64],look:[34.65,-32.7,2.75]},
    engineControlDoor:{eye:[47,-30.45,-5.25],look:[47,-30.4,-3]},
    beamPair:{eye:[6.96,-35.63,-.61],look:[3.45,-33.32,1.25]},
    wallJoint:{eye:[18.14,-33.94,2.73],look:[20.45,-33.94,5.95]},
    engineCrown:{eye:[33,-29.79,-4.96],look:[36.4,-28.9,.7]},
    tornSill:{eye:[-8.57,-32.59,-9.48],look:[-5.5,-35.7,-5.9]},
    corridorRibs:{eye:[7.58,-34.45,-.95],look:[14,-33.1,-1.55]},
    stairFrame:{eye:[17.28,-33.38,1.73],look:[20.5,-34.3,-.1]},
    corridor:{eye:[3.5,-34.4,-1.25],look:[16,-34.3,-2]},
    secret:{eye:[-33.7,-34.45,.55],look:[-32,-34.6,-2.1]},
    v6:{eye:[-36.1,-34.45,.35],look:[-40.1,-33.9,-.85]},
    foreDoors:{eye:[-37.5,-34.45,-.1],look:[-30,-34.55,0]},
    rigging:{eye:[-41,-31.5,9],look:[-37,-34.7,5.4]},
    b2Archive:{eye:[5.65,-34.18,-3.46],look:[4.65,-34.76,-6.38]},
    b2Recorder:{eye:[4.8,-34.38,-4.05],look:[7.35,-34.8,-5.6]},
    b2Stores:{eye:[11.4,-34.08,-3.43],look:[10.03,-34.62,-6.38]},
    b2Supplies:{eye:[10.15,-34.37,-4.24],look:[13.26,-34.75,-5.12]},
    b2Wash:{eye:[17.65,-34.06,-3.47],look:[16.1,-34.81,-6.23]},
    b2Lockers:{eye:[17.15,-34.40,-5.52],look:[19.38,-34.86,-4.27]},
    b2Stalls:{eye:[16.68,-33.05,-4.15],look:[15.23,-35.57,-6.08]},
    b2ArchiveDoor:{eye:[5,-34.6,-1.75],look:[5,-34.8,-4]},
    b2StoresDoor:{eye:[11,-34.6,-1.75],look:[11,-34.8,-4]},
    b2WashDoor:{eye:[17,-34.6,-1.75],look:[17,-34.8,-4]},
    placeholders:{eye:[3.15,-34.35,.35],look:[11,-34.5,-3.1]},
    southTurn:{eye:[15,-34.4,.55],look:[20,-34.4,4.5]},
    northShortcut:{eye:[20.6,-34.5,-4.8],look:[27.4,-34.55,-4.5]},
    l0Top:{eye:[-6,17,2.5],look:[-6,-27,0]},
    l0Bow:{eye:[-29,-21,12],look:[-45,-26,0]},
    l0Under:{eye:[-4,-31.1,1],look:[-4,-23,2.5]},
    l0Cargo:{eye:[12,-23.5,11.8],look:[-10,-24,0]},
    l0Exit:{eye:[18.7,-26.5,-.7],look:[16,-25.5,0]},
    l0North:{eye:[31,-26.7,-6.4],look:[44,-26,-6.2]},
    l0Lounge:{eye:[40,-26.5,-2],look:[47,-26.6,-6.7]},
    l0Mess:{eye:[39,-26.4,1.1],look:[46,-26.8,5.2]},
    l0Cold:{eye:[31,-26.5,2.4],look:[31,-26.2,-3]},
    l0Kitchen:{eye:[21,-26.5,6.3],look:[32,-26.4,4.8]},
    l0GalleyRange:{eye:[29.7,-26.22,6.48],look:[24.5,-26.34,3.7]},
    l0GalleyPrep:{eye:[22.1,-26.2,4.65],look:[25.5,-26.95,7.38]},
    l0Pantry:{eye:[29.4,-26.4,4.55],look:[31.9,-26.65,7.43]},
    l0Pump:{eye:[-39.85,-26.42,-5.68],look:[-43.1,-26.92,-7.15]},
    l0FireStation:{eye:[-40.15,-26.48,-6.67],look:[-43.1,-26.78,-4.42]},
    l0Stair:{eye:[25.4,-26.3,-1.4],look:[20.5,-26.05,-2.1]},
    l0V5:{eye:[36,-23,0],look:[36,-31,.45]},
    l0V6:{eye:[-40.6,-26.65,-.4],look:[-38,-25.65,0]},
    l1Stair:{eye:[23.4,-22.5,-1.35],look:[20.15,-22.05,-2.2]},
    l1PortExit:{eye:[30.4,-22.4,-3.75],look:[31,-21.55,-6]},
    l1BoatExit:{eye:[40.3,-22.4,3.65],look:[41,-21.55,6]},
    l1MedicExit:{eye:[45.8,-22.4,-3.1],look:[48,-21.55,-3]},
    l2Stair:{eye:[23.4,-18.5,-1.35],look:[20.15,-18.05,-2.2]},
    l2PortExit:{eye:[17.7,-18.4,-3.65],look:[17,-17.55,-6]},
    l2WingExit:{eye:[16.4,-18.4,3.65],look:[17,-17.55,6]},
    l2RadarExit:{eye:[31.6,-18.4,-4.4],look:[34,-17.55,-4]},
    l2Window:{eye:[18.8,-18.25,.75],look:[-32,-22,0]},
    l2Bridge:{eye:[18.25,-18.1,3.65],look:[15.5,-19.28,-.38]},
    l2Radio:{eye:[21,-18.27,4.05],look:[25,-18.62,5.06]},
    l1Briefing:{eye:[29.2,-21.95,4.93],look:[33.5,-22.58,3.85]},
    l2Foredeck:{eye:[-18,-5,-39],look:[27,-19,0]},
    l2Overhead:{eye:[18,46,1],look:[16,-25,0]},
    l1StairCornerWest:{eye:[25.2,-22.4,-4.3],look:[28,-22.35,-3]},
    l1StairCornerEast:{eye:[30.8,-22.4,-3.65],look:[27.9,-22.35,-2.8]},
    l1FoyerNorth:{eye:[19,-22.4,-1],look:[20,-22.35,-3]},
    l1NorthFoyer:{eye:[22,-22.4,-4.65],look:[20,-22.35,-3]},
    l1FoyerSouth:{eye:[19,-22.4,.9],look:[20,-22.35,3]},
    l1V4Open:{eye:[18.625,-22.4,0],look:[22.5,-22.4,0]},
    l1V4Plate:{eye:[20.375,-22.125,-2.1875],look:[18.125,-22.125,-2.1875]},
    l1V4Pipe:{eye:[19.25,-20.65,2.5],look:[21.5,-20.7,-2.5]},
    l1SouthFoyer:{eye:[22,-22.4,4.6],look:[20,-22.35,3]},
    l1NorthWell:{eye:[35.4,-22.4,-3.5],look:[38,-22.35,-2]},
    l1CrossWell:{eye:[39.2,-22.4,-.5],look:[38,-22.35,-2]},
    l1CrossMedic:{eye:[39,-22.4,-2.3],look:[40,-22.35,0]},
    l1MusterMedic:{eye:[42.5,-22.4,1.5],look:[40,-22.35,0]},
    l1CrossBrief:{eye:[39.2,-22.4,-.4],look:[38,-22.35,2]},
    l1MusterBrief:{eye:[39.4,-22.4,4.6],look:[38,-22.35,2]},
    l2BridgeNorth:{eye:[18,-18.4,-1.5],look:[20,-18.35,-3]},
    l2NorthBridge:{eye:[22.6,-18.4,-4.3],look:[20,-18.35,-3]},
    l2StairCornerWest:{eye:[25.2,-18.4,-4.3],look:[28,-18.35,-3]},
    l2StairCornerEast:{eye:[30.8,-18.4,-3.65],look:[27.9,-18.35,-2.8]},
    cargo:{eye:[-8.27,-31.43,-.60],look:[-14,-34.6,-1.3]},
    breach:{eye:[-4.1,-33.7,-2.85],look:[-6.8,-34.3,-7.7]},
    workshop:{eye:[3.0,-34.5,2.95],look:[7,-34.65,2.50]},
    battery:{eye:[12,-34.5,-.85],look:[12,-34.5,2.2]},
    engine:{eye:[24.55,-34.55,4.86],look:[32,-34.48,3.75]},
    portEngine:{eye:[26.2,-34.55,-4.3],look:[32,-34.48,-3.8]},
    b1TallyDesk:{eye:[-4.48,-29.78,7.78],look:[-6.83,-30.96,5.43]},
    b1TallyPlan:{eye:[-6.82,-30.43,5.90],look:[-5.86,-30.52,8.18]},
    b1TallyInstruments:{eye:[-5.62,-30.74,6.30],look:[-7.30,-31.05,5.43]},
    b1WashStalls:{eye:[7.35,-29.26,5.87],look:[3.95,-31.0,7.91]},
    b1WashBasins:{eye:[4.53,-30.52,7.04],look:[6.87,-30.81,5.36]},
    b1WashAisle:{eye:[2.55,-30.70,6.49],look:[7.03,-30.59,6.35]},
    b1EcrConsole:{eye:[48.64,-29.82,-1.97],look:[44.99,-30.98,1.32]},
    b1EcrSwitchboard:{eye:[45.65,-30.59,-1.91],look:[49.46,-30.37,.98]},
    b1EcrLog:{eye:[47.50,-30.24,-.47],look:[46.97,-30.76,3.58]},
  };
  if(sealed){
    stations.l0V6={eye:[-35,-26.5,0],look:[-38,-27,0]};
    for(const [name,view] of Object.entries(stations)){
      if(view.eye[1]<-28 && name!=='hullBreach')delete stations[name];
    }
    views.push(stations.l0Stair,stations.l1Stair,stations.l2Stair,stations.l0V6,
      stations.l0Cargo,stations.l0V5,stations.l0Top,stations.hullBreach);
  }
  views.push(...Object.values(stations));
  views.push({eye:[-43,-3,-87],look:[0,-26,0]});
  return {pieces,views,ship,viewIds,stationIds:Object.keys(stations)};
}
