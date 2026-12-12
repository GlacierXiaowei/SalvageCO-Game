import { TUTORIAL_COPY as copy } from '../../src/data/tutorial-copy.ts';
import { createTutorialGates, type TutorialSignals } from '../../src/logic/dive.ts';
import type { TutorialWaypointStage } from '../../src/logic/tutorial-scene.ts';
import type { BasePage, GuideView, State } from './guide-view.ts';
import type { TutorialPositionPreset } from './tokens/tutorial.ts';
import { createTutorialOverlay } from './tutorial-overlay.ts';

type Flow = State['tutorialFlow'];
type Signal = keyof TutorialSignals;
type Step = {
  text: string;
  position?: TutorialPositionPreset;
  target?: string;
  info?: boolean;
  dim?: boolean;
  signal?: Signal;
  waypoint?: TutorialWaypointStage;
  slot?: number;
  done?: (state: State, page: BasePage, root: ShadowRoot) => boolean;
};

const action = (id: string) => '[data-ui-action="' + id + '"]';
const info = (text: string, position?: TutorialPositionPreset, dim = false): Step => ({ text, position, info: true, dim });
const click = (text: string, target: string, done: Step['done'], position: TutorialPositionPreset = 'top'): Step =>
  ({ text, target, done, position });
const route = (page: BasePage): Step['done'] => (_, current) => current === page;
const present = (selector: string): Step['done'] => (_, __, root) => !!root.querySelector(selector);
const tab = (id: string, text: string) => click(text, '[data-equipment-tab="' + id + '"]', present('.equipment-page[data-tab="' + id + '"]'));
const products = ['crowbar', 'lance', 'harpoon', 'repair', 'goggles'];
const equipmentBack = click(copy.back, action('equipment-back'), route('hub'));
const shop = tab('shop', copy.shop);
const prep: Step[] = [
  info(copy.intro1, 'center', true), info(copy.intro2, 'center', true), info(copy.intro3, 'center', true),
  click(copy.equipment, action('open-equipment'), route('equipment'), 'left'),
  click(copy.repair, '.equipment-repair-all', s => s.company.equipment.repairCost === 0, 'right'),
  info(copy.autoRepair, 'right', true), shop,
  ...products.map(id => {
    const target = '[data-product-id="' + id + '"]';
    return click(copy.select, target, present(target + '[aria-pressed="true"]'), 'right');
  }),
  click(copy.buy, '.equipment-buy', s => products.every((id, i) => s.company.equipment.carried[i]?.id === id)),
  equipmentBack, info(copy.contractIntro, 'top'),
  click(copy.contracts, action('open-contracts'), route('contracts'), 'left'),
  click(copy.sign, '.contracts-sign', route('prep'), 'left'),
  click(copy.launch, '.prep-depart', () => false),
];

const tap = (text: string, signal: Signal): Step => ({ text, signal });
const encounter: Step = { text: copy.fight, done: s => s.tutorialFlow.waveState === 'waiting_crab_brief' };
const dive: Step[] = [
  tap(copy.look, 'lookMoved'), info(copy.direction),
  tap(copy.move, 'movedWasd'), tap(copy.vertical, 'verticalMove'),
  info(copy.stamina), info(copy.staminaUpgrade), tap(copy.sprint, 'sprinted'),
  { text: copy.front, waypoint: 'front' },
  tap(copy.nv, 'toggledNv'), info(copy.switchTool),
  { ...info(copy.crowbar), slot: 0 }, { ...info(copy.spear), slot: 1 },
  { ...tap(copy.crossbow, 'firedCrossbow'), slot: 2 }, info(copy.crossbow),
  { ...info(copy.kit), slot: 3 }, { ...tap(copy.attack, 'attacked'), slot: 0 },
  { text: copy.dummies, waypoint: 'dummies', done: s => s.tutorialFlow.waveState !== 'idle' },
  encounter, info(copy.crab1), info(copy.crab2), info(copy.crab3),
  { text: copy.fight, done: s => s.tutorialFlow.waveState === 'cleared' },
  { text: copy.chest, waypoint: 'chest', done: s => s.tutorialFlow.chestLooted },
  { text: '', waypoint: 'safe-room', done: s => s.tutorialFlow.inSafeRoom },
  { ...info(copy.safe1), waypoint: 'none' }, info(copy.safe2), info(copy.safe3),
  { text: copy.bag, done: s => s.bagOpen },
  click(copy.detail, action('open-item-detail'), s => s.tutorialFlow.signals.selectedLoot > 0, 'right'),
  { text: '', done: s => !s.bagOpen },
  info(copy.inspect), { ...info(copy.oxygen), waypoint: 'extract' },
  info(copy.loss), info(copy.extract), { text: '' },
];

function outro(flow: Flow): Step[] {
  const upgrade = flow.mode === 'normal' ? copy.activate : copy.upgrade;
  const back = '[data-slot="potential"] ' + action('contract-back');
  return [
    click(copy.treasure, action('open-treasure'), route('treasure'), 'left'),
    click(copy.draw, action('treasure-draw-ten'), s => s.treasure.totalDraws >= 10),
    { text: '', done: present('.treasure-overlay') },
    { text: '', done: (_, __, root) => !root.querySelector('.treasure-overlay') },
    click(copy.drawBack, '[data-slot="treasure"] ' + action('contract-back'), route('hub')),
    click(copy.potential, action('open-potential'), route('potential'), 'left'),
    click(upgrade, action('potential-focus'), present('.potential-page[data-focused="true"]'), 'right'),
    click(upgrade, action('potential-upgrade'), s => !!s.potential.firstUpgradeDiscountUsed),
    click(copy.equip, action('potential-equip'), s => s.potential.equippedActive === 'surge'),
    info(copy.skill, 'top'),
    click(copy.back, back, present('.potential-page[data-focused="false"]')),
    click(copy.back, back, route('hub')),
    click(copy.service, action('open-equipment'), route('equipment')),
    click(copy.service, '.equipment-repair-all', s => s.company.equipment.repairCost === 0),
    shop, click(copy.tools, '.equipment-shop-repair-all', s => s.company.equipment.carriedRepairCost === 0),
    tab('bag', copy.backpack), info(copy.backpack, 'top'), equipmentBack, info(copy.finish, 'center', true),
  ];
}

function gatesFor(step: Step) {
  const gates = createTutorialGates();
  const at = (text: string) => dive.findIndex(s => s.text === text);
  const i = dive.indexOf(step);
  const practicing = i >= at(copy.dummies);
  const free = !step.info && !step.target;
  gates.allowKeyboard = free;
  gates.allowMove = free && i >= at(copy.move) && i < at(copy.bag) || i === dive.length - 1;
  gates.allowVertical = gates.allowMove && i >= at(copy.vertical);
  gates.allowSprint = gates.allowMove && i >= at(copy.sprint);
  gates.allowNv = free && i >= at(copy.nv);
  gates.allowWeapons = free && practicing;
  gates.allowAttack = free && (practicing || step.signal === 'attacked' || step.signal === 'firedCrossbow') || step.text === copy.spear;
  gates.allowSwitch = free && practicing;
  gates.allowInspect = free && i >= at(copy.bag);
  gates.allowInteract = free && i >= at(copy.chest);
  gates.allowBag = i >= at(copy.bag) && !step.info;
  gates.allowExtract = i >= at(copy.oxygen);
  gates.deathCheckpointActive = i >= dive.indexOf(encounter) && i < at(copy.chest);
  return gates;
}

interface Dependencies {
  readonly page: BasePage;
  readonly busy: boolean;
  readonly modal: string | undefined;
  post(message: Record<string, unknown>): void;
}

export function createTutorialFlowController(view: GuideView, deps: Dependencies) {
  const { stage, shadow, win } = view;
  const overlay = createTutorialOverlay(view);
  let phase: Flow['stepPhase'] = 'done';
  let steps: Step[] = [];
  let index = 0;
  let current: Step | undefined;
  let state: State;
  let attempt = 0;
  let baseline = 0;
  let frontSeen = false;
  let timer: number | undefined;
  let frame: number | undefined;
  let target: HTMLElement | null = null;
  let gates = createTutorialGates();

  function leave() {
    if (timer !== undefined) win.clearTimeout(timer);
    timer = undefined;
    frontSeen = false;
    current = undefined;
    target = null;
    delete overlay.root.dataset.carousel;
    stage.removeAttribute('data-tutorial-contract');
  }

  function reset() {
    leave();
    phase = 'done';
    steps = [];
    overlay.hide();
    if (frame !== undefined) win.cancelAnimationFrame(frame);
    frame = undefined;
  }

  function next() {
    if (current?.text === copy.crab3) deps.post({ action: 'tutorial-spawn-crab' });
    leave();
    index++;
    if (index === steps.length) {
      overlay.hide();
      deps.post({ action: 'tutorial-complete' });
    } else sync(state);
  }

  function enter(step: Step, flow: Flow) {
    const bay = state.company.equipment;
    const full = phase === 'lobby_outro' && (
      (step.target === '.equipment-repair-all' && bay.repairCost === 0) ||
      (step.target === '.equipment-shop-repair-all' && bay.carriedRepairCost === 0));
    current = full ? info(step.target === '.equipment-repair-all' ? copy.fullGear : copy.fullTools, 'top') : step;
    if (phase !== 'underwater') return;
    gates = gatesFor(step);
    baseline = step.signal ? flow.signals[step.signal] : 0;
    frontSeen = false;
    deps.post({ action: 'tutorial-gate', gates });
    if (step.waypoint) deps.post({ action: 'tutorial-waypoint', stage: step.waypoint });
    if (step.slot !== undefined) deps.post({ action: 'tutorial-select-slot', slot: step.slot });
  }

  function refreshAfterMotion() {
    if (frame !== undefined) return;
    frame = win.requestAnimationFrame(() => {
      frame = undefined;
      if (phase !== 'done') sync(state);
    });
  }

  function sync(s: State) {
    state = s;
    const flow = s.tutorialFlow;
    if (!flow.active || deps.page === 'start' || s.screen === 'result' || s.roomLab || s.gallery) {
      if (phase !== 'done') reset();
      return;
    }
    if (phase !== flow.stepPhase) {
      reset();
      phase = flow.stepPhase;
      steps = phase === 'lobby_prep' ? prep : phase === 'underwater' ? dive : outro(flow);
      attempt = flow.diveAttempt;
      index = 0;
      // A saved purchase or ten-draw must not be charged again on resume.
      if (phase === 'lobby_prep' && s.company.equipment.carried.some(item => item?.id === 'goggles')) {
        index = prep.findIndex(step => step.text === copy.contractIntro);
      }
      if (phase === 'lobby_outro' && s.treasure.totalDraws >= 10) {
        index = steps.findIndex(step => step.text === (s.potential.equippedActive === 'surge' ? copy.service : copy.potential));
      }
    }
    if (flow.isTutorialDive && flow.diveAttempt !== attempt) {
      attempt = flow.diveAttempt;
      leave();
      index = (flow.deathCheckpointActive || index >= dive.indexOf(encounter)) ? dive.indexOf(encounter) : 0;
    }
    if (deps.busy || deps.modal || s.pauseOpen || (flow.isTutorialDive && (!s.sceneReady || s.phase !== 'playing'))) {
      if (overlay.isVisible()) overlay.hide();
      if (deps.busy) refreshAfterMotion();
      return;
    }
    if (index === steps.length) return;
    const entering = !current;
    if (entering) enter(steps[index], flow);
    const step = current!;
    if (step.waypoint === 'front' && flow.waypointStage === 'front') frontSeen = true;
    if ((frontSeen && flow.waypointStage === 'none') ||
        step.done?.(s, deps.page, shadow)) {
      next();
      return;
    }
    if (step.signal && timer === undefined && flow.signals[step.signal] > baseline) {
      timer = win.setTimeout(next, 2000);
    }
    if (!step.text) {
      if (overlay.isVisible()) overlay.hide();
      return;
    }
    const element = step.target ? shadow.querySelector<HTMLElement>(step.target) : null;
    const carousel = step.text === copy.sign;
    stage.toggleAttribute('data-tutorial-contract', carousel);
    if (entering || !overlay.isVisible()) {
      overlay.root.dataset.carousel = String(carousel);
      overlay.show({
        mode: step.info ? 'info' : 'guide', text: step.text,
        position: step.position ?? 'right', dim: step.dim, freeInput: !step.info && !step.target,
        target: () => step.target ? shadow.querySelector(step.target) : null,
        onAdvance: next,
      });
    } else if (element !== target) overlay.refreshTarget();
    target = element;
    if (target && target.getAnimations && stage.getAnimations({ subtree: true }).some(animation =>
      animation.playState === 'running' && animation.effect?.getTiming().iterations !== Infinity)) {
      overlay.refreshTarget();
      refreshAfterMotion();
    }
  }

  function block(event: Event) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  function pointer(event: Event) {
    if (!current || deps.modal) return;
    const el = event.target as HTMLElement;
    if (current.info) {
      if (!overlay.root.contains(el)) block(event);
      return;
    }
    if (!current.target || overlay.root.contains(el)) return;
    if (current.text === copy.sign && el.closest('.contracts-carousel, .contracts-pager')) return;
    if (!target?.contains(el) || deps.busy) {
      block(event);
      return;
    }
    if (event.type === 'click') {
      // Local equipment buttons rebuild their subtree in their click handler.
      queueMicrotask(() => { if (current) sync(state); });
    }
  }

  function lockedClick(event: MouseEvent) {
    if (current?.info && state.pointerLocked && !deps.modal && event.button === 0) {
      block(event);
      overlay.advanceInfo();
    }
  }

  function blockKey(event: KeyboardEvent) {
    if (!current || deps.modal) return;
    const code = event.code;
    if (code === 'Escape' && !deps.busy && (deps.page === 'hub' || phase === 'underwater')) return;
    if (phase === 'underwater' && !current.info && !current.target) {
      if (gates.allowMove && /^Key[WASD]$/.test(code)) return;
      if (gates.allowVertical && (code === 'Space' || code === 'KeyC')) return;
      if (gates.allowSprint && code.startsWith('Shift')) return;
      if (gates.allowNv && code === 'KeyN') return;
      if (gates.allowSwitch && /^Digit[1-4]$/.test(code)) return;
      if (gates.allowWeapons && code === 'KeyR') return;
      if (gates.allowInteract && (code === 'KeyF' || code === 'KeyG')) return;
      if (gates.allowBag && (code === 'KeyI' || code === 'Tab')) return;
      if (gates.allowInspect && code === 'KeyY') return;
    }
    block(event);
  }

  stage.addEventListener('click', pointer, true);
  stage.addEventListener('pointerdown', pointer, true);
  win.addEventListener('click', lockedClick, true);
  win.addEventListener('keydown', blockKey, true);
  return {
    sync,
    dispose() {
      reset();
      stage.removeEventListener('click', pointer, true);
      stage.removeEventListener('pointerdown', pointer, true);
      win.removeEventListener('click', lockedClick, true);
      win.removeEventListener('keydown', blockKey, true);
      overlay.dispose();
    },
  };
}
