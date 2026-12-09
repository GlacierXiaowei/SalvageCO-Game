import {
  buildModalPinKeyframes,
  buildModalPinLeaveKeyframes,
  computePinLeaveTarget,
  readPinOrigin,
  readPinScale,
  type PinOrigin,
  type PopMotionController,
} from './pop-motion.ts';
import { MOTION, STAGE } from './tokens.ts';
import { cancelTweens, tweenFrames, tweenTo } from './tween.ts';

export interface PanelMotionTarget {
  readonly host: HTMLElement;
  readonly motionTarget: HTMLElement;
  readonly interactionTarget?: HTMLElement;
  readonly scrim?: HTMLElement;
  readonly stageElement?: HTMLElement | null;
  readonly panelTravel?: number;
  readonly balanceMargin?: boolean;
  readonly fromCurrent?: boolean;
  pinOrigin?: PinOrigin;
  revealTimer?: ReturnType<typeof setTimeout>;
}

export interface PanelMotionHooks {
  readonly isDisposed?: () => boolean;
  readonly reducedMotion: () => boolean;
  readonly popMotion?: PopMotionController;
  readonly onOpen?: () => void;
  readonly onPinLand?: () => void;
  readonly onSettled?: () => void;
}

function parsePx(raw: string, fallback: number): number {
  return raw && raw !== 'auto' ? Number.parseFloat(raw) || 0 : fallback;
}

export function readPanelMarginTop(target: HTMLElement): number {
  const computed = target.ownerDocument.defaultView?.getComputedStyle?.(target).getPropertyValue('margin-top');
  const raw = (computed && computed !== 'auto' ? computed : '')
    || target.style.getPropertyValue('margin-top')
    || '0';
  return Number.parseFloat(raw) || 0;
}

export function clearPinInline(pinButton: HTMLElement): void {
  pinButton.style.removeProperty('left');
  pinButton.style.removeProperty('top');
  pinButton.style.removeProperty('transform');
}

export function cancelPanelRevealTimer(target: PanelMotionTarget): void {
  if (target.revealTimer === undefined) return;
  clearTimeout(target.revealTimer);
  target.revealTimer = undefined;
}

/**
 * Prepares a panel host before mounting/unhiding so its first painted frame sits
 * at the offscreen start offset without flashing.
 */
export function preparePanelEnter(target: PanelMotionTarget): void {
  const { host, motionTarget, scrim } = target;
  const travel = target.panelTravel ?? STAGE.height;
  const balanceMargin = target.balanceMargin ?? true;
  const interactive = target.interactionTarget ?? motionTarget;
  const pinButton = motionTarget.querySelector<HTMLElement>('.pop-modal-pin-close');

  cancelPanelRevealTimer(target);
  delete host.dataset.pinShadow;
  host.classList.add('pop-modal-host');
  host.dataset.modalPhase = 'enter';
  host.dataset.modalReveal = 'hidden';
  if (pinButton) host.dataset.hasPinClose = 'true';
  else delete host.dataset.hasPinClose;
  interactive.inert = true;

  if (!target.fromCurrent) {
    tweenTo(motionTarget, { y: travel }, { mode: 'margin', balanceMargin, duration: 0 });
    if (scrim) tweenTo(scrim, { opacity: 0 }, { duration: 0 });
  }
}

/**
 * Runs Beat 1 (panel margin slide + Plan A pin-close slam), Beat 2 (content fade-in),
 * and Beat 3 (offset shadow pop-out). Interaction unlocks as soon as Beat 1 settles.
 */
export function startPanelEnter(target: PanelMotionTarget, hooks: PanelMotionHooks): void {
  const { host, motionTarget, scrim } = target;
  const travel = target.panelTravel ?? STAGE.height;
  const balanceMargin = target.balanceMargin ?? true;
  const interactive = target.interactionTarget ?? motionTarget;
  const pinButton = motionTarget.querySelector<HTMLElement>('.pop-modal-pin-close');
  const panelStartY = target.fromCurrent ? readPanelMarginTop(motionTarget) : travel;

  const slide = tweenTo(motionTarget, { y: 0 }, {
    mode: 'margin',
    balanceMargin,
    ...MOTION.modalEnter,
  });
  if (scrim) tweenTo(scrim, { opacity: 1 }, MOTION.scrimEnter);

  if (pinButton) {
    const origin = target.pinOrigin ?? readPinOrigin(pinButton);
    target.pinOrigin = origin;
    let fromPose: {
      readonly panelStartY: number;
      readonly startScreenX: number;
      readonly startScreenY: number;
      readonly startScale: number;
    } | undefined;

    if (target.fromCurrent) {
      cancelTweens(pinButton, 'pin');
      const style = pinButton.ownerDocument.defaultView?.getComputedStyle?.(pinButton);
      const inlineLeft = pinButton.style.getPropertyValue('left');
      const inlineTop = pinButton.style.getPropertyValue('top');
      if (inlineLeft || inlineTop) {
        const startLeft = parsePx(inlineLeft || style?.getPropertyValue('left') || '', origin.x);
        const startTop = parsePx(inlineTop || style?.getPropertyValue('top') || '', origin.y);
        fromPose = {
          panelStartY,
          startScreenX: startLeft - origin.x,
          startScreenY: (startTop - origin.y) + panelStartY,
          startScale: readPinScale(pinButton),
        };
      } else {
        const ratio = travel > 0 ? Math.max(0, Math.min(1, panelStartY / travel)) : 0;
        fromPose = {
          panelStartY,
          startScreenX: MOTION.modalPin.dx * ratio,
          startScreenY: MOTION.modalPin.dy * ratio,
          startScale: 1 + (MOTION.modalPin.scale - 1) * ratio,
        };
      }
    }

    const pinTween = tweenFrames(
      pinButton,
      ['left', 'top', 'transform'],
      buildModalPinKeyframes(MOTION.modalPin.samples, travel, origin, fromPose),
      {
        channel: 'pin',
        duration: MOTION.modalEnter.duration,
        easing: 'linear',
      },
    );
    void pinTween.finished.then(completed => {
      if (completed && host.dataset.modalPhase === 'enter') clearPinInline(pinButton);
    });
  }

  const canAnimate = typeof motionTarget.animate === 'function' && !hooks.reducedMotion();

  if (!canAnimate) {
    if (pinButton) {
      cancelTweens(pinButton, 'pin');
      clearPinInline(pinButton);
      hooks.onPinLand?.();
    }
    host.dataset.modalPhase = 'open';
    interactive.inert = false;
    hooks.onOpen?.();
    host.dataset.modalReveal = 'settled';
    hooks.popMotion?.syncHover(motionTarget);
    hooks.onSettled?.();
    return;
  }

  void slide.finished.then(completed => {
    if (!completed || hooks.isDisposed?.() || host.dataset.modalPhase !== 'enter') return;
    if (pinButton) {
      cancelTweens(pinButton, 'pin');
      clearPinInline(pinButton);
      hooks.onPinLand?.();
    }
    host.dataset.modalPhase = 'open';
    interactive.inert = false;
    hooks.onOpen?.();

    if (hooks.reducedMotion()) {
      host.dataset.modalReveal = 'settled';
      hooks.popMotion?.syncHover(motionTarget);
      hooks.onSettled?.();
      return;
    }

    host.dataset.modalReveal = 'content';
    target.revealTimer = setTimeout(() => {
      if (hooks.isDisposed?.() || host.dataset.modalPhase !== 'open') return;
      host.dataset.modalReveal = 'shadow';
      target.revealTimer = setTimeout(() => {
        target.revealTimer = undefined;
        if (hooks.isDisposed?.() || host.dataset.modalPhase !== 'open') return;
        host.dataset.modalReveal = 'settled';
        hooks.popMotion?.syncHover(motionTarget);
        hooks.onSettled?.();
      }, MOTION.modalShadowMs);
    }, MOTION.modalRevealMs);
  });
}

/**
 * Interruptibly folds content/shadows (95ms, or 0ms if interrupting Beat 1 enter)
 * and slides the panel offscreen while peeling the pin-close button up-right.
 */
export function leavePanelMotion(
  target: PanelMotionTarget,
  hooks: Pick<PanelMotionHooks, 'reducedMotion' | 'popMotion'>,
  finish?: () => void,
): Promise<boolean> {
  const { host, motionTarget, scrim } = target;
  const travel = target.panelTravel ?? STAGE.height;
  const balanceMargin = target.balanceMargin ?? true;
  const interactive = target.interactionTarget ?? motionTarget;
  const wasEntering = host.dataset.modalPhase === 'enter';
  const delay = wasEntering ? 0 : MOTION.modalFoldMs;

  cancelPanelRevealTimer(target);
  hooks.popMotion?.resetScope(motionTarget);
  if (wasEntering) host.dataset.pinShadow = 'hidden';
  host.classList.add('pop-modal-host');
  host.dataset.modalPhase = 'leave';
  host.dataset.modalReveal = 'hidden';
  interactive.inert = true;

  cancelTweens(motionTarget);
  const panelStartY = readPanelMarginTop(motionTarget);
  const slide = tweenTo(motionTarget, { y: travel }, {
    mode: 'margin',
    balanceMargin,
    ...MOTION.modalLeave,
    delay,
  });
  const fade = scrim ? tweenTo(scrim, { opacity: 0 }, { ...MOTION.modalLeave, delay }) : undefined;

  const pinButton = motionTarget.querySelector<HTMLElement>('.pop-modal-pin-close');
  if (pinButton && !hooks.reducedMotion()) {
    cancelTweens(pinButton, 'pin');
    const origin = target.pinOrigin ?? readPinOrigin(pinButton);
    const style = pinButton.ownerDocument.defaultView?.getComputedStyle?.(pinButton);
    const startLeft = parsePx(pinButton.style.getPropertyValue('left') || style?.getPropertyValue('left') || '', origin.x);
    const startTop = parsePx(pinButton.style.getPropertyValue('top') || style?.getPropertyValue('top') || '', origin.y);
    const startScale = readPinScale(pinButton);
    const endScale = Math.max(startScale, MOTION.modalPinLeave.scale);
    const startScreenX = startLeft - origin.x;
    const startScreenY = (startTop - origin.y) + panelStartY;
    const leaveTarget = computePinLeaveTarget(
      pinButton,
      target.stageElement ?? null,
      startScreenX,
      startScreenY,
      startScale,
      endScale,
    );
    const leaveFrames = buildModalPinLeaveKeyframes({
      origin,
      startLeft,
      startTop,
      startScale,
      panelStartY,
      endScreenX: leaveTarget.dx,
      endScreenY: leaveTarget.dy,
      endScale,
      panelTravel: travel,
    });
    tweenFrames(pinButton, ['left', 'top', 'transform'], leaveFrames, {
      channel: 'pin',
      duration: MOTION.modalLeave.duration,
      easing: 'linear',
      delay,
    });
  }

  if (typeof motionTarget.animate !== 'function' || hooks.reducedMotion()) {
    finish?.();
    return Promise.resolve(true);
  }

  return Promise.all([slide.finished, fade?.finished ?? Promise.resolve(true)]).then(([slid, faded]) => {
    if (slid && faded) finish?.();
    return slid && faded;
  });
}

export function resetPanelMotion(target: PanelMotionTarget, popMotion?: PopMotionController): void {
  const { host, motionTarget, scrim } = target;
  const interactive = target.interactionTarget ?? motionTarget;
  cancelPanelRevealTimer(target);
  popMotion?.resetScope(motionTarget);
  const pinButton = motionTarget.querySelector<HTMLElement>('.pop-modal-pin-close');
  if (pinButton) {
    cancelTweens(pinButton);
    clearPinInline(pinButton);
  }
  cancelTweens(motionTarget);
  if (scrim) cancelTweens(scrim);
  motionTarget.style.removeProperty('margin-top');
  motionTarget.style.removeProperty('margin-bottom');
  delete host.dataset.modalPhase;
  delete host.dataset.modalReveal;
  delete host.dataset.pinShadow;
  delete host.dataset.hasPinClose;
  interactive.inert = false;
  target.pinOrigin = undefined;
}
