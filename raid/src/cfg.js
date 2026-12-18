// Every tunable number in the game lives here. The dev panel (F5 / ` / ⚙)
// edits these live, saves them in localStorage, and exports/imports JSON.
// Each entry: [default, min, max, step, label]
export const SPEC = {
  'Raider': {
    raidSpeed: [3.4, 1.5, 8, 0.1, 'Walk/strafe speed (m/s)'],
    sprintMul: [1.8, 1, 2.6, 0.01, 'Sprint multiplier'],
    burstMul: [1.6, 1, 2, 0.01, 'Explosive first-step: extra acceleration x'],
    burstTime: [0.35, 0, 1, 0.01, 'Burst length after a sprint/cut (s)'],
    stance: [0.62, 0, 1, 0.01, 'Raider stance depth (crouch)'],
    bounce: [0.045, 0, 0.12, 0.005, 'Raider toe-bounce height (m)'],
    bounceRate: [7.5, 2, 14, 0.1, 'Toe-bounce rate (steps/s)'],
    handReach: [1.05, 0.5, 2, 0.05, 'Hand touch reach (m)'],
    toeReach: [1.45, 0.7, 2.4, 0.05, 'Toe touch reach (m)'],
    handDur: [0.38, 0.15, 1, 0.01, 'Hand touch time (s)'],
    toeDur: [0.55, 0.2, 1.2, 0.01, 'Toe touch time (s)'],
    aimAssist: [2.3, 0, 4, 0.1, 'Touch aim-assist radius (m)'],
    aimCone: [75, 20, 180, 1, 'Aim-assist cone (deg)'],
    dubkiDur: [0.42, 0.2, 1, 0.01, 'Dubki duration (s)'],
    dubkiSpeed: [6.4, 2, 10, 0.1, 'Dubki burst speed'],
    dubkiCd: [1.1, 0.2, 4, 0.05, 'Dubki cooldown (s)'],
    raidTime: [30, 10, 60, 1, 'Raid clock (s)'],
    staminaDrain: [0.022, 0, 0.1, 0.001, 'Stamina drain /s (sprint x3)'],
  },
  'Chain defence': {
    defSpeed: [4.0, 2, 8, 0.1, 'Defender speed'],
    defAccel: [18, 4, 40, 0.5, 'Defender reaction (higher = snappier)'],
    defCrouch: [0.92, 0.3, 1, 0.01, 'Defender stance depth'],
    chainSpacing: [1.0, 0.7, 1.6, 0.05, 'Link spacing (m)'],
    chainMax: [1.5, 0.9, 2.4, 0.05, 'Max link stretch before it breaks (m)'],
    keepGap: [1.3, 0.8, 3.5, 0.05, 'Gap the line keeps from raider (m)'],
    closeRange: [2.7, 1, 4.5, 0.05, 'Max distance to close a chain (m)'],
    closeDur: [0.42, 0.15, 1, 0.01, 'Chain close time = raider escape window (s)'],
    closeSpeed: [6.3, 2, 12, 0.1, 'Chain close rush speed'],
    breakT: [1.3, 0, 4, 0.05, 'Broken chain stays weak for (s)'],
    holdRange: [1.25, 0.5, 2.5, 0.05, 'Ankle hold range (m)'],
    diveRange: [3.0, 1.5, 5, 0.05, 'Thigh-hold dive range (m)'],
    diveSpeed: [7.4, 3, 12, 0.1, 'Dive speed'],
    diveDur: [0.36, 0.15, 0.8, 0.01, 'Dive time (s)'],
    diveCatch: [0.7, 0.3, 1.3, 0.02, 'Dive catch radius (m)'],
    dashZone: [3.9, 2.5, 5, 0.05, 'Dash works when raider is this wide (|z| m)'],
    downTime: [0.9, 0.2, 2.5, 0.05, 'Time down after a miss (s)'],
  },
  'Struggle': {
    mashAdd: [0.36, 0.05, 1, 0.01, 'Drive per mash tap'],
    mashMax: [1.4, 0.3, 3, 0.05, 'Max mash burst'],
    mashDecay: [2.4, 0.5, 6, 0.1, 'Mash burst decay /s'],
    pinTime: [1.1, 0.3, 3, 0.05, 'Stalled this long = pinned (s)'],
    struggleMax: [2.8, 1, 8, 0.1, 'Max struggle time (s)'],
    lungeReach: [1.35, 0.6, 2.2, 0.05, 'Final hand-lunge reach to midline (m)'],
    pileJoin: [1.3, 0, 3, 0.05, 'Teammates within this join the pile (m)'],
  },
  'Physics': {
    muFoot: [0.95, 0.4, 2.5, 0.01, 'Foot grip on the mat (static friction)'],
    muSlide: [0.7, 0.2, 2, 0.01, 'Sliding feet (kinetic friction)'],
    leanMax: [0.9, 0.3, 1.5, 0.01, 'Steepest lean the legs can push from (tan of angle)'],
    muBody: [0.45, 0.1, 1.5, 0.01, 'Body sliding on the mat (diver, fallen player)'],
    restitution: [0.08, 0, 0.6, 0.01, 'Bounce when bodies collide'],
    footR: [0.13, 0.05, 0.3, 0.005, 'Foot support radius: lean past this and you stagger (m)'],
    fallLean: [0.5, 0.2, 1, 0.01, 'Lean past this and you fall (m)'],
    stepFast: [7, 2, 20, 0.1, 'How fast the feet re-plant for a new lean (m/s)'],
    stepCatch: [3.4, 1, 8, 0.1, 'Recovery step speed (m/s)'],
    stepTau: [0.08, 0.02, 0.3, 0.005, 'Recovery step reaction (s)'],
    ctrlTau: [0.06, 0.02, 0.3, 0.005, 'Leg response time (s)'],
    massBase: [62, 40, 90, 1, 'Body mass at STR 0 (kg)'],
    massStr: [32, 0, 60, 1, 'Extra mass at STR 99 (kg)'],
    gripBase: [500, 100, 2000, 10, 'Two-hand grip at TKL 0 (N)'],
    gripTkl: [900, 0, 2000, 10, 'Extra grip at TKL 99 (N)'],
    catchTime: [0.1, 0.02, 0.3, 0.005, 'Time hands have to absorb a body on a grab (s)'],
    legPull: [0.8, 0.2, 2, 0.01, 'Leg drive against an ankle hold (x body weight)'],
    gripSlack: [0.22, 0.05, 0.6, 0.01, 'Stretch before an overloaded grip tears (m)'],
    shoveForce: [1400, 200, 3000, 10, 'Dash shove force (N)'],
    substeps: [2, 1, 8, 1, 'Physics substeps per 1/60 s'],
    iters: [4, 1, 12, 1, 'Solver iterations'],
  },
  'CPU': {
    cpuAggro: [0.85, 0, 2, 0.01, 'CPU chain aggression'],
    assist: [0.4, 0, 1, 0.01, 'Help for the human player (0 = CPU plays fair, 1 = easy)'],
    cpuReact: [0.55, 0, 1, 0.01, 'CPU reaction to touches'],
    cpuRaidBrave: [0.55, 0, 1, 0.01, 'CPU raider boldness'],
    cpuBonus: [0.5, 0, 1, 0.01, 'CPU bonus attempt rate'],
    cpuDubki: [0.6, 0, 1, 0.01, 'CPU dubki under closing chains'],
    teamCd: [0.55, 0, 2, 0.05, 'Team pause between tackle attempts (s)'],
  },
  'Raid camera (3rd person)': {
    camDist: [2.8, 1, 6, 0.05, 'Distance behind raider (m)'],
    camHeight: [1.9, 0.8, 4, 0.05, 'Pivot height (m)'],
    camShoulder: [0.72, -1.5, 1.5, 0.02, 'Shoulder offset (m, + = right)'],
    camFov: [72, 45, 100, 1, 'Field of view (deg)'],
    camLag: [14, 2, 40, 0.5, 'Follow stiffness'],
    lookSens: [0.0024, 0.0005, 0.008, 0.0001, 'Mouse look sensitivity'],
    touchSens: [0.0055, 0.001, 0.015, 0.0001, 'Touch-drag look sensitivity'],
    padSens: [2.6, 0.5, 6, 0.1, 'Gamepad look speed'],
    pitchDef: [-0.12, -0.7, 0.3, 0.01, 'Default pitch (rad)'],
    autoYaw: [0.9, 0, 4, 0.05, 'Phone: auto-turn toward defenders'],
    struggleDist: [4.4, 2, 8, 0.1, 'Struggle: camera pulls back to (m)'],
  },
  'Defence camera': {
    endBack: [1.6, 0, 8, 0.1, 'Behind your end line (m)'],
    endHeight: [4.6, 2, 12, 0.1, 'Height (m)'],
    endFov: [58, 35, 90, 1, 'Field of view (deg)'],
    endFollow: [0.55, 0, 1, 0.01, 'Sideways follow of the action'],
    endLook: [1.4, -3, 5, 0.05, 'Look point past the chain (m)'],
    chainCamDist: [3.0, 1.5, 6, 0.1, 'Chain-cam distance (V)'],
  },
  'Drama (Haikyuu)': {
    hitStop: [0.07, 0, 0.3, 0.01, 'Contact hit-stop (s)'],
    hitStopScale: [0.12, 0, 1, 0.01, 'Hit-stop time scale'],
    focus: [0.7, 0, 1, 0.01, 'Hyperfocus: background fade at big moments'],
    cutins: [1, 0, 1, 1, 'Corner close-up panels (0/1)'],
    cutinDur: [1.0, 0.3, 2.5, 0.05, 'Close-up panel time (s)'],
    replay: [1, 0, 1, 1, 'Replay big plays after the whistle (0/1)'],
    replayRate: [0.45, 0.1, 1, 0.01, 'Replay speed'],
    shake: [0.0, 0, 1, 0.01, 'Camera shake (0 = off)'],
    callouts: [1, 0, 1, 1, 'Callout text (0/1)'],
  },
  'Match rules': {
    halfMin: [4, 1, 20, 0.5, 'Half length (min of raid time)'],
    bonusMinDef: [6, 1, 7, 1, 'Bonus line live with this many defenders'],
    superMax: [3, 1, 6, 1, 'Super tackle when defenders ≤'],
    doOrDie: [2, 1, 5, 1, 'Empty raids before do-or-die'],
    allOutPts: [2, 0, 5, 1, 'All-out bonus points'],
  },
  'Audio': {
    volume: [0.7, 0, 1, 0.01, 'Master volume'],
    crowd: [0.6, 0, 1, 0.01, 'Crowd'],
  },
};

export const C = {};
const KEY = 'kb3.cfg';
for (const g in SPEC) for (const k in SPEC[g]) C[k] = SPEC[g][k][0];
try { Object.assign(C, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) {}
export function saveCfg() { try { localStorage.setItem(KEY, JSON.stringify(diffCfg())); } catch (e) {} }
export function diffCfg() { const o = {}; for (const g in SPEC) for (const k in SPEC[g]) if (C[k] !== SPEC[g][k][0]) o[k] = C[k]; return o; }
export function resetCfg() { for (const g in SPEC) for (const k in SPEC[g]) C[k] = SPEC[g][k][0]; saveCfg(); }

// squads: real attribute ratings (0-99) that drive outcomes
// spd: run speed · str: struggle power · agi: escapes, dubki, dodge holds
// raid: reach + touch speed · tkl: hold success + grip · stam: how long they last
const P = (n, num, role, spd, str, agi, raid, tkl, stam) => ({ n, num, role, spd, str, agi, raid, tkl, stam });
export const DEFAULT_SQUADS = [
  { name: 'Coastal Cobras', short: 'COB', color: '#ff7a1a', alt: '#1b1b2a', skin: [0.55, 0.42, 0.62, 0.48, 0.5, 0.38, 0.6],
    players: [
      P('Arjun Rao', 7, 'Raider', 88, 70, 90, 92, 48, 80),
      P('Kiran Bhat', 10, 'Raider', 84, 66, 86, 86, 52, 76),
      P('Dev Malik', 3, 'Left corner', 72, 88, 64, 40, 90, 82),
      P('Sanjay Kale', 5, 'Right corner', 70, 90, 60, 38, 88, 84),
      P('Manoj Iyer', 11, 'Left cover', 74, 80, 70, 52, 80, 78),
      P('Rohit Negi', 4, 'Right cover', 76, 78, 72, 55, 78, 80),
      P('Vivek Saini', 9, 'All-rounder', 80, 76, 78, 72, 70, 82),
    ] },
  { name: 'Highland Hawks', short: 'HAW', color: '#2f7bff', alt: '#f2f2f2', skin: [0.5, 0.36, 0.58, 0.44, 0.52, 0.4, 0.46],
    players: [
      P('Aman Sodhi', 22, 'Raider', 90, 68, 88, 90, 44, 78),
      P('Yash Gill', 8, 'Raider', 82, 72, 84, 88, 50, 74),
      P('Imran Qadri', 2, 'Left corner', 70, 92, 62, 36, 92, 80),
      P('Tej Rathore', 6, 'Right corner', 72, 88, 66, 42, 86, 82),
      P('Omkar Shinde', 12, 'Left cover', 74, 82, 70, 48, 80, 80),
      P('Lakshay Bedi', 15, 'Right cover', 75, 80, 70, 50, 78, 78),
      P('Harsh Tomar', 1, 'All-rounder', 82, 74, 80, 74, 66, 80),
    ] },
];
const SQ = 'kb2.squads';
export let SQUADS = (() => { try { const s = JSON.parse(localStorage.getItem(SQ)); if (s && s.length === 2) return s; } catch (e) {} return JSON.parse(JSON.stringify(DEFAULT_SQUADS)); })();
export function saveSquads() { try { localStorage.setItem(SQ, JSON.stringify(SQUADS)); } catch (e) {} }
export function resetSquads() { SQUADS = JSON.parse(JSON.stringify(DEFAULT_SQUADS)); saveSquads(); return SQUADS; }
