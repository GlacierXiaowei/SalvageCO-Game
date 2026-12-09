import type { ContainerKind, ContractId, ItemId, Quality, Tool, UpgradeId } from './config.ts';
import type { StationId } from './hub.ts';

// 界面文案集中在这里；以后加英文只补一列（docs/architecture.md）。
// 写法约定（2026-11-10 项目负责人要求）：正文只出现在该有正文的地方（开场、合同情报、结算说明、引导）。
// 面板上不堆按键说明；按键只在两处出现：准星下方的当前可做动作，和新手引导的当前一步。
export type KeyHint = readonly [key: string, label?: string];
export const ZH = {
  company: '深海回收公司',
  money: '资金', loan: '船贷余额', sold: '累计出售', dives: '下潜次数', close: '关闭',
  resume: '点击画面继续',
  musicVolume: '音乐音量',
  sfxVolume: '音效音量',

  // 首次进入：开场只说处境，玩法交给引导一步步教。
  welcome: {
    eyebrow: '深海回收公司  七号作业平台',
    title: '第一天上工',
    body: [
      '父亲留给你一艘二手打捞船，和一笔没还完的船贷。你挂靠在深海回收公司名下，向他们买海域合同，下潜打捞，捞上来的都归你。',
      '一瓶气只够十分钟，背包只有八格，而沉船里的东西远比你带得走的多。',
    ],
    start: '点击画面开始', skip: '跳过引导',
  },
  // 新手引导：每一步一句话，玩家做到了才进下一步。
  coach: {
    welcome: { title: '', body: '', keys: [] },
    look: { title: '环顾四周', body: '这里是作业平台，每一趟都从这儿出发。', keys: [['鼠标', '转动视角']] },
    walk: { title: '走两步', body: '公告板在正前方的墙上。', keys: [['W'], ['A'], ['S'], ['D']] },
    board: { title: '去公告板', body: '走到跟前，准星对准它。', keys: [['F', '查看']] },
    accept: { title: '接一份合同', body: 'C 级不收入场费，适合第一趟。', keys: [] },
    launch: { title: '下水', body: '月池在右手边，黄色地标的尽头是下水控制台。', keys: [['F', '下水']] },
    swim: { title: '游向沉船', body: '它就在正下方。右上角的箭头始终指着小船。', keys: [['W', '前进'], ['Space', '上浮'], ['C', '下潜']] },
    sprint: { title: '加速', body: '加速消耗体力，停下来才会恢复。', keys: [['Shift', '按住']] },
    open: { title: '开箱', body: '对准货匣或宝箱。越好的箱子，开得越久。', keys: [['F', '按住']] },
    take: { title: '拿走它', body: '背包满了以后，只会换进更值钱的那件。', keys: [['F', '拿一件'], ['G', '全拿']] },
    bag: { title: '看看背包', body: '超重只会让你游得慢。不想要的可以在这里丢掉。', keys: [['Tab']] },
    tools: { title: '带着家伙', body: '有些东西会咬人。它们咬坏的是装备，不是氧气。', keys: [['1'], ['2'], ['3'], ['左键', '使用']] },
    return: { title: '回船', body: '氧气用完之前游回小船。带回去的才算数。', keys: [['F', '上船']] },
  } satisfies Record<string, { title: string; body: string; keys: readonly KeyHint[] }>,
  coachStep: (index: number, total: number): string => `引导 ${index} / ${total}`,

  // 大厅
  contractNone: '尚未接合同', contractTaken: '已接合同',
  stations: { board: '查看公告板', gear: '查看装备台', dock: '下水' } satisfies Record<StationId, string>,
  alerts: { noContract: '先去公告板接一份合同', cannotAfford: '资金不够付这份合同的入场费' },

  // 公告板
  boardTitle: '合同公告板', boardSub: '入场费在下水时支付，不退还',
  fee: '入场费', free: '免入场费', accept: '接下', accepted: '已接下', cannotAfford: '资金不足', locked: '未解锁',
  unlockAt: (amount: string): string => `累计出售满 ${amount} 后开放`,
  repay: '还款', repayAll: '全部还清', repayMax: '全部资金', loanCleared: '船贷已还清，这艘船是你的了',
  briefs: {
    C: '公司不收钱的边角海域。零散货匣，运气好能碰上一口斑驳宝箱。',
    B: '声呐确认有几口斑驳宝箱，货匣和柜子不少。',
    A: '斑驳宝箱较多，货舱深处可能有一口金质宝箱。',
    S: '金质宝箱确认在场，可能有华丽宝箱，船尾也许还留着保险箱。',
    SS: '保险箱必在。华丽宝箱一口，机舱里传说有红宝石宝箱。',
    SSS: '整艘船最好的一次测绘：各档宝箱都多，红宝石宝箱的传闻最可信。',
  } satisfies Record<ContractId, string>,
  contractGrade: '级合同',
  contractName: (id: ContractId): string => `${id} 级合同`,

  // 装备台
  gearTitle: '装备台', gearSub: '升级一次，之后每一趟都生效',
  upgrades: {
    capacity: { name: '负重背架', desc: '超过这个重量才开始减速。', unit: ' kg' },
    suit: { name: '潜水服', desc: '装备耐久的上限。归零就得叫救援。', unit: '' },
  } satisfies Record<UpgradeId, { name: string; desc: string; unit: string }>,
  kit: { name: '便携修复器', desc: (restore: number): string => `下水时带上，用一个恢复 ${restore} 点耐久。`, stock: '库存' },
  upgrade: '升级', buy: '购买', maxed: '已到顶',

  // 潜水
  oxygen: '氧气', durability: '装备', stamina: '体力', exhausted: '力竭',
  weight: '负重', boat: '小船', depth: '深度',
  warning: '氧气不足，该返航了', full: '背包已满，这件不比包里最便宜的值钱',
  opened: '已开启', swapped: '丢下', swappedFor: '拿起',
  actions: { hold: '按住开启', open: '打开', pickup: '拾取', takeAll: '全拿', extract: '上船撤离' },
  tools: { crowbar: '撬棍', harpoon: '鱼叉枪', repair: '修复器' } satisfies Record<Tool, string>,
  reloading: '装填',
  // 探索地图：只写所在位置的名字和第几层，不写图例。
  chart: { open: '开阔水域', deck: (n: number): string => `第 ${n} 层` },
  bag: '背包', bagRunning: '氧气仍在消耗', bagValue: '估价合计', empty: '背包是空的', drop: '丢弃', antique: '[古董]',
  test: '测试补充',

  // 结算
  success: '撤离成功', failure: '紧急救援',
  lostOxygen: '氧气耗尽，救援队把你捞了上来。背包里的东西全部遗失，入场费不退。',
  lostBreach: '装备密封破损，救援队把你捞了上来。背包里的东西全部遗失，入场费不退。',
  recovered: '带回来的东西已全部出售。', nothing: '这一趟什么也没带回来。',
  appraised: '鉴定', faceValue: '估价', sales: '出售合计', bill: '维护账单', billWear: '磨损检修', billBreach: '破损修复',
  deferred: '资金不足，已挂账到船贷', net: '本趟净赚', toBase: '回到平台',

  names: {
    valve: '黄铜阀门', watch: '船员旧怀表', copperCoil: '铜线盘', silver: '银餐具组',
    silverIngot: '银锭', vase: '外销瓷瓶', candlestick: '鎏金铜烛台', compass: '航海罗盘',
    goldBar: '金砖', coins: '金币袋', necklace: '宝石项链', bell: '黄铜船钟',
    ruby: '鸽血红宝石', crown: '镶宝石金冠',
  } satisfies Record<ItemId, string>,
  itemDescs: {
    valve: '沉船管路拆下的厚重黄铜阀，表面略有铜绿。',
    watch: '表盘进水停摆的老式怀表，背面刻着模糊编号。',
    copperCoil: '成卷绕好的紫铜线圈，拆解后依然很有份量。',
    silver: '高级船舱留下的成套银质刀叉，擦净后成色不错。',
    silverIngot: '压铸规整的工业银锭，沉甸甸的硬通货。',
    vase: '釉色完整的外销青花瓷瓶，怕磕碰但很抢手。',
    candlestick: '双臂雕花鎏金铜烛台，常见于船长室长桌。',
    compass: '铜壳微锈但指针仍稳指向磁北，带回公司鉴定后或可拍出高价。',
    goldBar: '沉入货舱底部的标准足金砖，份量极沉。',
    coins: '帆布袋里装满磨损不一的旧金币，晃动时作响。',
    necklace: '镶嵌多颗切面宝石的细链首饰，几乎不占重量。',
    bell: '船桥悬挂的重型黄铜警钟，敲击仍有余响。',
    ruby: '罕见的整颗高净度红宝石，切面在暗处仍透红光。',
    crown: '嵌满红蓝宝石的礼仪金冠，传闻出自那口红宝石宝箱。',
  } satisfies Record<ItemId, string>,
  qualities: { white: '白', blue: '蓝', purple: '紫', gold: '金', red: '红' } satisfies Record<Quality, string>,
  containers: {
    small: '小货匣', locker: '柜子', bronze: '斑驳的深海宝箱', gold: '金质的深海宝箱',
    platinum: '华丽的深海宝箱', safe: '保险箱', ruby: '红宝石宝箱',
  } satisfies Record<ContainerKind, string>,
} as const;
/** 账目用的精确金额。 */
export const money = (value: number): string => value.toLocaleString('zh-CN');
/** 物品价格的简短写法（GDD §6.1【暂定】）：「2,400 / 3.6 万 / 52 万」。 */
export const short = (value: number): string =>
  Math.abs(value) < 10000 ? money(value) : `${Number((value / 10000).toFixed(2))} 万`;
export const itemName = (item: { id: ItemId; antique: boolean }): string =>
  item.antique ? `${ZH.antique} ${ZH.names[item.id]}` : ZH.names[item.id];
