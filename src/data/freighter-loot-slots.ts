import type { ContainerKind, LootDeck } from './config.ts';
import type { Point } from './ship.ts';
import { l0ShipDeck } from './l0-deck-assets.ts';
import type { GroundLootSlot, LootSlot } from '../logic/loot-allocator.ts';
import type { Facing } from '../logic/placement.ts';

export interface LootSlotSpec extends LootSlot {
  pos: Point;
  facing: Facing;
  replacesLocker?: string;
  containerSlotId?: string;
}

export const treasureDoors = [
  { roomId:'RM-S05', deck:'B2', pos:[-32,-35.875,-1.5], facing:'south' },
  { roomId:'RM-M04', deck:'L+2', pos:[31,-19.875,-2], facing:'north' },
] as const;

const standard = ['bronze','gold'] as const;
const premium = [...standard,'platinum'] as const;
const ordinary = ['small','locker'] as const;
const levels = { L0:-28, B1:-32, B2:-36, 'L+1':-24, 'L+2':-20 };

function on(deck: LootDeck) {
  return (roomId:string, x:number, z:number, facing:Facing, allowedKinds:readonly ContainerKind[],
    extra:Partial<Pick<LootSlotSpec,'replacesLocker'|'containerSlotId'|'isDeckFallback'>> = {},
    y:number = levels[deck]): LootSlotSpec => {
    const isTreasureRoom = treasureDoors.some(d => d.roomId === roomId);
    return {
      id:[deck,roomId,x,z].join(':'), roomId, deck, pos:[x,y,z], facing, allowedKinds,
      tier:allowedKinds.includes('platinum') ? 'T3' : allowedKinds.includes('bronze') ? 'T2' : 'T1',
      isDeckFallback:false, isTreasureRoom, treasureRoomId:isTreasureRoom ? roomId : undefined, ...extra,
    };
  };
}

const deck = on('L0'), mid = on('B1'), bottom = on('B2'), officer = on('L+1'), bridge = on('L+2');
const fallback = { isDeckFallback:true };
const vault = ['small',...premium,'safe'] as const;
const jewel = ['small',...premium,'ruby'] as const;

const fixed: LootSlotSpec[] = [
  deck('forecastle',-50.75,-3.875,'east',['small'],fallback,-26),
  deck('fire',-38,4.625,'north',['small'],fallback),
  deck('crane-1',-33.75,-4,'north',['small'],fallback),
  deck('strapped',-34.5,7,'east',['small'],fallback),
  deck('RM-M02',29.5,-3.875,'east',premium),
  deck('l0Lounge',39.375,-1.125,'east',standard),
  deck('l0Lounge',47.875,-1.125,'west',standard),
  deck('l0Lounge',39,-5.25,'south',['locker']),
  deck('RM-M01',39.375,6.375,'east',standard),

  mid('anchorLocker',-45.25,1.875,'north',standard,{},-31.9375),
  mid('anchorLocker',-44.25,-.5,'south',standard,{},-31.9375),
  mid('paintLocker',-35,3.625,'south',standard),
  mid('damageControl',-26.125,6.125,'south',standard),
  mid('tallyOffice',-6.375,6.875,'west',standard),
  mid('crewLounge',21.375,-6.875,'east',standard),
  mid('engineControl',47.875,-.875,'south',standard),
  mid('engineControl',47.875,2.375,'north',standard),
  // Cabin-local locker bay: +X wall, centred on Z = -30/32, facing -X.
  ...([5,11,17].map(x => mid('RM-S01-N'+x,x-.9375,-4.9375,'south',['locker'],{replacesLocker:'cabinLocker'}))),
  ...([11,17].map(x => mid('RM-S01-S'+x,x+.9375,4.9375,'north',['locker'],{replacesLocker:'cabinLocker'}))),

  bottom('RM-S02',-35.5,4,'east',standard),
  bottom('RM-L01',-28.375,-5.625,'east',standard),
  bottom('RM-L01',-17,-5.625,'south',premium),
  bottom('RM-L01',-28.375,3.625,'east',standard),
  bottom('RM-L01',-17,3.625,'north',standard),
  bottom('RM-L02',-11,3.625,'north',standard),
  bottom('RM-L02',-.25,3.875,'west',premium),
  bottom('RM-L02',.875,-5.625,'south',standard),
  bottom('n2',11,-5.5,'south',['small']),
  bottom('n3',14.625,-4.125,'east',['locker']),
  bottom('RM-M03',3.375,2.75,'east',standard),
  bottom('RM-M03',3.375,5,'east',standard),
  bottom('RM-M03',8.125,3.5,'east',standard),
  bottom('RM-S04',11.125,2.875,'south',standard),
  bottom('RM-S04',11.25,4.625,'north',standard),
  bottom('RM-L03',30.625,-4.375,'south',standard),
  bottom('RM-L03',42.625,4.375,'north',standard),
  bottom('RM-L03',42.625,-4.375,'south',[...premium,'safe','ruby']),
  bottom('RM-S05',-32.78,-4.42,'south',['small','platinum','safe']),
  bottom('RM-S05',-30.92,-4.05,'south',jewel),

  officer('l1NorthShaft',29.25,-4.625,'south',premium),
  officer('RM-S03',42.75,-2.125,'east',standard),
  officer('RM-S01-W',30.125,.625,'east',['small']),
  officer('RM-S01-E',46.625,3.875,'north',['small']),
  officer('l1Muster',42.625,1.125,'west',ordinary),
  bridge('l2Bridge',18.625,-3,'west',standard),
  bridge('l2Bridge',19,2.625,'north',standard),
  bridge('RM-M04',32.25,4.375,'north',jewel),
  bridge('RM-M04',29.375,1.625,'east',vault),
];

// Only the level ground boxes with end doors. The deck mounting owns hatch elevation.
export function freighterLootSlots(seed:number,sealed=false): LootSlotSpec[] {
  const slots = sealed ? fixed.filter(s=>s.deck!=='B1'&&s.deck!=='B2') : [...fixed];
  for (const p of l0ShipDeck(seed,sealed)) {
    if (p.tier !== 0 || !p.key.endsWith('-open')) continue;
    const [x,y,z] = p.pos;
    slots.push(deck('freight-'+p.slot,x+(p.turns===2 ? 1 : -1),z,p.turns===2 ? 'west' : 'east',
      ['small',...standard],{containerSlotId:p.slot},y+7/32));
  }
  return slots;
}

// Support points; add itemLift after allocation.
export const groundSlots: (GroundLootSlot & {pos:Point})[] = [-22,-20,-18].map(x => ({
  id:'boarding:'+x, deck:'L0', pos:[x,-28,-8.375],
}));
