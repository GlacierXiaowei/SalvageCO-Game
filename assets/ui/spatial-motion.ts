import type { GuideView } from './guide-view.ts';
import { MOTION } from './tokens.ts';
import { tweenFrames, type TweenHandle } from './tween.ts';

export type SpatialRoute = 'hub' | 'contracts' | 'prep' | 'equipment' | 'treasure' | 'potential';
export type RouteDirection = 'forward' | 'backward';
interface RouteSlideSpec {
  readonly selector: string;
  readonly prop: 'margin-top' | 'margin-bottom' | 'margin-left' | 'margin-right' | 'opacity' | 'translate';
  readonly axis?: 'x' | 'y';
  readonly delta?: number;
  readonly duration?: number;
  readonly easing?: string;
  readonly delay?: number;
}

function routeSlideSpecs(route: SpatialRoute, phase: 'enter' | 'leave', direction: RouteDirection): RouteSlideSpec[] {
  if (route === 'hub') {
    return [
      { selector: '.hub-ticker--news', prop: 'margin-top', delta: -80 },
      { selector: '.hub-profile--badge', prop: 'margin-top', delta: -230 },
      { selector: '.hub-entrance--contract', prop: 'margin-top', delta: 380 },
      { selector: '.hub-entrance--equipment', prop: 'margin-top', delta: 240 },
      { selector: '.hub-dock-card--treasure', prop: 'margin-top', delta: 310 },
      { selector: '.hub-dock-card--potential', prop: 'margin-top', delta: 310 },
      { selector: '.hub-ticker--tips', prop: 'margin-bottom', delta: -90 },
    ];
  }
  if (route === 'equipment') {
    const stagger = phase === 'enter' ? MOTION.routeEquipmentStagger : { left: 0, right: 0, actions: 0 };
    return [
      { selector: '.equipment-header', prop: 'translate', axis: 'y', delta: MOTION.routeHeaderOffset },
      {
        selector: '.equipment-nav',
        prop: 'translate',
        axis: 'x',
        delta: -MOTION.routeSideOffset,
        duration: phase === 'enter' ? MOTION.routeRailEnter.duration : MOTION.routeLeave.duration,
        easing: phase === 'enter' ? MOTION.routeRailEnter.easing : MOTION.routeLeave.easing,
      },
      { selector: '.equipment-left', prop: 'translate', axis: 'x', delta: -MOTION.routeSideOffset, delay: stagger.left },
      { selector: '.equipment-right', prop: 'translate', axis: 'x', delta: MOTION.routeSideOffset, delay: stagger.right },
      { selector: '.equipment-actions', prop: 'translate', axis: 'y', delta: MOTION.routeSideOffset, delay: stagger.actions },
    ];
  }
  if (route === 'contracts') {
    return [
      { selector: '.contracts-header', prop: 'margin-top', delta: -100 },
      { selector: '.contract-info', prop: 'margin-top', delta: MOTION.routeHeaderOffset },
      { selector: '.contracts-actions', prop: 'margin-top', delta: 180 },
      { selector: '.contracts-pager--prev', prop: 'opacity', delay: phase === 'enter' ? 100 : 0 },
      { selector: '.contracts-pager--next', prop: 'opacity', delay: phase === 'enter' ? 100 : 0 },
    ];
  }
  if (route === 'potential') {
    return [
      { selector: '.potential-header', prop: 'margin-top', delta: MOTION.routeHeaderOffset },
      { selector: '.potential-info', prop: 'margin-top', delta: MOTION.routeHeaderOffset },
      { selector: '.potential-node-position:nth-child(odd)', prop: 'margin-left', delta: -MOTION.routeSideOffset },
      { selector: '.potential-node-position:nth-child(even)', prop: 'margin-left', delta: MOTION.routeSideOffset },
      { selector: '.potential-detail', prop: 'margin-left', delta: MOTION.routeSideOffset },
    ];
  }
  if (route === 'treasure') {
    return [
      { selector: '.treasure-header', prop: 'margin-top', delta: MOTION.routeHeaderOffset },
      { selector: '.treasure-info', prop: 'margin-top', delta: MOTION.routeHeaderOffset },
      { selector: '.treasure-reels', prop: 'opacity' },
      { selector: '.treasure-draw--single', prop: 'margin-top', delta: MOTION.routeSideOffset },
      { selector: '.treasure-draw--ten', prop: 'margin-top', delta: MOTION.routeSideOffset },
    ];
  }
  return [
    { selector: '.contract-back', prop: 'margin-top', delta: -80 },
    { selector: '.prep-depart', prop: 'margin-top', delta: 190 },
    { selector: '.prep-panel--gear', prop: 'margin-left', delta: -MOTION.routeSideOffset },
    { selector: '.prep-panel--tools', prop: 'margin-left', delta: -MOTION.routeSideOffset },
    { selector: '.pop-potential-entry', prop: 'margin-left', delta: -MOTION.routeSideOffset },
    { selector: '.prep-summary', prop: 'margin-right', delta: -MOTION.routeSideOffset },
  ];
}

function buildContractTrackRollSpec(phase: 'enter' | 'leave', direction: RouteDirection): RouteSlideSpec {
  const delta = phase === 'enter'
    ? (direction === 'forward' ? MOTION.routeRailOffset : -MOTION.routeRailOffset)
    : (direction === 'forward' ? -MOTION.routeRailOffset : MOTION.routeRailOffset);
  return {
    selector: '.contracts-track',
    prop: 'margin-left',
    delta,
    duration: phase === 'enter' ? MOTION.routeRailEnter.duration : MOTION.routeLeave.duration,
    easing: phase === 'enter' ? MOTION.routeRailEnter.easing : MOTION.routeLeave.easing,
  };
}

export function createRouteMotion(
  { slot, win, reducedMotion }: Pick<GuideView, 'slot' | 'win' | 'reducedMotion'>,
  isDisposed: () => boolean,
  isCurrentRoute: (runId: number) => boolean,
) {
  let activeTrackRollHandle: TweenHandle | null = null;
  const activeSpatialHandles = new Set<{ el: HTMLElement; prop: RouteSlideSpec['prop']; handle: TweenHandle }>();

  function clearContractTrackInlineStyles(): void {
    const track = slot('contracts').querySelector<HTMLElement>('.contracts-track');
    if (!track) return;
    track.style.removeProperty('margin-left');
    track.style.removeProperty('opacity');
  }

  function clearRouteInlineStyles(route: SpatialRoute): void {
    const container = slot(route);
    for (const spec of routeSlideSpecs(route, 'enter', 'forward')) {
      for (const el of container.querySelectorAll<HTMLElement>(spec.selector)) {
        el.style.removeProperty(spec.prop);
        el.style.removeProperty('opacity');
      }
    }
    if (route === 'contracts') clearContractTrackInlineStyles();
  }

  function readCurrentRouteValue(el: HTMLElement, prop: string, fallback: string): string {
    const inline = el.style.getPropertyValue(prop).trim();
    if (inline) return inline;
    const computed = win.getComputedStyle(el).getPropertyValue(prop).trim();
    return computed && computed !== 'auto' ? computed : fallback;
  }

  function animateRouteSlideSpec(
    el: HTMLElement,
    spec: RouteSlideSpec,
    phase: 'enter' | 'leave',
    fromCurrent: boolean,
    fitMs?: number,
  ): { el: HTMLElement; prop: RouteSlideSpec['prop']; handle: TweenHandle } {
    if (!fromCurrent) {
      el.style.removeProperty(spec.prop);
      el.style.removeProperty('opacity');
    }
    const timing = phase === 'enter' ? MOTION.routeEnter : MOTION.routeLeave;
    const baseDuration = spec.duration ?? timing.duration;
    const baseDelay = spec.delay ?? 0;
    const rate = fitMs === undefined ? 1 : Math.max(1, (baseDuration + baseDelay) / fitMs);
    const duration = baseDuration / rate;
    const delay = spec.delay === undefined ? undefined : baseDelay / rate;
    const easing = spec.easing ?? timing.easing;
    const restingOpacity = (el as HTMLButtonElement).disabled ? '0.45' : '1';
    const defaultFromOpacity = phase === 'enter' ? '0' : restingOpacity;
    const fromOpacity = fromCurrent
      ? readCurrentRouteValue(el, 'opacity', defaultFromOpacity)
      : defaultFromOpacity;
    const toOpacity = phase === 'enter' ? restingOpacity : '0';
    if (spec.prop === 'opacity') {
      const end = { opacity: toOpacity };
      const handle = tweenFrames(el, ['opacity'], [
        { opacity: fromOpacity, easing },
        end,
      ], { channel: 'route-slide', duration, delay, end });
      return { el, prop: spec.prop, handle };
    }
    const position = (amount: number) => spec.axis === 'y' ? `0px ${amount}px`
      : spec.axis === 'x' ? `${amount}px 0px` : `${amount}px`;
    const defaultFromVal = position(phase === 'enter' ? spec.delta ?? 0 : 0);
    const measured = fromCurrent
      ? readCurrentRouteValue(el, spec.prop, defaultFromVal)
      : defaultFromVal;
    const fromVal = spec.prop === 'translate' && measured === 'none' ? position(0) : measured;
    const toVal = position(phase === 'enter' ? 0 : spec.delta ?? 0);
    const end = { [spec.prop]: toVal, opacity: toOpacity };
    const handle = tweenFrames(el, [spec.prop, 'opacity'], [
      { [spec.prop]: fromVal, opacity: fromOpacity, easing },
      end,
    ], { channel: 'route-slide', duration, delay, end });
    return { el, prop: spec.prop, handle };
  }

  async function animateContractTrackRoll(
    phase: 'enter' | 'leave',
    direction: RouteDirection,
    shouldContinue: () => boolean,
    fromCurrent = phase === 'leave',
  ): Promise<boolean> {
    if (reducedMotion()) return true;
    const spec = buildContractTrackRollSpec(phase, direction);
    const track = slot('contracts').querySelector<HTMLElement>(spec.selector);
    if (!track) return true;
    const entry = animateRouteSlideSpec(track, spec, phase, fromCurrent);
    activeTrackRollHandle = entry.handle;
    const completed = await entry.handle.finished;
    if (activeTrackRollHandle === entry.handle) activeTrackRollHandle = null;
    if (isDisposed() || !shouldContinue()) return false;
    if (phase === 'enter') clearContractTrackInlineStyles();
    return completed;
  }

  async function animateRouteElements(
    route: SpatialRoute,
    phase: 'enter' | 'leave',
    direction: RouteDirection,
    runId: number,
    fromCurrent = phase === 'leave',
    fitMs?: number,
  ): Promise<boolean> {
    if (reducedMotion()) return true;
    const container = slot(route);
    const specs = routeSlideSpecs(route, phase, direction);
    const handles: Array<{ el: HTMLElement; prop: RouteSlideSpec['prop']; handle: TweenHandle }> = [];
    for (const spec of specs) {
      for (const el of container.querySelectorAll<HTMLElement>(spec.selector)) {
        const entry = animateRouteSlideSpec(el, spec, phase, fromCurrent, fitMs);
        handles.push(entry);
        activeSpatialHandles.add(entry);
      }
    }
    if (phase === 'enter') container.style.removeProperty('visibility');
    const trackRoll = route === 'contracts'
      ? animateContractTrackRoll(phase, direction, () => !isDisposed() && isCurrentRoute(runId), fromCurrent)
      : Promise.resolve(true);
    const [results, trackCompleted] = await Promise.all([
      Promise.all(handles.map(h => h.handle.finished)),
      trackRoll,
    ]);
    for (const entry of handles) activeSpatialHandles.delete(entry);
    if (isDisposed() || !isCurrentRoute(runId)) return false;
    if (phase === 'enter') clearRouteInlineStyles(route);
    return trackCompleted && results.every(Boolean);
  }

  function cancelTrackRoll() {
    activeTrackRollHandle?.cancel();
    activeTrackRollHandle = null;
  }

  function cancelRouteElements() {
    for (const entry of [...activeSpatialHandles]) {
      entry.handle.cancel();
      activeSpatialHandles.delete(entry);
    }
  }

  return {
    clearContractTrackInlineStyles, clearRouteInlineStyles, animateContractTrackRoll, animateRouteElements,
    cancelTrackRoll, cancelRouteElements,
  };
}
