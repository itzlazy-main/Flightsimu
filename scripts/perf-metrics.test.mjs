import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeHz,
  computeAverageIntervalMs,
  formatPerfMetrics,
  readRendererStats,
  createPerfMonitor,
} from '../src/perf-metrics.mjs';

function makeRenderer() {
  const info = {
    autoReset: true,
    render: { frame: 0, calls: 0, triangles: 0 },
    memory: { geometries: 12, textures: 7 },
    programs: [{}, {}, {}],
    reset() {
      this.render.calls = 0;
      this.render.triangles = 0;
    },
  };
  return {
    info,
    capabilities: { isWebGL2: true },
    render() {
      info.render.frame += 1;
      if (info.autoReset) info.reset();
      info.render.calls += 4;
      info.render.triangles += 1200;
      return 'rendered';
    },
  };
}

function makeClock() {
  let time = 1000;
  return { now: () => time, advance: ms => { time += ms; } };
}

function makeMonitor({ renderer = null, composer = null, clock = makeClock() } = {}) {
  let tick = null;
  let cleared = false;
  const monitor = createPerfMonitor({
    getRenderer: () => renderer,
    getComposer: () => composer,
    now: clock.now,
    setIntervalFn: fn => { tick = fn; return 17; },
    clearIntervalFn: id => { assert.equal(id, 17); cleared = true; },
  });
  return {
    monitor,
    clock,
    tick: () => tick?.(),
    wasCleared: () => cleared,
    setRenderer: value => { renderer = value; },
    setComposer: value => { composer = value; },
  };
}

test('frequency helpers reject invalid input and calculate intervals', () => {
  assert.equal(computeHz(60, 1000), 60);
  assert.equal(computeHz(30, 500), 60);
  assert.equal(computeHz(0, 1000), 0);
  assert.equal(computeHz(1, 0), 0);
  assert.equal(computeAverageIntervalMs(60, 1000), 16.67);
  assert.equal(computeAverageIntervalMs(0, 1000), 0);
});

test('renderer stats read Three.js r180 counters and memory totals', () => {
  const renderer = makeRenderer();
  renderer.info.render.calls = 9;
  renderer.info.render.triangles = 2500;
  assert.deepEqual(readRendererStats(renderer), {
    calls: 9,
    triangles: 2500,
    geometries: 12,
    textures: 7,
    programs: 3,
  });
});

test('format labels render interval and does not claim GPU timing', () => {
  const text = formatPerfMetrics({
    renderHz: 60,
    avgIntervalMs: 16.67,
    stats: { calls: 4, triangles: 1200, geometries: 12, textures: 7, programs: 3 },
    pipeline: 'EffectComposer',
    webgl: 'WebGL2',
  });
  assert.match(text, /render Hz\s+60/);
  assert.match(text, /avg interval\s+16\.67 ms/);
  assert.match(text, /GPU time\s+not measured/);
  assert.match(text, /EffectComposer/);
});

test('disabled monitor does not wrap renderer methods', () => {
  const renderer = makeRenderer();
  const original = renderer.render;
  const harness = makeMonitor({ renderer });
  assert.equal(harness.monitor.snapshot().enabled, false);
  assert.equal(renderer.render, original);
  assert.equal(harness.monitor.snapshot().attached, false);
});

test('enable attaches once; repeated enable does not nest wrappers', () => {
  const renderer = makeRenderer();
  const original = renderer.render;
  const harness = makeMonitor({ renderer });
  harness.monitor.enable();
  const wrapper = renderer.render;
  harness.monitor.enable();
  assert.equal(renderer.render, wrapper);
  assert.equal(renderer.render(), 'rendered');
  assert.equal(harness.monitor.snapshot().renderHzWindowCount, 1);
  harness.monitor.disable();
  assert.equal(renderer.render, original);
});

test('direct renderer captures one completed render and preserves exceptions', () => {
  const renderer = makeRenderer();
  const harness = makeMonitor({ renderer });
  const original = renderer.render;
  harness.monitor.enable();
  const wrapped = renderer.render;
  assert.equal(renderer.render(), 'rendered');
  assert.deepEqual(harness.monitor.snapshot().stats, {
    calls: 4, triangles: 1200, geometries: 12, textures: 7, programs: 3,
  });
  harness.monitor.disable();
  assert.equal(renderer.render, original);

  harness.monitor.enable();
  renderer.render = function () { throw new Error('render failure'); };
  const externalWrapper = renderer.render;
  harness.monitor.disable();
  assert.equal(renderer.render, externalWrapper);
  assert.notEqual(externalWrapper, wrapped);
});

test('composer aggregates all internal render passes into one displayed frame', () => {
  const renderer = makeRenderer();
  const composer = {
    render() {
      renderer.render();
      renderer.render();
      renderer.render();
    },
  };
  const harness = makeMonitor({ renderer, composer });
  const originalRendererRender = renderer.render;
  const originalComposerRender = composer.render;

  harness.monitor.enable();
  composer.render();
  assert.deepEqual(harness.monitor.snapshot().stats, {
    calls: 12, triangles: 3600, geometries: 12, textures: 7, programs: 3,
  });
  assert.equal(renderer.info.render.calls, 12);
  assert.equal(renderer.info.render.triangles, 3600);
  assert.equal(harness.monitor.snapshot().renderHzWindowCount, 1);
  assert.equal(renderer.info.autoReset, true);

  harness.monitor.disable();
  assert.equal(renderer.render, originalRendererRender);
  assert.equal(composer.render, originalComposerRender);
});

test('composer restores autoReset and propagates rendering errors', () => {
  const renderer = makeRenderer();
  const composer = {
    render() {
      renderer.render();
      throw new Error('composer failure');
    },
  };
  const harness = makeMonitor({ renderer, composer });
  harness.monitor.enable();
  assert.throws(() => composer.render(), /composer failure/);
  assert.equal(renderer.info.autoReset, true);
  assert.equal(harness.monitor.snapshot().renderHzWindowCount, 0);
  harness.monitor.disable();
});

test('missing renderer is harmless and can attach after it appears', () => {
  const harness = makeMonitor();
  harness.monitor.enable();
  assert.equal(harness.monitor.snapshot().attached, false);
  const renderer = makeRenderer();
  harness.setRenderer(renderer);
  harness.tick();
  assert.equal(harness.monitor.snapshot().attached, true);
  assert.equal(typeof renderer.render, 'function');
  harness.monitor.disable();
});

test('autoReset false reports per-render deltas without changing the setting', () => {
  const renderer = makeRenderer();
  renderer.info.autoReset = false;
  renderer.info.render.calls = 10;
  renderer.info.render.triangles = 3000;
  const harness = makeMonitor({ renderer });
  harness.monitor.enable();
  renderer.render();
  assert.deepEqual(harness.monitor.snapshot().stats, {
    calls: 4, triangles: 1200, geometries: 12, textures: 7, programs: 3,
  });
  assert.equal(renderer.info.autoReset, false);
  harness.monitor.disable();
});

test('composer aggregates passes when autoReset was already disabled', () => {
  const renderer = makeRenderer();
  renderer.info.autoReset = false;
  renderer.info.render.calls = 5;
  renderer.info.render.triangles = 500;
  const composer = { render() { renderer.render(); renderer.render(); renderer.render(); } };
  const harness = makeMonitor({ renderer, composer });
  harness.monitor.enable();
  composer.render();
  assert.deepEqual(harness.monitor.snapshot().stats, {
    calls: 12, triangles: 3600, geometries: 12, textures: 7, programs: 3,
  });
  assert.equal(renderer.info.autoReset, false);
  harness.monitor.disable();
});

test('disposing a renderer detaches instrumentation and waits for replacement', () => {
  const renderer = makeRenderer();
  const replacement = makeRenderer();
  const originalRender = renderer.render;
  let disposed = false;
  const originalDispose = function () { disposed = true; };
  renderer.dispose = originalDispose;
  const harness = makeMonitor({ renderer });

  harness.monitor.enable();
  assert.notEqual(renderer.render, originalRender);
  renderer.dispose();
  assert.equal(disposed, true);
  assert.equal(renderer.render, originalRender);
  assert.equal(renderer.dispose, originalDispose);
  assert.equal(harness.monitor.snapshot().attached, false);

  harness.tick();
  assert.equal(harness.monitor.snapshot().attached, false);
  harness.setRenderer(replacement);
  harness.tick();
  assert.equal(harness.monitor.snapshot().attached, true);
  harness.monitor.disable();
  assert.equal(replacement.render instanceof Function, true);
});

test('renderer replacement is detected while diagnostics are enabled', () => {
  const first = makeRenderer();
  const second = makeRenderer();
  const originalFirst = first.render;
  const originalSecond = second.render;
  const harness = makeMonitor({ renderer: first });
  harness.monitor.enable();
  assert.notEqual(first.render, originalFirst);
  harness.setRenderer(second);
  harness.tick();
  assert.equal(first.render, originalFirst);
  assert.notEqual(second.render, originalSecond);
  harness.monitor.disable();
  assert.equal(second.render, originalSecond);
});

test('disable restores wrappers, clears timer and permits clean re-enable', () => {
  const renderer = makeRenderer();
  const original = renderer.render;
  const harness = makeMonitor({ renderer });
  harness.monitor.enable();
  const firstWrapper = renderer.render;
  harness.monitor.disable();
  assert.equal(renderer.render, original);
  assert.equal(harness.wasCleared(), true);
  harness.monitor.enable();
  assert.notEqual(renderer.render, firstWrapper);
  harness.monitor.disable();
  assert.equal(renderer.render, original);
});
