const KEY = 'kabaddi-online';
const FRESH = {
  name: '', team: 'raiders', foe: 'sky', level: 1, raids: 2, venue: 'arena', learned: false, best: 0,
  sound: 0.8, music: 0.5, buzz: true, quality: 'auto',
  career: { stars: [], points: 0, card: { spd: 68, str: 66, rch: 68, agi: 68, tkl: 64 } },
};
let data = structuredClone(FRESH);
try { data = { ...data, ...JSON.parse(localStorage.getItem(KEY)) }; data.career = { ...FRESH.career, ...data.career }; } catch {}
export const save = new Proxy(data, {
  set(o, k, v) { o[k] = v; try { localStorage.setItem(KEY, JSON.stringify(o)); } catch {} return true; },
});
export const keep = () => { save.career = data.career; };
export const resetCareer = () => { save.career = structuredClone(FRESH.career); };
