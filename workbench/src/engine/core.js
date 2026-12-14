// Editor engine core: the one place engine modules plug into the workbench.
// main.js builds ctx (live getters into its state) and calls createEngine(ctx);
// each module's install(E) adds tabs, render hooks, top-bar tools and viewport overlays.
export function createEngine(ctx) {
  const before = new Set(), after = new Set(), frames = new Set(), backdrop = new Set(), tabChange = new Set();
  const E = {
    ctx,
    // Set by the post-process module while a composer is active; otherwise a plain render.
    renderOverride: null,
    onBeforeRender: (f) => (before.add(f), () => before.delete(f)),
    onAfterRender: (f) => (after.add(f), () => after.delete(f)),
    onFrame: (f) => (frames.add(f), () => frames.delete(f)),
    onBackdrop: (f) => (backdrop.add(f), () => backdrop.delete(f)),
    onTab: (f) => (tabChange.add(f), () => tabChange.delete(f)),
    css(text) { const s = document.createElement('style'); s.textContent = text; document.head.appendChild(s); return s; },
    // Global editor tools in the top bar (not cleared on tab change).
    topTool(el) { document.getElementById('etools').appendChild(el); return el; },
    // Viewport overlays that persist across tabs (perf HUD, play-in-editor chrome).
    overlay(el) { document.getElementById('ehud').appendChild(el); return el; },
    tab(o) { return ctx.tab({ group: 'engine', ...o }); },
    frame(dt) { for (const f of frames) f(dt); },
    render(dt) {
      for (const f of before) f(dt);
      if (E.renderOverride) E.renderOverride(dt); else ctx.renderer.render(ctx.scene, ctx.camera);
      for (const f of after) f(dt);
    },
    backdropChanged(key) { for (const f of backdrop) f(key); },
    tabChanged(t) { for (const f of tabChange) f(t); },
  };
  return E;
}
