// Every screen that is not the match itself. Each page is a function of the saved game, and buttons say what they do in `data-do`.
import { CAREER, LEVELS, TEAMS } from '../data.js';
import { VENUES } from '../world/venues.js';
import { save } from '../save.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const go = (act, title, note = '', { hot, off } = {}) => `<button class="go${hot ? ' hot' : ''}" data-do="${act}"${off ? ' disabled' : ''}><span class="big">${title}</span><small>${note}</small></button>`;
const opts = (key, list, now) => `<div class="row">${list.map(([v, t]) => `<button class="opt${String(v) === String(now) ? ' on' : ''}" data-do="set ${key} ${v}">${t}</button>`).join('')}</div>`;
const block = (label, body) => `<div class="block"><label>${label}</label>${body}</div>`;
const chip = (t) => `<span class="team"><span class="chip" style="--a:${t.kit[0]};--b:${t.kit[1]}"></span>${esc(t.name)}</span>`;
const stars = (n, of = 3) => `<span class="stars">${'★'.repeat(n)}<i>${'★'.repeat(of - n)}</i></span>`;
const back = (to = 'home') => `<button class="back" data-do="${to}">Back</button>`;
const logo = () => document.querySelector('#load .logo').innerHTML;
const CARD = { spd: 'Speed', str: 'Strength', rch: 'Reach', agi: 'Agility', tkl: 'Tackling' };
export const CAP = 95;

const pages = {
  home() {
    const done = save.career.stars.length;
    return ['', `<div class="home"><div class="logo">${logo()}</div><div class="list">
      ${save.learned ? go('quick', 'Play', 'against robots', { hot: true }) : go('learn', 'Learn to play', 'about a minute', { hot: true })}
      ${go('online', 'Online', 'with friends or against them')}
      ${go('career', 'Career', done ? `match ${Math.min(done + 1, CAREER.length)} of ${CAREER.length}` : 'village to the final')}
      ${go('rush', 'Raid rush', save.best ? `best ${save.best} in a row` : 'how many raids can you survive?')}
      ${save.learned ? go('learn', 'Training') : go('quick', 'Play', 'skip the lesson')}
      ${go('settings', 'Settings')}</div></div>`];
  },
  quick() {
    return ['full', `<div class="wide">${back()}<h1>Play</h1>
      ${block('Your team', opts('team', TEAMS.map((t) => [t.id, chip(t)]), save.team))}
      ${block('Against', opts('foe', TEAMS.filter((t) => t.id !== save.team).map((t) => [t.id, chip(t)]), save.foe))}
      ${block('How good are they?', opts('level', LEVELS.slice(1).map((t, i) => [i + 1, t]), save.level))}
      ${block('How long?', opts('raids', [[2, 'Quick, 4 minutes'], [4, 'Normal, 8 minutes'], [8, 'Long, 15 minutes']], save.raids))}
      ${block('Where?', opts('venue', Object.entries(VENUES).map(([k, v]) => [k, v.name]), save.venue))}
      ${go('start', 'Start', '', { hot: true })}</div>`];
  },
  career() {
    const { stars: got, points, card } = save.career, next = got.length;
    let stage = '';
    const steps = CAREER.map((m, i) => {
      const head = m.stage !== stage ? `</div><h2 style="margin-top:14px">${stage = m.stage}</h2><div class="steps">` : '';
      return `${head}<button class="step${i === next ? ' next' : ''}" data-do="fixture ${i}"${i > next ? ' disabled' : ''}><b>${esc(m.foe.name)}</b><small>${VENUES[m.venue].name}</small>${stars(got[i] ?? 0)}</button>`;
    }).join('');
    return ['full', `<div class="wide">${back()}<h1>Career</h1>
      <p>${next >= CAREER.length ? 'You are the champion. Go back for the stars you missed.' : 'Twelve matches from the clay to the cup. Stars make your raider better.'}</p>
      <div>${steps}</div>
      <h2 style="margin-top:22px">Your raider</h2><p>${points ? `${points} ${points === 1 ? 'star' : 'stars'} to spend.` : 'Win stars to improve him.'}</p>
      ${Object.entries(CARD).map(([k, t]) => `<div class="stat"><span>${t}</span><div class="meter"><i style="width:${(card[k] - 45) * 2}%"></i></div><b>${card[k]}</b><button data-do="improve ${k}" aria-label="Improve ${t}"${points && card[k] < CAP ? '' : ' disabled'}>+</button></div>`).join('')}</div>`];
  },
  fixture(i) {
    const m = CAREER[i];
    return ['', `<div style="max-width:430px">${back('career')}<h1>${esc(m.foe.name)}</h1><p>${esc(m.line)}</p>
      <h2>${stars(save.career.stars[i] ?? 0)}</h2>
      <p>One star to win. One each for:<br>${m.goals.map((g) => g.text).join('<br>')}</p>
      ${go(`play ${i}`, 'Play', `${VENUES[m.venue].name}, ${m.raids * 4} raids`, { hot: true })}</div>`];
  },
  settings() {
    return ['full', `<div class="wide">${back()}<h1>Settings</h1>
      ${block('Sound', `<input type="range" min="0" max="1" step=".05" value="${save.sound}" data-slide="sound">`)}
      ${block('Music', `<input type="range" min="0" max="1" step=".05" value="${save.music}" data-slide="music">`)}
      ${block('Vibration', opts('buzz', [['true', 'On'], ['false', 'Off']], save.buzz))}
      ${block('Graphics (restarts the game)', opts('quality', [['auto', 'Automatic'], ['low', 'Fastest'], ['mid', 'Balanced'], ['high', 'Best']], save.quality))}
      ${block('Keys', '<p>Move W A S D or arrows. Tag or tackle J or left click. Kick or call your team K or right click. Dodge Space. Switch player L. Point the mouse at a man to choose him. A gamepad works too.</p>')}<p>Music made with ElevenLabs.</p></div>`];
  },
  pause({ career }) {
    return ['', `<div style="max-width:380px"><h1>Paused</h1><div class="list">${go('resume', 'Resume', '', { hot: true })}${go('settings-in', 'Sound')}${go(career ? 'quit career' : 'quit', 'Leave the match')}</div></div>`];
  },
  sound() {
    return ['', `<div style="max-width:380px">${back('pause')}<h1>Sound</h1>${block('Sound', `<input type="range" min="0" max="1" step=".05" value="${save.sound}" data-slide="sound">`)}${block('Music', `<input type="range" min="0" max="1" step=".05" value="${save.music}" data-slide="music">`)}</div>`];
  },
  over({ title, teams, score, rows, note = '', earned, again, next }) {
    return ['full', `<div class="wide"><h1>${title}</h1>
      ${score ? `<div class="final"><small style="color:${teams[0].kit[0]}">${teams[0].short}</small>${score[0]}<span style="opacity:.4">:</span>${score[1]}<small style="color:${teams[1].kit[0]}">${teams[1].short}</small></div>` : ''}
      ${earned ? `<p style="margin-top:12px">${earned.map((g) => `${g.ok ? '<span class="stars">★</span>' : '<span class="stars"><i>★</i></span>'} ${esc(g.text)}`).join('<br>')}</p>` : ''}
      ${rows ? `<table>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>` : ''}
      <p>${note}</p><div class="list" style="max-width:380px">${next ? go(next[0], next[1], next[2] ?? '', { hot: true }) : ''}${again ? go(again[0], again[1], '', { hot: !next }) : ''}${go('quit', 'Main menu')}</div></div>`];
  },
  online({ rooms, note = '', busy }) {
    return ['full', `<div class="wide">${back()}<h1>Online</h1>
      ${block('Your name', `<input type="text" maxlength="12" value="${esc(save.name)}" placeholder="Player" data-type="name" autocomplete="off">`)}
      <div class="list" style="max-width:430px">${go('host', 'Make a room', 'get a code to share', { hot: true, off: busy })}
      ${go('find', 'Quick match', 'join any open room', { off: busy })}</div>
      <div class="block" style="margin-top:18px"><label>Got a code?</label><div class="row"><input type="text" maxlength="4" data-type="code" placeholder="ABCD" style="text-transform:uppercase;width:120px" autocomplete="off"><button class="opt" data-do="join">Join</button></div></div>
      ${rooms?.length ? block('Open rooms', `<div class="list" style="max-width:430px">${rooms.map((r) => go(`enter ${esc(r.code)}`, esc(r.host), `${r.people} in the room${r.playing ? ', playing now' : ''}`)).join('')}</div>`) : ''}
      <p class="note">${esc(note)}</p></div>`];
  },
  lobby({ code, people, me, host, open, level, raids, note = '' }) {
    const list = (t) => { const mine = people.filter((p) => p.team === t); return `<ul>${mine.map((p) => `<li class="${p.id === me ? 'me' : ''}">${esc(p.name || 'Player')}${p.host ? ', host' : ''}</li>`).join('')}<li class="bot">${7 - mine.length} robots</li></ul>`; };
    return ['full', `<div class="wide">${back('leave')}<label style="color:var(--ink-muted)">Room code</label><div class="code">${esc(code)}</div>
      <p>${open ? 'Anyone can find this room.' : 'Friends join with this code.'} Pick a side: play together against robots, or against each other.</p>
      <div class="cols">${[0, 1].map((t) => `<div style="box-shadow:inset 0 4px 0 ${['var(--kesari)', 'var(--aasmani)'][t]}"><h2>${['Orange', 'Blue'][t]}</h2>${list(t)}${people.find((p) => p.id === me)?.team === t ? '' : `<button class="opt" data-do="side ${t}" style="margin-top:8px">Join ${['orange', 'blue'][t]}</button>`}</div>`).join('')}</div>
      ${host ? block('Robots', opts('room-level', LEVELS.slice(1).map((t, i) => [i + 1, t]), level)) + block('Length', opts('room-raids', [[2, 'Quick'], [4, 'Normal'], [8, 'Long']], raids)) + block('Who can join', opts('room-open', [['true', 'Anyone'], ['false', 'Only with the code']], open)) + go('kickoff', 'Start', '', { hot: true }) : '<p>The host starts the match.</p>'}
      <p class="note">${esc(note)}</p></div>`];
  },
};

export class Menu {
  constructor(actions) {
    this.el = document.querySelector('#menu');
    this.el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-do]');
      if (!b || b.disabled) return;
      const [act, ...args] = b.dataset.do.split(' ');
      actions.tap?.();
      if (act === 'set') this.pick(...args, actions); else actions[act]?.(...args);
    });
    this.el.addEventListener('input', (e) => {
      const { slide, type } = e.target.dataset;
      if (slide) { save[slide] = +e.target.value; actions.levels?.(); }
      if (type === 'name') save.name = e.target.value.trim();
    });
    this.el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.dataset.type === 'code') actions.join(); });
  }
  pick(key, value, actions) {
    const v = value === 'true' ? true : value === 'false' ? false : /^\d+$/.test(value) ? +value : value;
    if (key.startsWith('room-')) { actions.room(key.slice(5), v); return; }
    save[key] = v;
    if (key === 'team' && save.foe === v) save.foe = TEAMS.find((t) => t.id !== v).id;
    if (key === 'quality') actions.quality();
    this.show(this.page, this.arg);
  }
  get code() { return this.el.querySelector('[data-type=code]')?.value.trim().toUpperCase() ?? ''; }
  show(page, arg) {
    const kept = this.page === page ? this.el.firstElementChild?.scrollTop : 0;
    const typing = this.page === page && document.activeElement?.dataset?.type;
    if (typing) { this.later = [page, arg]; clearTimeout(this.wait); this.wait = setTimeout(() => this.page === page && this.show(...this.later), 1200); return; }
    this.page = page; this.arg = arg;
    const [kind, html] = pages[page](arg);
    this.el.innerHTML = `<div class="page ${kind}">${html}</div>`;
    if (kept) this.el.firstElementChild.scrollTop = kept;
    this.el.hidden = false;
    document.body.dataset.screen = page;
  }
  hide() { this.el.hidden = true; this.page = null; document.body.dataset.screen = 'play'; }
}
