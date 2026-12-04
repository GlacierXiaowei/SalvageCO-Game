import { RESULT_VFX, STAGE } from './tokens.ts';

export type ResultVfxOutcome = 'success' | 'rescue';

interface WaterCube {
  delay: number;
  age: number;
  life: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  drag: number;
  size: number;
  alpha: number;
  mainColor: string;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
}

interface ShockRing {
  delay: number;
  age: number;
  life: number;
  growTime: number;
  startRx: number;
  startRy: number;
  maxRx: number;
  maxRy: number;
  brickLen: number;
  brickThick: number;
  brickDepth: number;
  phaseOffset: number;
}

interface SquareParticle {
  delay: number;
  age: number;
  life: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  drag: number;
  size0: number;
  size1: number;
  color: string;
  alpha: number;
}

type Vec3 = readonly [number, number, number];
type CubeFace = { readonly verts: readonly [number, number, number, number]; readonly normal: Vec3 };

const CUBE_VERTS: readonly Vec3[] = [
  [-0.5, -0.5, 0.5],
  [0.5, -0.5, 0.5],
  [0.5, 0.5, 0.5],
  [-0.5, 0.5, 0.5],
  [-0.5, -0.5, -0.5],
  [0.5, -0.5, -0.5],
  [0.5, 0.5, -0.5],
  [-0.5, 0.5, -0.5],
];

const CUBE_FACES: readonly CubeFace[] = [
  { verts: [0, 1, 2, 3], normal: [0, 0, 1] },
  { verts: [5, 4, 7, 6], normal: [0, 0, -1] },
  { verts: [4, 5, 1, 0], normal: [0, -1, 0] },
  { verts: [3, 2, 6, 7], normal: [0, 1, 0] },
  { verts: [1, 5, 6, 2], normal: [1, 0, 0] },
  { verts: [4, 0, 3, 7], normal: [-1, 0, 0] },
];

// Top-left-front directional light in Canvas 2D space (+x right, +y down, +z toward viewer).
const LIGHT_3D: Vec3 = [-0.38, -0.82, 0.42];
const LIGHT_2D = [-0.42, -0.91] as const;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerpRange = (range: readonly [number, number], t: number) => range[0] + (range[1] - range[0]) * t;
const smoothstep = (t: number) => {
  const u = clamp01(t);
  return u * u * (3 - 2 * u);
};

function seeded(seed: number): () => number {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function rotatePoint(
  x: number,
  y: number,
  z: number,
  sx: number,
  cx: number,
  sy: number,
  cy: number,
  sz: number,
  cz: number,
): [number, number, number] {
  const y1 = y * cx - z * sx;
  const z1 = y * sx + z * cx;
  const x2 = x * cy + z1 * sy;
  const z2 = -x * sy + z1 * cy;
  return [x2 * cz - y1 * sz, x2 * sz + y1 * cz, z2];
}

function drawProjectedCube(
  ctx: CanvasRenderingContext2D,
  cube: WaterCube,
  size: number,
  alpha: number,
): void {
  if (size <= 0.5 || alpha <= 0.01) return;
  const sx = Math.sin(cube.rx), cx = Math.cos(cube.rx);
  const sy = Math.sin(cube.ry), cy = Math.cos(cube.ry);
  const sz = Math.sin(cube.rz), cz = Math.cos(cube.rz);

  const px: number[] = new Array(8);
  const py: number[] = new Array(8);
  for (let i = 0; i < 8; i++) {
    const [vx, vy, vz] = CUBE_VERTS[i];
    const [rx, ry] = rotatePoint(vx, vy, vz, sx, cx, sy, cy, sz, cz);
    px[i] = cube.x + rx * size;
    py[i] = cube.y + ry * size;
  }

  const visible: { face: CubeFace; lum: number }[] = [];
  for (let i = 0; i < CUBE_FACES.length; i++) {
    const face = CUBE_FACES[i];
    const [nx, ny, nz] = rotatePoint(
      face.normal[0], face.normal[1], face.normal[2],
      sx, cx, sy, cy, sz, cz,
    );
    if (nz <= 0.01) continue;
    const lum = nx * LIGHT_3D[0] + ny * LIGHT_3D[1] + nz * LIGHT_3D[2];
    visible.push({ face, lum });
  }
  visible.sort((a, b) => b.lum - a.lum);

  const { topHighlight, darkSide } = RESULT_VFX.success.palette;
  ctx.globalAlpha = alpha;
  ctx.lineWidth = 0.8;
  ctx.lineJoin = 'miter';

  for (let i = 0; i < visible.length; i++) {
    const { verts } = visible[i].face;
    const fill = visible.length === 1
      ? cube.mainColor
      : i === 0
        ? topHighlight
        : i === visible.length - 1 && visible.length >= 3
          ? darkSide
          : cube.mainColor;

    ctx.beginPath();
    ctx.moveTo(px[verts[0]], py[verts[0]]);
    ctx.lineTo(px[verts[1]], py[verts[1]]);
    ctx.lineTo(px[verts[2]], py[verts[2]]);
    ctx.lineTo(px[verts[3]], py[verts[3]]);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = fill;
    ctx.stroke();
  }
}

function drawShockBrick(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  angle: number,
  halfLen: number,
  halfThick: number,
  depth: number,
  alpha: number,
): void {
  if (halfLen <= 0.5 || halfThick <= 0.5 || alpha <= 0.01) return;
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);
  const px = cx + cosA * rx;
  const py = cy + sinA * ry;

  // Outward ellipse normal and unit tangent so bricks hug the shockwave perimeter tangentially.
  const nRawX = ry * cosA;
  const nRawY = rx * sinA;
  const nLen = Math.hypot(nRawX, nRawY) || 1;
  const nx = nRawX / nLen;
  const ny = nRawY / nLen;
  const tx = -ny;
  const ty = nx;

  const fx0 = px - tx * halfLen - nx * halfThick;
  const fy0 = py - ty * halfLen - ny * halfThick;
  const fx1 = px + tx * halfLen - nx * halfThick;
  const fy1 = py + ty * halfLen - ny * halfThick;
  const fx2 = px + tx * halfLen + nx * halfThick;
  const fy2 = py + ty * halfLen + ny * halfThick;
  const fx3 = px - tx * halfLen + nx * halfThick;
  const fy3 = py - ty * halfLen + ny * halfThick;

  const ex = depth * 0.44;
  const ey = -depth * 0.46;
  const front: readonly [number, number][] = [
    [fx0, fy0],
    [fx1, fy1],
    [fx2, fy2],
    [fx3, fy3],
  ];
  const edgeNormals: readonly [number, number][] = [
    [-nx, -ny],
    [tx, ty],
    [nx, ny],
    [-tx, -ty],
  ];

  const { highlight, main, dark, outline } = RESULT_VFX.rescue.palette;
  ctx.globalAlpha = alpha;
  ctx.lineWidth = RESULT_VFX.rescue.outlineWidth;
  ctx.lineJoin = 'miter';
  ctx.strokeStyle = outline;

  for (let i = 0; i < 4; i++) {
    const [enx, eny] = edgeNormals[i];
    if (enx * ex + eny * ey <= 0.01) continue;
    const j = (i + 1) & 3;
    const a = front[i];
    const b = front[j];
    const lit = enx * LIGHT_2D[0] + eny * LIGHT_2D[1];
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.lineTo(b[0] + ex, b[1] + ey);
    ctx.lineTo(a[0] + ex, a[1] + ey);
    ctx.closePath();
    ctx.fillStyle = lit > 0.12 ? highlight : dark;
    ctx.fill();
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.moveTo(fx0, fy0);
  ctx.lineTo(fx1, fy1);
  ctx.lineTo(fx2, fy2);
  ctx.lineTo(fx3, fy3);
  ctx.closePath();
  ctx.fillStyle = main;
  ctx.fill();
  ctx.stroke();
}

export interface ResultVfxWindow {
  requestAnimationFrame(cb: FrameRequestCallback): number;
  cancelAnimationFrame(id: number): void;
  performance: { now(): number };
}

export interface DiveResultVfxController {
  trigger(outcome: ResultVfxOutcome, seed?: number): void;
  stop(): void;
  dispose(): void;
  isPlaying(): boolean;
}

/**
 * 结算页 2D UI 同平面体素特效控制器：
 * - 绑定在 .result-card 内部 1920x1080 <canvas class="result-vfx-canvas">；
 * - 所有体素块与方粒严格沿屏幕平面径向散开，最大行程由 d_max = v0 / drag 数学封顶在屏内。
 */
export function createDiveResultVfx(
  canvas: HTMLCanvasElement,
  win: ResultVfxWindow,
  reducedMotion: () => boolean,
): DiveResultVfxController {
  canvas.width = STAGE.width;
  canvas.height = STAGE.height;
  const ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
  if (!ctx) {
    return { trigger() {}, stop() {}, dispose() {}, isPlaying: () => false };
  }

  let rafId: number | undefined;
  let lastMs = 0;
  let shakeLeft = 0;
  let shakeElapsed = 0;
  let waterCubes: WaterCube[] = [];
  let shockRings: ShockRing[] = [];
  let particles: SquareParticle[] = [];

  function clearCanvas() {
    ctx!.setTransform(1, 0, 0, 1, 0, 0);
    ctx!.globalAlpha = 1;
    ctx!.clearRect(0, 0, STAGE.width, STAGE.height);
  }

  function stop() {
    if (rafId !== undefined) {
      win.cancelAnimationFrame(rafId);
      rafId = undefined;
    }
    shakeLeft = 0;
    shakeElapsed = 0;
    waterCubes = [];
    shockRings = [];
    particles = [];
    clearCanvas();
  }

  function spawnRadialParticle(
    a: number,
    startRx: number,
    startRy: number,
    endRx: number,
    endRy: number,
    drag: number,
    delay: number,
    life: number,
    size0: number,
    size1: number,
    color: string,
    alpha: number,
  ): SquareParticle {
    const cosA = Math.cos(a);
    const sinA = Math.sin(a);
    return {
      delay,
      age: 0,
      life,
      x: RESULT_VFX.centerX + cosA * startRx,
      y: RESULT_VFX.centerY + sinA * startRy,
      // d_max = v0 / drag guarantees exact radial ceiling at (endRx, endRy).
      vx: cosA * Math.max(0, endRx - startRx) * drag,
      vy: sinA * Math.max(0, endRy - startRy) * drag,
      drag,
      size0,
      size1,
      color,
      alpha,
    };
  }

  function buildSuccess(seed: number) {
    const cfg = RESULT_VFX.success;
    const rand = seeded(seed * 73 + 17);
    const total = cfg.outerCount + cfg.innerCount;
    for (let i = 0; i < total; i++) {
      const isOuter = i < cfg.outerCount;
      const ringIdx = isOuter ? i : i - cfg.outerCount;
      const ringTotal = isOuter ? cfg.outerCount : cfg.innerCount;
      const a = (ringIdx / ringTotal) * Math.PI * 2 + (isOuter ? 0 : Math.PI / ringTotal) + (rand() - 0.5) * 0.14;
      const startRy = lerpRange(isOuter ? cfg.outerStartR : cfg.innerStartR, rand());
      const startRx = startRy * cfg.startAspectX;
      const bandU = rand();
      const endRx = lerpRange(isOuter ? cfg.outerRxRange : cfg.innerRxRange, bandU);
      const endRy = lerpRange(isOuter ? cfg.outerRyRange : cfg.innerRyRange, bandU);
      const drag = lerpRange(isOuter ? cfg.outerDragRange : cfg.innerDragRange, rand());
      const cosA = Math.cos(a);
      const sinA = Math.sin(a);
      waterCubes.push({
        delay: isOuter ? rand() * cfg.outerDelayMax : lerpRange(cfg.innerDelayRange, rand()),
        age: 0,
        life: lerpRange(isOuter ? cfg.outerLifeRange : cfg.innerLifeRange, rand()),
        x: RESULT_VFX.centerX + cosA * startRx,
        y: RESULT_VFX.centerY + sinA * startRy,
        vx: cosA * Math.max(0, endRx - startRx) * drag,
        vy: sinA * Math.max(0, endRy - startRy) * drag,
        drag,
        size: lerpRange(isOuter ? cfg.outerSizeRange : cfg.innerSizeRange, rand()),
        alpha: lerpRange(cfg.alphaRange, rand()),
        mainColor: i % 2 === 0 ? cfg.palette.mainCyan : cfg.palette.mainSky,
        rx: 0.48 + (rand() - 0.5) * 0.65,
        ry: 0.54 + (rand() - 0.5) * 0.65,
        rz: rand() * Math.PI * 2,
        vrx: (rand() - 0.5) * cfg.tumbleSpeed,
        vry: (rand() - 0.5) * cfg.tumbleSpeed,
        vrz: (rand() - 0.5) * cfg.tumbleSpeed,
      });
    }

    for (let i = 0; i < cfg.particleCount; i++) {
      const a = (i / cfg.particleCount) * Math.PI * 2 + (rand() - 0.5) * 0.16;
      const fast = rand() < cfg.particleFastRatio;
      const startRy = lerp(18, 38, rand());
      const startRx = startRy * cfg.startAspectX;
      const bandU = rand();
      const endRx = lerpRange(fast ? cfg.particleFastRxRange : cfg.particleSlowRxRange, bandU);
      const endRy = lerpRange(fast ? cfg.particleFastRyRange : cfg.particleSlowRyRange, bandU);
      const color = i % 5 === 0
        ? cfg.palette.bubbleWhite
        : i % 3 === 0
          ? cfg.palette.topHighlight
          : i % 2 === 0
            ? cfg.palette.mainCyan
            : cfg.palette.mainSky;
      particles.push(spawnRadialParticle(
        a,
        startRx,
        startRy,
        endRx,
        endRy,
        lerpRange(cfg.particleDragRange, rand()),
        rand() * cfg.particleDelayMax,
        lerpRange(cfg.particleLifeRange, rand()),
        lerpRange(fast ? cfg.particleSize0Fast : cfg.particleSize0Slow, rand()),
        lerpRange(cfg.particleSize1, rand()),
        color,
        cfg.particleAlpha,
      ));
    }
  }

  function buildRescue(seed: number) {
    const cfg = RESULT_VFX.rescue;
    const rand = seeded(seed * 97 + 31);
    shockRings = cfg.rings.map((ring, idx) => ({
      delay: ring.delay,
      age: 0,
      life: ring.life,
      growTime: ring.growTime,
      startRx: ring.startRx,
      startRy: ring.startRy,
      maxRx: ring.maxRx,
      maxRy: ring.maxRy,
      brickLen: ring.brickLen,
      brickThick: ring.brickThick,
      brickDepth: ring.brickDepth,
      phaseOffset: idx === 1 ? Math.PI / cfg.ringBricks : 0,
    }));

    for (let i = 0; i < cfg.particleCount; i++) {
      const a = (i / cfg.particleCount) * Math.PI * 2 + (rand() - 0.5) * 0.14;
      const startRy = lerpRange(cfg.particleStartR, rand());
      const startRx = startRy * cfg.particleStartAspectX;
      const bandU = rand();
      const endRx = lerpRange(cfg.particleRxRange, bandU);
      const endRy = lerpRange(cfg.particleRyRange, bandU);
      const color = i % 6 === 0
        ? cfg.palette.shardWhite
        : i % 4 === 0
          ? cfg.palette.highlight
          : i % 2 === 0
            ? cfg.palette.main
            : cfg.palette.dark;
      particles.push(spawnRadialParticle(
        a,
        startRx,
        startRy,
        endRx,
        endRy,
        lerpRange(cfg.particleDragRange, rand()),
        (i % 4) * cfg.particleDelayStep,
        lerpRange(cfg.particleLifeRange, rand()),
        lerpRange(cfg.particleSize0Range, rand()),
        lerpRange(cfg.particleSize1Range, rand()),
        color,
        cfg.particleAlpha,
      ));
    }
    shakeLeft = RESULT_VFX.rescueShakeMs / 1000;
    shakeElapsed = 0;
  }

  function stepAndRender(nowMs: number) {
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastMs) / 1000));
    lastMs = nowMs;

    clearCanvas();
    ctx!.save();
    if (shakeLeft > 0) {
      shakeLeft = Math.max(0, shakeLeft - dt);
      shakeElapsed += dt;
      const shakeDur = RESULT_VFX.rescueShakeMs / 1000;
      const k = shakeDur > 0 ? (shakeLeft / shakeDur) ** 2 : 0;
      const sx = Math.sin(shakeElapsed * 76) * RESULT_VFX.rescueShakeAmpPx * k;
      const sy = Math.cos(shakeElapsed * 98) * RESULT_VFX.rescueShakeAmpPx * 0.75 * k;
      ctx!.translate(sx, sy);
    }

    let alive = 0;

    for (let i = waterCubes.length - 1; i >= 0; i--) {
      const c = waterCubes[i];
      if (c.delay > 0) {
        c.delay -= dt;
        alive++;
        continue;
      }
      c.age += dt;
      if (c.age >= c.life) {
        waterCubes.splice(i, 1);
        continue;
      }
      alive++;
      const decay = Math.exp(-c.drag * dt);
      const stepFactor = (1 - decay) / c.drag;
      c.x += c.vx * stepFactor;
      c.y += c.vy * stepFactor;
      c.vx *= decay;
      c.vy *= decay;
      c.rx += c.vrx * dt;
      c.ry += c.vry * dt;
      c.rz += c.vrz * dt;

      const grow = 1 - (1 - clamp01(c.age / RESULT_VFX.success.growTime)) ** 3;
      const fadeStart = c.life * RESULT_VFX.success.fadeStartRatio;
      const fade = 1 - smoothstep((c.age - fadeStart) / (c.life - fadeStart));
      drawProjectedCube(ctx!, c, c.size * grow * (0.45 + 0.55 * fade), c.alpha * fade);
    }

    const rCfg = RESULT_VFX.rescue;
    for (let i = shockRings.length - 1; i >= 0; i--) {
      const ring = shockRings[i];
      if (ring.delay > 0) {
        ring.delay -= dt;
        alive++;
        continue;
      }
      ring.age += dt;
      if (ring.age >= ring.life) {
        shockRings.splice(i, 1);
        continue;
      }
      alive++;
      const grow = 1 - (1 - clamp01(ring.age / ring.growTime)) ** 3;
      const rx = lerp(ring.startRx, ring.maxRx, grow);
      const ry = lerp(ring.startRy, ring.maxRy, grow);
      const fadeIn = clamp01(ring.age / rCfg.ringFadeInTime);
      const fadeStart = ring.growTime * rCfg.ringFadeStartRatio;
      const fadeOut = 1 - smoothstep((ring.age - fadeStart) / (ring.life - fadeStart));
      const scale = fadeIn * (0.35 + 0.65 * fadeOut);
      const alpha = fadeIn * fadeOut;

      for (let b = 0; b < rCfg.ringBricks; b++) {
        const angle = (b / rCfg.ringBricks) * Math.PI * 2 + ring.phaseOffset;
        const sizeJitter = 0.88 + 0.12 * ((b * 5 + i * 3) % 3);
        drawShockBrick(
          ctx!,
          RESULT_VFX.centerX,
          RESULT_VFX.centerY,
          rx,
          ry,
          angle,
          ring.brickLen * 0.5 * sizeJitter * scale,
          ring.brickThick * 0.5 * sizeJitter * scale,
          ring.brickDepth * scale,
          alpha,
        );
      }
    }

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      if (p.delay > 0) {
        p.delay -= dt;
        alive++;
        continue;
      }
      p.age += dt;
      if (p.age >= p.life) {
        particles.splice(i, 1);
        continue;
      }
      alive++;
      const decay = Math.exp(-p.drag * dt);
      const stepFactor = (1 - decay) / p.drag;
      p.x += p.vx * stepFactor;
      p.y += p.vy * stepFactor;
      p.vx *= decay;
      p.vy *= decay;

      const u = clamp01(p.age / p.life);
      const fadeIn = clamp01(p.age / 0.05);
      const alpha = p.alpha * fadeIn * (1 - u) ** 1.15;
      const size = lerp(p.size0, p.size1, u);
      ctx!.globalAlpha = alpha;
      ctx!.fillStyle = p.color;
      ctx!.fillRect(p.x - size * 0.5, p.y - size * 0.5, size, size);
    }

    ctx!.restore();

    if (alive > 0 || shakeLeft > 0) {
      rafId = win.requestAnimationFrame(stepAndRender);
    } else {
      rafId = undefined;
      clearCanvas();
    }
  }

  return {
    trigger(outcome: ResultVfxOutcome, seed = 1) {
      stop();
      if (reducedMotion()) return;
      if (outcome === 'success') buildSuccess(seed);
      else buildRescue(seed);
      lastMs = win.performance.now();
      rafId = win.requestAnimationFrame(stepAndRender);
    },
    stop,
    dispose: stop,
    isPlaying: () => rafId !== undefined,
  };
}
