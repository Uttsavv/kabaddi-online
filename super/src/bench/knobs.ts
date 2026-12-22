import type { SimModule } from '../sim/index.ts';

export interface Knob { name: string; group: string; min: number; max: number; step: number; unit?: string }
const m = ' m', s = ' s', ms = ' m/s', tk = ' ticks', x = '\u00d7';
type Row = readonly [key: string, name: string, min: number, max: number, step: number, unit?: string];
const LEVEL: readonly Row[] = [
  ['reaction_ticks', 'See it this late', 0, 40, 1, tk], ['windup', 'Show a tackle for', 0.15, 1.2, 0.01, s], ['perfect', 'Clean beat window', 0, 0.5, 0.01, s], ['bite', 'Fall for a feint', 0, 2, 0.01], ['slip', 'Slip a long reach', 0, 1, 0.01],
  ['punish', 'Punish a mistake', 0, 1, 0.01], ['together', 'Second man goes too', 0, 1, 0.01], ['guards', 'Men who shut the gate', 0, 5, 1], ['run', 'Speed across', 2, 7, 0.05, ms], ['rest', 'Rest between plays', 0, 5, 0.1, s],
  ['still', 'He may stand still', 0.3, 6, 0.1, s], ['side', 'He may hug a line', 0.2, 5, 0.01, s], ['deep', 'He may stay deep', 0.05, 4, 0.01, s], ['loiter', 'He may hang about', 0.5, 12, 0.1, s], ['wait', 'The same against three', 0.5, 15, 0.1, s], ['rush', 'He may walk at a man', 0.1, 2, 0.01, s],
];
const GROUPS: Record<string, readonly Row[]> = {
  'Raider moves': [
    ['prowl.forward', 'Prowl, forward', 1, 6, 0.05, ms], ['prowl.side', 'Prowl, sideways', 1, 6, 0.05, ms], ['prowl.back', 'Prowl, back', 1, 6, 0.05, ms], ['prowl.accel', 'Prowl acceleration', 5, 60, 1], ['prowl.brake', 'Prowl braking', 5, 60, 1],
    ['sprint.forward', 'Run home', 3, 9, 0.05, ms], ['sprint.accel', 'Run acceleration', 5, 40, 1], ['turn_home', 'Turns to run after', 0, 0.6, 0.01, s],
  ],
  'Touch': [
    ['touch_range', 'Range', 1, 3, 0.05, m], ['touch_startup', 'Before the hand goes', 0, 0.3, 0.01, s], ['touch_speed', 'Lean speed', 2, 15, 0.5, ms], ['touch_recover[0]', 'Recovery after a touch', 0.05, 1, 0.01, s], ['touch_recover[1]', 'Recovery after a miss', 0.05, 1.5, 0.01, s],
    ['hand_reach', 'Hand reach', 0.5, 1.6, 0.01, m], ['foot_reach', 'Foot reach', 0.5, 1.8, 0.01, m],
  ],
  'Feint': [
    ['feint_span', 'Length', 0.1, 1, 0.01, s], ['feint_sight', 'Seen from', 1, 8, 0.1, m], ['feint_tired', 'Wears off with use', 0, 3, 0.05], ['feint_fade', 'Forgotten per second', 0, 2, 0.05], ['nerve[0]', 'Nerve starts to go', 0, 25, 0.5, s], ['nerve[1]', 'Nerve is gone', 1, 30, 0.5, s],
    ['lure_time', 'Off balance for', 0.1, 2.5, 0.05, s], ['lure_speed', 'Steps out at', 1, 9, 0.1, ms],
  ],
  'Dodge': [
    ['cut.distance', 'Cut length', 0.5, 3.5, 0.05, m], ['cut.span', 'Cut time', 0.15, 0.8, 0.01, s], ['cut.safe', 'Cut safe for', 0, 0.6, 0.01, s], ['hop.distance', 'Hop length', 0.5, 3.5, 0.05, m], ['hop_height', 'Hop height', 0.2, 1.2, 0.02, m], ['dubki.distance', 'Dubki length', 0.5, 4, 0.05, m],
    ['dodge_stamina', 'Stamina cost', 0, 1, 0.01], ['stamina_regen', 'Stamina per second', 0, 1, 0.01],
  ],
  'Slow time': [
    ['slow_ticks', 'Clean beat length', 0, 90, 1, tk], ['slow_flow', 'Clean beat, everyone', 0.05, 1, 0.01, x], ['slow_pace', 'Clean beat, raider', 0.05, 1, 0.01, x], ['stop_touch', 'Hit stop, touch', 0, 15, 1, tk], ['stop_grab', 'Hit stop, grab', 0, 15, 1, tk],
    ['finish_ticks', 'End of raid length', 0, 120, 1, tk], ['finish_flow', 'End of raid flow', 0.05, 1, 0.01, x],
  ],
  'Breath and grip': [
    ['breath', 'Breath', 8, 45, 0.5, s], ['grip_start', 'First grip', 0, 1, 0.01], ['grip_join', 'Grip per extra man', 0, 0.5, 0.01], ['grip_rate[0]', 'Grip growth, one man', 0, 2, 0.01], ['grip_rate[1]', 'Grip growth, two men', 0, 2, 0.01], ['heave', 'Each press', 0, 0.5, 0.01],
    ['lunge', 'Lunge length', 0.3, 4, 0.05, m], ['drag_speed[0]', 'Drag, one man', 0, 3, 0.05, ms], ['drag_speed[1]', 'Drag, two men', 0, 3, 0.05, ms], ['clasp_ticks', 'Late slip window', 0, 15, 1, tk], ['max_holders', 'Most holders', 1, 7, 1], ['shove', 'Dash shove', 1, 12, 0.1, ms],
  ],
  'Shape and gate': [
    ['defend.forward', 'Defender forward', 2, 8, 0.05, ms], ['defend.side', 'Defender sideways', 1, 7, 0.05, ms], ['defend.back', 'Defender back', 1, 7, 0.05, ms], ['defend.accel', 'Defender acceleration', 5, 40, 1], ['keep', 'Mat they keep', 1, 4, 0.05, m], ['bait_keep', 'Mat the bait keeps', 1, 4, 0.05, m],
    ['anchor_speed', 'Shape follows at', 0.5, 6, 0.1, ms], ['gate_depth', 'Gate behind him', 0.5, 5, 0.1, m], ['gate_gap', 'Gap in the gate', 0.5, 4, 0.05, m],
  ],
  ...Object.fromEntries(['Easy', 'Normal', 'Hard'].map((name, i): [string, readonly Row[]] => [`Defence: ${name}`, LEVEL.map(([key, ...rest]): Row => [`levels[${i}].${key}`, ...rest])])),
};

/** How each number the lab build lets us change is shown. */
export const KNOBS: ReadonlyMap<string, Knob> = new Map(Object.entries(GROUPS).flatMap(([group, rows]) => rows.map(([key, name, min, max, step, unit]) => [key, { name, group, min, max, step, ...(unit ? { unit } : {}) }] as const)));

interface LabExports {
  memory: WebAssembly.Memory;
  knob_count(): number;
  knob_name_at(knob: number): number;
  knob_name_length(knob: number): number;
  knob_get(knob: number): number;
  knob_set(knob: number, value: number): void;
}

/** The numbers inside the workbench's own build of the simulation. The game's build has them baked in. */
export class Tuning {
  readonly names: readonly string[];
  readonly base: ReadonlyMap<string, number>;
  private readonly raw: LabExports;
  private readonly at: ReadonlyMap<string, number>;

  constructor(sim: SimModule) {
    const raw = sim.raw as unknown as LabExports;
    this.raw = raw;
    const text = new TextDecoder();
    this.names = Array.from({ length: raw.knob_count() }, (_, i) => text.decode(new Uint8Array(raw.memory.buffer, raw.knob_name_at(i), raw.knob_name_length(i))).replace(/\s/g, ''));
    this.at = new Map(this.names.map((n, i) => [n, i]));
    this.base = new Map(this.names.map((n) => [n, this.get(n)]));
  }

  get(name: string): number { return Math.round(this.raw.knob_get(this.at.get(name)!) * 1e4) / 1e4; }
  set(name: string, value: number): void { this.raw.knob_set(this.at.get(name)!, value); }

  changes(): [name: string, value: number, was: number][] {
    return this.names.flatMap((n): [string, number, number][] => { const v = this.get(n), was = this.base.get(n)!; return Math.abs(v - was) > 1e-4 ? [[n, v, was]] : []; });
  }

  /** In the words of tune.rs, ready to paste. */
  text(): string { return this.changes().map(([n, v, was]) => `${n}: ${Number.isInteger(v) && !Number.isInteger(was) ? v.toFixed(1) : v}, // was ${was}`).join('\n'); }
}
