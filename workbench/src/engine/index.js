// Order matters: the pipeline (quality tier, perf HUD) first, then lighting and
// post-process, which read the tier, then the editor tabs.
import { createEngine } from './core.js';
import * as perf from './perf.js';
import * as lighting from './lighting.js';
import * as post from './post.js';
import * as outliner from './outliner.js';
import * as materials from './materials.js';
import * as animgraph from './animgraph_tab.js';
import * as sequencer from './sequencer_tab.js';
import * as assets from './assets.js';
import * as pie from './pie.js';

export function mountEngine(ctx) {
  const E = createEngine(ctx);
  for (const m of [perf, lighting, post, outliner, materials, animgraph, sequencer, assets, pie]) m.install(E);
  return E;
}
