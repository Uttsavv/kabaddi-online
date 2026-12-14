// Every tunable number in the game. The dev panel (F5 or `) edits these live,
// saves them in this browser and exports/imports them as JSON.
// [default, min, max, step, label]
export const SPEC = {
  Raider: {
    raiderSpeed: [4.7, 2, 8, 0.1, 'Run speed (m/s)'],
    touchReach: [0.95, 0.4, 2, 0.05, 'Hand touch reach (m)'],
    kickReach: [1.15, 0.5, 2.2, 0.05, 'Toe touch reach (m)'],
    touchLunge: [3.4, 0, 7, 0.1, 'Touch lunge speed'],
    touchDur: [0.5, 0.2, 1.2, 0.02, 'Hand touch duration (s)'],
    kickDur: [0.62, 0.3, 1.4, 0.02, 'Toe touch duration (s)'],
    aimAssist: [2.2, 0, 4, 0.1, 'Touch aim assist radius (m)'],
    dodgeSpeed: [5.2, 2, 9, 0.1, 'Dubki burst speed'],
    dodgeDur: [0.46, 0.2, 1, 0.02, 'Dubki duration (s)'],
    dodgeCd: [1.25, 0.2, 4, 0.05, 'Dubki cooldown (s)'],
    raidTime: [30, 10, 60, 1, 'Raid clock (s)'],
  },
  Defence: {
    userDefSpeed: [4.3, 2, 8, 0.1, 'Your defender speed'],
    formSpeed: [3.8, 2, 7, 0.1, 'Chain shuffle speed'],
    formDepth: [2.85, 1.5, 5, 0.05, 'Chain depth from midline (m)'],
    keepDist: [1.85, 0.8, 3, 0.05, 'Gap kept from raider (m)'],
    chainSpacing: [1.05, 0.7, 1.6, 0.05, 'Chain link spacing (m)'],
    chainLinkMax: [1.45, 0.9, 2.2, 0.05, 'Max link stretch (m)'],
    holdRange: [1.3, 0.6, 2.2, 0.05, 'Ankle hold range (m)'],
    holdWindup: [0.13, 0.03, 0.4, 0.01, 'Hold wind-up (s)'],
    holdChance: [0.62, 0, 1, 0.01, 'Hold success vs alert raider'],
    holdVulnChance: [0.97, 0, 1, 0.01, 'Hold success after a touch'],
    diveRange: [3.2, 1.5, 5, 0.05, 'Thigh-hold dive range (m)'],
    diveSpeed: [7.2, 3, 12, 0.1, 'Dive speed'],
    diveDur: [0.34, 0.15, 0.7, 0.01, 'Dive duration (s)'],
    diveCatch: [0.66, 0.3, 1.2, 0.02, 'Dive catch radius (m)'],
    dashSpeed: [7.4, 3, 12, 0.1, 'Dash speed'],
    dashPush: [8.6, 3, 14, 0.1, 'Dash push force'],
    downTime: [0.85, 0.2, 2, 0.05, 'Time down after a missed dive (s)'],
    chainCatch: [0.7, 0, 1, 0.01, 'Chance a chain traps a raider who runs into it'],
    tightenDur: [0.42, 0.15, 1, 0.01, 'Chain close time (s) = the raider\'s window to escape'],
    tightenSpeed: [6.2, 2, 10, 0.1, 'Chain close speed'],
    tightenRange: [2.6, 1, 4, 0.05, 'Max distance to start closing the chain (m)'],
    tightenCatch: [0.95, 0.4, 1.6, 0.02, 'Raider must be this close to 2 links when it shuts (m)'],
    tightenWin: [0.85, 0, 1, 0.01, 'Chain catch chance when it shuts on him'],
    chainBreakT: [1.3, 0, 4, 0.05, 'Broken chain stays weak for (s)'],
  },
  Struggle: {
    drive: [0.95, 0.3, 2, 0.01, 'Raider base drive'],
    mashBurst: [0.42, 0.1, 1, 0.01, 'Drive added per mash'],
    burstMax: [1.5, 0.5, 3, 0.05, 'Max mash burst'],
    burstDecay: [2.6, 0.5, 6, 0.1, 'Mash burst decay'],
    ankleW: [0.85, 0.2, 2, 0.01, 'Ankle hold weight'],
    thighW: [1.15, 0.2, 2.5, 0.01, 'Thigh hold weight'],
    chainW: [0.95, 0.2, 2, 0.01, 'Chain holder weight'],
    pileW: [0.72, 0.2, 2, 0.01, 'Pile-on weight'],
    dragSpeed: [1.05, 0.2, 3, 0.05, 'Drag speed per net force'],
    pinRate: [0.85, 0.1, 3, 0.05, 'Pin build rate'],
    pinBase: [0.06, 0, 0.5, 0.01, 'Pin build per second (always)'],
    reachBase: [0.55, 0.2, 1.2, 0.01, 'Raider arm reach to midline (m)'],
    reachBurst: [0.4, 0, 1, 0.01, 'Extra reach when lunging'],
    staminaDrain: [0.2, 0, 1, 0.01, 'Stamina drain per second'],
    breakChance: [0.6, 0, 1, 0.01, 'Dubki escape vs one holder'],
  },
  'Bot AI': {
    botAggr: [1, 0, 2.5, 0.05, 'Bot defence aggression ×'],
    botReact: [1, 0.3, 2.5, 0.05, 'Bot reaction time ×'],
    botDodge: [1, 0, 2.5, 0.05, 'Bot raider dodge ×'],
    trapChance: [0.5, 0, 1.5, 0.01, 'Chain trap trigger chance'],
    mateAggr: [0.42, 0, 1.5, 0.01, 'Your teammates aggression'],
    raiderPatience: [9, 2, 25, 0.5, 'Bot raider patience (s)'],
  },
  Drama: {
    replays: [1, 0, 1, 1, 'Instant replay after big raids'],
    replayLen: [3.2, 1, 8, 0.1, 'Replay covers the last (s)'],
    replaySpeed: [0.5, 0.2, 1, 0.05, 'Replay speed'],
    liveDrama: [0, 0, 1, 1, 'Cuts / flashes DURING play (off = only after the raid)'],
    introCam: [0, 0, 1, 1, 'Close-up camera on raider intro'],
    slowmo: [1, 0, 1, 1, 'Slow motion on/off'],
    slowScale: [0.45, 0.05, 1, 0.01, 'Slow motion speed'],
    slowHold: [0.3, 0.1, 3, 0.05, 'Slow motion on a hold (s, real)'],
    slowTouch: [0, 0, 2, 0.05, 'Slow motion on a touch (s, real)'],
    slowCd: [1.4, 0, 5, 0.1, 'Slow motion cooldown (s)'],
    cuts: [1, 0, 1, 1, 'Camera cuts on/off'],
    cutDur: [1.1, 0.3, 3, 0.05, 'Close-up cut length (s)'],
    intro: [1, 0, 1, 1, 'Raider intro cut-in on/off'],
    impact: [1, 0, 1, 1, 'Impact frames on/off'],
    speedLines: [1, 0, 1, 1, 'Speed lines on/off'],
    shake: [0.45, 0, 3, 0.05, 'Screen shake ×'],
  },
  Camera: {
    fpsFov: [74, 50, 100, 1, 'First person field of view (vertical)'],
    shoulderDist: [1.25, 0.6, 3, 0.05, 'Over-the-shoulder distance (m)'],
    lookSens: [1, 0.2, 3, 0.05, 'Look sensitivity'],
    lookAssist: [1.6, 0, 5, 0.1, 'Defending: turn toward the raider when idle (rad/s)'],
    radar: [1, 0, 1, 1, 'Radar on/off'],
    camHeight: [6.6, 2, 14, 0.1, 'Height (m)'],
    camDist: [10.6, 4, 20, 0.1, 'Distance back (m)'],
    camFov: [60, 30, 90, 1, 'Horizontal field of view'],
    camFollow: [0.45, 0, 1, 0.01, 'Follow the raider sideways'],
  },
  Match: {
    allOutBonus: [2, 0, 5, 1, 'All-out points'],
    superTackleAt: [3, 0, 6, 1, 'Super tackle when defenders ≤'],
    bonusMinDef: [6, 1, 7, 1, 'Bonus line live when defenders ≥'],
    doOrDieAfter: [2, 1, 5, 1, 'Do-or-die after empty raids'],
  },
  Audio: {
    musicVol: [0.55, 0, 1, 0.01, 'Music volume'],
    crowdVol: [1, 0, 2, 0.01, 'Crowd volume'],
  },
};

const KEY = 'kabaddi3d.cfg.v2'; // v2: new calmer defaults, old saved tweaks ignored
export const CFG = {};
export const DEFAULTS = {};
for (const g in SPEC) for (const k in SPEC[g]) { DEFAULTS[k] = SPEC[g][k][0]; CFG[k] = DEFAULTS[k]; }
try {
  const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
  for (const k in saved) if (k in CFG && typeof saved[k] === 'number') CFG[k] = saved[k];
} catch (e) { /* storage blocked: defaults only */ }
export function saveCfg() {
  const diff = {};
  for (const k in CFG) if (CFG[k] !== DEFAULTS[k]) diff[k] = CFG[k];
  try { localStorage.setItem(KEY, JSON.stringify(diff)); } catch (e) { /* ignore */ }
}
export function changedCount() { let n = 0; for (const k in CFG) if (CFG[k] !== DEFAULTS[k]) n++; return n; }

export function buildDevPanel(onChange) {
  const el = document.getElementById('dev');
  const body = el.querySelector('.devbody');
  body.insertAdjacentHTML('beforebegin', '<div class="devlook"><b>Look</b><div class="segc lookseg"><button data-v="broadcast">Broadcast</button><button data-v="anime">Anime</button><button data-v="clean">Clean</button></div></div>');
  const fmt = (v, step) => (step >= 1 ? String(Math.round(v)) : String(+v.toFixed(3)));
  body.innerHTML = Object.entries(SPEC).map(([g, items]) => `
    <details ${g === 'Raider' ? 'open' : ''}><summary>${g}<button class="rg" data-g="${g}">reset</button></summary>
    ${Object.entries(items).map(([k, [d, mn, mx, st, lab]]) => `
      <label class="row" title="${k} (default ${d})"><span>${lab}</span>
      <input type="range" min="${mn}" max="${mx}" step="${st}" data-k="${k}">
      <input type="number" min="${mn}" max="${mx}" step="${st}" data-n="${k}"></label>`).join('')}
    </details>`).join('');
  const sync = () => {
    for (const r of body.querySelectorAll('[data-k]')) { const k = r.dataset.k; r.value = CFG[k]; r.closest('.row').classList.toggle('mod', CFG[k] !== DEFAULTS[k]); }
    for (const r of body.querySelectorAll('[data-n]')) { const k = r.dataset.n; const st = +r.step; r.value = fmt(CFG[k], st); }
    el.querySelector('.devcount').textContent = `${changedCount()} changed`;
  };
  const set = (k, v) => { if (!Number.isFinite(v)) return; CFG[k] = v; saveCfg(); sync(); onChange && onChange(k); };
  body.addEventListener('input', (e) => {
    const k = e.target.dataset.k || e.target.dataset.n; if (!k) return;
    set(k, parseFloat(e.target.value));
  });
  body.addEventListener('click', (e) => {
    const b = e.target.closest('.rg'); if (!b) return;
    e.preventDefault();
    for (const k in SPEC[b.dataset.g]) CFG[k] = DEFAULTS[k];
    saveCfg(); sync(); onChange && onChange();
  });
  el.querySelector('#devreset').addEventListener('click', () => { for (const k in CFG) CFG[k] = DEFAULTS[k]; saveCfg(); sync(); onChange && onChange(); });
  const io = el.querySelector('#devio');
  el.querySelector('#devexport').addEventListener('click', () => {
    io.value = JSON.stringify(CFG, null, 1); io.style.display = 'block'; io.select();
    try { navigator.clipboard.writeText(io.value).then(() => flash('Copied to clipboard'), () => flash('Select the text and copy it')); } catch (e) { flash('Select the text and copy it'); }
  });
  el.querySelector('#devimport').addEventListener('click', () => {
    if (io.style.display !== 'block' || !io.value.trim()) { io.value = ''; io.style.display = 'block'; io.placeholder = 'Paste exported JSON here, then press Import again'; io.focus(); return; }
    try {
      const o = JSON.parse(io.value); let n = 0;
      for (const k in o) if (k in CFG && typeof o[k] === 'number') { CFG[k] = o[k]; n++; }
      saveCfg(); sync(); onChange && onChange(); flash(`Imported ${n} values`); io.style.display = 'none';
    } catch (e) { flash('That is not valid JSON'); }
  });
  el.querySelector('#devclose').addEventListener('click', () => toggle(false));
  const msg = el.querySelector('.devmsg');
  function flash(t) { msg.textContent = t; setTimeout(() => { msg.textContent = ''; }, 2500); }
  function toggle(on) {
    const v = on === undefined ? !el.classList.contains('on') : on;
    el.classList.toggle('on', v); if (v) sync();
    return v;
  }
  sync();
  return { toggle, isOpen: () => el.classList.contains('on') };
}
