import type { Quality } from '../../../src/contract';
import { Stage } from '../../../src/stage';
import { Mannequin, STANCES, run, type BodyData, type Stance } from './mannequin';
import { Script } from './script';

const q = new URLSearchParams(location.search);
const canvas = document.querySelector('canvas')!;
const stage = new Stage(canvas, (q.get('q') ?? 'high') as Quality);
const w = Number(q.get('w') ?? innerWidth), h = Number(q.get('h') ?? innerHeight), dpr = Number(q.get('dpr') ?? devicePixelRatio);
const script = new Script();
const phase = new Float32Array(8);
let bodies: Mannequin[] = [];

function pose(i: number, dt: number): void {
  const p = script.raid.players[i]!, m = bodies[i]!, v = Math.hypot(p.vx, p.vz);
  phase[i]! += (3 + v * 1.55) * dt;
  let s: Stance = STANCES.idle!, rate = 16;
  switch (p.act) {
    case 'charge': s = STANCES.charge!; rate = 9; break;
    case 'strike': s = p.limb.startsWith('foot') ? STANCES.kick! : STANCES.lunge!; rate = 30; break;
    case 'dodge': s = STANCES.dodge!; rate = 22; break;
    case 'windup': s = STANCES.charge!; break;
    case 'tackle': s = STANCES.dive!; break;
    case 'hold': s = STANCES.hold!; break;
    case 'struggle': s = STANCES.struggle!; break;
    case 'blown': s = STANCES.blown!; rate = 18; break;
    case 'down': s = STANCES.down!; rate = 8; break;
    case 'awaken': case 'burst': s = STANCES.roar!; break;
    case 'celebrate': s = STANCES.hero!; rate = 8; break;
    default:
      if (i === 0) s = v > 0.6 ? run(phase[i]!, v) : STANCES.guard!;
      else { s = v > 3.5 ? run(phase[i]!, v) : STANCES.guard!.slice(); if (v <= 3.5) { const k = Math.sin(phase[i]! * 1.3 + i); s[8]! += k * 0.1; s[14]! -= k * 0.1; s[4] = 0; s[17]! += k * 0.12; s[23]! -= k * 0.12; } }
  }
  m.solve(s, p.x, p.y, p.z, p.yaw, rate, dt);
}

const api = {
  ready: false,
  step(n: number, dt = 1 / 60): void {
    for (let i = 0; i < n; i++) {
      script.step(dt);
      bodies.forEach((_, k) => pose(k, dt * Math.max(script.raid.flow, 0.02)));
      stage.update(script.raid, script.events, bodies, dt);
    }
  },
  draw(): unknown { stage.render(); return { t: script.t, ...stage.stats, yaw: stage.cameraYaw, shot: stage.director.staged }; },
  stage, script,
};
Object.assign(globalThis, { viewer: api });

const [data] = await Promise.all([fetch('mannequin.json').then((r) => r.json() as Promise<BodyData>), stage.load('assets/')]);
bodies = script.raid.players.map((p, i) => new Mannequin(data, p.side, 0.65 + 0.12 * ((i * 5) % 7)));
bodies.forEach((b, i) => stage.addAthlete(b.object, script.raid.players[i]!.side));
stage.resize(w, h, dpr);
api.ready = true;
if (!q.has('manual')) {
  let last = performance.now();
  const loop = (now: number) => { const dt = Math.min(0.05, (now - last) / 1000); last = now; api.step(1, dt); stage.render(); requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
} else stage.adaptive = false;
