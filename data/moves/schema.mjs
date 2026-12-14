export const COLUMNS = ['instance_id', 'clip_id', 'move_id', 'move_name', 'category', 'player', 'team', 'opponent', 'season', 'match',
  'video_id', 'video_url', 'video_title', 'channel', 'start_s', 'end_s', 'camera_angle', 'is_replay', 'outcome', 'points', 'contact_point',
  'defenders_on_mat', 'situation', 'commentary_quote', 'notes', 'verified', 'timestamp_method', 'source', 'found_date'];

export const ENUMS = {
  category: ['raid', 'defence', 'celebration', 'reaction', 'foul'],
  camera_angle: ['wide', 'side', 'behind', 'close', 'overhead', 'slow-mo replay', 'review replay', 'unknown'],
  is_replay: ['y', 'n'],
  outcome: ['', 'success', 'fail', 'warning', 'raider_out', 'raider_tackled', 'raider_escaped', 'not_awarded', 'unclear'],
  verified: ['y', 'n'],
  timestamp_method: ['commentary_anchor', 'chapter', 'description_chapter', 'caption_whole_clip', 'manual'],
};

export const MOVE_ID = /^(raid|raider|def|cel|react|foul)_[a-z0-9_]+$/;
export const VIDEO_ID = /^(tt:\d+|[A-Za-z0-9_-]{11})$/;
export const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** @param {string} text */
export function parseCsv(text) {
  const rows = []; let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; } else if (c === '"') quoted = false; else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (c !== '\r') field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

/** @param {string} text @returns {string[]} problems, one per bad cell */
export function validateMoves(text) {
  const [header, ...rows] = parseCsv(text), problems = [];
  if (header.join() !== COLUMNS.join()) return [`header is ${header.join()}, expected ${COLUMNS.join()}`];
  const ids = new Set();
  rows.forEach((cells, i) => {
    const r = Object.fromEntries(COLUMNS.map((c, j) => [c, cells[j]])), at = `row ${i + 2} (${r.clip_id})`;
    if (cells.length !== COLUMNS.length) problems.push(`${at}: ${cells.length} cells, expected ${COLUMNS.length}`);
    if (ids.has(r.clip_id)) problems.push(`${at}: duplicate clip_id`); ids.add(r.clip_id);
    for (const [col, allowed] of Object.entries(ENUMS)) if (!allowed.includes(r[col])) problems.push(`${at}: ${col}=${JSON.stringify(r[col])} is not one of ${allowed.join(' | ')}`);
    if (!MOVE_ID.test(r.move_id)) problems.push(`${at}: move_id ${r.move_id} does not match ${MOVE_ID}`);
    if (!VIDEO_ID.test(r.video_id)) problems.push(`${at}: video_id ${r.video_id} does not match ${VIDEO_ID}`);
    if (!DATE.test(r.found_date)) problems.push(`${at}: found_date ${r.found_date} is not YYYY-MM-DD`);
    const s = Number(r.start_s), e = r.end_s === '' ? Infinity : Number(r.end_s);
    if (!(s >= 0 && s < e)) problems.push(`${at}: start_s ${r.start_s} / end_s ${r.end_s} is not a range`);
  });
  return problems;
}
