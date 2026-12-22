import { boot } from './engine/engine.js';
import { loadRoster } from './body/squad.js';
import { Game } from './game.js';
import { Input } from './input.js';
import { Solo } from './session.js';
import { Stage } from './stage.js';
import { Hud } from './ui/hud.js';
import { CAP, Menu } from './ui/menu.js';
import * as audio from './audio.js';
import { CAREER, LESSONS, TEAMS, VILLAGE, clash, rivals, squads } from './data.js';
import { files, unpack } from './pack.js';
import { keep, save } from './save.js';
import { Online } from './net/online.js';

const $ = (q) => document.querySelector(q);
const bar = (k) => { $('.track i').style.width = `${k * 100}%`; };
const team = (id) => TEAMS.find((t) => t.id === id);
const seed = () => (Math.random() * 2 ** 32) >>> 0;
const breath = () => new Promise((r) => setTimeout(r, 0));
let game, menu, roster, online, last = null, current = null;

/** Robots keep a match going behind the menus. */
function attract() {
  const [home, away] = [team('raiders'), team('sky')], { stats, looks } = squads(home, away);
  game.start(new Solo({ seed: seed(), level: [3, 3], stats, perHalf: 20 }), { teams: [home, away], looks, venue: 'arena', roster, attract: true });
}
function begin(setup) {
  audio.wake(); audio.play('raid');
  menu.hide();
  current = setup;
  const { home, away, lift, hero, config, venue, label, onTick, onEnd } = setup;
  const { stats, looks } = squads(home, away, { lift, hero });
  game.lesson = null;
  game.start(new Solo({ seed: seed(), stats, ...config }, [{ id: 0, team: 0, slot: 0 }], 0), { teams: [home, away], looks, venue, roster, label, onTick, onEnd });
}
export function summary(h, us = 0) {
  const of = (i) => ({ touch: h['touch' + i], tackle: h['tackle' + i], bonus: h['bonus' + i], superRaid: h['superRaid' + i], superTackle: h['superTackle' + i], allOut: h['allOut' + i], raids: h['raids' + i], success: h['success' + i] });
  const mine = of(us), theirs = of(1 - us), a = [of(0), of(1)];
  const rows = [['Touch points', 'touch'], ['Bonus points', 'bonus'], ['Tackles', 'tackle'], ['Super raids', 'superRaid'], ['Super tackles', 'superTackle'], ['All outs', 'allOut']].map(([t, k]) => [t, a[0][k], a[1][k]]);
  const score = [h.score0, h.score1];
  return { mine, theirs, rows, score, margin: score[us] - score[1 - us] };
}
const verdict = (margin) => margin > 0 ? 'You win' : margin < 0 ? 'You lose' : 'A draw';
function finish(page, won) { audio.play(won ? 'win' : 'menu'); game.input.on = false; menu.show('over', page); game.hud.end(); }

const act = {
  tap() { audio.wake(); audio.play(audio.playing() ?? 'menu'); audio.sfx('tap'); },
  levels: () => audio.levels(),
  quality() { const u = new URL(location.href); u.searchParams.delete('q'); try { history.replaceState(null, '', u); } catch {} location.reload(); },
  home() { menu.show('home'); },
  quick() { menu.show('quick'); },
  career() { menu.show('career'); },
  settings() { menu.show('settings'); },
  fixture(i) { menu.show('fixture', +i); },
  improve(k) { const c = save.career; if (c.points > 0 && c.card[k] < CAP) { c.points--; c.card[k] = Math.min(CAP, c.card[k] + 2); keep(); } menu.show('career'); },

  start() {
    const home = team(save.team), away = clash(home, team(save.foe));
    last = () => act.start();
    begin({ home, away, venue: save.venue, ...rivals(save.level, save.raids),
      onEnd: ({ h }) => { const r = summary(h); finish({ title: verdict(r.margin), teams: [home, away], ...r, again: ['again', 'Play again'] }, r.margin > 0); } });
  },
  play(i) {
    const m = CAREER[i], card = save.career.card, home = { ...VILLAGE, base: VILLAGE.base.map((v) => v + Math.floor(i * 0.75)) }, away = clash(home, m.foe);
    last = () => act.play(i);
    begin({ home, away, venue: m.venue, lift: [0, m.lift], hero: { ...card, name: save.name || 'Arjun Rao' }, career: true, config: { level: [Math.max(1, m.level - (i % 2)), m.level], perHalf: m.raids },
      onEnd: ({ h }) => {
        const r = summary(h), won = r.margin > 0;
        const earned = [{ text: 'Win the match', ok: won }, ...m.goals.map((g) => ({ text: g.text, ok: won && g.ok(r) }))];
        const n = earned.filter((g) => g.ok).length, c = save.career, more = Math.max(0, n - (c.stars[i] ?? 0));
        if (won) { c.stars[i] = Math.max(c.stars[i] ?? 0, n); c.points += more; keep(); }
        const champion = won && +i === CAREER.length - 1;
        finish({ title: champion ? 'Champions' : verdict(r.margin), teams: [home, away], ...r, earned, note: more ? `${more} new ${more === 1 ? 'star' : 'stars'} to spend on your raider.` : won ? '' : 'You need a win to move on.', again: ['again', 'Play again'], next: won ? ['career', champion ? 'Career' : 'Next match'] : undefined }, won);
      } });
  },
  /** One raid after another until somebody stops you. They get better every time. */
  rush(n = 0) {
    n = +n;
    const home = team(save.team), away = clash(home, TEAMS.filter((t) => t.id !== save.team)[n % 7]);
    last = () => act.rush();
    let over = false;
    begin({ home, away, venue: ['village', 'mela', 'hall', 'arena', 'final'][Math.min(4, Math.floor(n / 3))], label: n ? `${n} in a row` : 'Raid rush', lift: [4, Math.min(16, n - 4)],
      config: { drill: 'raid', on: [7, [3, 4, 5, 6, 7][Math.min(4, n)]], level: [2, Math.min(4, 1 + Math.floor(n / 3))] },
      onTick: (h) => {
        if (h.phase !== 'result' || h.pt < 2.4 || over || game.stage.replay) return;
        over = true;
        if (h.how === 'home') return setTimeout(() => act.rush(n + 1));
        const best = n > save.best;
        if (best) save.best = n;
        setTimeout(() => finish({ title: `${n} in a row`, note: best ? 'Your best yet.' : h.how === 'empty' ? 'An empty raid ends the run. Bring something home.' : `Your best is ${save.best}.`, again: ['again', 'Go again'] }, best));
      } });
  },
  learn() { lesson(0); },
  again() { last?.(); },
  resume() { menu.hide(); game.paused = false; game.input.on = true; game.input.take(); },
  pause() { menu.show('pause', { career: current?.career }); },
  'settings-in'() { menu.show('sound'); },
  quit(to) { if (online.live) { online.leave(); to = 'home'; } audio.play('menu'); attract(); menu.show(to ?? 'home'); },
};

function lesson(i) {
  const L = LESSONS[i];
  if (!L) { save.learned = true; audio.play('win'); finish({ title: 'You are ready', note: 'That is all there is to it. Touch, get home, and hold on tight.', next: ['quick', 'Play a match'], again: ['career', 'Start your career'] }, true); return; }
  const home = team('raiders'), away = team('sky'), touch = game.input.mode === 'touch';
  const say = typeof L.say === 'string' ? L.say : touch ? L.say.touch : L.say.key;
  let done = 0;
  begin({ home, away, venue: 'village', label: `Lesson ${i + 1} of ${LESSONS.length}`, lift: [8, -6], config: { drill: L.drill, on: L.on, level: [1, L.level ?? 0] },
    onTick: (h, e) => {
      if (!done && h.phase === 'raid' && L.ok(h, e)) { done = 1; game.lesson = ['Good!', '', 'yes']; audio.sfx('point'); }
      if (!e && done && ++done === 80) setTimeout(() => lesson(i + 1));
      if (!done && e?.type === 'result' && L.ok(h, e)) { done = 1; game.lesson = ['Good!', '', 'yes']; }
    } });
  game.lesson = [say, L.then];
}

function pause() {
  if (!game.session || game.attract || !menu.el.hidden) return;
  if (game.stage.replay) return game.stage.stopReplay();
  game.paused = true; game.input.on = false;
  act.pause();
}

async function main() {
  await unpack(window.PACK, bar);
  await boot(files.engine);
  bar(0.65); await breath();
  roster = await loadRoster(files.roster);
  bar(0.8); await breath();
  await document.fonts.load('italic 900 20px Archivo').catch(() => {});
  const url = new URL(location.href);
  if (save.quality !== 'auto' && !url.searchParams.has('q')) try { url.searchParams.set('q', save.quality); history.replaceState(null, '', url); } catch {}
  const stage = new Stage($('#gl'), matchMedia('(pointer: coarse)').matches), input = new Input($('#gl')), hud = new Hud(input);
  game = new Game(stage, input, hud);
  menu = new Menu(act);
  online = new Online({ game, menu, roster: () => roster, audio, attract, finish, summary, verdict });
  Object.assign(act, online.actions);
  $('#pause').addEventListener('click', pause);
  $('#skip').addEventListener('click', () => stage.stopReplay());
  input.onPress = () => { if (stage.replay) stage.stopReplay(); };
  addEventListener('keydown', (e) => { if (e.code === 'Escape' || e.code === 'KeyP') { if (menu.page === 'pause') act.resume(); else pause(); } });
  document.addEventListener('visibilitychange', () => { if (document.hidden && game.session?.solo) pause(); });
  attract();
  menu.show('home');
  bar(1);
  let then = performance.now();
  requestAnimationFrame(function loop(now) {
    requestAnimationFrame(loop);
    const ms = now - then;
    then = now;
    hud.wait(online.stalled);
    game.frame(Math.min(ms / 1000, 0.1), ms);
  });
  $('#load').classList.add('done');
  Object.assign(window, { GAME: { game, menu, act, stage, online, save } });
}
main().catch((e) => { console.error(e); $('#load').insertAdjacentHTML('beforeend', '<p>This device could not start the game. A newer browser should do it.</p>'); });
