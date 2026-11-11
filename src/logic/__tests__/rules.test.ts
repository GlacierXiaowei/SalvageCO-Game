import { describe, expect, it } from 'vitest';
import { ANTIQUE, CONTAINERS, CONTRACT_A, CONTAINER_LIMITS, ITEMS, PRICE_BANDS, type ContainerKind, type Quality } from '../../data/config.ts';
import { createRng, faceValue, itemsOf, plain, rollAppraisal, rollKind, rollLoot, trueValue } from '../loot.ts';
import { addItem, bagKg, bagValue, createBag, dropAt, loseAll, swapCheapest } from '../inventory.ts';
import { createOpening, stepOpening } from '../opening.ts';
import { speedFactor } from '../movement.ts';

const kinds = Object.keys(CONTAINERS) as ContainerKind[];

describe('loot data', () => {
  it('item prices sit inside their quality price band', () => {
    for (const it of Object.values(ITEMS)) {
      const [lo, hi] = PRICE_BANDS[it.quality];
      expect(it.price).toBeGreaterThanOrEqual(lo);
      expect(it.price).toBeLessThanOrEqual(hi);
    }
  });
  it('the first item table has 14 items, every quality is stocked, and antiques exist only from purple up', () => {
    expect(Object.keys(ITEMS)).toHaveLength(14);
    for (const q of Object.keys(PRICE_BANDS) as Quality[]) expect(itemsOf(q).length).toBeGreaterThan(0);
    const antiques = Object.values(ITEMS).filter(i => i.antique);
    expect(antiques).toHaveLength(6);
    for (const i of antiques) expect(['purple', 'gold', 'red']).toContain(i.quality);
    for (const [id, item] of Object.entries(ITEMS)) expect(item.id).toBe(id);
  });
  it('quality and count probabilities each sum to 100%', () => {
    for (const k of kinds) {
      expect(CONTAINERS[k].quality.reduce((s, c) => s + c.probability, 0)).toBeCloseTo(1, 10);
      expect(CONTAINERS[k].count.reduce((s, c) => s + c.probability, 0)).toBeCloseTo(1, 10);
    }
  });
  it('open times match the confirmed table', () => {
    const t = kinds.map((k) => CONTAINERS[k].seconds);
    expect(t).toEqual([0, 1.5, 2, 2, 3.5, 5, 5]);
  });
  it('only ruby container may yield 2 items; others fixed at 1', () => {
    for (const k of kinds) {
      const counts = CONTAINERS[k].count.map((c) => c.value);
      expect(counts).toEqual(k === 'ruby' ? [1, 2] : [1]);
    }
  });
  it('ruby container only drops gold or red', () => {
    expect(CONTAINERS.ruby.quality.map((c) => c.value).sort()).toEqual(['gold', 'red']);
  });
  it('A-tier gold/platinum totals respect the caps', () => {
    expect(CONTRACT_A.gold[1]).toBeLessThanOrEqual(CONTAINER_LIMITS.gold);
    expect(CONTRACT_A.bronze[1] + CONTRACT_A.gold[1]).toBeGreaterThan(0);
  });
});

describe('loot rolls', () => {
  it('ruby container: ~70% one item, ~30% two (seeded 20000 rolls)', () => {
    const rng = createRng(1);
    let two = 0;
    const N = 20000;
    for (let i = 0; i < N; i++) if (rollKind('ruby', rng).length === 2) two++;
    expect(two / N).toBeGreaterThan(0.28);
    expect(two / N).toBeLessThan(0.32);
  });
  it('platinum drops gold at 100%', () => {
    const rng = createRng(2);
    for (let i = 0; i < 2000; i++) {
      const loot = rollKind('platinum', rng);
      expect(loot).toHaveLength(1);
      expect(ITEMS[loot[0].id].quality).toBe('gold');
    }
  });
  it('quality frequencies track the table (safe: 15% red)', () => {
    const rng = createRng(3);
    let red = 0;
    const N = 20000;
    for (let i = 0; i < N; i++) if (ITEMS[rollKind('safe', rng)[0].id].quality === 'red') red++;
    expect(red / N).toBeGreaterThan(0.135);
    expect(red / N).toBeLessThan(0.165);
  });
  it('is reproducible by seed', () => {
    const a = createRng(9), b = createRng(9);
    expect(rollKind('ruby', a)).toEqual(rollKind('ruby', b));
  });
});

describe('antiques and appraisal', () => {
  it('face value is 1.5x the plain price; plain items sell at their fixed price', () => {
    expect(faceValue(plain('compass'))).toBe(25000);
    expect(trueValue(plain('compass'))).toBe(25000);
    expect(faceValue({ id: 'compass', antique: true })).toBe(37500);
    expect(trueValue({ id: 'compass', antique: true, appraisal: 2 })).toBe(75000);
    expect(trueValue({ id: 'compass', antique: true, appraisal: 0.5 })).toBe(18800);
  });
  it('appraisal bands sum to 100%, stay within 0.5-4x and average about 1.4x', () => {
    expect(ANTIQUE.appraisal.reduce((s, b) => s + b.probability, 0)).toBeCloseTo(1, 10);
    const rng = createRng(11);
    let sum = 0, loss = 0;
    const N = 40000;
    for (let i = 0; i < N; i++) {
      const m = rollAppraisal(rng);
      expect(m).toBeGreaterThanOrEqual(0.5);
      expect(m).toBeLessThanOrEqual(4);
      sum += m; if (m < 1) loss++;
    }
    expect(sum / N).toBeGreaterThan(1.3);
    expect(sum / N).toBeLessThan(1.5);
    expect(loss / N).toBeGreaterThan(0.27);
    expect(loss / N).toBeLessThan(0.33);
  });
  it('the hidden appraisal is fixed when the item is generated, not when it is sold', () => {
    const loot = rollLoot('red', createRng(5), 'only');
    expect(loot.antique).toBe(true);
    expect(trueValue(loot)).toBe(trueValue(loot));
    expect(rollLoot('red', createRng(5), 'only')).toEqual(loot);
  });
  it('safes drop only plain items, ruby chests only antiques, and antiques never drop below purple', () => {
    const rng = createRng(6);
    for (let i = 0; i < 3000; i++) {
      for (const loot of rollKind('safe', rng)) { expect(loot.antique).toBe(false); expect(loot.appraisal).toBe(1); }
      for (const loot of rollKind('ruby', rng)) { expect(loot.antique).toBe(true); expect(ITEMS[loot.id].antique).toBe(true); }
      for (const loot of rollKind('small', rng)) if (loot.antique) expect(['purple', 'gold']).toContain(ITEMS[loot.id].quality);
    }
  });
  it('in ordinary containers an antique version is a quarter as likely as the plain version', () => {
    const rng = createRng(7);
    let antique = 0;
    const N = 40000;
    for (let i = 0; i < N; i++) if (rollLoot('purple', rng).antique) antique++;
    // 紫色 4 种物品、其中 3 种有古董版：权重 3×0.25 / (4 + 3×0.25)。
    const expected = 0.75 / 4.75;
    expect(antique / N).toBeGreaterThan(expected - 0.012);
    expect(antique / N).toBeLessThan(expected + 0.012);
  });
  it('restricting a container to allowed qualities never yields anything else', () => {
    const rng = createRng(8);
    for (let i = 0; i < 3000; i++) {
      for (const loot of rollKind('small', rng, ['white', 'blue'])) expect(['white', 'blue']).toContain(ITEMS[loot.id].quality);
    }
  });
});

describe('inventory & load', () => {
  it('rejects the 9th item and leaves the bag unchanged', () => {
    const bag = createBag();
    for (let i = 0; i < 8; i++) expect(addItem(bag, plain('valve'))).toBe('ok');
    expect(addItem(bag, plain('ruby'))).toBe('full');
    expect(bag.items).toHaveLength(8);
  });
  it('sums kg and value; loseAll empties', () => {
    const bag = createBag();
    addItem(bag, plain('valve')); addItem(bag, plain('ruby'));
    expect(bagKg(bag)).toBeCloseTo(3.1);
    expect(bagValue(bag)).toBe(602500);
    loseAll(bag);
    expect(bag.items).toHaveLength(0);
  });
  it('swaps only for something worth more than the cheapest item, comparing antiques at face value', () => {
    const bag = createBag();
    addItem(bag, plain('silver')); addItem(bag, plain('watch')); addItem(bag, plain('coins'));
    expect(swapCheapest(bag, plain('watch'))).toBe(null);
    expect(bag.items.map(i => i.id)).toEqual(['silver', 'watch', 'coins']);
    expect(swapCheapest(bag, plain('valve'))!.id).toBe('watch');
    expect(bag.items.map(i => i.id)).toEqual(['silver', 'valve', 'coins']);
    // 古董罗盘的表面估价 37,500：即使隐藏倍率很低，也按表面估价比较。
    const poor = { id: 'compass', antique: true, appraisal: 0.5 } as const;
    expect(swapCheapest(bag, poor)!.id).toBe('valve');
    expect(swapCheapest(createBag(), plain('ruby'))).toBe(null);
  });
  it('drops one slot by index and ignores slots that do not exist', () => {
    const bag = createBag();
    addItem(bag, plain('valve')); addItem(bag, plain('ruby'));
    expect(dropAt(bag, 5)).toBe(null);
    expect(dropAt(bag, -1)).toBe(null);
    expect(dropAt(bag, 0)!.id).toBe('valve');
    expect(bag.items.map(i => i.id)).toEqual(['ruby']);
  });
  it('slows 2.5% per kg over 15kg, floors at 40%', () => {
    expect(speedFactor(15)).toBe(1);
    expect(speedFactor(16)).toBeCloseTo(0.975);
    expect(speedFactor(20)).toBeCloseTo(0.875);
    expect(speedFactor(100)).toBe(0.4);
  });
});

describe('opening curve', () => {
  it('never starts before the first F input, including instant boxes', () => {
    for (const seconds of [0, 1.5, 2, 5]) {
      const o = createOpening();
      stepOpening(o, 0.1, false, seconds);
      expect(o.progress).toBe(0);
      expect(o.done).toBe(false);
    }
  });
  const run = (o: ReturnType<typeof createOpening>, secs: number, input: boolean, seconds: number, dt = 0.01) => {
    for (let t = 0; t < secs - 1e-9; t += dt) stepOpening(o, dt, input, seconds);
  };
  it('holding F completes in the container time (real time)', () => {
    const o = createOpening();
    run(o, 1.9, true, 2);
    expect(o.done).toBe(false);
    run(o, 0.2, true, 2);
    expect(o.done).toBe(true);
  });
  it('zero-second container opens at once', () => {
    const o = createOpening();
    stepOpening(o, 0.01, true, 0);
    expect(o.done).toBe(true);
  });
  it('does not roll back immediately or reset at a fixed 5 s', () => {
    const o = createOpening();
    run(o, 1, true, 2);
    const p = o.progress;
    run(o, 0.5, false, 2);            // 还在点按宽限内，继续增长
    expect(o.progress).toBeGreaterThan(p);
    run(o, 0.3 + 0.2, false, 2);        // 减速 + 停留，不倒退
    const peak = o.progress;
    run(o, 0.1, false, 2);
    expect(o.progress).toBeGreaterThan(0);
    run(o, 1, false, 2);
    expect(o.progress).toBeLessThan(peak);   // 逐渐回退
    expect(o.progress).toBeGreaterThan(0);   // 经过 1秒 后仍未清零
  });
  it('taps with gaps <= 0.5s keep growing', () => {
    const o = createOpening();
    for (let i = 0; i < 6; i++) { run(o, 0.05, true, 5); run(o, 0.4, false, 5); }
    expect(o.progress).toBeGreaterThan(0.5);
  });
  it('growth stops after decelerating past the grace window', () => {
    const o = createOpening();
    run(o, 0.5, true, 5);
    run(o, 0.5 + 0.3, false, 5);
    const a = o.progress;
    run(o, 0.1, false, 5);
    expect(o.progress).toBeLessThanOrEqual(a + 1e-9);
  });
});
