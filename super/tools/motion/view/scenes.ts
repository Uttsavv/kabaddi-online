import type { Limb, Tackle } from '../../../src/contract.ts';
import { Stage } from './stage.ts';
import type { Man } from './stage.ts';

export interface Scene { stage: Stage; focus: number; length: number }

const watch = (o: Man) => (m: Man) => { if (m.act === 'move') m.face = Math.atan2(o.z - m.z, o.x - m.x); };
/** Faces up the court, or the way he goes when `face` is null. */
const drive = (r: Man, x: number, z: number, face: number | null = 0) => () => { r.stickX = x; r.stickZ = z; r.face = face; };
const open = (x = 3.4, z = 0) => { const s = new Stage(), r = s.add(x, z, 0, true); return { s, r, seven: s.shape(r) }; };
const pair = (x: number, z = 0.2) => { const s = new Stage(), r = s.add(3, 0, 0, true); return { s, r, f: s.add(3 + x, z, Math.PI, false, watch(r)) }; };

export const SCENES: Record<string, () => Scene> = {
  prowl() {
    const { s, r } = open(1.5);
    s.at(0.1, drive(r, 1, 0.2)).at(1.1, drive(r, 0, 1)).at(1.9, drive(r, 0, -1)).at(3, drive(r, 0.5, 0.6)).at(3.6, drive(r, 0, 0)).at(4.6, drive(r, -0.6, -0.5)).at(5.2, drive(r, 0, 0));
    return { stage: s, focus: 0, length: 6 };
  },
  home() {
    const { s, r } = open(4.6, 1);
    s.at(0.5, drive(r, -1, -0.15, null)).at(2, drive(r, -0.8, 0.6, null)).at(2.6, drive(r, 0, 0));
    return { stage: s, focus: 0, length: 3.2 };
  },
  touch() {
    const { s, r, seven } = open(3.6, 1.2);
    s.at(0.2, drive(r, 0.4, 0.2)).at(0.7, drive(r, 0, 0)).at(0.8, () => { seven[2].x = r.x + 1.35; seven[2].z = r.z + 0.25; s.strike(r, seven[2], 'handR'); }).at(1.35, drive(r, -1, 0, null));
    return { stage: s, focus: 0, length: 3 };
  },
  toe() {
    const { s, r, seven } = open(5, 3);
    s.at(0.5, () => { seven[1].x = r.x + 1.3; seven[1].z = r.z + 0.4; s.strike(r, seven[1], 'footR'); }).at(1.2, drive(r, -1, 0.1, null));
    return { stage: s, focus: 0, length: 2.4 };
  },
  feints() {
    const { s, r } = open(4, 1);
    s.at(0.3, () => s.feint(r, 1, 0.5, 'handL')).at(1, () => s.feint(r, 1, -0.6, 'handR')).at(1.8, drive(r, 0, -0.7)).at(2.2, () => s.feint(r, 0.8, 0.2, 'handR'));
    return { stage: s, focus: 0, length: 3 };
  },
  bonus() {
    const { s, r } = open(4.4, 0.8);
    s.men[4].mind = undefined; s.men[3].mind = undefined;
    s.at(0.2, drive(r, 0.9, 0)).at(0.95, drive(r, -1, 0)).at(1.7, drive(r, 0, 0));
    return { stage: s, focus: 0, length: 2.2 };
  },
  cut() {
    const { s, r, f } = pair(2.6);
    s.at(0.2, () => s.windup(f, 'waist', r)).at(0.75, () => s.evade(r, 'dodge', 0.1, 1)).at(1.6, () => s.evade(r, 'dodge', -0.2, -1));
    return { stage: s, focus: 0, length: 2.4 };
  },
  hop() {
    const { s, r, f } = pair(2.6);
    s.at(0.1, () => s.windup(f, 'ankle', r)).at(0.66, () => s.evade(r, 'leap', 0.8, -0.8));
    return { stage: s, focus: 0, length: 2 };
  },
  dubki() {
    const s = new Stage(), r = s.add(5.2, 0.3, Math.PI, true), a = s.add(3.6, 1.05, 0, false, watch(r)), b = s.add(3.6, -0.45, 0, false, watch(r));
    s.join(a, b);
    s.at(0.1, drive(r, -0.8, 0, null)).at(0.35, () => s.evade(r, 'slide', -1, 0)).at(1.1, drive(r, -1, 0, null));
    return { stage: s, focus: 0, length: 2 };
  },
  chain() {
    const s = new Stage(), r = s.add(3.5, 0, 0, true), men = [1.5, 0, -1.5].map((z) => s.add(6.2, z, Math.PI));
    const lead = (m: Man, z: number) => { m.mind = (d, st) => { d.face = Math.atan2(r.z - d.z, r.x - d.x); if (d.act !== 'move') return; const t = st.view.time, dz = z + 1.3 * Math.sin(t * 1.4) - d.z, dx = 6.2 - 0.3 * Math.sin(t * 2.1) - d.x; d.stickX = Math.max(-1, Math.min(1, dx * 2)); d.stickZ = Math.max(-1, Math.min(1, dz * 2)); }; };
    men.forEach((m, i) => lead(m, 1.5 - i * 1.5));
    s.join(men[0], men[1]); men[2].link = men[1].id;
    s.at(3.4, () => { s.part(men[0]); men[2].link = -1; });
    return { stage: s, focus: 2, length: 4 };
  },
  bait() {
    const { s, r, seven } = open(4.2, 2.6);
    s.view.play = 'bait'; s.part(seven[0]);
    s.at(0.2, drive(r, 0.2, 0.2)).at(1, drive(r, 0, 0)).at(2.6, () => s.feint(r, 1, 1, 'footL'));
    return { stage: s, focus: 1, length: 3.4 };
  },
  crash() {
    const s = new Stage(), r = s.add(3, 0, 0, true);
    for (let i = 0; i < 4; i++) { const m = s.add(4 + (i & 1) * 1.6, i < 2 ? -1.4 : 1.4, Math.PI, false, (d) => { d.face = Math.PI; d.stickX = 0; d.stickZ = i < 2 ? 1 : -1; }); void m; }
    s.at(0.2, drive(r, 0.6, 0));
    return { stage: s, focus: 0, length: 2 };
  },
  dash() {
    const { s, r, f } = pair(3.1, -1.2);
    s.at(0.2, () => s.windup(f, 'dash', r, 0.6)).at(0.4, drive(r, 0, 0.6));
    return { stage: s, focus: 1, length: 2.2 };
  },
  pile() {
    const { s, r, seven } = open(4, 1.5);
    for (const [i, t, k, a] of [[2, 'waist', 0.2, 0.2], [1, 'thigh', 0.7, 1.5], [0, 'ankle', 1.1, 3], [3, 'block', 1.6, -1.4]] as const) s.at(k, () => s.pounce(seven[i], t, r, a));
    s.at(0.6, drive(r, -1, 0, null)).at(3.6, () => s.begin(r, 'pinned'));
    return { stage: s, focus: 0, length: 4.6 };
  },
  lunge() {
    const s = new Stage(), r = s.add(1.9, 0, Math.PI, true), f = s.add(3.4, 0.2, Math.PI, false, watch(r)), g = s.add(3, 1.4, Math.PI, false, watch(r));
    s.at(0.1, () => s.pounce(f, 'waist', r, 0.1)).at(0.3, () => s.pounce(g, 'ankle', r, 1)).at(0.2, drive(r, -1, 0, null));
    return { stage: s, focus: 0, length: 2.6 };
  },
  shake() {
    const s = new Stage(), r = s.add(2, 0, Math.PI, true), men = ([['waist', 0.3], ['thigh', 1.6]] as const).map(([, z]) => s.add(3.4, z, Math.PI, false, watch(r)));
    s.at(0.1, () => s.pounce(men[0], 'waist', r, 0.2)).at(0.3, () => s.pounce(men[1], 'thigh', r, 1.6)).at(0.3, drive(r, -1, 0, null)).at(1.6, () => s.release(r, 0.4));
    return { stage: s, focus: 0, length: 4.4 };
  },
  out() {
    const { s, r, seven } = open(5, 2.8);
    s.at(0.2, () => { seven[1].x = 6.2; seven[1].z = 3.2; s.strike(r, seven[1], 'handL'); }).at(0.8, drive(r, -1, 0, null));
    return { stage: s, focus: 2, length: 3.4 };
  },
  moods() {
    const s = new Stage();
    (['celebrate', 'celebrate', 'celebrate', 'celebrate', 'dejected', 'dejected', 'dejected', 'ready', 'bench'] as const).forEach((a, i) => { const m = s.add(3 + (i % 2) * 0.35, (i - 4) * 1.05, Math.PI, false); m.act = a; });
    return { stage: s, focus: 4, length: 4.4 };
  },
  raid() {
    const { s, r, seven } = open(0.3, 0);
    s.at(0.1, drive(r, 1, 0.3)).at(1.4, drive(r, 0.3, 1)).at(2.3, drive(r, 0.2, -0.8)).at(3, () => s.feint(r, 1, 0.3, 'handR')).at(3.5, drive(r, 0.8, 0.5)).at(4.1, () => { s.strike(r, seven[2], 'handR'); })
      .at(4.7, () => { drive(r, -1, 0.25, null)(); s.windup(seven[4], 'dash', r, 0.35); s.windup(seven[3], 'ankle', r, 0.5); }).at(5.3, () => s.evade(r, 'dodge', -0.4, 1)).at(5.8, drive(r, -1, 0, null)).at(7, () => { r.stickX = 0; s.begin(r, 'celebrate'); });
    return { stage: s, focus: 0, length: 8 };
  },
};

for (const [name, limb, x, z] of [['hand', 'handR', 1.5, 0.2], ['handSide', 'handL', 0.7, -1.3], ['foot', 'footR', 1.35, 0.3], ['footSide', 'footL', 0.5, -1.25]] as const satisfies readonly (readonly [string, Limb, number, number])[]) {
  SCENES[name] = () => {
    const { s, r, f } = pair(x, z);
    s.at(0.4, () => s.strike(r, f, limb));
    return { stage: s, focus: 0, length: 1.3 };
  };
}

for (const style of ['ankle', 'thigh', 'waist', 'block', 'dash'] as const satisfies readonly Tackle[]) {
  SCENES[`grab_${style}`] = () => {
    const { s, r, f } = pair(style === 'dash' ? 2.6 : 2.1, 0.3);
    s.at(0.2, () => s.windup(f, style, r)).at(0.9, drive(r, -1, 0.1, null));
    return { stage: s, focus: 1, length: 2.4 };
  };
  SCENES[`miss_${style}`] = () => {
    const { s, r, f } = pair(style === 'dash' ? 2.6 : 2.1, 0.3);
    s.at(0.1, () => s.windup(f, style, r)).at(0.62, () => s.evade(r, style === 'ankle' ? 'leap' : 'dodge', 0.1, 1));
    return { stage: s, focus: 1, length: 2 };
  };
}
