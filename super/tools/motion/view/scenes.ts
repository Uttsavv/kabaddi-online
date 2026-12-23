import { Stage } from './stage.ts';
import type { Man } from './stage.ts';

export interface Scene { stage: Stage; focus: number; length: number }

const guard = (home: number, phase: number) => (m: Man, s: Stage) => {
  if (m.act !== 'move') return;
  const r = s.men[0], t = s.view.time;
  const tx = r.x + Math.cos(home + 0.25 * Math.sin(t * 1.1 + phase)) * (2.6 + 0.4 * Math.sin(t * 1.7 + phase * 2)), tz = r.z + Math.sin(home + 0.25 * Math.sin(t * 1.1 + phase)) * 2.7;
  const dx = tx - m.x, dz = tz - m.z, d = Math.hypot(dx, dz), k = Math.min(1, d * 1.4);
  m.stickX = d > 0.2 ? (dx / d) * k : 0; m.stickZ = d > 0.2 ? (dz / d) * k : 0;
  m.face = Math.atan2(r.z - m.z, r.x - m.x);
  m.intent = 0.3 + 0.3 * Math.sin(t * 2 + phase);
};
const watch = (o: Man) => (m: Man) => { if (m.act === 'move') m.face = Math.atan2(o.z - m.z, o.x - m.x); };
const drive = (r: Man, x: number, z: number, face: number | null = null) => () => { r.stickX = x; r.stickZ = z; r.face = face; };

export const SCENES: Record<string, () => Scene> = {
  sprint() {
    const s = new Stage(), r = s.add(0, 0, 0, true);
    s.at(0.4, drive(r, 1, 0)).at(1.5, drive(r, 0, 1)).at(2.2, drive(r, -1, 0)).at(3.1, drive(r, 0, 0));
    return { stage: s, focus: 0, length: 3.8 };
  },
  prowl() {
    const s = new Stage(), r = s.add(0, 0, 0, true);
    s.add(3, 0.6, Math.PI, false, watch(r)); s.add(2.4, -2.2, Math.PI, false, watch(r)); s.add(2, 2.6, Math.PI, false, watch(r));
    s.at(0.3, drive(r, 0.25, 0.3, 0)).at(1.2, drive(r, 0, -0.6, 0)).at(1.9, drive(r, -0.5, 0, 0)).at(2.5, drive(r, 0.4, 0.4, 0)).at(3.2, drive(r, 0, 0, 0));
    return { stage: s, focus: 0, length: 4 };
  },
  guard() {
    const s = new Stage(), r = s.add(0, 0, 0, true);
    for (let i = 0; i < 5; i++) s.add(2.6 * Math.cos(-1.3 + i * 0.65), 2.7 * Math.sin(-1.3 + i * 0.65), Math.PI, false, guard(-1.3 + i * 0.65, i * 1.7));
    s.at(0.5, drive(r, 0, 0.5, 0)).at(1.5, drive(r, 0, -0.7, 0)).at(2.6, drive(r, 0.4, 0.3, 0)).at(3.3, drive(r, 0, 0, 0));
    return { stage: s, focus: 3, length: 4 };
  },
  strikes() {
    const s = new Stage(), r = s.add(0, 0, 0, true);
    const foes = [[1.7, 0.2], [2.2, 1.9], [1.0, 3.2], [-1.2, 3.4]].map(([x, z]) => s.add(x, z, Math.PI, false, watch(r)));
    s.at(0.3, () => s.strike(r, foes[0], 'handR')).at(1.1, () => s.strike(r, foes[1], 'handL')).at(1.9, () => s.strike(r, foes[2], 'footR')).at(2.7, () => s.strike(r, foes[3], 'footL'));
    return { stage: s, focus: 0, length: 3.6 };
  },
  dash() {
    const s = new Stage(), r = s.add(0, 0, 0, true);
    s.add(2.6, 0.3, Math.PI, false, watch(r)); const b = s.add(4.6, 0, Math.PI, false, watch(r));
    s.at(0.3, () => s.begin(r, 'charge')).at(1.2, () => s.strike(r, b, 'handR', 1));
    return { stage: s, focus: 0, length: 2.4 };
  },
  evade() {
    const s = new Stage(), r = s.add(0, 0, 0, true);
    s.at(0.4, () => s.evade(r, 'dodge', 0.1, 1)).at(1.2, () => s.evade(r, 'dodge', 0.2, -1, true)).at(2.1, () => s.evade(r, 'leap', 0.3, 1)).at(3.0, () => s.evade(r, 'slide', -1, 0.2)).at(3.9, () => s.evade(r, 'dodge', -1, 0));
    return { stage: s, focus: 0, length: 4.6 };
  },
  tackles() {
    const s = new Stage(), r = s.add(0, 0, 0, true);
    const f = s.add(2.2, 0.3, Math.PI, false, watch(r));
    s.at(0.3, () => s.windup(f, 'ankle', r)).at(0.45, () => { r.stickX = -1; r.stickZ = 0.3; r.face = Math.PI; }).at(1.8, () => { r.stickX = -0.4; });
    return { stage: s, focus: 1, length: 2.2 };
  },
  miss() {
    const s = new Stage(), r = s.add(0, 0, 0, true);
    const f = s.add(1.9, 0.2, Math.PI, false, watch(r)), g = s.add(0.3, -2, Math.PI / 2, false, watch(r));
    s.at(0.2, () => s.windup(f, 'ankle', r)).at(0.55, () => s.evade(r, 'leap', 0.6, 0.8)).at(1.2, () => s.windup(g, 'dash', r)).at(1.7, () => s.evade(r, 'slide', 0.2, -1));
    return { stage: s, focus: 0, length: 2.8 };
  },
  pile() {
    const s = new Stage(), r = s.add(0, 0, 0, true);
    const f = s.add(1.6, 0.3, Math.PI, false, watch(r)), g = s.add(0.2, 1.7, -Math.PI / 2, false, watch(r)), h = s.add(-0.4, -1.8, Math.PI / 2, false, watch(r));
    s.at(0.2, () => s.windup(f, 'waist', r, 0.3)).at(0.7, () => { r.stickX = -1; r.stickZ = 0; }).at(1.0, () => s.windup(g, 'thigh', r, 0.3)).at(1.6, () => s.windup(h, 'block', r, 0.3)).at(3.0, () => s.release(r, 0.8));
    return { stage: s, focus: 0, length: 4 };
  },
  hold() {
    const s = new Stage(), r = s.add(0, 0, 0, true);
    const f = s.add(1.6, 0.3, Math.PI, false, watch(r));
    s.at(0.2, () => s.windup(f, 'waist', r, 0.3)).at(0.5, () => { r.stickX = -1; r.stickZ = 0.2; });
    return { stage: s, focus: 0, length: 2.2 };
  },
  blown() {
    const s = new Stage(), r = s.add(0, 0, 0, true);
    const f = s.add(1.4, 0, Math.PI, false, watch(r));
    s.at(0.3, () => s.blow(f, 1, 0.1, 1)); void r;
    return { stage: s, focus: 1, length: 4.2 };
  },
  knock() {
    const s = new Stage(), r = s.add(0, 0, 0, true);
    const f = s.add(1.4, 0, Math.PI, false, watch(r));
    s.at(0.3, () => s.blow(f, 1, 0.1, 0.3)); void r;
    return { stage: s, focus: 1, length: 3.2 };
  },
  moods() {
    const s = new Stage();
    (['celebrate', 'celebrate', 'dejected', 'ready', 'bench', 'charge', 'windup'] as const).forEach((a, i) => { const m = s.add((i % 2) * 0.6, (i - 3) * 1.2, 0, i === 5); m.act = a; if (a === 'dejected') m.mind = () => { m.stickZ = 0; m.vz = 0; }; });
    s.men[5].mind = (m) => { m.stickX = m.stickZ = 0; };
    return { stage: s, focus: 3, length: 3 };
  },
  awaken() {
    const s = new Stage(), r = s.add(0, 0, 0, true);
    s.at(0.3, () => s.begin(r, 'awaken', 0.55, 0.3)).at(1.3, () => s.begin(r, 'stagger', 0.5));
    return { stage: s, focus: 0, length: 2.2 };
  },
};

for (const [name, limb, x, z] of [['hand', 'handR', 2, 0.2], ['handSide', 'handL', 0.6, -1.7], ['foot', 'footR', 2.1, 0.2], ['footBack', 'footL', -1.7, -0.9]] as const) {
  SCENES[name] = () => {
    const s = new Stage(), r = s.add(0, 0, 0, true), f = s.add(x, z, Math.PI, false, watch(r));
    s.at(0.15, () => s.strike(r, f, limb));
    return { stage: s, focus: 0, length: 0.85 };
  };
}

for (const style of ['ankle', 'thigh', 'waist', 'block', 'dash'] as const) {
  SCENES[`grab_${style}`] = () => {
    const s = new Stage(), r = s.add(0, 0, 0, true), f = s.add(style === 'dash' ? 3.1 : 2, 0.3, Math.PI, false, watch(r));
    s.at(0.2, () => s.windup(f, style, r, 0.3)).at(0.6, () => { r.stickX = -1; r.stickZ = 0.1; });
    return { stage: s, focus: 1, length: 1.9 };
  };
  SCENES[`miss_${style}`] = () => {
    const s = new Stage(), r = s.add(0, 0, 0, true), f = s.add(style === 'dash' ? 3.1 : 2, 0.3, Math.PI, false, watch(r));
    s.at(0.1, () => s.windup(f, style, r, 0.3)).at(0.38, () => s.evade(r, 'dodge', 0.1, 1));
    return { stage: s, focus: 1, length: 1.5 };
  };
}
SCENES.pinned = () => {
  const s = new Stage(), r = s.add(0, 0, 0, true);
  for (const [i, t] of (['ankle', 'waist', 'thigh', 'block'] as const).entries()) { const a = i * 1.5 + 0.4, f = s.add(1.5 * Math.cos(a), 1.5 * Math.sin(a), a + Math.PI, false, watch(r)); s.at(0.1 + i * 0.12, () => s.windup(f, t, r, 0.2)); }
  s.at(0.6, () => { r.stickX = -1; }).at(1.6, () => s.begin(r, 'pinned'));
  return { stage: s, focus: 0, length: 2.8 };
};
SCENES.bursts = () => {
  const s = new Stage(), r = s.add(0, 0, 0, true);
  s.at(0.1, () => s.begin(r, 'burst', 0.24)).at(0.8, () => s.begin(r, 'burst', 0.24)).at(1.5, () => s.begin(r, 'burst', 0.24)).at(2.2, () => s.begin(r, 'burst', 0.24));
  return { stage: s, focus: 0, length: 2.8 };
};
SCENES.coil = () => {
  const s = new Stage(), r = s.add(0, 0, 0, true), f = s.add(2.6, 0.2, Math.PI, false, watch(r)); void f;
  s.at(0.2, () => { s.begin(r, 'charge'); r.charge = 0; r.stickZ = 0.4; }).at(1.1, () => { r.stickZ = 0; });
  return { stage: s, focus: 0, length: 2 };
};
SCENES.reel = () => {
  const s = new Stage(), r = s.add(0, 0, 0, true);
  const hit = (x: number, z: number) => () => { s.begin(r, 'stagger', 0.5); r.dirX = x; r.dirZ = z; r.vx = x * 4; r.vz = z * 4; };
  s.at(0.2, hit(-1, 0)).at(1, hit(0, 1)).at(1.8, hit(1, 0));
  return { stage: s, focus: 0, length: 2.5 };
};
