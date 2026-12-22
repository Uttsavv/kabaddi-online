import type { Quality } from '../../../src/contract';
import { Athlete, ROSTER, loadAthletes } from '../../../src/athlete';
import { Choreographer, loadMotion } from '../../../src/motion';
import { Stage } from '../../../src/stage';
import { Script, type Ending } from './script';

const q = new URLSearchParams(location.search), quality = (q.get('q') ?? 'medium') as Quality;
const stage = new Stage(document.querySelector('canvas')!, quality);
stage.adaptive = false;
const script = new Script((q.get('end') ?? 'super') as Ending);
const [kit, motion] = await Promise.all([loadAthletes('assets/athletes', quality), fetch('assets/motion.bin').then((r) => r.arrayBuffer()), stage.load('assets/stage/')]);
const athletes = ROSTER.map((spec) => new Athlete(kit, spec));
athletes.forEach((a, i) => stage.addAthlete(a.object, i < 7 ? 0 : 1));
const troupe = new Choreographer(loadMotion(motion), athletes.map((a) => a.skeleton), 3);
await stage.warm();
stage.resize(innerWidth, innerHeight, Number(q.get('dpr') ?? 1));

const api = {
  stage, script,
  step(n: number): void {
    const dt = 1 / 60;
    for (let i = 0; i < n; i++) {
      script.step(dt);
      const slow = script.raid.flow * dt * stage.pace, poses = troupe.update(script.raid, slow);
      stage.update(script.raid, script.events, poses, dt);
      athletes.forEach((a, k) => a.apply(poses[k]!, script.raid.players[k]!, slow, stage.camera));
    }
  },
  draw(): string {
    stage.counting = true;
    stage.render();
    return document.querySelector('canvas')!.toDataURL('image/jpeg', 0.92);
  },
};
Object.assign(globalThis, { viewer: api });
