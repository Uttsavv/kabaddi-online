// The game's data, in one object. The workbench edits it; the game loads it
// (see gamedata.js). Everything has a default here, so a saved file only has
// to carry what changed, and older files keep loading as fields are added.
import { SPEC, DEFAULT_SQUADS } from './cfg_game.js';
import VIDEOS_DB from './videos_db.json';

export const VERSION = 2;
// Bring older saved data forward. v2: the workbench previews the newest athlete body by default.
export function migrate(d, from) { if ((from || 1) < 2 && d.models && d.models.athlete) d.models.athlete.body = VERSIONS.body[VERSIONS.body.length - 1].id; d.version = VERSION; return d; }

// Raid Lab's own constants (kabaddi/raidlab/lab.js, const T) next to the
// main game's SPEC, in the same [default, min, max, step, label] shape.
export const LAB_SPEC = {
  'Raid Lab: movement': {
    lab_walk: [3.2, 1, 6, 0.1, 'Walk speed (m/s)'], lab_sprint: [5.9, 2, 9, 0.1, 'Sprint speed (m/s)'],
    lab_accel: [15, 4, 40, 0.5, 'Acceleration'], lab_brake: [26, 4, 60, 0.5, 'Braking'], lab_turnSlow: [0.55, 0, 1, 0.01, 'Slow down when turning'],
  },
  'Raid Lab: touches and dives': {
    lab_tagReach: [1.75, 0.8, 3, 0.05, 'Tag reach (m)'], lab_tagTime: [0.42, 0.15, 1, 0.01, 'Tag time (s)'], lab_tagHit: [0.17, 0.05, 0.5, 0.01, 'Tag lands at (s)'],
    lab_hitStop: [0.09, 0, 0.3, 0.01, 'Hit stop (s)'], lab_diveDist: [2.3, 1, 4, 0.05, 'Dive distance (m)'], lab_diveTime: [0.5, 0.2, 1, 0.01, 'Dive time (s)'], lab_diveSafe: [0.28, 0, 1, 0.01, 'Dive safe window (s)'],
  },
  'Raid Lab: defenders': {
    lab_gap: [1.9, 1, 3, 0.05, 'Gap kept from raider (m)'], lab_defSpeed: [3.0, 1, 6, 0.1, 'Defender speed'], lab_defAccel: [9, 2, 30, 0.5, 'Defender reaction'],
    lab_pounceRange: [1.7, 0.8, 3, 0.05, 'Pounce range (m)'], lab_windup: [0.3, 0, 1, 0.01, 'Pounce wind-up (s)'], lab_lungeSpeed: [6.4, 2, 10, 0.1, 'Lunge speed'],
    lab_lungeTime: [0.36, 0.1, 1, 0.01, 'Lunge time (s)'], lab_catchR: [0.62, 0.2, 1.5, 0.02, 'Catch radius (m)'], lab_joinDelay: [0.22, 0, 1, 0.01, 'Second defender joins after (s)'],
    lab_stumble: [1.0, 0, 3, 0.05, 'Stumble after a miss (s)'], lab_biteChance: [0.45, 0, 1, 0.01, 'Chance a defender bites on a feint'], lab_nerve: [0.35, 0, 1, 0.01, 'Defender nerve'],
  },
  'Raid Lab: struggle': {
    lab_strugTime: [2.6, 1, 6, 0.1, 'Struggle time (s)'], lab_strugBase: [0.55, 0, 2, 0.01, 'Base drive'], lab_strugTap: [0.32, 0, 1, 0.01, 'Drive per tap'],
    lab_strugPer: [0.16, 0, 1, 0.01, 'Weight per holder'], lab_reachArm: [1.05, 0.5, 2, 0.05, 'Arm reach (m)'], lab_finalLunge: [1.2, 0.5, 2, 0.05, 'Final lunge (m)'], lab_raidTime: [30, 10, 60, 1, 'Raid clock (s)'],
  },
};
export const TUNING_SPEC = { ...SPEC, ...LAB_SPEC };
// Raid Lab keys carry a lab_ prefix (the game and Raid Lab both have accel, brake, raidTime).
export function tuningDefaults() { const o = {}; for (const g in TUNING_SPEC) for (const k in TUNING_SPEC[g]) o[k] = TUNING_SPEC[g][k][0]; return o; }

export const RATINGS = [['spd', 'Speed'], ['str', 'Strength'], ['agi', 'Agility'], ['raid', 'Raiding'], ['tkl', 'Tackling'], ['stam', 'Stamina']];
export const ROLES = ['Raider', 'Left corner', 'Right corner', 'Left cover', 'Right cover', 'Centre', 'All-rounder'];
export const BUILDS = {
  tall: { name: 'Tall reacher', s: [1.05, 0.95] }, dodger: { name: 'Low dodger', s: [0.95, 1.0] }, power: { name: 'Power raider', s: [1.0, 1.1] },
  corner: { name: 'Corner (grip)', s: [1.0, 1.1] }, cover: { name: 'Cover (quick)', s: [1.0, 1.0] }, std: { name: 'Standard', s: [1, 1] },
};
function defaultSquads() {
  return DEFAULT_SQUADS.map((t) => ({ ...t, players: t.players.map((p, i) => ({ ...p, name: p.n, skin: t.skin[i] ?? 0.5,
    build: p.role === 'Raider' ? (i ? 'dodger' : 'tall') : /corner/i.test(p.role) ? 'corner' : /cover/i.test(p.role) ? 'cover' : 'power' })) }));
}

export const VENUES = { gym: 'School gym (walls, windows, banners)', tv: 'TV arena (stands, LED boards, light cones)', neon: 'Neon void (grid, light crowd)', open: 'Open ground (village mat, no stands)' };
export const SURFACES = { toon: 'Toon (anime ink)', standard: 'Realistic', lambert: 'Flat' };
const COURT = { halfL: 6.5, halfW: 5, lobby: 1, baulk: 3.75, bonus: 4.75 };
function defaultArenas() {
  return {
    spike: { name: 'Spike gym', venue: 'gym', surface: 'toon', outline: 1, bg: '#f3e2c4', fogNear: 26, fogFar: 70, mat: '#e8673a', mat2: '#d9542c', lobby: '#f2c48d', line: '#fff7e8', midline: '#fff7e8', bonusLine: '#fff7e8', floor: '#c89a62',
      sky: '#fff3e0', ground: '#8a6a50', hemi: 1.35, sun: 1.4, crowd: 0.55, tiers: 4, banner1: '限界突破  ·  BREAK YOUR LIMIT', banner2: '一球入魂  ·  ONE RAID, ONE SOUL', led: '', logo: 'KABADDI', glow: 0, court: { ...COURT }, props: [] },
    prime: { name: 'Prime Time arena', venue: 'tv', surface: 'standard', outline: 0, bg: '#05070f', fogNear: 30, fogFar: 90, mat: '#1f4fd6', mat2: '#1a45bf', lobby: '#f08a24', line: '#ffffff', midline: '#ffffff', bonusLine: '#ffffff', floor: '#0b0f1c',
      sky: '#bfd4ff', ground: '#20242e', hemi: 1.0, sun: 2.2, crowd: 0.92, tiers: 9, banner1: '', banner2: '', led: '★ RAID  ★ TACKLE  ★ DO OR DIE', logo: 'KABADDI', glow: 0, court: { ...COURT }, props: [] },
    neon: { name: 'Neon', venue: 'neon', surface: 'lambert', outline: 0, bg: '#07040f', fogNear: 20, fogFar: 55, mat: '#0d0b1d', mat2: '#120f27', lobby: '#1b0f2c', line: '#3ff5ff', midline: '#ff3fd2', bonusLine: '#ffe14d', floor: '#07040f',
      sky: '#9a8cff', ground: '#120a20', hemi: 1.4, sun: 1.0, crowd: 0.6, tiers: 0, banner1: '', banner2: '', led: '', logo: 'KABADDI', glow: 1, court: { ...COURT }, props: [] },
    village: { name: 'Village ground', venue: 'open', surface: 'standard', outline: 0, bg: '#cfe3f2', fogNear: 30, fogFar: 110, mat: '#b9875a', mat2: '#b07e52', lobby: '#c99a6b', line: '#fbf6ea', midline: '#fbf6ea', bonusLine: '#fbf6ea', floor: '#7d8f4a',
      sky: '#e8f3ff', ground: '#6b5a3a', hemi: 1.3, sun: 2.0, crowd: 0.35, tiers: 0, banner1: '', banner2: '', led: '', logo: '', glow: 0, court: { ...COURT }, props: [] },
  };
}

// What the game plays for each action. clip = a name from the loaded clip
// sets (athlete.glb, kabaddi_moves.glb, or any clip file loaded later).
export const SLOT_GROUPS = [
  ['raider', 'Raider'], ['defender', 'Defender'], ['react', 'Falls and reactions'], ['cel', 'Celebrations'],
];
const S = (id, group, name, clip, o = {}) => ({ id, group, name, clip, speed: 1, fade: 0.18, loop: !!o.loop, ...o });
export const SLOTS = [
  S('raider_walkin', 'raider', 'Walk in from the midline', 'KB_idle_raider_walkin', { loop: true }),
  S('raider_idle', 'raider', 'Stance (prowl)', 'KB_idle_raider_prowl', { loop: true }),
  S('raider_walk', 'raider', 'Walk', 'Walk_Loop', { loop: true }),
  S('raider_run', 'raider', 'Run', 'Jog_Fwd_Loop', { loop: true }),
  S('raider_sprint', 'raider', 'Sprint home', 'Sprint_Loop', { loop: true }),
  S('raider_feint', 'raider', 'Feint', 'KB_raider_feint'),
  S('raider_hand_touch', 'raider', 'Hand touch', 'KB_raid_hand_touch__raider'),
  S('raider_running_touch', 'raider', 'Running hand touch', 'KB_raid_running_hand_touch__raider'),
  S('raider_turning_touch', 'raider', 'Turning hand touch', 'KB_raid_turning_hand_touch__raider'),
  S('raider_toe_touch', 'raider', 'Toe touch', 'KB_raid_toe_touch__raider'),
  S('raider_bonus', 'raider', 'Bonus', 'KB_raid_bonus'),
  S('raider_side_kick', 'raider', 'Side kick', 'KB_raid_side_kick__raider'),
  S('raider_back_kick', 'raider', 'Back kick', 'KB_raid_back_kick__raider'),
  S('raider_scorpion', 'raider', 'Scorpion kick', 'KB_raid_scorpion_kick__raider'),
  S('raider_dubki', 'raider', 'Dubki (duck under)', 'KB_raid_dubki__raider'),
  S('raider_frog_jump', 'raider', 'Frog jump', 'KB_raid_frog_jump__raider'),
  S('raider_lion_jump', 'raider', 'Lion jump', 'KB_raid_lion_jump__raider'),
  S('raider_escape', 'raider', 'Escape: drag and reach', 'KB_raid_escape_reach__raider', { loop: true }),
  S('def_ready', 'defender', 'Ready stance', 'KB_idle_def_ready', { loop: true }),
  S('def_chain_shuffle', 'defender', 'Chain shuffle', 'KB_def_chain_shuffle__left_corner', { loop: true }),
  S('def_taunt', 'defender', "Corner's dare (clap)", 'KB_def_taunt_clap'),
  S('def_ankle_hold', 'defender', 'Ankle hold', 'KB_def_ankle_hold__corner'),
  S('def_thigh_hold', 'defender', 'Thigh hold', 'KB_def_thigh_hold__cover'),
  S('def_thigh_dive', 'defender', 'Thigh dive', 'KB_def_thigh_dive__defender'),
  S('def_waist_hold', 'defender', 'Waist hold', 'KB_def_waist_hold__defender'),
  S('def_block', 'defender', 'Block', 'KB_def_block__centre'),
  S('def_dash', 'defender', 'Dash', 'KB_def_dash__cover'),
  S('def_chain_close', 'defender', 'Chain tackle', 'KB_def_chain_close__left_cover'),
  S('react_tackled', 'react', 'Tackled (raider)', 'KB_react_tackled'),
  S('react_knockback', 'react', 'Knocked back', 'KB_react_knockback'),
  S('react_dejected', 'react', 'Dejected', 'KB_react_dejected'),
  S('react_revival', 'react', 'Revived', 'KB_react_revival'),
  S('cel_raid_point', 'cel', 'Raid point', 'KB_cel_fist_pump'),
  S('cel_super_raid', 'cel', 'Super raid', 'KB_cel_thigh_slap_roar'),
  S('cel_taunt', 'cel', 'Taunt (moustache twirl)', 'KB_cel_moustache_twirl'),
  S('cel_tear_book', 'cel', 'Tear the book', 'KB_cel_tear_book'),
  S('cel_tackle', 'cel', 'Tackle point (high-five)', 'KB_cel_team_highfive__defender_1'),
  S('cel_super_tackle', 'cel', 'Super tackle', 'KB_cel_super_tackle__defender_1'),
  S('cel_respect', 'cel', 'Touch the mat', 'KB_cel_touch_mat'),
  S('cel_win', 'cel', 'Match won (title dance)', 'KB_cel_title_dance', { loop: true }),
];

// Props built from simple shapes so they cost nothing to ship. kind picks
// the builder in items.js; a loaded .glb item uses kind 'glb'.
export const ITEM_KINDS = { trophy: 'Trophy', bench: 'Team bench', chair: 'Referee chair', adboard: 'Ad board', scoreboard: 'Scoreboard', cone: 'Marker cone',
  bottle: 'Water bottle', towel: 'Towel', camera: 'TV camera', flag: 'Corner flag', screen: 'Big screen', drum: 'Dhol drum', speaker: 'Speaker stack', plant: 'Potted plant' };
function defaultItems() {
  return {
    trophy: { name: 'League trophy', kind: 'trophy', color: '#f2c14e', accent: '#7a4b12', text: '', scale: 1 },
    bench_home: { name: 'Home bench', kind: 'bench', color: '#ff7a1a', accent: '#2b2b33', text: '', scale: 1 },
    bench_away: { name: 'Away bench', kind: 'bench', color: '#2f7bff', accent: '#2b2b33', text: '', scale: 1 },
    ref_chair: { name: 'Referee chair', kind: 'chair', color: '#e6e6e6', accent: '#3a3a44', text: '', scale: 1 },
    adboard: { name: 'Ad board', kind: 'adboard', color: '#14161f', accent: '#ff7a1a', text: 'KABADDI LEAGUE', scale: 1 },
    scoreboard: { name: 'Scoreboard', kind: 'scoreboard', color: '#101218', accent: '#ffd23f', text: 'COB 24 · 21 HAW', scale: 1 },
    cone: { name: 'Marker cone', kind: 'cone', color: '#ff6a00', accent: '#ffffff', text: '', scale: 1 },
    bottle: { name: 'Water bottle', kind: 'bottle', color: '#3fb6ff', accent: '#ffffff', text: '', scale: 1 },
    towel: { name: 'Towel', kind: 'towel', color: '#ffffff', accent: '#ff7a1a', text: '', scale: 1 },
    camera: { name: 'TV camera', kind: 'camera', color: '#22252e', accent: '#d8263a', text: '', scale: 1 },
    screen: { name: 'Big screen', kind: 'screen', color: '#0b0d14', accent: '#2f7bff', text: 'SUPER RAID!', scale: 1 },
    dhol: { name: 'Dhol drum', kind: 'drum', color: '#b5462b', accent: '#f1e0c0', text: '', scale: 1 },
    speaker: { name: 'Speaker stack', kind: 'speaker', color: '#1b1c22', accent: '#5a5d68', text: '', scale: 1 },
    plant: { name: 'Potted plant', kind: 'plant', color: '#2f8f4a', accent: '#b0643a', text: '', scale: 1 },
  };
}

// A sound is a list of layers mixed together. tone: an oscillator from f Hz
// gliding to f*slide; noise: filtered noise. All times in seconds.
// Loading an audio file into a sound replaces the layers with that file.
const T = (f, d, w = 'sine', v = 0.5, slide = 0, delay = 0, o = {}) => ({ k: 'tone', f, d, w, v, slide, delay, ...o });
const N = (d, v, f = 2000, delay = 0) => ({ k: 'noise', d, v, f, delay });
function defaultSounds() {
  return {
    touch: { name: 'Hand touch lands', layers: [T(220, 0.18, 'triangle', 0.5, 0.5), N(0.08, 0.4, 4000)] },
    slap: { name: 'Slap / tag', layers: [N(0.06, 0.6, 6000), T(900, 0.05, 'square', 0.12)] },
    drum: { name: 'Drum hit', layers: [T(120, 0.35, 'sine', 0.9, 0.4), N(0.12, 0.3, 900)] },
    bigDrum: { name: 'Big drum (point scored)', layers: [T(90, 0.6, 'sine', 1, 0.35), T(60, 0.7, 'sine', 0.6, 0.5, 0.02), N(0.25, 0.5, 700)] },
    whistle: { name: "Referee's whistle", layers: [T(2900, 0.45, 'sine', 0.22, 0, 0, { vib: 32, vibDepth: 140, atk: 0.02, hold: 0.35 })] },
    roar: { name: 'Crowd roar', layers: [N(1.6, 0.55, 1400)] },
    beat: { name: 'Heartbeat (must score)', layers: [T(55, 0.18, 'sine', 0.8, 0.7), T(52, 0.16, 'sine', 0.6, 0.7, 0.2)] },
    dubki: { name: 'Dubki whoosh', layers: [N(0.25, 0.25, 1200), T(300, 0.2, 'sine', 0.15, 0.4)] },
    close: { name: 'Chain closes', layers: [T(160, 0.25, 'sawtooth', 0.12, 1.8)] },
    click: { name: 'Menu click', layers: [T(1200, 0.04, 'square', 0.08)] },
    buzzer: { name: 'Raid clock buzzer', layers: [T(180, 0.6, 'square', 0.25, 0.98), T(184, 0.6, 'square', 0.2, 0.98)] },
    grab: { name: 'Grab / hold lands', layers: [N(0.1, 0.7, 1800), T(140, 0.22, 'sine', 0.7, 0.5)] },
    thud: { name: 'Body hits the mat', layers: [T(70, 0.3, 'sine', 1, 0.4), N(0.18, 0.6, 500)] },
    chant: { name: '"Kabaddi" chant pulse', layers: [T(196, 0.16, 'triangle', 0.25, 1.05), T(196, 0.16, 'triangle', 0.25, 1.05, 0.2), T(220, 0.22, 'triangle', 0.25, 0.95, 0.4)] },
  };
}
// Music tracks (ElevenLabs takes in the project's kabaddi/audio folder).
// file is relative to the game folder, so the game loads it as-is.
export const MUSIC_DEFAULT = {
  theme: { name: 'Main theme', when: 'Title screen', file: 'audio/kabaddi_theme_A.mp3', loop: false, vol: 0.8 },
  menu: { name: 'Menu loop', when: 'Menus and team select', file: 'audio/kabaddi_menu_A.mp3', loop: true, vol: 0.6 },
  raid: { name: 'Raid tension', when: 'Under each raid, rises with tension', file: 'audio/kabaddi_raidloop_A.mp3', loop: true, vol: 0.45 },
  stinger: { name: 'Do-or-die stinger', when: 'Do-or-die raid or super tackle', file: 'audio/kabaddi_stinger_A.mp3', loop: false, vol: 0.9 },
  victory: { name: 'Victory', when: 'Full-time win', file: 'audio/kabaddi_victory_B.mp3', loop: false, vol: 0.85 },
};
export const CROWD_DEFAULT = { level: 0.6, lowHz: 500, highHz: 1400, q: 0.6, hush: 0.15 };

// Versions of each asset. Nothing is deleted: a new model, clip or take is added
// as a version, and the data says which one the game uses. "file" is where it
// lives in the project (kabaddi/...), so a version maps to a file in the repo.
export const VERSIONS = {
  body: [
    { id: 'v1', label: 'Mannequin (Quaternius base)', date: '2026-12-13', file: 'raid/assets/athlete.glb', note: 'Quaternius Universal Base Character, CC0. Smooth low-detail body, kit painted from bone weights.' },
    { id: 'v2', label: 'Stocky athlete (MakeHuman)', date: '2026-12-14', file: 'studio/athlete/athlete_mh.glb', note: 'MakeHuman CC0 male, stocky and muscular, with hair and eyes. Same rig and bone names. Provisional: Utsav is still choosing between this, a stylized body and a paid one.' },
  ],
  // Game action -> clip versions (hand-made first, then real mocap retargeted to the rig).
  clips: {
    raider_walkin: ['KB_idle_raider_walkin', 'MC_walk'],
    raider_idle: ['KB_idle_raider_prowl', 'MC_prowl', 'MC_stance'],
    raider_dubki: ['KB_raid_dubki__raider', 'MC_duck'],
    def_chain_shuffle: ['KB_def_chain_shuffle__left_corner', 'MC_shuffle'],
    def_ready: ['KB_idle_def_ready', 'MC_stance_def'],
  },
};
export function defaultModels() {
  return { athlete: { name: 'Athlete', src: 'builtin', body: 'v2', scale: 1, yOffset: 0, outline: 0.012, toon: 1 } };
}

// Clips of real kabaddi on official PKL / broadcaster YouTube channels, cut to
// the moment by start/end seconds. check: 'captions' = the broadcast
// commentary at that time names the move (found in the video's captions);
// 'title' = only the video's title says the move is in it (times are a
// guess, check by eye); 'eye' = someone watched it and confirmed it here.
const V = (slot, title, vid, start, end, check, note, ch = 'Pro Kabaddi (official)') => ({ slot, title, vid, start, end, check, note, ch });
// Moves database (reference/kabaddi_moves.csv) rows not already in the list are
// added; rows that match a hand-picked entry (same video, start within 4 s) tag it.
export const VIDEO_GROUPS = { raid_super_raid: 'Super raid', def_tackle: 'Tackle', def_super_tackle: 'Super tackle', raid_unspecified: 'Raid (other)', raid_shoulder_vault: 'Shoulder vault', raid_hand_fend: 'Hand fend', def_pile_support: 'Pile-on support', def_taunt_clap: 'Defender clap taunt', def_out_of_bounds: 'Pushed out of bounds', def_roar_stare: 'Roar and stare', foul_neck_hold: 'Foul: neck hold', foul_line_out: 'Foul: line out', react_disbelief: 'Disbelief', cel_smile: 'Smile', cel_team_highfive: 'Team high-five', cel_tears_of_joy: 'Tears of joy', cel_sportsmanship_handshake: 'Handshake', cel_lie_on_mat: 'Lie on the mat', cel_bow_arrow: 'Bow and arrow', cel_trophy_lift: 'Trophy lift' };
export const VIDEO_ANIM = { raid_super_raid: 'raider_running_touch', def_tackle: 'def_chain_close', def_super_tackle: 'def_chain_close', raid_unspecified: 'raider_hand_touch', raid_hand_fend: 'raider_escape', raid_shoulder_vault: 'raider_lion_jump', def_pile_support: 'def_chain_close', def_out_of_bounds: 'def_dash', def_taunt_clap: 'def_ready', def_roar_stare: 'def_ready', foul_neck_hold: 'def_waist_hold', foul_line_out: 'react_knockback', react_disbelief: 'react_dejected', cel_smile: 'cel_raid_point', cel_team_highfive: 'cel_raid_point', cel_tears_of_joy: 'cel_win', cel_sportsmanship_handshake: 'cel_respect', cel_lie_on_mat: 'cel_win', cel_bow_arrow: 'cel_super_raid', cel_trophy_lift: 'cel_win' };
export function mergeVideoDb(list) {
  const have = new Set(list.map((v) => v.id).filter(Boolean)); let added = 0;
  for (const r of VIDEOS_DB) {
    if (have.has(r.id)) continue;
    const twin = list.find((v) => !v.id && v.vid === r.vid && Math.abs((v.start || 0) - r.start) <= 4);
    if (twin) { Object.assign(twin, { id: r.id, inst: r.inst, move: r.move, angle: r.angle, replay: r.replay, outcome: r.outcome, sit: r.sit, db: 1 }); continue; }
    list.push({ ...r }); added++;
  }
  return added;
}
export function defaultVideos() { const l = baseVideos(); mergeVideoDb(l); return l; }
function baseVideos() {
  return [
    V('raider_dubki', 'Pardeep Narwal dubki vs a super-tackle setup', 'Fkj9fqS6NsA', 18, 33, 'captions', '"There\'s a super tackle opportunity, so where does he go? He goes with the dubki."'),
    V('raider_dubki', 'Pardeep breaks through the chain', 'Fkj9fqS6NsA', 33, 47, 'captions', '"Breaks through right there... the Dubki King is back."'),
    V('raider_running_touch', 'Pardeep: big reach on the touch, then a super raid', 'Fkj9fqS6NsA', 46, 62, 'captions', '"Big reach, the extension is good... three points."'),
    V('raider_dubki', 'Pardeep dubki hat-trick', 'Fkj9fqS6NsA', 64, 80, 'captions', '"That is a hat-trick, that is a dubki."'),
    V('raider_lion_jump', 'Pawan Sehrawat: the high flyer\'s jump', 'ij4TsUFgMbA', 31, 48, 'captions', '"High flyer at his very best... take a look at that athleticism."'),
    V('raider_lion_jump', 'Pawan jumps the dive', 'ij4TsUFgMbA', 47, 58, 'captions', '"He\'s pushed... goes in for that dive again" (a defender dives, Pawan goes over).'),
    V('raider_lion_jump', 'Pawan jumps over a defender', 'ij4TsUFgMbA', 103, 114, 'captions', '"Now he jumps over... two-point play."'),
    V('raider_lion_jump', 'Lion jump instead of a dubki over a set chain', 'ij4TsUFgMbA', 116, 137, 'captions', '"Even if the chain was ready for the dubki, he goes up, he comes down... three points."'),
    V('def_ankle_hold', 'Chiyaneh ankle hold and the stare', 'DPoSvvMRs4o', 34, 50, 'captions', '"There is the... look at that, the fire and the intensity in those eyes."'),
    V('cel_tackle', 'Chiyaneh gets a high-five', 'DPoSvvMRs4o', 99, 112, 'captions', '"Mohammadreza Chiyaneh with a high five, and a celebration worthy of a high five."'),
    V('def_taunt', 'Shadloui threatens, claps and crouches "like a bat"', 'p5R0RgK1--I', 19, 33, 'captions', '"Threatening, clapping, tempted... crouching like a bat." Then the raider kicks.'),
    V('def_ankle_hold', 'Shadloui takes the kick and deposits him behind the end line', 'p5R0RgK1--I', 27, 42, 'captions', '"He takes it by the front of his body. The assist comes in... deposit him behind the end line."'),
    V('def_block', 'Shadloui block', 'p5R0RgK1--I', 0, 12, 'captions', '"Threatening, clapping. Unbelievable, what a block that is."'),
    V('def_ankle_hold', '"Holding it like a piece of sugar cane"', 'p5R0RgK1--I', 180, 203, 'captions', 'Super tackle: "He ain\'t going to let go. He\'s going to crush that ankle."'),
    V('cel_super_tackle', 'Pirates "roaring, jumping, soaring" after a super tackle', 'p5R0RgK1--I', 203, 220, 'captions', '"Rises, falls, conquered... the Pirates are roaring, jumping, soaring."'),
    V('def_chain_close', 'Gujarat super tackle', 'lJMCn_u5LXo', 25, 47, 'captions', '"He gives them the opportunity... two points, super tackle."'),
    V('def_chain_close', 'Sachin\'s super tackle on Rohani', 'lJMCn_u5LXo', 85, 113, 'captions', '"Rohani comes in. No. Yes. Very well done, Sachin."'),
    V('raider_lion_jump', 'Raider goes up and comes down over a super-tackle chain', 'lJMCn_u5LXo', 112, 122, 'captions', '"Goes up. Comes down."'),
    V('def_dash', 'Hand slides from the inside: 1 vs 3 super tackle', 'lJMCn_u5LXo', 228, 252, 'captions', '"The hand slides from the inside... was some part of the body within the field of play?" Note the neck-hold warning right after: never animate neck holds.'),
    V('cel_taunt', 'Devank twirls his moustache at the crowd', 'nFf-20-C3RE', 12, 38, 'captions', '"Gives that moustache a twirl a few times... I\'m here and I know I\'m the best."'),
    V('cel_tear_book', 'Devank tears the book', 'nFf-20-C3RE', 49, 70, 'captions', '"He\'s doing what Jaideep did after the win last season... I will rewrite the book."'),
    V('react_tackled', 'Cheralathan brings him down: all out', 'y8Ic1ZTvXrA', 17, 33, 'captions', '"Dharmaraj Cheralathan brings him down." PKL Season 2.'),
    V('raider_escape', 'The dangling hand still reaching for the midline', 'y8Ic1ZTvXrA', 106, 126, 'captions', '"She thought he was heading towards the midline. The dangling hand was still going."'),
    V('def_waist_hold', 'Fazel pulls him back', 'vIrRv4IaXrE', 19, 31, 'captions', '"Every part of his body has been pulled back, and how."'),
    V('def_waist_hold', 'Out of a back hold', 'vIrRv4IaXrE', 46, 58, 'captions', '"Way up, coming out of a back hold."'),
    V('raider_scorpion', 'S for Scorpion Kick ft. Jasvir Singh', 'iswTjNbHJgA', 0, 0, 'title', 'Explainer. Times not checked yet.'),
    V('raider_running_touch', "Naveen Kumar's running hand touch, deconstructed", '5tWw1cDjv_k', 0, 0, 'title', 'Explainer. Times not checked yet.'),
    V('raider_running_touch', 'Nitin Tomar explains the running hand touch', 'bjbpw9XGWKY', 0, 0, 'title', 'Coaching explainer. Times not checked yet.'),
    V('raider_toe_touch', 'Toe touch skill drill', 'yNqDoK-DQR8', 0, 0, 'title', 'Coaching channel, not official PKL. Times not checked yet.', 'Coaching channel'),
    V('raider_bonus', 'Bonus taken from under a defender\'s arm (PKL 12 highlights)', 'qeN03V8lCZs', 0, 0, 'title', 'Star Sports highlights. The bonus and the thigh-slap dare are in here; times not checked yet.', 'Star Sports'),
    V('cel_win', 'Dabang Delhi K.C. with the PKL 12 trophy', 'oe6uMq2Ip6Q', 0, 0, 'title', 'Title celebration. Times not checked yet.'),
    V('cel_tear_book', 'Jaideep explains the tear-the-book celebration (Hindi)', 'WRj8jnZ9i5c', 0, 0, 'title', 'Press conference. Times not checked yet.'),
  ];
}

export function defaults() {
  return {
    format: 'kabaddi-gamedata', version: VERSION,
    tuning: tuningDefaults(),
    squads: defaultSquads(),
    arenas: defaultArenas(), arena: 'spike',
    slots: Object.fromEntries(SLOTS.map((s) => [s.id, { clip: s.clip, speed: s.speed, fade: s.fade, loop: s.loop }])),
    items: defaultItems(),
    sounds: defaultSounds(), crowd: { ...CROWD_DEFAULT },
    music: JSON.parse(JSON.stringify(MUSIC_DEFAULT)), poseEdits: {},
    // Extra space between partners in a two-player move, in metres: [along the line between them, sideways].
    // Toe touch: the raider's toe should brush the side of the defender's foot, not jam into it.
    partnerGap: { 'raid-toe-touch': [0.05, 0.06] },
    models: defaultModels(),
    videos: defaultVideos(),
    // Engine sections (workbench/src/engine): filled on first edit, so older files load unchanged.
    looks: {}, materials: {}, animGraphs: {}, sequences: {},
  };
}

// Merge a loaded file over the defaults: unknown keys are kept, missing ones
// come from the defaults, so old files and partial files both load.
export function merge(base, inc) {
  if (!inc || typeof inc !== 'object') return base;
  const out = { ...base };
  for (const k in inc) {
    const a = base[k], b = inc[k];
    if (Array.isArray(b)) out[k] = b;
    else if (b && typeof b === 'object' && a && typeof a === 'object' && !Array.isArray(a)) out[k] = merge(a, b);
    else out[k] = b;
  }
  return out;
}
