// The teams, the career and the lessons. All plain data.
export const TEAMS = [
  { id: 'raiders', name: 'Kesari Raiders', short: 'KES', kit: ['#ff6a13', '#14213d'], base: [74, 70, 72, 74, 68] },
  { id: 'sky', name: 'Neel Titans', short: 'NEE', kit: ['#2aa8dc', '#0d1626'], base: [70, 74, 70, 70, 74] },
  { id: 'thar', name: 'Thar Storm', short: 'THR', kit: ['#e9b72e', '#7c1f1f'], base: [78, 66, 72, 76, 66] },
  { id: 'wolves', name: 'Sahyadri Wolves', short: 'SAH', kit: ['#2f9e55', '#101c16'], base: [68, 78, 68, 68, 76] },
  { id: 'kaveri', name: 'Kaveri Kings', short: 'KAV', kit: ['#c22b3a', '#f2ede2'], base: [72, 72, 76, 72, 70] },
  { id: 'himal', name: 'Himal Hawks', short: 'HIM', kit: ['#e8ecef', '#1c3f8f'], base: [76, 68, 74, 78, 66] },
  { id: 'chilika', name: 'Chilika Tides', short: 'CHI', kit: ['#138f8a', '#f2c14b'], base: [70, 72, 72, 72, 76] },
  { id: 'deccan', name: 'Deccan Bulls', short: 'DEC', kit: ['#3a2f2a', '#ff8f3d'], base: [68, 80, 70, 66, 78] },
];
export const VILLAGE = { id: 'village', name: 'Your village', short: 'YOU', kit: ['#ff6a13', '#14213d'], base: [66, 66, 66, 66, 66] };
export const LEVELS = ['Practice', 'Easy', 'Normal', 'Hard', 'Legend'];

const NAMES = ['Arjun Rao', 'Kiran Bhat', 'Dev Malik', 'Sanjay Kale', 'Manoj Iyer', 'Rohit Negi', 'Vivek Saini', 'Aman Sodhi', 'Yash Gill', 'Imran Qadri', 'Tej Rathore', 'Omkar Shinde', 'Lakshay Bedi', 'Harsh Tomar'];
const TONES = [0.5, 0.75, 0.35, 0.6, 0.3, 0.8, 0.55, 0.85, 0.7, 0.5, 0.45, 0.25, 0.65, 0.4];
// Two raiders, two corners, two covers and an all-rounder.
const ROLES = [[7, -2, 6, 6, -6], [-3, 4, 0, -2, 7], [3, 0, 3, 4, 0], [-2, 6, -2, -2, 6], [5, -3, 5, 5, -4], [-3, 5, 0, 0, 6], [0, 2, 1, 1, 1]];
const KEYS = ['spd', 'str', 'rch', 'agi', 'tkl'];

/** Seven players a side. Faces never repeat on court. `lift` raises a whole team, `hero` is the career player's own card. */
export function squads(home, away, { lift = [0, 0], hero } = {}) {
  const stats = [], looks = [];
  [home, away].forEach((team, t) => ROLES.forEach((role, i) => {
    const face = t * 7 + (i + team.id.length) % 7;
    const card = t === 0 && i === 0 && hero ? hero : null;
    stats.push(Object.fromEntries(KEYS.map((k, n) => [k, card ? card[k] : Math.max(45, Math.min(96, team.base[n] + role[n] + lift[t]))])));
    looks.push({ name: card?.name || NAMES[face], face, tone: TONES[face], num: [7, 4, 10, 3, 9, 5, 1][i], kit: team.kit });
  }));
  return { stats, looks };
}
/** A quick match. The harder levels give the other side better heads and stronger legs. */
export const rivals = (level, perHalf) => ({ config: { level: [Math.min(2, level), level], perHalf }, lift: [0, [0, 0, 0, 4, 8][level]] });
/** Online both sides are the same seven, so only the players differ. */
export const fair = () => [0, 0].flatMap(() => ROLES.map((role) => Object.fromEntries(KEYS.map((k, n) => [k, 71 + role[n]]))));
/** The away side changes shirt if the two would be hard to tell apart. */
export function clash(home, away) {
  const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const [a, b] = [rgb(home.kit[0]), rgb(away.kit[0])];
  return Math.hypot(...a.map((v, i) => v - b[i])) < 110 ? { ...away, kit: [away.kit[1], away.kit[0]] } : away;
}

const W = (n) => ({ text: `Win by ${n} or more`, ok: (r) => r.margin >= n });
const G = {
  touches: (n) => ({ text: `Your team scores ${n} touch points`, ok: (r) => r.mine.touch >= n }),
  tackles: (n) => ({ text: `Make ${n} tackles`, ok: (r) => r.mine.tackle >= n }),
  bonus: (n) => ({ text: `Take ${n} bonus point${n > 1 ? 's' : ''}`, ok: (r) => r.mine.bonus >= n }),
  allOut: { text: 'Get an all out', ok: (r) => r.mine.allOut >= 1 },
  neverOut: { text: 'Never get all out', ok: (r) => r.theirs.allOut === 0 },
  superRaid: { text: 'Pull off a super raid', ok: (r) => r.mine.superRaid >= 1 },
};
const foe = (id) => TEAMS.find((t) => t.id === id);
const side = (name, short, kit, b) => ({ id: name, name, short, kit, base: [b, b, b, b, b] });
/** From a clay court to the final. `level` is how the robots think, `lift` how strong they are. */
export const CAREER = [
  { stage: 'Village', venue: 'village', foe: side('Lower Lane', 'LOW', ['#6b7f3a', '#2c2418'], 62), level: 1, lift: 0, raids: 3, goals: [W(3), G.touches(4)], line: 'The boys from the lower lane say you only run. Show them.' },
  { stage: 'Village', venue: 'village', foe: side('Mill Side', 'MIL', ['#4a6fa8', '#e6dcc4'], 63), level: 1, lift: 0, raids: 3, goals: [G.tackles(2), W(4)], line: 'They hold ankles all day at the mill. Jump the low ones.' },
  { stage: 'Village', venue: 'mela', foe: side('Temple Road', 'TEM', ['#b3392f', '#f0d9a8'], 65), level: 1, lift: 0, raids: 4, goals: [G.bonus(1), W(4)], line: 'Mela night. The whole village has come to watch.' },
  { stage: 'District', venue: 'mela', foe: side('Riverbank', 'RIV', ['#1f8a8a', '#f4efe2'], 66), level: 2, lift: 0, raids: 4, goals: [W(3), G.neverOut], line: 'A scout is sitting in the front row. No pressure.' },
  { stage: 'District', venue: 'hall', foe: side('Railway Colony', 'RLY', ['#8a2f2f', '#1c1c22'], 67), level: 2, lift: 0, raids: 4, goals: [G.allOut, G.tackles(3)], line: 'First time on a mat. It grips. So do they.' },
  { stage: 'District', venue: 'hall', foe: side('Police Lines', 'POL', ['#7a6a3c', '#1e2a4a'], 69), level: 2, lift: 1, raids: 5, goals: [W(5), G.superRaid], line: 'District final. They have not lost here in six years.' },
  { stage: 'League', venue: 'arena', foe: foe('chilika'), level: 2, lift: 0, raids: 5, goals: [W(3), G.bonus(2)], line: 'The league. Lights, cameras, and a corner called the Lock.' },
  { stage: 'League', venue: 'arena', foe: foe('himal'), level: 3, lift: -2, raids: 5, goals: [G.tackles(4), W(4)], line: 'Quick feet from the hills. Hold your line and wait.' },
  { stage: 'League', venue: 'arena', foe: foe('thar'), level: 3, lift: -1, raids: 5, goals: [G.touches(8), G.neverOut], line: 'They raid like a dust storm. Close the door behind them.' },
  { stage: 'League', venue: 'arena', foe: foe('wolves'), level: 3, lift: 0, raids: 5, goals: [G.allOut, W(5)], line: 'Semi-final. The wolves hunt in chains.' },
  { stage: 'Final', venue: 'final', foe: foe('deccan'), level: 3, lift: 2, raids: 6, goals: [W(4), G.superRaid], line: 'The final. Everyone from the lower lane is watching.' },
  { stage: 'Final', venue: 'final', foe: foe('sky'), level: 4, lift: 4, raids: 6, goals: [W(1), G.allOut], line: 'One more. The champions of champions, for the name on the cup.' },
];

export const LESSONS = [
  { drill: 'raid', on: [7, 4], say: { touch: 'Slide your left thumb to move', key: 'Move with W A S D' }, then: 'Go over the glowing line', ok: (h) => h.baulk },
  { drill: 'raid', on: [7, 4], button: 0, say: 'Get close and press TAG', then: 'The white ring shows who you will reach', ok: (h, e) => e?.type === 'touch' },
  { drill: 'raid', on: [7, 3], button: 0, say: 'Tag someone, then run home', then: 'You only score if you get back over the middle line', ok: (h, e) => e?.type === 'result' && h.pts0 > 0 },
  { drill: 'raid', on: [7, 4], level: 1, button: 2, say: 'Red on the mat means a tackle. Press DODGE', then: 'You jump low tackles and duck high ones by yourself', ok: (h, e) => e?.type === 'evade' },
  { drill: 'raid', on: [7, 5], level: 2, say: 'Caught? Tap fast to break free', then: 'Or drag them all home. Reach the line and they are all out', ok: (h, e) => e?.type === 'grab' || (e?.type === 'result' && h.pts0 > 0) },
  { drill: 'defend', on: [4, 7], button: 0, say: 'Now defend. Get close and press TACKLE', then: 'Best when he turns his back or reaches for someone', ok: (h, e) => e?.type === 'grab' && e.p < 7 },
  { drill: 'defend', on: [5, 7], button: 1, say: 'Press TEAM and everyone goes with you', then: 'More hands, stronger hold', ok: (h, e) => e?.type === 'result' && h.how === 'tackled' },
];
