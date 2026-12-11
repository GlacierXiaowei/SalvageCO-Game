import { SUB_DIVE } from '../../src/data/room-modules.ts';
import { TUNING } from '../../src/data/config.ts';
import { SHIP } from '../../src/data/ship.ts';
import { popDivePlate, popKeycap, vectorPath } from './components.ts';
import { createDiveMapLayer, deckPoint } from './dive-map-layer.ts';
import type { DiveMapFog } from './dive-map-fog.ts';
import type { GuideView, State } from './guide-view.ts';
import { EXPLORE_MAP_DECKS } from './registry.ts';
import { COLORS, DIVE_COLORS, DIVE_HUD as hud, DIVE_MAP_VIEW, STAGE } from './tokens.ts';

export interface WaypointProjection {
  x: number;
  y: number;
  offScreen: boolean;
  behind: boolean;
  distance: number;
}

/** 将 3D 目标投影到 2D 舞台坐标并判断是否出屏（不做路径规划，仅用于穿墙信标）。 */
export function projectWaypoint(
  pose: Pick<State, 'position' | 'yaw' | 'pitch'>,
  target: readonly number[],
  stageSize: { readonly width: number; readonly height: number } = STAGE,
): WaypointProjection {
  const { position, yaw, pitch } = pose;
  const dx = target[0] - position[0];
  const dy = target[1] - position[1];
  const dz = target[2] - position[2];
  const distance = Math.hypot(dx, dy, dz);
  const lateral = dx * Math.cos(yaw) + dz * Math.sin(yaw);
  const ahead = dx * Math.sin(yaw) - dz * Math.cos(yaw);
  const up = dy * Math.cos(pitch) - ahead * Math.sin(pitch);
  const forward = ahead * Math.cos(pitch) + dy * Math.sin(pitch);
  const halfHeight = Math.tan(TUNING.cameraFov * Math.PI / 360);
  const halfWidth = halfHeight * stageSize.width / stageSize.height;
  const halfW = stageSize.width / 2;
  const halfH = stageSize.height / 2;
  const behind = forward <= 0;

  if (!behind) {
    const ndcX = lateral / (forward * halfWidth);
    const ndcY = up / (forward * halfHeight);
    if (Math.abs(ndcX) <= 1 && Math.abs(ndcY) <= 1) {
      return {
        x: halfW * (1 + ndcX),
        y: halfH * (1 - ndcY),
        offScreen: false,
        behind: false,
        distance,
      };
    }
  }

  const rx = lateral / halfWidth;
  const ry = -up / halfHeight;
  const edgeMax = Math.max(Math.abs(rx), Math.abs(ry));
  if (edgeMax < hud.staminaEpsilon) {
    return { x: halfW, y: stageSize.height, offScreen: true, behind, distance };
  }
  return {
    x: halfW + (rx / edgeMax) * halfW,
    y: halfH + (ry / edgeMax) * halfH,
    offScreen: true,
    behind,
    distance,
  };
}

/** Project the extraction point through the same vertical FOV and aspect ratio as the dive camera. */
export function diveExitCue({
  position,
  yaw,
  pitch,
  extractionPoint,
}: Pick<State, 'position' | 'yaw' | 'pitch'> & { extractionPoint?: readonly [number, number, number] | null }) {
  const [xPos, depth, zPos] = position;
  const inHull = depth >= SHIP.bottom && depth <= SHIP.deck
    && Math.abs(xPos) <= SHIP.length / 2 && Math.abs(zPos) <= SHIP.width / 2;
  const { x0, x1, halfZ, height } = SHIP.bridge;
  const inBridge = depth > SHIP.deck && depth <= SHIP.deck + height
    && xPos >= x0 && xPos <= x1 && Math.abs(zPos) <= halfZ;
  if (inHull || inBridge || depth >= TUNING.surfaceY) return null;
  const target = extractionPoint ?? SUB_DIVE.extraction;
  const [dx, dy, dz] = target.map((v, i) => v - position[i]);
  const lateral = dx * Math.cos(yaw) + dz * Math.sin(yaw);
  const ahead = dx * Math.sin(yaw) - dz * Math.cos(yaw);
  const up = dy * Math.cos(pitch) - ahead * Math.sin(pitch);
  const forward = ahead * Math.cos(pitch) + dy * Math.sin(pitch);
  const halfHeight = Math.tan(TUNING.cameraFov * Math.PI / 360);
  const halfWidth = halfHeight * STAGE.width / STAGE.height;
  if (forward > 0 && Math.abs(lateral) <= forward * halfWidth && Math.abs(up) <= forward * halfHeight) return null;

  // A point directly behind the diver has no lateral sign. Use the lower edge for that case.
  const angle = Math.hypot(lateral, up) < hud.staminaEpsilon ? Math.PI / 2 : Math.atan2(-up, lateral);
  const [x, y] = [Math.cos(angle), Math.sin(angle)];
  const halfX = STAGE.width / 2, halfY = STAGE.height / 2;
  const scale = 1 / Math.max(Math.abs(x) / (halfX - hud.exitInsetX), Math.abs(y) / (halfY - hud.exitInsetY));
  let edgeX = halfX + x * scale;
  const edgeY = halfY + y * scale;
  const arrowRadius = hud.exitSize * Math.SQRT1_2;
  const timerLeft = hud.timerX - arrowRadius;
  const timerRight = hud.timerX + hud.timerWidth + arrowRadius;
  if (edgeY - arrowRadius < hud.timerY + hud.timerHeight && edgeX > timerLeft && edgeX < timerRight) {
    edgeX = edgeX < halfX ? timerLeft : timerRight;
  }
  return { x: edgeX, y: edgeY, rotation: angle + Math.PI / 2 };
}

export function createDiveMinimap({ uiCtx, rebuild, slot, show, el }: Pick<GuideView, 'uiCtx' | 'rebuild' | 'slot' | 'show' | 'el'>, fog: DiveMapFog) {
  rebuild('dive-minimap', 'map', map => {
    popDivePlate(uiCtx, map, hud.mapCut, DIVE_COLORS.map, COLORS.darkStroke);
    const content = el('div', 'dive-map-content');
    const regions = el('div', 'dive-map-regions');
    const legend = el('div', 'dive-map-legend');
    legend.append(el('span', 'dive-map-deck'), popKeycap(uiCtx, 'M', 'yellow'));
    const open = el('button', 'dive-minimap-open');
    open.type = 'button';
    open.dataset.uiAction = 'open-map';
    open.setAttribute('aria-label', '探索地图');
    open.setAttribute('aria-keyshortcuts', 'M');
    content.append(regions, legend, open);
    map.append(content);
  });
  const map = slot('dive-minimap');
  const regions = map.querySelector<HTMLElement>('.dive-map-regions')!;
  const layer = createDiveMapLayer(uiCtx, regions, 'mini', fog);
  const legend = map.querySelector<HTMLElement>('.dive-map-legend')!;
  const deck = map.querySelector<HTMLElement>('.dive-map-deck')!;
  const exit = slot('dive-exit');
  uiCtx.draw(exit, () => ({
    stroke: hud.exitStroke,
    markup: vectorPath(hud.exitPath, COLORS.hazardYellow, COLORS.ink, hud.exitStroke),
  }));
  let lastPoseKey = '';

  return (state: State | null) => {
    if (!state) { layer.hide(); return; }
    const { chart, position, yaw, pitch } = state;
    const mid = hud.mapSize / 2;
    if (chart?.explored.length) {
      const art = EXPLORE_MAP_DECKS[chart.deck];
      const factor = hud.mapSize / (DIVE_MAP_VIEW.miniSpanMeters * art.scale);
      const point = deckPoint(chart.deck, position[0], position[2]);
      layer.sync(state, chart, chart.deck);
      layer.paint(state, chart, chart.deck, factor, mid - point.x * factor, mid - point.y * factor);
      const label = chart.onDeck ? art.label : '';
      if (deck.textContent !== label) deck.textContent = label;
      legend.hidden = false;
    } else {
      layer.paintEmpty(mid, mid, yaw);
      legend.hidden = true;
    }
    const exitKey = state.extractionPoint ? state.extractionPoint.join(',') : '';
    const poseKey = `${position[0]}|${position[1]}|${position[2]}|${yaw}|${pitch}|${exitKey}`;
    if (poseKey === lastPoseKey) return;
    lastPoseKey = poseKey;

    const cue = diveExitCue(state);
    show('dive-exit', cue !== null);
    if (cue) {
      exit.style.left = cue.x + 'px';
      exit.style.top = cue.y + 'px';
      exit.style.transform = `translate(-50%, -50%) rotate(${cue.rotation}rad)`;
    }
  };
}
