// Runs one match: reads the controls, moves the session on, and turns events into words, sound and camera.
import { Plane, Raycaster, Vector2, Vector3 } from 'three';
import S from './engine/engine.js';
import * as audio from './audio.js';
import { save } from './save.js';

const side = (team) => (team ? 1 : -1);
const ground = new Plane(new Vector3(0, 1, 0), -0.6), ray = new Raycaster(), at = new Vector3(), v2 = new Vector2();
const count = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const DODGED = { jump: 'Jumped it!', duck: 'Ducked!', side: 'Too quick!' };

export class Game {
  constructor(stage, input, hud) { Object.assign(this, { stage, input, hud }); this.paused = false; }

  start(session, { teams, looks, venue, roster, label, onTick, onEnd, attract = false }) {
    this.stop();
    Object.assign(this, { session, teams, onTick, onEnd, attract, paused: false, ended: false, heat: 0.2, still: 0, filmed: -1 });
    this.stage.setVenue(venue);
    this.stage.dress(roster, looks);
    this.input.on = !attract; this.input.take();
    this.hud.label = label;
    if (attract) this.hud.end(); else this.hud.begin(teams);
  }
  stop() { this.session?.close(); this.session = null; this.input.on = false; this.hud.end(); }
  get mine() { const s = this.session; return s?.me === null ? undefined : s?.match.players.find((p) => p.seat === s.me); }
  get team() { return this.session.team ?? 0; }

  /** Another machine has taken over the match, or this one has. Play carries on where it was. */
  swap(session) { this.session.close(); session.names = this.session.names; this.session = session; }

  frame(dt, frameMs) {
    const s = this.session, { stage } = this;
    if (!s) return;
    const me = this.mine, h = s.match.h;
    if (stage.replay || (this.paused && s.solo)) { this.input.take(); this.hud.replay(!!stage.replay); } else {
      this.hud.replay(false);
      s.advance(dt, this.controls(me, h), (m) => this.tick(m));
      if (!this.session) return;
    }
    if (!stage.replay) stage.blend(s.prev, s.match.raw, s.k, s.off);
    const live = h.phase === 'raid', now = this.mine;
    this.mood(s.match, dt);
    const reach = now && live ? s.match.players[now.id === h.raider ? h.reach : now.team !== h.att ? h.raider : -1] : null;
    const target = reach && Math.hypot(reach.x - now.x, reach.z - now.z) < (now.id === h.raider ? S.C.kick : S.C.tackleRange) ? reach : null;
    if (!this.attract) this.tell(s.match, now, target);
    const camera = now ?? (s.me === null ? null : { id: -1, team: this.team });
    stage.draw(s.match, this.attract ? null : camera, now ? target : null, this.paused && s.solo ? 1e-5 : dt, frameMs, !this.attract);
    this.hud.names(s, stage);
  }

  controls(me, h) {
    const [x, y] = this.input.read(), team = me?.team ?? this.team, f = -side(team);
    let aim = -1;
    if (this.input.pointer && this.input.mode === 'key' && me && me.id === h.raider) {
      const [px, py] = this.input.pointer;
      ray.setFromCamera(v2.set((px / innerWidth) * 2 - 1, 1 - (py / innerHeight) * 2), this.stage.cam);
      if (ray.ray.intersectPlane(ground, at)) {
        let best = 1.1;
        for (const p of this.session.match.players) if (p.team !== me.team && !p.out) { const d = Math.hypot(p.x - at.x, p.z - at.z); if (d < best) { best = d; aim = p.id; } }
      }
    }
    return { x: f * y, z: f * x, press: this.input.take(), aim };
  }

  tick(match) {
    this.stage.record(match.raw);
    const { h, players } = match;
    for (const e of match.events) {
      this.stage.actors.react(e, players);
      this.stage.fx.react(e, players);
      this.hear(e, h, players);
      if (!this.attract) this.say(e, h, players);
      this.onTick?.(h, e, match);
    }
    this.onTick?.(h, null, match);
    if (h.phase === 'result') {
      const key = h.half * 100 + h.raid;
      if (h.pt > 0.62 && this.filmed !== key) { this.filmed = key; this.film = h.big || h.dragged ? this.stage.tape.slice() : null; }
      if (this.session.solo && this.film && h.pt > 2.1 && !this.attract) { this.stage.tape = this.film; this.film = null; this.stage.startReplay(); }
    }
    if (h.phase === 'over' && h.pt > 3.2 && !this.ended) { this.ended = true; this.onEnd?.(match); }
  }

  buzz(ms) { if (save.buzz && !this.attract) navigator.vibrate?.(ms); }
  hear(e, h, players) {
    const loud = this.attract ? () => {} : audio.sfx, { cam } = this.stage;
    switch (e.type) {
      case 'whistle': loud('whistle'); break;
      case 'swing': loud('swing'); break;
      case 'touch': loud('slap'); audio.cheer(0.45); cam.bump(0.35); this.buzz(30); break;
      case 'dodge': loud('whoosh'); break;
      case 'tackle': loud('slide'); break;
      case 'grab': loud('thud'); audio.cheer(0.35); cam.bump(0.6); this.buzz(60); break;
      case 'shove': loud('thud'); cam.bump(0.5); this.buzz(50); break;
      case 'evade': audio.cheer(0.5); if (e.n) audio.hush(0.25); break;
      case 'break': loud('drum'); audio.cheer(0.9); cam.bump(0.8); this.buzz([40, 40, 60]); break;
      case 'bonus': loud('point'); break;
      case 'result': {
        loud('whistle');
        if (h.big) { if (!this.attract) audio.bigMoment(); cam.bump(0.9); this.buzz([60, 50, 120]); } else if (h.resTeam >= 0) loud(this.teamWon(h) ? 'point' : 'bad');
        audio.cheer(h.big ? 1.3 : h.resTeam >= 0 ? 0.8 : 0.2);
        break;
      }
      case 'over': audio.cheer(1.5); break;
    }
  }
  teamWon(h) { return h.resTeam === this.team; }

  say(e, h, players) {
    const { hud } = this, us = this.team, me = this.mine, kit = (t) => this.teams[t].kit[0];
    switch (e.type) {
      case 'set': {
        const mine = me && me.id === h.raider;
        if (h.dod) hud.call('Do or die', h.att === us ? 'Score or you are out' : 'Stop him and he is out', { color: 'var(--out)' });
        else hud.call(h.att === us ? (mine ? 'Your raid' : 'We raid') : 'Defend', '', { small: true, hold: 1.5 });
        break;
      }
      case 'evade': if (e.p === me?.id) hud.call(DODGED[e.k] ?? 'Dodged!', '', { small: true, hold: 0.8 }); break;
      case 'break': hud.call(e.p === me?.id ? 'Broke free!' : 'He is loose!', '', { small: true }); break;
      case 'bonus': hud.call('Bonus', '+1', { small: true, hold: 0.9 }); break;
      case 'call': if (e.p === me?.id) hud.call('Go!', '', { small: true, hold: 0.6 }); break;
      case 'half': hud.call('Half time', '', { hold: 2.2 }); break;
      case 'golden': hud.call('Golden raids', 'All square. One raid each.', { hold: 2 }); break;
      case 'result': {
        const pts = Math.max(h.pts0, h.pts1), color = h.resTeam >= 0 ? kit(h.resTeam) : undefined, name = this.teams[h.resTeam]?.name;
        const what = { home: h.resTouches ? count(h.resTouches, 'touch', 'touches') + (h.resBonus ? ' and bonus' : '') : 'Bonus point', tackled: 'Tackled', out: 'Out of court', time: 'Out of time', doordie: 'Nothing to show' }[h.how];
        if (h.how === 'empty') hud.call('Empty raid', '', { small: true });
        else if (h.big) hud.call(h.big, `${name} +${pts}`, { color, hold: 2 });
        else hud.call(what, `${name} +${pts}`, { color, hold: 1.7 });
        break;
      }
    }
  }

  /** What to do right now, in a few plain words, and which button does it. */
  tell(match, me, target) {
    const { hud } = this, { h, players } = match, us = this.team, live = h.phase === 'raid', r = players[h.raider];
    hud.update(h, players);
    const raider = me && me.id === h.raider;
    let now = 0, wait = 0, role = 'none', warn = 0;
    if (live && me && !me.out) {
      if (raider) {
        role = me.st === 'held' ? 'held' : 'raid';
        const d = target ? Math.hypot(target.x - me.x, target.z - me.z) : 9;
        if (h.threatBy >= 0 && me.cool <= 0) { now |= 4; warn = 0.75; } else if (target && !target.touched) now |= d < S.C.tag ? 1 : 2;
        if (me.cool > 0) wait |= 4;
        if (d > S.C.kick) wait |= 3;
      } else if (me.team !== h.att) {
        role = me.st === 'hold' ? 'hold' : 'defend';
        const open = r && (h.touches || r.st === 'stumble' || r.st === 'kick' || r.st === 'tag' || Math.abs(Math.atan2(Math.sin(Math.atan2(me.z - r.z, me.x - r.x) - r.yaw), Math.cos(Math.atan2(me.z - r.z, me.x - r.x) - r.yaw))) > 1.5);
        if (target && open && me.st === 'move' && me.cool <= 0) now |= 1;
        if (!target) wait |= 1;
        if (h['call' + me.team] > 0) wait |= 2;
        if (me.cool > 0) wait |= 4;
      }
    } else if (live && !me && h.att === us) role = 'cheer';
    hud.role(role); hud.light(now, wait); hud.warn(warn);
    const held = live && r?.st === 'held', own = this.teams[us].kit[0], foe = this.teams[1 - us].kit[0];
    hud.tug(held, h.att === us ? h.tug : 1 - h.tug, own, foe, me?.st === 'held' ? 'Tap, tap, tap!' : me?.st === 'hold' ? 'Hold him!' : h.att === us ? 'Fight!' : 'Get in there!');
    if (this.lesson) return hud.goal(...this.lesson);
    if (!live || held) return hud.goal();
    if (raider) {
      if (h.touches) hud.goal('Run home!', `${count(h.touches + h.bonus, 'point')} if you make it`, 'yes');
      else if (h.left < 6) hud.goal('Get back!', 'Time is nearly up', 'no');
      else if (h.dod) hud.goal('Do or die', 'Touch someone or take the bonus', 'no');
      else if (!h.baulk) hud.goal('Cross the line', '');
      else hud.goal('Touch someone', h.startDef >= 6 && !h.bonus ? 'or step over the gold line for a bonus' : 'then run home');
    } else if (me && h.touches) hud.goal('Stop him!', `${count(h.touches, 'man', 'men')} out if he gets home`, 'no');
    else hud.goal();
  }

  /** How exciting is it? Drives the crowd, the dhol and the stands. */
  mood(match, dt) {
    const { h, players } = match, live = h.phase === 'raid' && !this.stage.replay, r = players[h.raider];
    let heat = 0.15;
    if (live && r) {
      const near = Math.min(...players.filter((p) => p.team !== r.team && !p.out).map((p) => Math.hypot(p.x - r.x, p.z - r.z)));
      heat = Math.min(1, 0.2 + 0.4 * Math.max(0, 1 - (near - 1) / 2.4) + (h.touches ? 0.45 : 0) + (r.st === 'held' ? 0.6 : 0) + (h.dod ? 0.15 : 0) + (h.left < 6 ? 0.2 : 0));
    } else if (h.phase === 'result' || h.phase === 'over') heat = 0.35;
    if (live && h.left < 5.5 && Math.ceil(h.left) !== this.beat) { this.beat = Math.ceil(h.left); if (!this.attract) audio.sfx('tick'); }
    this.stage.noise = Math.min(1, audio.atmosphere(this.attract ? 0.1 : this.paused ? 0 : heat, live && !this.attract && !this.paused, dt));
  }
}
