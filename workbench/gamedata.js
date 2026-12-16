// gamedata.js: load the Kabaddi Workbench's gamedata.json into the game.
//
//   import { applyGameData, clipFor, makeSfx } from './gamedata.js';
//   const data = await (await fetch('gamedata.json')).json();
//   applyGameData(data, { C, SQUADS, STYLES, COURT, T });
//
// Every section is optional: anything missing keeps the game's own default.
// Sections: tuning, squads, arenas + arena, slots, items, sounds + crowd,
// models, videos (reference only), clipFiles (extra clip .glb files to load).

export function applyGameData(data, t = {}) {
  if (!data || (data.format && data.format !== 'kabaddi-gamedata')) throw new Error('not a kabaddi gamedata file');
  // 1. Tuning numbers. C is the game's cfg object (raid/src/cfg.js); T is Raid Lab's const T,
  //    whose keys are stored with a lab_ prefix (lab_walk, lab_tagReach...).
  if (data.tuning) {
    if (t.C) for (const k in data.tuning) if (k in t.C) t.C[k] = data.tuning[k];
    if (t.T) for (const k in data.tuning) if (k.startsWith('lab_') && k.slice(4) in t.T) t.T[k.slice(4)] = data.tuning[k];
  }
  // 2. Teams. The game reads p.n for the name; the workbench keeps both n and name.
  if (data.squads && t.SQUADS) {
    const sq = data.squads.map((s) => ({ ...s, players: s.players.map((p) => ({ ...p, n: p.name ?? p.n })) }));
    t.SQUADS.length = 0; t.SQUADS.push(...sq);
  }
  // 3. Arena: the chosen arena's colours go into STYLES[key] (the game's arena.js
  //    reads mat, mat2, lobby, line, bg, fog, hemi, sun from there) and its sizes into COURT.
  const A = data.arenas && data.arenas[data.arena];
  if (A) {
    if (t.COURT) Object.assign(t.COURT, A.court);
    if (t.STYLES) {
      const key = A.venue === 'open' ? 'village' : A.surface === 'toon' ? 'spike' : A.venue === 'neon' ? 'neon' : 'prime';
      const hex = (c) => parseInt(String(c).replace('#', ''), 16);
      Object.assign(t.STYLES[key] || (t.STYLES[key] = {}), {
        name: A.name, bg: hex(A.bg), fog: [hex(A.bg), A.fogNear, A.fogFar], mat: A.mat, mat2: A.mat2, lobby: A.lobby, line: A.line,
        hemi: [hex(A.sky), hex(A.ground), A.hemi], sun: [0xffffff, A.sun], arena: A,
      });
      t.styleKey = key;
    }
  }
  return t;
}

// Which clip the game should play for an action, with speed, blend-in and loop.
//   const s = clipFor(data, 'raider_toe_touch');  // { clip, speed, fade, loop }
//   athletes.play(i, { clip: s.clip, speed: s.speed, fade: s.fade, once: !s.loop });
export function clipFor(data, action) { return (data.slots && data.slots[action]) || null; }

// Pose tweaks made in the workbench, added on top of a clip. Call after the
// mixer updates, for each clip that is playing: applyPoseEdits(data, 'KB_raid_bonus', bonesByName, time, weight)
export function applyPoseEdits(data, clip, bones, t, w = 1, THREE = globalThis.THREE) {
  const ed = data.poseEdits && data.poseEdits[clip]; if (!ed || !THREE) return;
  const q = new THREE.Quaternion(), e = new THREE.Euler(), R = Math.PI / 180;
  for (const b in ed) {
    const K = ed[b], bn = bones[b]; if (!bn || !K.length) continue; let v;
    if (t <= K[0][0]) v = K[0][1]; else if (t >= K[K.length - 1][0]) v = K[K.length - 1][1];
    else { let i = 0; while (K[i + 1][0] < t) i++; const a = K[i], c = K[i + 1], u = (t - a[0]) / (c[0] - a[0]), s = u * u * (3 - 2 * u); v = [0, 1, 2].map((j) => a[1][j] + (c[1][j] - a[1][j]) * s); }
    e.set(v[0] * R * w, v[1] * R * w, v[2] * R * w); bn.quaternion.multiply(q.setFromEuler(e));
  }
}
// Which body file the game should load (versions are kept, the data picks one).
export const BODY_FILES = { v12: 'studio/athlete/roster-detail.glb', v11: 'studio/athlete/roster.glb', v10: 'studio/athlete/court-detail.glb', v9: 'studio/athlete/court.glb', v8: 'studio/athlete/mhr.glb', v7: 'studio/athlete/kit.glb', v6: 'studio/athlete/cover.glb', v5: 'studio/athlete/raider.glb', v4: 'studio/athlete/fit.glb', v3: 'raid/assets/league.glb', v1: 'raid/assets/athlete.glb', v2: 'studio/athlete/athlete_mh.glb' };
export function bodyFile(data) { return BODY_FILES[(data.models && data.models.athlete && data.models.athlete.body) || 'v1']; }

// Music for a moment: 'theme' | 'menu' | 'raid' | 'stinger' | 'victory'.
//   const m = musicFor(data, 'raid'); const a = new Audio(m.file); a.loop = m.loop; a.volume = m.vol; a.play();
export function musicFor(data, key) { return (data.music && data.music[key]) || null; }

// Sound effects from the data: returns { touch(), whistle(), ... } like the game's sfx.
// ctx: an AudioContext; dest: the node to play into (the game's master gain).
export function makeSfx(data, ctx, dest) {
  const bufs = {};
  const out = {};
  for (const [id, s] of Object.entries(data.sounds || {})) {
    out[id] = () => {
      const t0 = ctx.currentTime + 0.005; const g = ctx.createGain(); g.gain.value = s.gain ?? 1; g.connect(dest);
      if (s.file) {
        const go = (b) => { const src = ctx.createBufferSource(); src.buffer = b; src.connect(g); src.start(); };
        if (bufs[id]) go(bufs[id]);
        else { const bin = Uint8Array.from(atob(s.file.split(',')[1]), (c) => c.charCodeAt(0)).buffer; ctx.decodeAudioData(bin).then((b) => { bufs[id] = b; go(b); }); }
        return;
      }
      for (const L of s.layers || []) {
        const at = t0 + (L.delay || 0), d = Math.max(0.01, L.d);
        if (L.k === 'tone') {
          const o = ctx.createOscillator(), gg = ctx.createGain(); o.type = L.w || 'sine'; o.frequency.setValueAtTime(L.f, at);
          if (L.slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, L.f * L.slide), at + d);
          if (L.vib) { const l = ctx.createOscillator(), lg = ctx.createGain(); l.frequency.value = L.vib; lg.gain.value = L.vibDepth || 0; l.connect(lg); lg.connect(o.frequency); l.start(at); l.stop(at + d + 0.05); }
          if (L.atk || L.hold) { gg.gain.setValueAtTime(0, at); gg.gain.linearRampToValueAtTime(L.v, at + (L.atk || 0.005)); gg.gain.setValueAtTime(L.v, at + Math.max(L.atk || 0.005, L.hold || 0)); gg.gain.linearRampToValueAtTime(0, at + d); }
          else { gg.gain.setValueAtTime(L.v, at); gg.gain.exponentialRampToValueAtTime(0.001, at + d); }
          o.connect(gg); gg.connect(g); o.start(at); o.stop(at + d + 0.05);
        } else {
          const n = ctx.createBufferSource(), b = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * d), ctx.sampleRate), x = b.getChannelData(0);
          for (let i = 0; i < x.length; i++) x[i] = (Math.random() * 2 - 1) * (1 - i / x.length);
          n.buffer = b; const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = L.f || 2000; const gg = ctx.createGain(); gg.gain.value = L.v;
          n.connect(f); f.connect(gg); gg.connect(g); n.start(at);
        }
      }
    };
  }
  return out;
}

// Props placed on the chosen arena: [{ item, x, z, rot, s }] with item = an id in data.items.
// Build them with the workbench's items.js (buildItem) or swap in your own models.
export function propsFor(data) { const A = data.arenas && data.arenas[data.arena]; return (A && A.props || []).map((p) => ({ ...p, def: data.items[p.item] })); }
