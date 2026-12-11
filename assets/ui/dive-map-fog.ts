import { CHART_CLEAR_RADIUS, CHART_FOG_RADIUS, readChartMark, type Deck } from '../../src/logic/minimap.ts';
import { EXPLORE_MAP_DECKS } from './registry.ts';
import { DIVE_MAP_VIEW } from './tokens.ts';

type Stamp = { x: number; y: number; at: number };
type Area = { x: number; y: number; width: number; height: number };
type Listener = (image: HTMLCanvasElement, area: Area) => void;
type Floor = {
  art: HTMLImageElement;
  settled: CanvasRenderingContext2D;
  frame: CanvasRenderingContext2D;
  listeners: Set<Listener>;
  pending: Stamp[];
};

/** Shared by the HUD and the full map. Only dirty rectangles are composited during a reveal. */
export function createDiveMapFog(doc: Document, resolveUrl: (src: string) => string, isDisposed: () => boolean) {
  const win = doc.defaultView!;
  const floors = new Map<Deck, Floor>();
  const scale = DIVE_MAP_VIEW.fogRasterScale;
  const brushRadius = CHART_FOG_RADIUS * EXPLORE_MAP_DECKS.L0.scale * scale;
  const radius = Math.ceil(brushRadius);
  const brush = surface(radius * 2, radius * 2);
  if (!brush) return { sync() {}, watch() { return () => {}; } } as {
    sync(chart: { run: number; explored: readonly string[] }): void;
    watch(deck: Deck, draw: Listener): () => void;
  };
  const brushImage = brush.canvas;
  const gradient = brush.createRadialGradient(radius, radius, 0, radius, radius, brushRadius);
  gradient.addColorStop(CHART_CLEAR_RADIUS / CHART_FOG_RADIUS, '#fff');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  brush.fillStyle = gradient;
  brush.fillRect(0, 0, radius * 2, radius * 2);
  let run: number | undefined;
  let count = 0;
  let raf: number | null = null;

  function surface(width: number, height: number) {
    const canvas = doc.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas.getContext('2d');
  }

  function floorFor(deck: Deck) {
    let floor = floors.get(deck);
    if (!floor) {
      const map = EXPLORE_MAP_DECKS[deck];
      const art = doc.createElement('img');
      floor = {
        art,
        settled: surface(Math.ceil(map.width * scale), Math.ceil(map.height * scale))!,
        frame: surface(Math.ceil(map.width * scale), Math.ceil(map.height * scale))!,
        listeners: new Set(), pending: [],
      };
      floors.set(deck, floor);
      const loaded = floor;
      art.addEventListener('load', () => {
        if (!isDisposed()) render(loaded, full(loaded), win.performance.now());
      }, { once: true });
      art.src = resolveUrl(map.src);
    }
    return floor;
  }

  const full = (floor: Floor) => ({ x: 0, y: 0, width: floor.frame.canvas.width, height: floor.frame.canvas.height });
  function publish(floor: Floor, area: Area) {
    for (const draw of floor.listeners) draw(floor.frame.canvas, area);
  }

  function render(floor: Floor, area: Area, now: number) {
    const { art, frame, settled, pending } = floor;
    const { x, y, width, height } = area;
    if (!art.naturalWidth) return;
    frame.save();
    frame.beginPath();
    frame.rect(x, y, width, height);
    frame.clip();
    frame.clearRect(x, y, width, height);
    frame.drawImage(settled.canvas, x, y, width, height, x, y, width, height);
    for (const p of pending) {
      frame.globalAlpha = Math.min(1, Math.max(0, (now - p.at) / DIVE_MAP_VIEW.fogFadeMs));
      frame.drawImage(brushImage, p.x - radius, p.y - radius);
    }
    frame.globalAlpha = 1;
    frame.globalCompositeOperation = 'source-in';
    frame.drawImage(art, 0, 0, frame.canvas.width, frame.canvas.height);
    frame.restore();
    publish(floor, area);
  }

  function tick(now: number) {
    raf = null;
    if (isDisposed()) return;
    for (const floor of floors.values()) {
      if (!floor.pending.length) continue;
      const { frame, settled, pending } = floor;
      let left = frame.canvas.width, top = frame.canvas.height, right = 0, bottom = 0;
      for (const p of pending) {
        left = Math.min(left, p.x - radius);
        top = Math.min(top, p.y - radius);
        right = Math.max(right, p.x + radius);
        bottom = Math.max(bottom, p.y + radius);
      }
      const x = Math.max(0, left), y = Math.max(0, top);
      const width = Math.min(frame.canvas.width, right) - x, height = Math.min(frame.canvas.height, bottom) - y;
      floor.pending = pending.filter(p => {
        if (now - p.at < DIVE_MAP_VIEW.fogFadeMs) return true;
        settled.drawImage(brushImage, p.x - radius, p.y - radius);
        return false;
      });
      if (width <= 0 || height <= 0) continue;
      render(floor, { x, y, width, height }, now);
    }
    if ([...floors.values()].some(floor => floor.pending.length)) raf = win.requestAnimationFrame(tick);
  }

  function sync(chart: { run: number; explored: readonly string[] }) {
    const restarted = run !== chart.run;
    if (restarted) {
      run = chart.run;
      count = 0;
      for (const floor of floors.values()) {
        const area = full(floor);
        floor.pending = [];
        floor.settled.clearRect(0, 0, area.width, area.height);
        floor.frame.clearRect(0, 0, area.width, area.height);
        publish(floor, area);
      }
    }
    if (count === chart.explored.length) return;
    const animate = !restarted && !win.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const now = win.performance.now();
    for (; count < chart.explored.length; count++) {
      const mark = readChartMark(chart.explored[count]);
      if (!mark) continue;
      const map = EXPLORE_MAP_DECKS[mark.deck];
      floorFor(mark.deck).pending.push({
        x: Math.round((map.originX + mark.x * map.scale) * scale),
        y: Math.round((map.originY + mark.z * map.scale) * scale),
        at: now - (animate ? 0 : DIVE_MAP_VIEW.fogFadeMs),
      });
    }
    if (!animate && raf === null) tick(now);
    else if (raf === null) raf = win.requestAnimationFrame(tick);
  }

  function watch(deck: Deck, draw: Listener) {
    const floor = floorFor(deck);
    floor.listeners.add(draw);
    draw(floor.frame.canvas, full(floor));
    return () => { floor.listeners.delete(draw); };
  }

  return { sync, watch };
}

export type DiveMapFog = ReturnType<typeof createDiveMapFog>;
