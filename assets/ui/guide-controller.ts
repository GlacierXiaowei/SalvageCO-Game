import type { GameHost } from '@forgeax/engine/app';
import { mountUi, type UiAsset, type UiInstance } from '@forgeax/engine/ui';
import { COMBAT, ITEMS, QUALITY_COLORS, RULES, TUNING, type ContainerKind, type ItemId } from '../../src/data/config.ts';
import type { StationId } from '../../src/data/hub.ts';
import { SHIP } from '../../src/data/ship.ts';
import { FREIGHTER_PREVIEW_X } from '../../src/data/room-modules.ts';
import { ZH, itemName, money, short, type KeyHint } from '../../src/data/zh.ts';
import { MARKS, ROOMS, roomOn, type publicChart } from '../../src/logic/minimap.ts';
import type { publicSession } from '../../src/logic/projection.ts';
import type { SaveData } from '../../src/logic/save.ts';
import type { TutorialStep } from '../../src/logic/tutorial.ts';
import { platformStore, type SaveStore } from './save-store.ts';
import type { SlotName } from './slots.ts';

/** 引擎侧每次 HUD 刷新发来的可公开状态（assets/player/player.ts 的 projection）。 */
type State = ReturnType<typeof publicSession> & {
  channel: string; position: number[]; yaw: number; pitch: number; bagOpen: boolean; pointerLocked: boolean;
  station: StationId | null; alert: keyof typeof ZH.alerts | null;
  chart: ReturnType<typeof publicChart>;
  coach: TutorialStep | null; coachIndex: number; coachTotal: number;
  saveLoaded: boolean; save: SaveData;
  gallery: string | null; roomLab: boolean; roomLabSeed: number; nightVision?: boolean;
};
type Named = { id: ItemId; antique: boolean };

/**
 * 界面控制器：只渲染引擎侧发来的公开状态，按钮只转发意图（规则判断全部在引擎侧）。
 * 画面分三种：大厅（base，第一人称 + 公告板/装备台面板）、潜水（dive）、结算（result）。
 * 存档也由这里读写：引擎侧在状态里带上要存的数据，这里发现变化就写入平台存储。
 */
export async function createGuideUi(asset: UiAsset, host: Pick<GameHost, 'uiRoot' | 'controlMode' | 'port' | 'presentationPort'>,
  store: SaveStore = platformStore): Promise<UiInstance> {
  if (!host.uiRoot) throw new Error('Salvage UI requires frontend root');
  const port = host.presentationPort ?? host.port;
  const post = (message: Record<string, unknown>) => port?.postMessage({ channel: 'salvage/ui', ...message });
  const result = mountUi(asset, { root: host.uiRoot, layer: 50, onAction(action, event) {
    // 动态按钮把参数放在 data-* 上。
    const data = (event.target as Element | null)?.closest<HTMLElement>('[data-ui-action]')?.dataset ?? {};
    if (action === 'accept') post({ action, contract: data.contract });
    else if (action === 'upgrade') post({ action, id: data.id });
    else if (action === 'repay') post({ action, amount: Number(data.amount) });
    else if (action === 'drop') post({ action, index: Number(data.index) });
    else if (action === 'kit' || action === 'close' || action === 'skip' || action === 'base') post({ action });
  } });
  if (!result.ok) throw result.error;
  const mounted = result.value;
  const shadow = mounted.host.shadowRoot!;
  const doc = mounted.host.ownerDocument;
  const rawSearch = doc.defaultView?.location.search ?? '';
  const wantGallery = new URLSearchParams(rawSearch).has('gallery');
  const wantRoomLab = new URLSearchParams(rawSearch).has('room-lab');
  let diving = false;
  // Tab 属于游戏背包，阻止浏览器把焦点移到地址栏；事件仍交给引擎输入扫描。
  const onKeyDown = (event: KeyboardEvent) => {
    if (diving && event.code === 'Tab') event.preventDefault();
  };
  doc.addEventListener('keydown', onKeyDown, true);

  const slots = new Map<SlotName, HTMLElement>();
  const slot = (name: SlotName): HTMLElement => {
    let node = slots.get(name);
    if (!node) {
      node = shadow.querySelector<HTMLElement>(`[data-slot="${name}"]`) ?? undefined;
      if (!node) throw new Error(`salvage.ui.html is missing data-slot="${name}"`);
      slots.set(name, node);
    }
    return node;
  };
  const text = (name: SlotName, value: string) => { const node = slot(name); if (node.textContent !== value) node.textContent = value; };
  const show = (name: SlotName, visible: boolean) => { const node = slot(name); if (node.hidden === visible) node.hidden = !visible; };
  const width = (name: SlotName, ratio: number) => { slot(name).style.width = `${Math.max(0, Math.min(1, ratio)) * 100}%`; };
  const el = (tag: string, className = '', content = '') => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (content) node.textContent = content;
    return node;
  };
  const button = (label: string, name: string, data: Record<string, string>, enabled = true, className = '') => {
    const node = el('button', className, label) as HTMLButtonElement;
    node.dataset.uiAction = name;
    Object.assign(node.dataset, data);
    node.disabled = !enabled;
    return node;
  };
  /** 只在内容变化时重建，避免每次 HUD 刷新都替换按钮而吞掉正在进行的点击。 */
  const rebuild = (name: SlotName, key: string, build: (parent: HTMLElement) => void) => {
    const parent = slot(name);
    if (parent.getAttribute('data-key') === key) return;
    parent.setAttribute('data-key', key);
    parent.replaceChildren();
    build(parent);
  };
  const colored = (item: Named, className = 'name') => {
    const node = el('span', className, itemName(item));
    node.style.color = QUALITY_COLORS[ITEMS[item.id].quality];
    return node;
  };
  /** 按键提示：一个键帽加一个动词。只用在准星下方和新手引导里。 */
  const hints = (keys: readonly KeyHint[]) => keys.map(([key, label]) => {
    const node = el('span', 'act');
    node.append(el('kbd', '', key));
    if (label) node.append(el('span', '', label));
    return node;
  });
  const signed = (value: number) => `${value >= 0 ? '+' : '−'}${money(Math.abs(value))}`;

  // 静态文案只写一次。
  const statics: Partial<Record<SlotName, string>> = {
    company: ZH.company, 'money-label': ZH.money, 'gear-money-label': ZH.money,
    'oxygen-label': ZH.oxygen, 'durability-label': ZH.durability, 'boat-label': ZH.boat, 'depth-label': ZH.depth,
    'bag-label': ZH.bag, 'weight-label': ZH.weight, 'bag-title': ZH.bag, 'bag-note': ZH.bagRunning,
    'board-title': ZH.boardTitle, 'board-close': ZH.close, 'gear-title': ZH.gearTitle, 'gear-sub': ZH.gearSub, 'gear-close': ZH.close,
    'to-base': ZH.toBase, 'welcome-eyebrow': ZH.welcome.eyebrow, 'welcome-title': ZH.welcome.title,
    'welcome-start': ZH.welcome.start, 'welcome-skip': ZH.welcome.skip,
  };
  for (const [name, value] of Object.entries(statics)) text(name as SlotName, value);
  slot('welcome-body').append(...ZH.welcome.body.map(line => el('p', '', line)));

  /** 准星下方：对准了什么、现在能做什么。大厅和潜水共用。 */
  function renderFocus(s: State, firstPerson: boolean) {
    let title = '', meta = '', color = '', note = '', progress: number | null = null;
    let keys: KeyHint[] = [];
    if (s.screen === 'base') {
      if (firstPerson && s.station) keys = [['F', ZH.stations[s.station]]];
      note = s.alert ? ZH.alerts[s.alert] : '';
    } else if (s.screen === 'dive' && firstPerson) {
      const target = s.target;
      const item = target?.type === 'item' ? s.ground.find(i => i.uid === target.id) : undefined;
      const c = target?.type === 'container' ? s.containers.find(c => c.id === target.id) : undefined;
      if (item) {
        title = itemName(item); color = QUALITY_COLORS[ITEMS[item.id].quality];
        meta = `${short(item.price)} · ${item.kg} kg`;
        keys = [['F', ZH.actions.pickup], ['G', ZH.actions.takeAll]];
        if (s.full) note = ZH.full;
      } else if (c) {
        title = `${ZH.containers[c.kind as ContainerKind]}${c.test ? ` · ${ZH.test}` : ''}`;
        if (c.opening.done) meta = ZH.opened;
        else {
          keys = [['F', c.kind === 'locker' || c.kind === 'small' ? ZH.actions.open : ZH.actions.hold]];
          if (c.opening.started) progress = c.opening.progress;
        }
      } else if (target?.type === 'boat') keys = [['F', ZH.actions.extract]];
    }
    rebuild('target', `${title}|${meta}|${color}`, parent => {
      parent.textContent = title;
      parent.style.color = color;
      if (meta) parent.append(el('span', 'meta', meta));
    });
    rebuild('actions', keys.map(k => k.join(':')).join(','), parent => parent.append(...hints(keys)));
    show('open-bar', progress !== null);
    width('open-fill', progress ?? 0);
    text('message', note);
    slot('reticle').classList.toggle('hot', keys.length > 0);
  }

  function renderCoach(s: State) {
    const step = s.coach;
    const visible = !!step && step !== 'welcome' && s.screen !== 'result' && !s.panel;
    show('coach', visible);
    if (!visible || !step) return;
    rebuild('coach-card', step, parent => {
      const copy = ZH.coach[step];
      // 开场那一步不计入步数。
      parent.append(el('div', 'coach-step', ZH.coachStep(s.coachIndex, s.coachTotal - 1)),
        el('div', 'coach-title', copy.title), el('div', 'coach-body', copy.body));
      if (copy.keys.length) {
        const row = el('div', 'actions left');
        row.append(...hints(copy.keys));
        parent.append(row);
      }
    });
  }

  function renderHub(s: State) {
    const { company } = s;
    text('hub-money', money(company.money));
    const selected = company.contracts.find(c => c.id === s.selected);
    slot('hub-contract').classList.toggle('set', !!selected);
    rebuild('hub-contract', selected ? `${selected.id}|${selected.fee}` : '', parent => {
      if (!selected) { parent.append(el('span', 'label', ZH.contractNone)); return; }
      parent.append(el('span', 'label', ZH.contractTaken), el('span', 'tier', selected.id),
        el('span', 'label', selected.fee ? `${ZH.fee} ${short(selected.fee)}` : ZH.free));
    });
  }

  function renderBoard(s: State) {
    const { company } = s;
    // 引导到「接合同」这一步时，把那句话放在面板自己的副标题上，不另外盖一层。
    const coaching = s.coach === 'accept';
    text('board-sub', coaching ? ZH.coach.accept.body : ZH.boardSub);
    slot('board-sub').classList.toggle('hint', coaching);
    rebuild('ledger', `${company.money}|${company.loan}|${company.sold}|${company.dives}`, parent => {
      const stat = (label: string, value: string, className = 'stat') => {
        const node = el('div', className);
        node.append(el('div', 'label', label), el('div', 'value', value));
        parent.append(node);
      };
      stat(ZH.money, money(company.money));
      stat(ZH.loan, money(company.loan), 'stat debt');
      stat(ZH.sold, money(company.sold));
      stat(ZH.dives, String(company.dives));
    });
    slot('repay').classList.toggle('cleared', company.loan <= 0);
    rebuild('repay', `${company.money}|${company.loan}`, parent => {
      if (company.loan <= 0) { parent.textContent = ZH.loanCleared; return; }
      parent.append(el('span', 'label', ZH.repay));
      for (const step of company.repaySteps) {
        parent.append(button(short(step), 'repay', { amount: String(step) }, company.money >= step && company.loan >= step));
      }
      const all = Math.min(company.money, company.loan);
      parent.append(button(company.money >= company.loan ? ZH.repayAll : ZH.repayMax, 'repay', { amount: String(all) }, all > 0));
    });
    rebuild('contracts', `${s.selected}|${company.contracts.map(c => `${c.id}${Number(c.unlocked)}${Number(c.affordable)}`).join(',')}`, parent => {
      for (const c of company.contracts) {
        const taken = c.id === s.selected;
        const card = el('div', `contract${taken ? ' selected' : ''}${c.unlocked ? '' : ' locked'}`);
        const head = el('div', 'head');
        head.append(el('span', 'tier', c.id), el('span', '', ZH.contractGrade),
          el('span', c.fee ? 'fee money' : 'fee free', c.fee ? `${ZH.fee} ${short(c.fee)}` : ZH.free));
        card.append(head, el('div', 'brief', c.unlocked ? ZH.briefs[c.id] : ZH.unlockAt(short(c.unlockAt))),
          taken ? button(ZH.accepted, 'accept', { contract: c.id }, false, 'taken')
            : button(!c.unlocked ? ZH.locked : c.affordable ? ZH.accept : ZH.cannotAfford, 'accept', { contract: c.id },
              c.affordable, c.affordable ? 'primary' : ''));
        parent.append(card);
      }
    });
  }

  function renderGear(s: State) {
    const { company } = s;
    text('gear-money', money(company.money));
    const key = `${company.upgrades.map(u => `${u.id}${u.level}${Number(u.affordable)}`).join(',')}|${company.kits.count}${Number(company.kits.affordable)}`;
    rebuild('gear-list', key, parent => {
      const row = (name: string, desc: string, stat: HTMLElement, action: HTMLElement) => {
        const node = el('div', 'gear-row');
        node.append(el('div', 'gear-name', name), action, el('div', 'gear-desc', desc), stat);
        parent.append(node);
      };
      const levels = (level: number, max: number) => {
        const node = el('div', 'levels');
        for (let i = 0; i < max; i++) node.append(el('span', i < level ? 'level on' : 'level'));
        return node;
      };
      for (const u of company.upgrades) {
        const copy = ZH.upgrades[u.id];
        const stat = el('div', 'gear-stat');
        stat.append(el('span', 'value', `${u.value}${copy.unit}`));
        if (u.next !== null) stat.append(el('span', 'arrow', '→'), el('span', 'value next', `${u.next}${copy.unit}`));
        stat.append(levels(u.level, u.maxLevel));
        row(copy.name, copy.desc, stat, u.price === null ? button(ZH.maxed, 'upgrade', { id: u.id }, false)
          : button(`${ZH.upgrade} · ${short(u.price)}`, 'upgrade', { id: u.id }, u.affordable, u.affordable ? 'primary' : ''));
      }
      const { kits } = company;
      const stock = el('div', 'gear-stat');
      stock.append(el('span', 'label', ZH.kit.stock), el('span', 'value', `${kits.count} / ${kits.max}`), levels(kits.count, kits.max));
      row(ZH.kit.name, ZH.kit.desc(kits.restore), stock, kits.count >= kits.max ? button(ZH.maxed, 'kit', {}, false)
        : button(`${ZH.buy} · ${short(kits.price)}`, 'kit', {}, kits.affordable, kits.affordable ? 'primary' : ''));
    });
  }

  // 探索地图（GDD §10.4）：三层俯视图，船头在左。只画去过的舱室；小船始终标出，舱口和破洞要进过那间才标。
  // 地图只给信息：没有任何可点的东西。
  const plans: HTMLElement[] = [];
  const dot = el('i', 'chart-dot');
  const along = (x: number) => `${((x + SHIP.length / 2) / SHIP.length * 100).toFixed(2)}%`;
  const across = (z: number) => `${((z + SHIP.width / 2) / SHIP.width * 100).toFixed(2)}%`;
  const clamp = (value: number, half: number) => Math.max(-half * 1.1, Math.min(half * 1.1, value));
  function renderChart(s: State) {
    const { chart } = s;
    show('chart', !s.bagOpen);
    text('chart-zone', chart.zone ?? ZH.chart.open);
    text('chart-deck', ZH.chart.deck(chart.deck));
    rebuild('chart-plans', `${chart.explored.join(',')}|${chart.room}`, parent => {
      const seen = new Set(chart.explored);
      plans.length = 0;
      for (const deck of [1, 2, 3] as const) {
        const plan = el('div', 'plan');
        // 大的先画，小的（驾驶楼）盖在上面。
        const rooms = ROOMS.filter(r => r.deck === deck && seen.has(r.id))
          .sort((a, b) => (b.x1 - b.x0) * (b.z1 - b.z0) - (a.x1 - a.x0) * (a.z1 - a.z0));
        for (const room of rooms) {
          const node = el('div', room.id === chart.room ? 'room here' : 'room');
          Object.assign(node.style, { left: along(room.x0), top: across(room.z0),
            width: `${((room.x1 - room.x0) / SHIP.length * 100).toFixed(2)}%`,
            height: `${((room.z1 - room.z0) / SHIP.width * 100).toFixed(2)}%` });
          plan.append(node);
        }
        for (const mark of MARKS) {
          if (mark.deck !== deck) continue;
          const inside = roomOn(deck, mark.x, mark.z);
          if (mark.kind !== 'boat' && !(inside && seen.has(inside.id))) continue;
          const node = el('i', `mark ${mark.kind}`);
          Object.assign(node.style, { left: along(mark.x), top: across(mark.z) });
          plan.append(node);
        }
        plans.push(plan);
        parent.append(plan);
      }
    });
    plans.forEach((plan, index) => plan.classList.toggle('current', index + 1 === chart.deck));
    const plan = plans[chart.deck - 1];
    if (dot.parentElement !== plan) plan.append(dot);
    // 视角 0 朝 -z，在图上就是朝上；向右转为顺时针。
    Object.assign(dot.style, { left: along(clamp(s.position[0], SHIP.length / 2)), top: across(clamp(s.position[2], SHIP.width / 2)),
      transform: `rotate(${s.yaw.toFixed(2)}rad)` });
  }

  // 战斗反馈：同一趟潜水里耐久下降就是被咬了，命中数上升就是打中了。换了一趟（seed 变）只重置基准，不闪。
  let feedback = { seed: -1, durability: 0, hits: 0 };
  let struckUntil = 0;
  /** 重新播放一次 CSS 动画：去掉类名、强制回流、再加上。 */
  const replay = (name: SlotName) => {
    const node = slot(name);
    node.classList.remove('on');
    void node.offsetWidth;
    node.classList.add('on');
  };
  function renderFeedback(s: State) {
    const same = feedback.seed === s.seed;
    if (same && s.durability < feedback.durability) { replay('hurt'); struckUntil = Date.now() + 400; }
    if (same && s.hits > feedback.hits) replay('hit');
    feedback = { seed: s.seed, durability: s.durability, hits: s.hits };
    slot('vitals').classList.toggle('struck', Date.now() < struckUntil);
  }

  function renderDive(s: State) {
    const seconds = Math.ceil(s.oxygen);
    const low = seconds <= RULES.warningSeconds;
    text('oxygen', `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`);
    width('oxygen-fill', s.oxygen / RULES.oxygenSeconds);
    slot('vitals').classList.toggle('low', low);
    width('durability', s.durability / s.maxDurability);
    text('durability-num', String(Math.ceil(s.durability)));
    width('stamina', s.stamina / s.staminaMax);
    text('stamina-num', String(Math.round(s.stamina)));
    slot('stamina').classList.toggle('spent', s.exhausted);
    text('stamina-label', s.exhausted ? ZH.exhausted : ZH.stamina);
    // 导航只给方向和距离（铁律 4）：箭头朝上表示小船在正前方。
    const [x, y, z] = s.position;
    const distance = Math.hypot(x - TUNING.ladder[0], y - TUNING.ladder[1], z - TUNING.ladder[2]);
    const bearing = Math.atan2(TUNING.ladder[0] - x, -(TUNING.ladder[2] - z)) - s.yaw;
    slot('needle').style.transform = `rotate(${bearing.toFixed(3)}rad)`;
    text('boat-distance', `${distance.toFixed(0)} m`);
    text('depth', `${Math.max(0, -y).toFixed(0)} m`);
    text('bag', `${s.bag.items.length} / ${RULES.slots}`);
    rebuild('bag-pips', s.bag.items.map(i => i.id).join(','), parent => {
      for (let i = 0; i < RULES.slots; i++) {
        const entry = s.bag.items[i];
        const pip = el('span', entry ? 'pip on' : 'pip');
        if (entry) pip.style.background = QUALITY_COLORS[ITEMS[entry.id].quality];
        parent.append(pip);
      }
    });
    text('weight', `${s.kg.toFixed(1)} / ${s.capacityKg} kg`);
    width('weight-fill', s.kg / s.capacityKg);
    slot('load').classList.toggle('over', s.kg > s.capacityKg);
    rebuild('tools', `${s.tool}|${s.spears}|${Number(s.loaded)}|${Number(s.reloading)}|${s.kits}`, parent => {
      COMBAT.tools.forEach((tool, index) => {
        const count = tool === 'harpoon' ? s.spears : tool === 'repair' ? s.kits : null;
        const node = el('div', `tool${tool === s.tool ? ' active' : ''}${count === 0 ? ' out' : ''}`);
        node.append(el('kbd', '', String(index + 1)), el('span', '', ZH.tools[tool]));
        if (count !== null) node.append(el('span', 'tool-count', tool === 'harpoon' && s.reloading ? ZH.reloading : `×${count}`));
        parent.append(node);
      });
    });
    renderChart(s);
    renderFeedback(s);
    const n = s.notice;
    text('notice', n ? `${ZH.swapped} ${itemName(n.dropped)} ${short(n.dropped.price)} → ${ZH.swappedFor} ${itemName(n.taken)} ${short(n.taken.price)}` : '');
    text('warning', low ? ZH.warning : '');
    rebuild('items', s.bag.items.map(i => `${i.id}${i.antique ? '*' : ''}`).join(','), parent => {
      if (!s.bag.items.length) { parent.append(el('div', 'empty', ZH.empty)); return; }
      s.bag.items.forEach((entry, index) => {
        const row = el('div', 'item');
        row.append(colored(entry), el('span', 'price', `${short(entry.price)} · ${entry.kg} kg`),
          button(ZH.drop, 'drop', { index: String(index) }));
        parent.append(row);
      });
    });
    rebuild('bag-total', String(s.value), parent =>
      parent.append(el('span', '', ZH.bagValue), el('span', 'value', money(s.value))));
  }

  function renderResult(s: State) {
    const r = s.settlement;
    if (!r) return;
    const ok = r.outcome === 'success';
    text('ending', ok ? ZH.success : ZH.failure);
    slot('ending').className = `ending ${ok ? 'ok' : 'bad'}`;
    text('reason', !ok ? (r.failure === 'breach' ? ZH.lostBreach : ZH.lostOxygen) : r.items.length ? ZH.recovered : ZH.nothing);
    const key = `${s.seed}|${r.outcome}|${r.sales}|${r.bill.total}|${r.deferred}`;
    rebuild('sold', key, parent => {
      for (const entry of r.items) {
        const row = el('div', 'sold-row');
        row.append(colored(entry));
        // 古董在这里揭晓真实价值（GDD §6.2）。
        if (entry.antique) {
          row.append(el('span', `note ${entry.value >= entry.face ? 'up' : 'down'}`, `${ZH.faceValue} ${short(entry.face)} → ${ZH.appraised}`));
        }
        row.append(el('span', 'price', money(entry.value)));
        parent.append(row);
      }
    });
    rebuild('summary', key, parent => {
      const line = (label: string, value: string, className = 'line') => {
        const node = el('div', className);
        node.append(el('span', '', label), el('span', '', value));
        parent.append(node);
      };
      line(ZH.sales, signed(r.sales));
      line(`${ZH.fee} · ${ZH.contractName(r.contract)}`, signed(-r.fee));
      const detail = [r.bill.wear ? `${ZH.billWear} ${money(r.bill.wear)}` : '', r.bill.breach ? `${ZH.billBreach} ${money(r.bill.breach)}` : '']
        .filter(Boolean).join(' · ');
      line(detail ? `${ZH.bill}（${detail}）` : ZH.bill, signed(-r.bill.total));
      if (r.deferred) line(ZH.deferred, money(r.deferred));
      line(ZH.net, signed(r.net), `line total ${r.net >= 0 ? 'up' : 'down'}`);
    });
  }

  // 存档：先把平台里的旧档读回来交给引擎侧；引擎侧确认收到之后，状态里的 save 一变就写回去。
  let disposed = false, fetched = false, stored: unknown = null, written = '';
  void store.get().then(value => {
    stored = value ?? null; fetched = true;
    if (!disposed) post({ action: 'load', save: stored });
  });
  function syncSave(s: State) {
    // 引擎侧可能比界面晚就绪，第一次发过去的旧档会丢；没确认之前每次刷新都再发一遍。
    if (!s.saveLoaded) { if (fetched) post({ action: 'load', save: stored }); return; }
    const next = JSON.stringify(s.save);
    if (next === written) return;
    written = next;
    void store.set(s.save);
  }

  const receive = (event: MessageEvent) => {
    const s = event.data as State | undefined;
    if (s?.channel !== 'salvage/state') return;
    // 体素样张预览：网址里带 ?gallery 就请引擎侧进预览场景；在里面时游戏界面全部藏起来，只留「点击画面」的提示。
    if (wantGallery && !s.gallery) post({ action: 'gallery' });
    if (wantRoomLab && !s.roomLab) post({ action: 'room-lab', search: rawSearch });
    show('nv-vignette', !!s.nightVision && (s.roomLab || !!s.gallery || s.screen === 'dive'));
    show('lab-location', !!s.roomLab);
    if(s.roomLab){
      const [x,y,z]=s.position;
      const nvLabel = s.nightVision ? '夜视仪: 开' : '夜视仪: 关(头灯)';
      text('lab-location', `种子 ${s.roomLabSeed}   X ${(x-FREIGHTER_PREVIEW_X).toFixed(2)}   Y ${y.toFixed(2)}   Z ${z.toFixed(2)} m   |   ${nvLabel} [按N切换]`);
    }
    if (s.gallery) {
      for (const name of ['hub', 'dive', 'result', 'board', 'gear', 'inventory', 'welcome', 'scrim', 'reticle', 'focus', 'coach'] as const) show(name, false);
      show('prompt', !s.pointerLocked);
      text('prompt', ZH.resume);
      return;
    }
    syncSave(s);
    const base = s.screen === 'base', dive = s.screen === 'dive';
    diving = dive;
    const greeting = base && s.coach === 'welcome';
    const overlay = !!s.panel || (dive && s.bagOpen) || greeting;
    const firstPerson = (base || dive) && s.pointerLocked && !overlay;
    show('hub', base);
    show('dive', dive);
    show('result', s.screen === 'result');
    show('board', base && s.panel === 'board');
    show('gear', base && s.panel === 'gear');
    show('inventory', dive && s.bagOpen);
    // 开场那段话等存档读回来再决定显不显示，老玩家不会闪一下。
    show('welcome', greeting && s.saveLoaded);
    show('scrim', !!s.panel || (dive && s.bagOpen));
    show('reticle', firstPerson);
    show('prompt', (base || dive) && !s.pointerLocked && !overlay);
    text('prompt', dive && s.enteredWater ? `${ZH.resume} · ${ZH.bagRunning}` : ZH.resume);
    renderFocus(s, firstPerson);
    renderCoach(s);
    if (base) {
      renderHub(s);
      if (s.panel === 'board') renderBoard(s);
      else if (s.panel === 'gear') renderGear(s);
    } else if (dive) renderDive(s);
    else renderResult(s);
  };
  port?.addEventListener('message', receive); port?.start();
  return { ...mounted, dispose() {
    disposed = true;
    doc.removeEventListener('keydown', onKeyDown, true);
    port?.removeEventListener('message', receive); mounted.dispose();
  } };
}
