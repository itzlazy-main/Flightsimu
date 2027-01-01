// SKYBOUND renderer diagnostics for Three.js r180.
// Opt-in only: no renderer methods are wrapped until enable() is called.

const INSTALL_KEY = Symbol.for('skybound.perf.monitor');

const finite = value => typeof value === 'number' && Number.isFinite(value);

export function computeHz(count, elapsedMs) {
  if (!finite(count) || !finite(elapsedMs) || count < 0 || elapsedMs <= 0) return 0;
  return Math.round(count * 1000 / elapsedMs);
}

export function computeAverageIntervalMs(count, elapsedMs) {
  if (!finite(count) || !finite(elapsedMs) || count <= 0 || elapsedMs <= 0) return 0;
  return Number((elapsedMs / count).toFixed(2));
}

function counters(info) {
  return {
    calls: finite(info?.render?.calls) ? info.render.calls : null,
    triangles: finite(info?.render?.triangles) ? info.render.triangles : null,
  };
}

export function readRendererStats(renderer, before = null) {
  const info = renderer?.info;
  if (!info?.render) return null;

  const current = counters(info);
  if (before) {
    if (current.calls !== null && finite(before.calls)) current.calls = Math.max(0, current.calls - before.calls);
    if (current.triangles !== null && finite(before.triangles)) current.triangles = Math.max(0, current.triangles - before.triangles);
  }

  return {
    calls: current.calls,
    triangles: current.triangles,
    geometries: finite(info.memory?.geometries) ? info.memory.geometries : null,
    textures: finite(info.memory?.textures) ? info.memory.textures : null,
    programs: Array.isArray(info.programs) ? info.programs.length : null,
  };
}

export function formatPerfMetrics({ renderHz = 0, avgIntervalMs = 0, stats = null, pipeline = 'unknown', webgl = 'unknown' } = {}) {
  const value = stats || {};
  return [
    'SKYBOUND PERF',
    `render Hz   ${renderHz}`,
    `avg interval ${avgIntervalMs} ms`,
    `draw calls  ${value.calls ?? '—'}`,
    `triangles   ${value.triangles ?? '—'}`,
    `geometries  ${value.geometries ?? '—'}`,
    `textures    ${value.textures ?? '—'}`,
    `programs    ${value.programs ?? '—'}`,
    `pipeline    ${pipeline}`,
    `context     ${webgl}`,
    'GPU time    not measured',
  ].join('\n');
}

export function createPerfMonitor({
  getRenderer = () => null,
  getComposer = () => null,
  documentRef = null,
  now = () => globalThis.performance?.now?.() ?? Date.now(),
  setIntervalFn = (fn, ms) => globalThis.setInterval(fn, ms),
  clearIntervalFn = id => globalThis.clearInterval(id),
} = {}) {
  const state = {
    enabled: false,
    attached: false,
    renderer: null,
    composer: null,
    rendererOriginal: null,
    rendererWrapper: null,
    rendererDisposeOriginal: null,
    rendererDisposeWrapper: null,
    disposedRenderer: null,
    composerOriginal: null,
    composerWrapper: null,
    inComposer: false,
    lastStats: null,
    renderCount: 0,
    windowStart: 0,
    timer: null,
    panel: null,
    body: null,
    pipeline: 'unknown',
  };

  function ensurePanel() {
    if (!documentRef || state.panel) return;
    const host = documentRef.body || documentRef.documentElement;
    if (!host) return;

    const panel = documentRef.createElement('div');
    panel.id = 'skyboundPerf';
    panel.hidden = true;
    panel.setAttribute('aria-hidden', 'true');
    panel.style.cssText = [
      'position:fixed',
      'top:calc(10px + env(safe-area-inset-top, 0px))',
      'right:calc(10px + env(safe-area-inset-right, 0px))',
      'z-index:2147483000',
      'background:rgba(6,18,30,.94)',
      'border:1px solid #2f5f78',
      'border-radius:6px',
      'padding:8px 10px',
      'font:11px/1.45 ui-monospace,monospace',
      'color:#b9e4f2',
      'pointer-events:none',
      'white-space:pre',
      'max-width:240px',
    ].join(';');

    const body = documentRef.createElement('div');
    body.textContent = 'waiting for renderer…';
    panel.appendChild(body);
    host.appendChild(panel);
    state.panel = panel;
    state.body = body;
  }

  function capture(stats) {
    state.lastStats = stats;
    state.renderCount += 1;
  }

  function detach() {
    const renderer = state.renderer;
    const composer = state.composer;

    try {
      if (renderer && state.rendererWrapper && renderer.render === state.rendererWrapper) {
        renderer.render = state.rendererOriginal;
      }
      if (renderer && state.rendererDisposeWrapper && renderer.dispose === state.rendererDisposeWrapper) {
        renderer.dispose = state.rendererDisposeOriginal;
      }
    } catch { /* Never interfere with the simulator during cleanup. */ }

    try {
      if (composer && state.composerWrapper && composer.render === state.composerWrapper) {
        composer.render = state.composerOriginal;
      }
    } catch { /* Preserve any wrapper installed by another tool. */ }

    state.renderer = null;
    state.composer = null;
    state.rendererOriginal = null;
    state.rendererWrapper = null;
    state.rendererDisposeOriginal = null;
    state.rendererDisposeWrapper = null;
    state.composerOriginal = null;
    state.composerWrapper = null;
    state.attached = false;
    state.inComposer = false;
    state.pipeline = 'unknown';
  }

  function attachCurrent() {
    if (!state.enabled) return false;

    let renderer;
    let composer;
    try {
      renderer = getRenderer();
      composer = getComposer();
    } catch {
      return false;
    }

    if (!renderer || typeof renderer.render !== 'function') {
      if (state.attached) detach();
      return false;
    }
    if (renderer === state.disposedRenderer) return false;
    if (state.disposedRenderer && renderer !== state.disposedRenderer) state.disposedRenderer = null;
    if (state.attached && state.renderer === renderer && state.composer === (composer || null)) return true;

    detach();

    try {
      const originalRender = renderer.render;
      const renderWrapper = function (...args) {
        if (state.inComposer) return originalRender.apply(this, args);

        const info = renderer.info;
        const before = info?.autoReset === false ? counters(info) : null;
        let completed = false;
        try {
          const result = originalRender.apply(this, args);
          completed = true;
          return result;
        } finally {
          if (completed) {
            try { capture(readRendererStats(renderer, before)); } catch { /* Diagnostics are non-fatal. */ }
          }
        }
      };

      renderer.render = renderWrapper;
      state.renderer = renderer;
      state.rendererOriginal = originalRender;
      state.rendererWrapper = renderWrapper;

      if (typeof renderer.dispose === 'function') {
        const originalDispose = renderer.dispose;
        const disposeWrapper = function (...args) {
          state.disposedRenderer = renderer;
          try {
            return originalDispose.apply(this, args);
          } finally {
            if (state.renderer === renderer) detach();
          }
        };
        renderer.dispose = disposeWrapper;
        state.rendererDisposeOriginal = originalDispose;
        state.rendererDisposeWrapper = disposeWrapper;
      }

      if (composer && typeof composer.render === 'function') {
        const originalComposerRender = composer.render;
        const composerWrapper = function (...args) {
          const info = renderer.info;
          const previousAutoReset = info?.autoReset;
          const before = previousAutoReset === false ? counters(info) : null;
          const canAggregate = previousAutoReset === true && typeof info?.reset === 'function';
          const wasInComposer = state.inComposer;
          let completed = false;

          // Three.js r180 resets renderer.info at the start of each render()
          // when autoReset is true. Disable that only for this composer frame
          // so all post-processing passes are counted together.
          if (canAggregate) {
            info.reset();
            info.autoReset = false;
          }
          state.inComposer = true;

          try {
            const result = originalComposerRender.apply(this, args);
            completed = true;
            return result;
          } finally {
            state.inComposer = wasInComposer;
            if (completed) {
              try { capture(readRendererStats(renderer, before)); } catch { /* Diagnostics are non-fatal. */ }
            }
            if (canAggregate) {
              // Leave the completed frame's aggregate visible to other readers.
              // Three.js will reset it at the start of the next render() call.
              info.autoReset = previousAutoReset;
            }
          }
        };

        composer.render = composerWrapper;
        state.composer = composer;
        state.composerOriginal = originalComposerRender;
        state.composerWrapper = composerWrapper;
      } else {
        state.composer = composer || null;
      }

      state.attached = true;
      state.pipeline = composer && typeof composer.render === 'function' ? 'EffectComposer' : 'Direct renderer';
      state.renderCount = 0;
      state.windowStart = now();
      return true;
    } catch {
      detach();
      return false;
    }
  }

  function updatePanel() {
    if (!state.body) return;
    if (!state.attached) {
      state.body.textContent = 'renderer unavailable';
      return;
    }

    const current = now();
    const elapsed = current - state.windowStart;
    const count = state.renderCount;
    const renderHz = computeHz(count, elapsed);
    const avgIntervalMs = computeAverageIntervalMs(count, elapsed);
    const webgl = state.renderer?.capabilities?.isWebGL2 === true ? 'WebGL2' : 'unknown';

    state.body.textContent = formatPerfMetrics({
      renderHz,
      avgIntervalMs,
      stats: state.lastStats,
      pipeline: state.pipeline,
      webgl,
    });

    state.renderCount = 0;
    state.windowStart = current;
  }

  function enable() {
    if (state.enabled) {
      attachCurrent();
      return api;
    }

    state.enabled = true;
    ensurePanel();
    if (state.panel) {
      state.panel.hidden = false;
      state.panel.setAttribute('aria-hidden', 'false');
    }

    attachCurrent();
    if (!state.timer) {
      state.timer = setIntervalFn(() => {
        if (!state.enabled) return;
        try {
          attachCurrent();
          updatePanel();
        } catch {
          if (state.body) state.body.textContent = 'diagnostics unavailable';
        }
      }, 500);
    }
    return api;
  }

  function disable() {
    state.enabled = false;
    if (state.timer !== null) {
      clearIntervalFn(state.timer);
      state.timer = null;
    }
    detach();
    if (state.panel) {
      state.panel.hidden = true;
      state.panel.setAttribute('aria-hidden', 'true');
    }
    return api;
  }

  const api = {
    enable,
    disable,
    toggle() { return state.enabled ? disable() : enable(); },
    snapshot() {
      return {
        enabled: state.enabled,
        attached: state.attached,
        pipeline: state.pipeline,
        renderHzWindowCount: state.renderCount,
        stats: state.lastStats ? { ...state.lastStats } : null,
      };
    },
  };

  return api;
}

export function installPerfPanel() {
  if (globalThis[INSTALL_KEY]) return globalThis[INSTALL_KEY];

  const monitor = createPerfMonitor({
    getRenderer: () => globalThis.__skyboundRenderer || null,
    getComposer: () => globalThis.__skyboundComposer || null,
    documentRef: globalThis.document || null,
  });

  globalThis[INSTALL_KEY] = monitor;
  globalThis.__skyboundPerf = monitor;

  try {
    if (new URLSearchParams(globalThis.location?.search || '').get('perf') === '1') {
      monitor.enable();
    }
  } catch { /* URL APIs may not exist outside a browser. */ }

  return monitor;
}
