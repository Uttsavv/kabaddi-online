import licences from '../../assets/licences.json';

interface Credit { readonly part: string; readonly source: string; readonly licence: string; readonly url: string; readonly changes: string }

const PARTS = { stage: 'Arena', motion: 'Movement', athletes: 'Players', sound: 'Sound' } as const;

/** Each file of the game by the part a player knows it as. */
export function partOf(asset: string): string {
  const part = Object.entries(PARTS).find(([start]) => asset.startsWith(start));
  if (!part) throw new Error(`No part of the game is named for ${asset}`);
  return part[1];
}

/** What comes in by the build and not as an asset. */
const CODE: readonly Credit[] = [
  { part: 'Graphics', source: 'three.js', licence: 'MIT', url: 'https://github.com/mrdoob/three.js', changes: 'None' },
  { part: 'Lettering', source: 'Archivo typeface', licence: 'OFL-1.1', url: 'https://github.com/Omnibus-Type/Archivo', changes: 'None' },
  { part: 'Lettering', source: 'Mukta typeface', licence: 'OFL-1.1', url: 'https://github.com/EkType/Mukta', changes: 'None' },
];

export const CREDITS: readonly Credit[] = [...licences.map(({ asset, ...l }) => ({ part: partOf(asset), ...l })), ...CODE];

/** One row for each source, grouped by the part of the game it is in. */
export function creditList(): HTMLElement[] {
  return [...new Set(CREDITS.map((c) => c.part))].map((part) => {
    const box = document.createElement('div'), name = document.createElement('h3'), list = document.createElement('ul');
    name.textContent = part;
    for (const c of CREDITS) {
      if (c.part !== part) continue;
      const li = document.createElement('li'), what = document.createElement(c.url ? 'a' : 'b'), how = document.createElement('p');
      what.textContent = c.source;
      if (what instanceof HTMLAnchorElement) { what.href = c.url; what.target = '_blank'; what.rel = 'noreferrer'; }
      how.textContent = c.changes === 'None' ? `${c.licence}.` : `${c.licence}. ${c.changes}.`;
      li.append(what, how);
      list.append(li);
    }
    box.append(name, list);
    return box;
  });
}
