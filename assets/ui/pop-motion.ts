import { MOTION, STAGE } from './tokens.ts';
import { cancelTweens, tweenTo } from './tween.ts';

interface ButtonState {
  hovered: boolean;
  pressed: boolean;
  active: boolean;
  returning: boolean;
  token: number;
}

export interface PopMotionOptions {
  readonly isLocked?: () => boolean;
  readonly reducedMotion?: () => boolean;
  readonly onPress?: (button: HTMLButtonElement) => void;
  readonly onRelease?: (button: HTMLButtonElement) => void;
}

export interface PopMotionController {
  syncHover(scope: ParentNode): void;
  resetScope(scope: ParentNode, force?: boolean): void;
  tapKey(button: HTMLButtonElement): void;
  pressKey(button: HTMLButtonElement, code: string, onActivate: () => void): void;
  dispose(): void;
}

const CHANNEL = 'pop-button';
const LAYERED_SELECTOR = 'button[data-pop-layered="true"], .hub-profile-open';
const KEY_PRESSED_CLASS = 'is-key-pressed';
const POP_PRESSED_CLASS = 'is-pop-pressed';

function directChild(button: HTMLElement, className: string): HTMLElement | undefined {
  for (const child of button.children) {
    if (child.classList?.contains(className)) return child as HTMLElement;
  }
  return undefined;
}

function resolveLayeredHost(button: HTMLButtonElement): HTMLElement | null {
  if (button.dataset.popLayered === 'true') return button;
  if (button.classList?.contains('hub-profile-open')) {
    return button.closest?.<HTMLElement>('.hub-profile--badge[data-pop-layered="true"]') ?? null;
  }
  return null;
}

function layeredParts(button: HTMLButtonElement): { host: HTMLElement; face: HTMLElement; shadow: HTMLElement } | null {
  const host = resolveLayeredHost(button);
  if (!host) return null;
  const face = directChild(host, 'pop-face');
  const shadow = directChild(host, 'pop-shadow');
  return face && shadow ? { host, face, shadow } : null;
}

function readOffset(button: HTMLButtonElement): number {
  const host = resolveLayeredHost(button) ?? button;
  const inline = host.style.getPropertyValue('--fx-offset').trim();
  const raw = inline
    || host.ownerDocument.defaultView?.getComputedStyle?.(host).getPropertyValue('--fx-offset').trim()
    || '0';
  return Number.parseFloat(raw) || 0;
}

function clearLayeredInline(face: HTMLElement, shadow: HTMLElement): void {
  face.style.removeProperty('left');
  face.style.removeProperty('top');
  shadow.style.removeProperty('margin-left');
  shadow.style.removeProperty('margin-top');
}

function parseCubicBezier(easing: string): readonly [number, number, number, number] {
  const match = /cubic-bezier\(\s*([^,]+),\s*([^,]+),\s*([^,]+),\s*([^)]+)\)/i.exec(easing);
  if (!match) return [0.22, 1, 0.36, 1];
  return [Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4])];
}

function bezierAxis(p1: number, p2: number, t: number): number {
  const inv = 1 - t;
  return 3 * inv * inv * t * p1 + 3 * inv * t * t * p2 + t * t * t;
}

function bezierSlope(p1: number, p2: number, t: number): number {
  const inv = 1 - t;
  return 3 * inv * inv * p1 + 6 * inv * t * (p2 - p1) + 3 * t * t * (1 - p2);
}

/** Evaluates y(u) along a normalized cubic-bezier easing curve for u in [0, 1]. */
export function sampleCubicBezier(easing: string, u: number): number {
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  const [x1, y1, x2, y2] = parseCubicBezier(easing);
  let lo = 0;
  let hi = 1;
  let t = u;
  for (let i = 0; i < 8; i++) {
    const x = bezierAxis(x1, x2, t) - u;
    if (Math.abs(x) < 1e-6) break;
    if (x < 0) lo = t;
    else hi = t;
    const dx = bezierSlope(x1, x2, t);
    t = Math.abs(dx) > 1e-6 ? t - x / dx : (lo + hi) / 2;
    if (t <= lo || t >= hi) t = (lo + hi) / 2;
  }
  return bezierAxis(y1, y2, t);
}

export interface PinOrigin {
  readonly x: number;
  readonly y: number;
}

/** Reads the resting CSS left/top origin (in unzoomed logical px) for a pin-close button. */
export function readPinOrigin(button: HTMLElement): PinOrigin {
  const style = button.ownerDocument.defaultView?.getComputedStyle?.(button);
  if (!style) return { x: 0, y: 0 };
  const parse = (raw: string) => (raw && raw !== 'auto' ? Number.parseFloat(raw) || 0 : 0);
  return { x: parse(style.getPropertyValue('left')), y: parse(style.getPropertyValue('top')) };
}

/** Reads the live numeric 2D scale on a pin-close button from computed or inline transform. */
export function readPinScale(button: HTMLElement): number {
  const view = button.ownerDocument.defaultView;
  const raw = (view?.getComputedStyle?.(button).getPropertyValue('transform') || button.style.getPropertyValue('transform')).trim();
  if (!raw || raw === 'none') return 1;
  const matrix = /^matrix\(\s*([^,]+),/i.exec(raw);
  if (matrix) return Number.parseFloat(matrix[1]) || 1;
  const scale = /^scale\(\s*([^,)]+)/i.exec(raw);
  return scale ? (Number.parseFloat(scale[1]) || 1) : 1;
}

/**
 * Computes the screen-space exit vector (dx, dy) from resting pin coordinates so the scaled
 * `×` icon ends with `1 - visibleRatio` (3/4) past the top edge of the 1920x1080 stage.
 */
export function computePinLeaveTarget(
  pinButton: HTMLElement,
  stageElement: HTMLElement | null,
  startScreenX: number,
  startScreenY: number,
  startScale: number,
  endScale: number,
): { readonly dx: number; readonly dy: number } {
  const stageRect = stageElement?.getBoundingClientRect();
  const pinRect = pinButton.getBoundingClientRect();
  if (!stageRect || stageRect.height <= 0 || pinRect.height <= 0) {
    return {
      dx: Math.max(startScreenX + 40, MOTION.modalPinLeave.dx),
      dy: Math.min(startScreenY - 80, MOTION.modalPinLeave.dy),
    };
  }
  const zoom = stageRect.height / STAGE.height;
  const currentCenterY = (pinRect.top + pinRect.height / 2 - stageRect.top) / zoom;
  const restingCenterY = currentCenterY - startScreenY;
  const iconHeight = (pinRect.height / zoom) / (startScale || 1);
  const scaledHeight = iconHeight * endScale;
  const targetCenterY = scaledHeight * (MOTION.modalPinLeave.visibleRatio - 0.5);
  const dy = Math.min(startScreenY - 60, Math.round(targetCenterY - restingCenterY));
  const dx = Math.max(startScreenX + 48, MOTION.modalPinLeave.dx, Math.round(Math.abs(dy) * 0.65));
  return { dx, dy };
}

export interface PinLeaveParams {
  readonly origin: PinOrigin;
  readonly startLeft: number;
  readonly startTop: number;
  readonly startScale: number;
  readonly panelStartY: number;
  readonly endScreenX: number;
  readonly endScreenY: number;
  readonly endScale?: number;
  readonly panelTravel?: number;
  readonly samples?: number;
}

/**
 * Samples local left/top + scale keyframes for pin-close exit:
 * peels off upward & rightward from its live pose (reverse of entrance slam) without riding
 * the dropping panel down, and continues seamlessly if Escape interrupts enter mid-flight.
 */
export function buildModalPinLeaveKeyframes(params: PinLeaveParams): Keyframe[] {
  const {
    origin,
    startLeft,
    startTop,
    startScale,
    panelStartY,
    endScreenX,
    endScreenY,
    endScale = Math.max(startScale, MOTION.modalPinLeave.scale),
    panelTravel = STAGE.height,
    samples = MOTION.modalPinLeave.samples,
  } = params;
  const panelEasing = MOTION.modalLeave.easing;
  const pinEasing = MOTION.modalPinLeave.easing;
  const startScreenX = startLeft - origin.x;
  const startScreenY = (startTop - origin.y) + panelStartY;
  const frames: Keyframe[] = [];
  for (let i = 0; i <= samples; i++) {
    const u = i / samples;
    const panelProgress = sampleCubicBezier(panelEasing, u);
    const pinProgress = sampleCubicBezier(pinEasing, u);
    const panelY = panelStartY + (panelTravel - panelStartY) * panelProgress;
    const screenX = startScreenX + (endScreenX - startScreenX) * pinProgress;
    const screenY = startScreenY + (endScreenY - startScreenY) * pinProgress;
    const localY = screenY - panelY;
    const currentScale = startScale + (endScale - startScale) * pinProgress;
    frames.push({
      offset: u,
      left: `${(origin.x + screenX).toFixed(2)}px`,
      top: `${(origin.y + localY).toFixed(2)}px`,
      transform: `scale(${currentScale.toFixed(4)})`,
    });
  }
  return frames;
}

export interface PinEnterStart {
  readonly panelStartY: number;
  readonly startScreenX: number;
  readonly startScreenY: number;
  readonly startScale: number;
}

/**
 * Samples local keyframes for Plan A pin-close collision:
 * compensates panelY(t) so the close button swoops diagonally in screen coordinates
 * from (dx, dy, scale) and lands flush at (0, 0, 1) on the exact frame the panel settles.
 * Passing `origin` drives `left`/`top` + `scale` in one main-thread effect locked to `panel`'s margin slide.
 */
export function buildModalPinKeyframes(
  samples = MOTION.modalPin.samples,
  panelTravel: number = STAGE.height,
  origin?: PinOrigin,
  from?: PinEnterStart,
): Keyframe[] {
  const { dx, dy, scale, easing } = MOTION.modalPin;
  const panelEasing = MOTION.modalEnter.easing;
  const startPanelY = from?.panelStartY ?? panelTravel;
  const startScreenX = from?.startScreenX ?? dx;
  const startScreenY = from?.startScreenY ?? dy;
  const startScale = from?.startScale ?? scale;
  const frames: Keyframe[] = [];
  for (let i = 0; i <= samples; i++) {
    const u = i / samples;
    const panelProgress = sampleCubicBezier(panelEasing, u);
    const pinProgress = sampleCubicBezier(easing, u);
    const panelY = startPanelY * (1 - panelProgress);
    const screenX = startScreenX * (1 - pinProgress);
    const screenY = startScreenY * (1 - pinProgress);
    const localY = screenY - panelY;
    const currentScale = 1 + (startScale - 1) * (1 - pinProgress);
    frames.push(origin ? {
      offset: u,
      left: `${(origin.x + screenX).toFixed(2)}px`,
      top: `${(origin.y + localY).toFixed(2)}px`,
      transform: `scale(${currentScale.toFixed(4)})`,
    } : {
      offset: u,
      transform: `translate(${screenX.toFixed(2)}px, ${localY.toFixed(2)}px) scale(${currentScale.toFixed(4)})`,
    });
  }
  return frames;
}

/**
 * Manages steady 4px hover lift, 70ms press-in, keyboard shortcut tap/press simulation,
 * and real-time interruption for all `button[data-pop-layered="true"]` controls.
 */
export function createPopMotion(root: ShadowRoot | HTMLElement, options: PopMotionOptions = {}): PopMotionController {
  const doc = root.ownerDocument;
  const win = doc.defaultView;
  const isLocked = options.isLocked ?? (() => false);
  const reducedMotion = options.reducedMotion
    ?? (() => win?.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true);

  const states = new WeakMap<HTMLButtonElement, ButtonState>();
  const tracked = new Set<HTMLButtonElement>();
  const cancelKeys = new Set<() => void>();
  let activeKeyCode: string | null = null;
  let disposed = false;

  function stateOf(button: HTMLButtonElement): ButtonState {
    let state = states.get(button);
    if (!state) {
      state = { hovered: false, pressed: false, active: false, returning: false, token: 0 };
      states.set(button, state);
      tracked.add(button);
    }
    return state;
  }

  function isButtonInteractive(button: HTMLButtonElement): boolean {
    if (disposed || !button.isConnected || button.disabled || isLocked()) return false;
    if (button.closest?.('[inert]')) return false;
    const modal = button.closest?.<HTMLElement>('.pop-modal-host, .modal-stack-entry');
    if (!modal) return true;
    const phase = modal.dataset.modalPhase;
    const reveal = modal.dataset.modalReveal;
    return phase === 'open' && (!reveal || reveal === 'settled');
  }

  function stopButton(button: HTMLButtonElement, clearFlags = true): void {
    button.classList?.remove(KEY_PRESSED_CLASS);
    const state = states.get(button);
    if (state) {
      state.token++;
      state.active = false;
      state.returning = false;
      if (clearFlags) {
        state.hovered = false;
        state.pressed = false;
      }
    }
    const parts = layeredParts(button);
    if (!parts) return;
    parts.host.classList?.remove(POP_PRESSED_CLASS);
    cancelTweens(parts.face, CHANNEL);
    cancelTweens(parts.shadow, CHANNEL);
    clearLayeredInline(parts.face, parts.shadow);
  }

  function animateHover(button: HTMLButtonElement, state: ButtonState): void {
    const parts = layeredParts(button);
    if (!parts) return;
    parts.host.classList?.remove(POP_PRESSED_CLASS);
    state.token++;
    state.returning = false;
    if (reducedMotion() || !isButtonInteractive(button)) {
      state.active = false;
      cancelTweens(parts.face, CHANNEL);
      cancelTweens(parts.shadow, CHANNEL);
      clearLayeredInline(parts.face, parts.shadow);
      return;
    }
    state.active = true;
    const offset = readOffset(button);
    const travel = MOTION.hoverTravel;
    tweenTo(parts.face, { x: -travel, y: -travel }, {
      channel: CHANNEL, mode: 'offset', ...MOTION.hoverIn,
    });
    tweenTo(parts.shadow, { x: offset + travel, y: offset + travel }, {
      channel: CHANNEL, mode: 'margin', ...MOTION.hoverIn,
    });
  }

  function animateRest(button: HTMLButtonElement, state: ButtonState): void {
    const parts = layeredParts(button);
    if (!parts) return;
    parts.host.classList?.remove(POP_PRESSED_CLASS);
    const token = ++state.token;
    if (!state.active || reducedMotion() || !button.isConnected) {
      state.active = false;
      state.returning = false;
      cancelTweens(parts.face, CHANNEL);
      cancelTweens(parts.shadow, CHANNEL);
      clearLayeredInline(parts.face, parts.shadow);
      return;
    }
    state.returning = true;
    const offset = readOffset(button);
    const faceTween = tweenTo(parts.face, { x: 0, y: 0 }, {
      channel: CHANNEL, mode: 'offset', ...MOTION.hoverOut,
    });
    const shadowTween = tweenTo(parts.shadow, { x: offset, y: offset }, {
      channel: CHANNEL, mode: 'margin', ...MOTION.hoverOut,
    });
    void Promise.all([faceTween.finished, shadowTween.finished]).then(([faceDone, shadowDone]) => {
      if (!faceDone || !shadowDone || state.token !== token) return;
      state.active = false;
      state.returning = false;
      if (!state.hovered && !state.pressed) clearLayeredInline(parts.face, parts.shadow);
    });
  }

  function animatePress(button: HTMLButtonElement, state: ButtonState): Promise<boolean> {
    const parts = layeredParts(button);
    if (!parts) return Promise.resolve(false);
    parts.host.classList?.add(POP_PRESSED_CLASS);
    state.token++;
    state.returning = false;
    if (reducedMotion() || !isButtonInteractive(button)) {
      state.active = false;
      cancelTweens(parts.face, CHANNEL);
      cancelTweens(parts.shadow, CHANNEL);
      clearLayeredInline(parts.face, parts.shadow);
      return Promise.resolve(true);
    }
    state.active = true;
    const offset = readOffset(button);
    const faceTween = tweenTo(parts.face, { x: offset, y: offset }, {
      channel: CHANNEL, mode: 'offset', ...MOTION.pressIn,
    });
    const shadowTween = tweenTo(parts.shadow, { x: offset, y: offset }, {
      channel: CHANNEL, mode: 'margin', ...MOTION.pressIn,
    });
    return Promise.all([faceTween.finished, shadowTween.finished]).then(([f, s]) => f && s);
  }

  function layeredButton(target: EventTarget | null): HTMLButtonElement | null {
    const element = target as Element | null;
    return element?.closest?.<HTMLButtonElement>(LAYERED_SELECTOR) ?? null;
  }

  const onPointerOver = (event: Event) => {
    const button = layeredButton(event.target);
    if (!button) return;
    const related = (event as PointerEvent).relatedTarget as Node | null;
    if (related && button.contains(related)) return;
    const state = stateOf(button);
    if (state.hovered) return;
    state.hovered = true;
    if (!state.pressed && isButtonInteractive(button)) animateHover(button, state);
  };

  const onPointerOut = (event: Event) => {
    const button = layeredButton(event.target);
    if (!button) return;
    const related = (event as PointerEvent).relatedTarget as Node | null;
    if (related && button.contains(related)) return;
    const state = states.get(button);
    if (!state || !state.hovered) return;
    state.hovered = false;
    if (!state.pressed) animateRest(button, state);
  };

  const onPointerDown = (event: Event) => {
    const pointer = event as PointerEvent;
    if (pointer.button !== undefined && pointer.button !== 0) return;
    const button = layeredButton(event.target);
    if (!button || !isButtonInteractive(button)) return;
    const state = stateOf(button);
    const wasPressed = state.pressed;
    state.hovered = true;
    state.pressed = true;
    if (!wasPressed) options.onPress?.(button);
    void animatePress(button, state);
  };

  const releasePressed = () => {
    for (const button of tracked) {
      const state = states.get(button);
      if (!state?.pressed) continue;
      state.pressed = false;
      options.onRelease?.(button);
      if (!button.isConnected) {
        stopButton(button);
        tracked.delete(button);
        continue;
      }
      if (state.hovered && isButtonInteractive(button)) animateHover(button, state);
      else animateRest(button, state);
    }
  };

  root.addEventListener('pointerover', onPointerOver);
  root.addEventListener('pointerout', onPointerOut);
  root.addEventListener('pointerdown', onPointerDown);
  doc.addEventListener('pointerup', releasePressed, true);
  doc.addEventListener('pointercancel', releasePressed, true);
  win?.addEventListener('blur', releasePressed);

  return {
    syncHover(scope) {
      if (disposed) return;
      for (const button of scope.querySelectorAll<HTMLButtonElement>(LAYERED_SELECTOR)) {
        const state = states.get(button);
        if (state?.hovered && !state.pressed && isButtonInteractive(button)) {
          animateHover(button, state);
        }
      }
    },
    resetScope(scope, force = true) {
      for (const button of scope.querySelectorAll<HTMLButtonElement>(LAYERED_SELECTOR)) {
        const state = states.get(button);
        if (!force && state?.returning && !state.hovered && !state.pressed) continue;
        stopButton(button, true);
      }
    },
    tapKey(button) {
      if (!isButtonInteractive(button)) return;
      options.onPress?.(button);
      if (reducedMotion()) {
        options.onRelease?.(button);
        return;
      }
      const state = stateOf(button);
      button.classList?.add(KEY_PRESSED_CLASS);
      const pressDone = animatePress(button, state);
      const pressToken = state.token;
      void pressDone.then(completed => {
        button.classList?.remove(KEY_PRESSED_CLASS);
        if (!completed || disposed || !button.isConnected || state.token !== pressToken) return;
        options.onRelease?.(button);
        if (state.hovered && isButtonInteractive(button)) animateHover(button, state);
        else animateRest(button, state);
      });
    },
    pressKey(button, code, onActivate) {
      if (activeKeyCode === code) return;
      if (!isButtonInteractive(button)) {
        onActivate();
        return;
      }
      if (reducedMotion()) {
        options.onPress?.(button);
        options.onRelease?.(button);
        onActivate();
        return;
      }
      const state = stateOf(button);
      activeKeyCode = code;
      button.classList?.add(KEY_PRESSED_CLASS);
      options.onPress?.(button);
      const pressDone = animatePress(button, state);
      const pressToken = state.token;
      let settled = false;

      const cleanupListeners = () => {
        doc.removeEventListener('keyup', onKeyUp, true);
        win?.removeEventListener('blur', onCancel);
        cancelKeys.delete(onCancel);
      };

      const onCancel = () => {
        if (settled) return;
        settled = true;
        cleanupListeners();
        if (activeKeyCode === code) activeKeyCode = null;
        button.classList?.remove(KEY_PRESSED_CLASS);
        options.onRelease?.(button);
        if (button.isConnected && state.token === pressToken) animateRest(button, state);
      };

      const onKeyUp = (event: KeyboardEvent) => {
        if (event.code !== code || settled) return;
        settled = true;
        cleanupListeners();
        if (activeKeyCode === code) activeKeyCode = null;
        void pressDone.then(completed => {
          button.classList?.remove(KEY_PRESSED_CLASS);
          if (!completed || disposed || !button.isConnected || state.token !== pressToken || !isButtonInteractive(button)) return;
          options.onRelease?.(button);
          if (state.hovered) animateHover(button, state);
          else animateRest(button, state);
          onActivate();
        });
      };

      cancelKeys.add(onCancel);
      doc.addEventListener('keyup', onKeyUp, true);
      win?.addEventListener('blur', onCancel);
    },
    dispose() {
      disposed = true;
      for (const cancel of [...cancelKeys]) cancel();
      cancelKeys.clear();
      activeKeyCode = null;
      root.removeEventListener('pointerover', onPointerOver);
      root.removeEventListener('pointerout', onPointerOut);
      root.removeEventListener('pointerdown', onPointerDown);
      doc.removeEventListener('pointerup', releasePressed, true);
      doc.removeEventListener('pointercancel', releasePressed, true);
      win?.removeEventListener('blur', releasePressed);
      for (const button of tracked) stopButton(button, true);
      tracked.clear();
    },
  };
}
