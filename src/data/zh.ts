import type { ContainerKind, ContractId, ItemId, Quality, Tool, UpgradeId } from './config.ts';
import type { StationId } from './hub.ts';

// 界面文案集中在这里；以后加英文只补一列（docs/architecture.md）。
// 写法约定（2026-11-10 项目负责人要求）：正文只出现在该有正文的地方（开场、合同情报、结算说明、引导）。
// 面板上不堆按键说明；按键只在两处出现：准星下方的当前可做动作，和新手引导的当前一步。
export const ZH = {
  company: '深海回收公司',
  money: '资金', loan: '船贷余额', sold: '累计出售', dives: '下潜次数', close: '关闭',
  resume: '点击画面继续',
  musicVolume: '音乐音量',
  sfxVolume: '音效音量',

  // 大厅
  contractNone: '尚未接合同', contractTaken: '已接合同',
  stations: { board: '查看公告板', gear: '查看装备台', dock: '下水' } satisfies Record<StationId, string>,
  alerts: { noContract: '先去公告板接一份合同', cannotAfford: '资金不够付这份合同的入场费' },

  // 公告板
  boardTitle: '合同公告板', boardSub: '入场费在下水时支付，不退还',
  fee: '入场费', free: '免入场费', accept: '接下', accepted: '已接下', cannotAfford: '资金不足', locked: '未解锁',
  unlockAt: (amount: string): string => `累计出售满 ${amount} 后开放`,
  repay: '还款', repayAll: '全部还清', repayMax: '全部资金', loanCleared: '船贷已还清，这艘船是你的了',
  highTierContracts: {
    SS: { title: '金锚号远洋货轮抢险', location: '断崖海脊 -260m', client: '黑潮资产保全局' },
    SSS: { title: '皇家海神号沉船打捞', location: '深渊断层 -340m', client: '匿名海外收藏家委托' },
  },
  briefs: {
    C: '公司不收钱的边角海域。零散货匣，运气好能碰上一口斑驳宝箱。',
    B: '声呐确认有几口斑驳宝箱，货匣和柜子不少。',
    A: '斑驳宝箱较多，货舱深处可能有一口金质宝箱。',
    S: '金质宝箱确认在场，可能有华丽宝箱，船尾也许还留着保险箱。',
    SS: '“如果存活率高一些的话，这个合同还会更加抢手”',
    SSS: '“你说这么肥的单子，为什么公司不自己去打捞呢......”',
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
  bag: '背包', bagRunning: '氧气仍在消耗', bagValue: '估价合计', empty: '背包是空的', drop: '丢弃', inspect: '检视', antique: '[古董]',
  test: '测试补充',

  // 结算
  success: '撤离成功', failure: '紧急救援',
  lostOxygen: '氧气耗尽，救援队把你捞了上来。背包里的东西全部遗失，入场费不退。',
  lostBreach: '装备密封破损，救援队把你捞了上来。背包里的东西全部遗失，入场费不退。',
  recovered: '带回来的东西已全部出售。', nothing: '这一趟什么也没带回来。',
  appraised: '鉴定', faceValue: '估价', sales: '出售合计', bill: '维护账单', billWear: '磨损检修', billBreach: '破损修复',
  deferred: '资金不足，已挂账到船贷', net: '本趟净赚', toBase: '回到平台',

  names: {
    chip: '中控芯片',
    watch: '船员旧怀表',
    knife: '钛合金潜水刀',
    telescope: '船长望远镜',
    coral: '红珊瑚枝',
    drone: '专业航拍无人机',
    amber: '虫珀原石标本',
    candelabrum: '鎏金烛台',
    porcelain: '馆藏青花瓷',
    casket: '顶级香木料',
    dumbbell: '船长镀金哑铃',
    pearl: '南洋黑珍珠',
    seal: '瑞龙玉玺',
    clipper: '24K金船模摆件',
    ruby: '红宝石项链',
    crown: '日月星辉王冠',
    heart: '海洋之心',
  } satisfies Record<ItemId, string>,
  itemDescs: {
    chip: '泡过海水的船舶控制芯片，触点间还残留着盐渍。',
    watch: '表盘进水停摆的老式怀表，背面刻着模糊编号。',
    knife: '刀背带锯齿，战术握柄在水下依然好握。',
    telescope: '多节伸缩的铜筒裹着皮套，目镜边缘有磨损。',
    coral: '一簇天然分叉的红珊瑚，枝梢还保留着鲜红色。',
    drone: '货运途中沉没的航拍无人机，机臂上的盐渍比云台镜头更显眼。',
    amber: '琥珀切面里封着一只小虫，翅脉和细足清晰可见。',
    candelabrum: '三支弯臂托着莲瓣形烛盘，边缘挂着凝固的蜡滴。',
    porcelain: '瓷身画着钴蓝缠枝莲与海浪纹，釉面仍然完整。',
    casket: '雕花沉香木匣带有古铜包角和搭扣，浸水后仍留着木香。',
    dumbbell: '薄薄的镀金已经剥落，碰伤处露出厚实的银白内芯。',
    pearl: '放射纹贝壳托着一颗浑圆黑珍珠，珠面泛着幽光。',
    seal: '碧绿玉印上盘着一尊瑞龙印钮，旁边垂着金穗。',
    clipper: '深木底座托着足金多桅帆船，连索具也是金的。',
    ruby: '切面红宝石镶在白钻金托上，精雕珠链仍完整扣合。',
    crown: '红天鹅绒衬着镂空冠箍，金饰勾勒出日月和星芒。',
    heart: '多层金属星环绕着发光核心异速旋转，近看像一片微缩星河。',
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
