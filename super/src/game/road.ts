import { CHAPTERS, FIXTURES, GUARDING, HOME, HOW, RAIDING, goalText, guardOf, isOpen, nextUp, raiderText, reached, squad, winText } from './campaign.ts';
import type { Fixture, Progress, Tracker } from './campaign.ts';
import { el } from './dom.ts';

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', name = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  e.textContent = text;
  e.className = name;
  return e;
};
const BOTH = [0, 1] as const;

/** The two side goals of a match, ticked where they are done. */
export function listGoals(at: HTMLElement, f: Fixture, p: Progress, now: Tracker | null, how = false): void {
  at.replaceChildren(...BOTH.map((i) => {
    const goal = f.goals[i], done = reached(p, f, i) || now?.done(i) === true, li = make('li', '', done ? 'done' : ''), words = make('span', goalText(goal, f));
    if (now && !done && goal.n > 1) words.append(` (${now.count(i)} of ${goal.n})`);
    if (how) words.append(make('small', HOW[goal.kind]));
    li.append(make('i', done ? '\u2713' : ''), words, make('span', done ? 'done' : 'not done yet', 'unseen'));
    return li;
  }));
}

/** The road from the village to the final: three chapters, every match on one screen. */
export function drawRoad(p: Progress, pick: (f: Fixture) => void): void {
  const next = nextUp(p);
  el('road-lead').textContent = next ? `${p.won.length} of ${FIXTURES.length} won` : `${HOME} are national champions`;
  el('road-map').replaceChildren(...CHAPTERS.map((c) => {
    const box = make('div', '', 'chapter'), list = make('ol');
    list.append(...c.fixtures.map((f) => {
      const li = make('li'), b = make('button', '', 'stop'), won = p.won.includes(f.id), pips = make('span', '', 'pips'), words = make('span');
      b.disabled = !isOpen(p, f);
      b.classList.toggle('won', won);
      b.classList.toggle('next', f === next);
      const got = BOTH.filter((i) => reached(p, f, i));
      pips.append(...BOTH.map((i) => make('i', '', got.length > i ? 'on' : '')));
      words.append(make('small', f.round), make('b', f.team));
      b.append(make('i', won ? '\u2713' : String(FIXTURES.indexOf(f) + 1), 'mark'), words, pips);
      b.setAttribute('aria-label', `${f.round}: ${f.team}. ${won ? 'Won' : f === next ? 'Next' : 'Not open yet'}. ${got.length} of 2 side goals.`);
      b.addEventListener('click', () => pick(f));
      li.append(b);
      return li;
    }));
    box.append(make('h3', c.name), list);
    return box;
  }));
}

/** Who they are, how to answer them, and what there is to win. */
export function drawScout(f: Fixture, p: Progress): void {
  const star = f.men[f.star], raid = RAIDING[f.style], guard = GUARDING[guardOf(f, p.level)];
  el('scout-round').textContent = f.round;
  el('scout-team').textContent = `${HOME} v ${f.team}`;
  el('scout-story').textContent = f.before;
  const note = (at: string, lead: string, { expect, answer }: typeof raid): void => { el(at).replaceChildren(`${lead}${expect} `, make('b', answer)); };
  note('scout-raid', `${star.full}, number ${star.number}: `, raid);
  note('scout-guard', '', guard);
  el('scout-win').textContent = winText(f);
  listGoals(el('scout-goals'), f, p, null, true);
}

export function drawSquad(p: Progress, pick: (slot: number) => void): void {
  el('scout-raider').replaceChildren(...squad(p).map((slot) => {
    const b = make('button', raiderText(slot), slot === p.raider ? 'on' : '');
    b.setAttribute('aria-pressed', String(slot === p.raider));
    b.addEventListener('click', () => pick(slot));
    return b;
  }));
}
