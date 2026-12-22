import { Vector3 } from 'three';
import type { PerspectiveCamera } from 'three';
import type { GameEvent } from '../contract.ts';
import type { SimPlayer, SimView } from '../sim/index.ts';
import { OPEN } from '../stage/floor.ts';

const el = (id: string): HTMLElement => {
  const found = document.getElementById(id);
  if (!found) throw new Error(`#${id} is missing`);
  return found;
};

const TAGS = ['', 'TOUCH', 'DOUBLE', 'TRIPLE', 'QUAD', 'RAMPAGE', 'UNREAL', 'ALL OUT'] as const;
const END = {
  escape: ['HOME', 'Home with'], caught: ['CAUGHT', 'They held on'], breathless: ['OUT OF BREATH', 'The chant broke'],
  out: ['OUT OF BOUNDS', 'One foot over the edge'], empty: ['EMPTY RAID', 'Home with nothing'],
} as const;
const V = new Vector3();

/** Only transforms, opacity and class names change during play. */
export class Hud {
  private readonly root = el('hud');
  private readonly breath = el('breath-fill');
  private readonly breathBox = el('breath');
  private readonly tags = el('tags');
  private readonly call = el('call');
  private readonly hint = el('hint');
  private readonly mark = el('mark');
  private readonly attack = el('attack');
  private readonly attackLabel = el('attack-label');
  private readonly awaken = el('awaken');
  private readonly pull = el('pull');
  private readonly pullFill = el('pull-fill');
  private callUntil = 0;
  private callRank = 0;
  private clock = 0;
  private shownTags = -1;
  private pulling = false;
  private phase = '';
  private hinted = '';
  /** What a new player has already done, so each lesson shows once. */
  readonly learned = new Set<string>();
  teach = true;

  show(on: boolean): void {
    this.root.classList.toggle('on', on);
    if (on) { this.shownTags = -1; this.callUntil = 0; this.call.classList.remove('on'); }
  }

  private shout(text: string, sub: string, tone: string, rank: number, span: number): void {
    if (this.clock < this.callUntil && rank < this.callRank) return;
    this.call.dataset.tone = tone;
    this.call.children[0].textContent = text;
    this.call.children[1].textContent = sub;
    this.call.classList.remove('on');
    void this.call.offsetWidth;
    this.call.classList.add('on');
    this.callUntil = this.clock + span;
    this.callRank = rank;
  }

  update(v: SimView, events: readonly GameEvent[], me: number, camera: PerspectiveCamera, width: number, height: number, dt: number): void {
    this.clock += dt;
    if (this.callUntil && this.clock > this.callUntil) { this.callUntil = 0; this.call.classList.remove('on'); }
    const r = v.players[v.raider];
    for (const e of events) this.react(e, v, me);
    this.breath.style.setProperty('--left', v.breath.toFixed(3));
    this.breathBox.classList.toggle('low', v.breath < 0.3 && v.phase === 'raid');
    this.breathBox.classList.toggle('burn', r.act === 'charge');
    if (v.tags !== this.shownTags) {
      this.shownTags = v.tags;
      if (v.tags) this.tags.children[0].textContent = `+${v.tags + (v.bonusTaken ? 1 : 0)}`;
      this.tags.classList.toggle('on', v.tags > 0);
    }
    this.attack.style.setProperty('--charge', String(r.act === 'charge' ? r.charge : r.primed > 0 ? 1 : 0));
    this.awaken.style.setProperty('--meter', String(r.awake ? 1 : v.meter));
    this.awaken.classList.toggle('ready', v.meter >= 1 && !r.awake);
    const held = r.act === 'struggle' && v.phase === 'raid';
    if (v.phase !== this.phase) this.root.dataset.phase = this.phase = v.phase;
    if (held !== this.pulling) {
      this.pulling = held;
      this.attackLabel.textContent = held ? 'Pull' : 'Attack';
      this.attack.classList.toggle('pull', held);
    }
    this.pull.classList.toggle('on', held);
    if (held) this.pullFill.style.scale = `${v.struggle} 1`;
    this.target(v, r, camera, width, height);
    this.lesson(v, r);
  }

  private react(e: GameEvent, v: SimView, me: number): void {
    switch (e.kind) {
      case 'tag': if (v.players[v.raider].act !== 'struggle') this.shout(TAGS[Math.min(e.combo, 7)] || 'TOUCH', '', 'hit', 1 + e.combo, 0.75); this.learned.add('attack'); break;
      case 'phantom': this.shout('PHANTOM', 'strike now', 'phantom', 3, 0.9); this.learned.add('evade'); break;
      case 'awaken': if (e.actor === me) this.shout('AWAKEN', '', 'awaken', 5, 1); break;
      case 'bonus': this.shout('BONUS', '+1', 'hit', 1, 0.8); break;
      case 'breakFree': this.shout('BROKE FREE', '', 'awaken', 4, 0.8); break;
      case 'chargeFull': this.learned.add('charge'); break;
      case 'raidEnd': {
        const [big, small] = END[e.result];
        const title = e.superRaid ? 'SUPER RAID' : e.superTackle ? 'SUPER TACKLE' : big;
        this.shout(title, e.result === 'escape' ? `${small} ${e.points} point${e.points === 1 ? '' : 's'}` : small, e.result === 'escape' ? 'awaken' : 'lost', 9, 2.4);
        break;
      }
      default:
    }
    if (v.tags) this.learned.add('attack');
  }

  /** The ring on the mat says who is in reach; the bracket and the button light up only when he is open. */
  private target(v: SimView, r: SimPlayer, camera: PerspectiveCamera, width: number, height: number): void {
    const best = v.mark >= 0 ? v.players[v.mark] : null, open = best !== null && (best.open > OPEN || r.primed > 0);
    this.attack.classList.toggle('near', best !== null);
    this.attack.classList.toggle('hot', open);
    if (!best || !open) { this.mark.classList.remove('on'); return; }
    V.set(best.x, 1.15 + best.y, best.z).project(camera);
    const seen = V.z < 1 && Math.abs(V.x) < 1.05 && Math.abs(V.y) < 1.05;
    this.mark.classList.toggle('on', seen);
    if (seen) this.mark.style.translate = `${(V.x * 0.5 + 0.5) * width}px ${(0.5 - V.y * 0.5) * height}px`;
  }

  private lesson(v: SimView, r: SimPlayer): void {
    let say = '';
    if (this.teach && v.phase === 'raid') {
      const home = Math.abs(r.x) < 0.6 || r.x * (v.raidingSide ? -1 : 1) < 0;
      if (r.act === 'struggle') say = 'Tap Pull and push for the line';
      else if (home && !v.tags) say = 'Cross the line';
      else if (v.tags) say = 'Get home!';
      else if (!this.learned.has('attack')) say = 'Get close and touch a defender';
      else if (!this.learned.has('charge')) say = 'Hold to charge, let go to dash';
    }
    if (say === this.hinted) return;
    this.hinted = say;
    if (say) this.hint.textContent = say;
    this.hint.classList.toggle('on', say !== '');
  }
}
