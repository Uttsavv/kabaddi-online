import { Vector3 } from 'three';
import { touchControls } from '../input.js';

const spot = new Vector3();
const $ = (q) => document.querySelector(q);
const ROLES = {
  raid: ['Tag', 'Kick', 'Dodge', ''], defend: ['Tackle', 'Team', 'Dodge', 'Switch'], held: ['Break free'], hold: ['Hold on'], cheer: ['Cheer'], none: [],
};
const CAPS = { key: ['J', 'K', 'Space', 'L'], pad: ['X', 'Y', 'A', 'B'], touch: [] };

export class Hud {
  constructor(input) {
    this.input = input;
    this.el = $('#hud'); this.pads = [...document.querySelectorAll('#pads button')];
    this.goalEl = $('#goal'); this.callEl = $('#call'); this.tugEl = $('#tug'); this.tags = $('#names');
    touchControls(input, $('#zone'), $('#knob'), this.pads);
    const mode = (m) => { document.body.dataset.input = m; this.pads.forEach((b, i) => { b.lastElementChild.textContent = CAPS[m][i] ?? ''; }); };
    input.onMode = mode; mode(input.mode);
    this.last = {};
  }
  /** Writes to the page only when the value moved. */
  put(key, value, write) { if (this.last[key] !== value) { this.last[key] = value; write(value); } }

  begin(teams) {
    this.teams = teams; this.last = {};
    const [a, b] = ['#bug .a', '#bug .b'].map($);
    const light = (c) => { const [r, g, d] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)); return r * 0.3 + g * 0.6 + d * 0.1 > 120; };
    [[a, teams[0]], [b, teams[1]]].forEach(([el, t]) => { el.style.background = t.kit[0]; el.style.color = light(t.kit[0]) ? '#120d08' : '#fff'; el.querySelector('b').textContent = t.short; });
    ['a', 'b'].forEach((k, i) => { const m = $('#men .' + k); m.style.setProperty('--c', teams[i].kit[0]); this.tags.style.setProperty('--' + k, teams[i].kit[0]); m.innerHTML = '<i></i>'.repeat(7); });
    this.el.hidden = false; this.callEl.className = ''; this.goalEl.className = 'off';
    this.role('none');
  }
  /** Real people wear their names. */
  names(session, stage) {
    const named = session.names && !stage.replay && !this.el.hidden ? session.match.players.filter((p) => p.seat >= 0 && p.seat !== session.me && !p.out && session.names.has(p.seat)) : [];
    while (this.tags.children.length < named.length) this.tags.append(document.createElement('span'));
    [...this.tags.children].forEach((el, i) => {
      const p = named[i], at = p && spot.set(stage.view[p.id].x, 2.15, stage.view[p.id].z).project(stage.cam), on = !!at && at.z < 1 && Math.abs(at.x) < 1.05 && Math.abs(at.y) < 1;
      el.hidden = !on;
      if (!on) return;
      const name = session.names.get(p.seat);
      if (el.textContent !== name) el.textContent = name;
      el.className = 'ab'[p.team];
      el.style.transform = `translate(${((at.x + 1) / 2) * innerWidth}px, ${((1 - at.y) / 2) * innerHeight}px) translate(-50%, -100%)`;
    });
  }
  end() { this.el.hidden = true; this.el.classList.remove('replay'); }

  role(r) {
    this.put('role', r, () => {
      const words = ROLES[r];
      this.pads.forEach((b, i) => { b.hidden = !words[i]; b.firstElementChild.textContent = words[i] ?? ''; b.classList.remove('now', 'wait'); });
      $('#pads').classList.toggle('mash', r === 'held' || r === 'hold' || r === 'cheer');
      this.el.classList.toggle('idle', r === 'none');
      this.last.now = this.last.wait = null;
    });
  }
  light(now, wait) {
    this.put('now', now, () => this.pads.forEach((b, i) => b.classList.toggle('now', !!(now & (1 << i)))));
    this.put('wait', wait, () => this.pads.forEach((b, i) => b.classList.toggle('wait', !!(wait & (1 << i)))));
  }
  goal(title = '', text = '', tone = '') {
    this.put('goal', title + '|' + text + '|' + tone, () => {
      this.goalEl.className = title ? tone : 'off';
      if (title) { this.goalEl.firstElementChild.textContent = title; this.goalEl.lastElementChild.textContent = text; }
    });
  }
  call(big, sub = '', { color, small, hold = 1.25 } = {}) {
    const c = this.callEl;
    c.className = ''; void c.offsetWidth;
    c.firstElementChild.textContent = big; c.lastElementChild.textContent = sub;
    c.style.setProperty('--c', color ?? 'var(--haldi)'); c.style.setProperty('--hold', hold + 's');
    c.className = 'show' + (small ? ' small' : '');
  }
  wait(on) { this.put('stall', on, () => $('#stall').classList.toggle('on', on)); }
  warn(v) { this.put('warn', Math.round(v * 10) / 10, (x) => { $('#edge').style.opacity = x; }); }
  tug(on, mine, own, foe, text) {
    this.put('tugOn', on, () => this.tugEl.classList.toggle('on', on));
    if (!on) return;
    this.put('tugText', text, () => { this.tugEl.querySelector('b').textContent = text; this.tugEl.style.setProperty('--own', own); this.tugEl.style.setProperty('--foe', foe); });
    this.tugEl.querySelector('i').style.width = `${Math.round(mine * 1000) / 10}%`;
  }
  replay(on) { this.put('replay', on, () => this.el.classList.toggle('replay', on)); }

  update(h, players) {
    this.put('s0', h.score0, (v) => { $('#bug .a i').textContent = v; });
    this.put('s1', h.score1, (v) => { $('#bug .b i').textContent = v; });
    this.put('att', h.phase === 'raid' || h.phase === 'set' ? h.att : -1, (v) => { $('#bug .a').classList.toggle('on', v === 0); $('#bug .b').classList.toggle('on', v === 1); });
    const t = h.phase === 'raid' ? Math.ceil(h.left) : Math.round(h.raidTime);
    this.put('clock', t, (v) => { $('#clock').textContent = v; });
    this.put('low', h.phase === 'raid' && h.left < 5.5, (v) => $('#clock').classList.toggle('low', v));
    const left = Math.max(0, h.perHalf * 2 - h.raid);
    const round = h.golden ? 'Golden raid' : this.label ?? (h.target ? `First to ${h.target}` : `${h.half === 1 ? '1st' : '2nd'} half, ${left} left`);
    this.put('round', round, (v) => { $('#round').textContent = v; });
    for (const team of [0, 1]) {
      const n = players.filter((p) => p.team === team && !p.out).length;
      this.put('men' + team, n, () => [...$('#men .' + 'ab'[team]).children].forEach((i, k) => i.classList.toggle('on', team ? k < n : 6 - k < n)));
    }
  }
}
