import { Vector3 } from 'three';
import type { PerspectiveCamera } from 'three';
import { RAID_SECONDS } from '../contract.ts';
import type { GameEvent, PlayerView } from '../contract.ts';
import type { SimView } from '../sim/index.ts';
import type { Writer } from './caps.ts';
import { el } from './dom.ts';
import { RAIDS } from './session.ts';
import type { Session } from './session.ts';

/** A line of text for the player, and which control it is about. */
export interface Line { text: string; now: boolean; want: 'moves' | 'touch' | 'dodge' | null }

const V = new Vector3();

class Flag {
  private was = false;
  constructor(private readonly at: HTMLElement, private readonly name = 'on') {}
  set(on: boolean): void {
    if (on === this.was) return;
    this.was = on;
    this.at.classList.toggle(this.name, on);
  }
}

class Words {
  private was = '';
  constructor(private readonly at: HTMLElement) {}
  set(text: string): void { if (text !== this.was) this.at.textContent = this.was = text; }
}

export class Hud {
  private readonly root = el('hud');
  private readonly fill = el('breath-fill');
  private readonly breath = el('breath');
  private readonly seconds = new Words(el('seconds'));
  private readonly low = new Flag(this.breath, 'low');
  private readonly last = new Flag(this.breath, 'last');
  private readonly stake = new Words(el('stake'));
  private readonly staked = new Flag(el('stake'));
  private readonly must = new Flag(el('must'));
  private readonly bonus = new Flag(el('bonus'));
  private readonly double = new Flag(el('double'));
  private readonly line = el('line');
  private readonly lined = new Flag(this.line);
  private readonly urgent = new Flag(this.line, 'now');
  private readonly plus = el('plus');
  private readonly pull = new Flag(el('pull'));
  private readonly pullFill = el('pull-fill');
  private readonly touchName = new Words(el('touch-name'));
  private readonly ready = { touch: new Flag(el('touch'), 'ready'), dodge: new Flag(el('dodge'), 'ready') };
  private readonly want = { moves: new Flag(el('moves'), 'want'), touch: new Flag(el('touch'), 'want'), dodge: new Flag(el('dodge'), 'want') };
  private readonly men: HTMLElement[];

  constructor(private readonly writer: Writer) {
    this.men = Array.from({ length: 7 }, () => el('men').appendChild(document.createElement('i')));
    writer.say('touch-cap', '{touch}');
    writer.say('dodge-cap', '{dodge}');
  }

  begin(session: Session | null): void {
    this.root.classList.toggle('lesson', !session);
    this.root.classList.remove('quiet');
    this.plus.classList.remove('on');
    el('count').textContent = session ? `Raid ${session.number} of ${RAIDS}` : 'Guided raid';
    el('mine').textContent = String(session?.score[0] ?? 0);
    el('theirs').textContent = String(session?.score[1] ?? 0);
  }

  update(v: SimView, events: readonly GameEvent[], line: Line, camera: PerspectiveCamera, width: number, height: number): void {
    const live = v.phase === 'raid', held = v.players[v.raider].act === 'struggle' && live;
    this.fill.style.scale = `${v.breath.toFixed(3)} 1`;
    this.seconds.set(String(Math.ceil(v.breath * RAID_SECONDS)));
    this.low.set(v.breath < 0.34);
    this.last.set(v.breath < 0.17);
    const worth = v.stake;
    this.stake.set(`+${worth} if you get home`);
    this.staked.set(worth > 0);
    this.must.set(v.doOrDie && !worth);
    this.bonus.set(v.bonusOn && !v.bonusTaken);
    this.double.set(v.superTackleOn);
    let n = 0;
    for (const p of v.players) if (p.side !== v.raidingSide) this.men[6 - n++].className = this.standing(p) ? '' : 'out';
    for (const e of events) if (e.kind === 'tag' || e.kind === 'bonus') this.pop(e.x, e.kind === 'tag' ? e.y + 0.5 : 1.8, e.z, camera, width, height);
      else if (e.kind === 'raidEnd') this.root.classList.add('quiet');
    this.touchName.set(held ? 'Lunge' : 'Touch');
    this.ready.touch.set(live && line.want !== 'dodge' && (held || v.mark >= 0));
    this.ready.dodge.set(live && v.tackler >= 0);
    this.pull.set(held);
    if (held) this.pullFill.style.scale = `${v.struggle.toFixed(3)} 1`;
    if (line.text) this.writer.say(this.line, line.text);
    this.lined.set(line.text !== '');
    this.urgent.set(line.now);
    for (const k of ['moves', 'touch', 'dodge'] as const) this.want[k].set(line.want === k);
  }

  private standing(p: PlayerView): boolean {
    return p.onMat && p.act !== 'touched' && p.act !== 'bench';
  }

  private pop(x: number, y: number, z: number, camera: PerspectiveCamera, width: number, height: number): void {
    V.set(x, y, z).project(camera);
    this.plus.style.translate = `${(V.x * 0.5 + 0.5) * width}px ${(0.5 - V.y * 0.5) * height}px`;
    this.plus.classList.remove('on');
    void this.plus.offsetWidth;
    this.plus.classList.add('on');
  }
}
