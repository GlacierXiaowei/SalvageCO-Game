export interface TweenTarget {
  x?: number;
  y?: number;
  scale?: number;
  rotate?: number;
  opacity?: number;
  filter?: string;
}

export type TweenMode = 'offset' | 'margin' | 'transform';

export interface TweenTiming {
  duration: number;
  easing?: string;
  delay?: number;
  mode?: TweenMode;
  /** Keeps a flex-centered margin box the same height as y moves in margin mode. */
  balanceMargin?: boolean;
}

export interface TweenOptions extends TweenTiming {
  channel?: string;
}

export interface TweenFramesOptions extends TweenTiming {
  readonly channel?: string;
  readonly end?: Record<string, string>;
}

export interface TweenHandle {
  finished: Promise<boolean>;
  cancel(): void;
}

type Frame = Record<string, string>;
const xProperty = '--fx-tween-x';
const yProperty = '--fx-tween-y';
const positionProperties = {
  offset: ['left', 'top'],
  margin: ['margin-left', 'margin-top'],
  transform: [xProperty, yProperty],
} as const;
const keyframeNames: Record<string, string> = {
  'margin-left': 'marginLeft',
  'margin-right': 'marginRight',
  'margin-top': 'marginTop',
  'margin-bottom': 'marginBottom',
  'background-color': 'backgroundColor',
};
const defaultChannel = 'default';
const active = new WeakMap<HTMLElement, Map<string, TweenHandle>>();
const registered = new WeakSet<Window>();

function cssFrame({ x, y, scale, rotate, opacity, filter }: TweenTarget, mode: TweenMode, balanceMargin?: boolean): Frame {
  const [horizontal, vertical] = positionProperties[mode];
  const frame: Frame = {};
  if (x !== undefined) frame[horizontal] = `${x}px`;
  if (y !== undefined) frame[vertical] = `${y}px`;
  if (mode === 'margin' && balanceMargin && y !== undefined) frame['margin-bottom'] = `${-y}px`;
  if (scale !== undefined) frame.scale = String(scale);
  if (rotate !== undefined) frame.rotate = `${rotate}deg`;
  if (opacity !== undefined) frame.opacity = String(opacity);
  if (filter !== undefined) frame.filter = filter;
  return frame;
}

function writeFrame(el: HTMLElement, frame: Frame): void {
  for (const [property, value] of Object.entries(frame)) el.style.setProperty(property, value);
}

function animationAvailable(el: HTMLElement, properties: string[]): boolean {
  const view = el.ownerDocument.defaultView;
  const translates = properties.includes(xProperty) || properties.includes(yProperty);
  if (translates) {
    el.style.setProperty('translate', `var(${xProperty}, 0px) var(${yProperty}, 0px)`);
  }
  if (!view || typeof el.animate !== 'function' || view.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    return false;
  }
  if (translates && !registered.has(view)) {
    if (!view.CSS?.registerProperty) return false;
    for (const name of [xProperty, yProperty]) {
      view.CSS.registerProperty({ name, syntax: '<length>', inherits: false, initialValue: '0px' });
    }
    registered.add(view);
  }
  return true;
}

function readFrame(el: HTMLElement, properties: string[]): Frame {
  const style = el.ownerDocument.defaultView!.getComputedStyle(el);
  return Object.fromEntries(properties.map(property => {
    const value = style.getPropertyValue(property);
    // Relative offsets default to auto, which cannot interpolate to a length.
    return [property, (property === 'left' || property === 'top') && value === 'auto' ? '0px' : value];
  }));
}

const settled: TweenHandle = { finished: Promise.resolve(true), cancel() {} };

function play(
  el: HTMLElement,
  channel: string,
  properties: string[],
  frames: Keyframe[],
  timing: KeyframeAnimationOptions,
  end?: Frame,
): TweenHandle {
  const keyframes = frames.map(frame => Object.fromEntries(
    Object.entries(frame).map(([property, value]) => [keyframeNames[property] ?? property, value]),
  ));
  const animation = el.animate(keyframes, { ...timing, fill: 'both' });
  const channels = active.get(el) ?? new Map<string, TweenHandle>();
  let resolve!: (completed: boolean) => void;
  const finished = new Promise<boolean>(done => { resolve = done; });
  let handle: TweenHandle;

  function settle(completed: boolean, frame?: Frame) {
    // WAAPI rejects Animation.finished after cancel(), including our own cleanup.
    if (channels.get(channel) !== handle) return;
    if (frame) writeFrame(el, frame);
    channels.delete(channel);
    if (channels.size === 0) active.delete(el);
    animation.cancel();
    resolve(completed);
  }

  handle = {
    finished,
    cancel() { settle(false, readFrame(el, properties)); },
  };
  channels.set(channel, handle);
  active.set(el, channels);
  void animation.finished.then(() => settle(true, end), () => settle(false));
  return handle;
}

/**
 * Drives x/y in logical px. Offset mode requires a positioned element.
 * Reserve transform mode, rotation, scale and filter for graphics without text.
 * Give each property one channel;
 * separate channels on the same element can drive separate properties.
 */
export function tweenTo(el: HTMLElement, target: TweenTarget, options: TweenOptions): TweenHandle {
  const { channel = defaultChannel, duration, easing, delay, mode = 'offset', balanceMargin } = options;
  cancelTweens(el, channel);
  const end = cssFrame(target, mode, balanceMargin);
  const properties = Object.keys(end);
  if (!animationAvailable(el, properties) || (duration === 0 && !delay)) {
    writeFrame(el, end);
    return settled;
  }
  return play(el, channel, properties, [readFrame(el, properties), end], { duration, easing, delay }, end);
}

/**
 * Plays a pre-sampled multi-keyframe sequence through the shared tween registry
 * so mid-flight calls on the same `channel` or `cancelTweens` interrupt cleanly.
 */
export function tweenFrames(
  el: HTMLElement,
  properties: readonly string[],
  frames: Keyframe[],
  options: TweenFramesOptions,
): TweenHandle {
  const { channel = defaultChannel, duration, easing, delay, end } = options;
  cancelTweens(el, channel);
  if (!animationAvailable(el, [...properties]) || (duration === 0 && !delay)) {
    if (end) writeFrame(el, end);
    return settled;
  }
  return play(el, channel, [...properties], frames, { duration, easing, delay }, end);
}

/** Loops from the current pose through the two extrema and back. Duration is one full cycle. */
export function tweenFloat(
  el: HTMLElement,
  channel: string,
  range: readonly [TweenTarget, TweenTarget],
  options: TweenTiming,
): TweenHandle {
  cancelTweens(el, channel);
  const { duration, easing = 'ease-in-out', delay, mode = 'offset', balanceMargin } = options;
  const first = cssFrame(range[0], mode, balanceMargin);
  const second = cssFrame(range[1], mode, balanceMargin);
  const properties = Object.keys({ ...first, ...second });
  if (duration === 0 || !animationAvailable(el, properties)) return settled;
  const from = readFrame(el, properties);
  return play(el, channel, properties, [
    { ...from, easing },
    { ...from, ...first, offset: 1 / 4, easing },
    { ...from, ...second, offset: 3 / 4, easing },
    from,
  ], { duration, delay, iterations: Infinity });
}

export function cancelTweens(el: HTMLElement, channel?: string): void {
  const channels = active.get(el);
  if (channel !== undefined) channels?.get(channel)?.cancel();
  else channels?.forEach(tween => tween.cancel());
}
