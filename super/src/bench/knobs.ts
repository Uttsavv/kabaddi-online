export interface Knob { name: string; group: string; min: number; max: number; step: number; unit?: string }
const m = ' m', s = ' s', ms = ' m/s', tk = ' ticks', x = '\u00d7';
type Row = readonly [key: string, name: string, min: number, max: number, step: number, unit?: string];
const GROUPS: Record<string, readonly Row[]> = {
  'Raider runs': [
    ['raider.forward', 'Top speed', 3, 12, 0.1, ms], ['raider.side', 'Sideways speed', 2, 10, 0.1, ms], ['raider.back', 'Backwards speed', 2, 9, 0.1, ms], ['raider.accel', 'Acceleration', 8, 70, 1], ['raider.brake', 'Braking', 10, 90, 1],
    ['raider.turn_run', 'Turn rate running', 2, 20, 0.5], ['awake_speed', 'Awakened speed', 1, 2, 0.05, x],
  ],
  'Tap': [
    ['tap_range', 'Range', 1, 4, 0.05, m], ['tap_lunge', 'Lunge length', 0.3, 3, 0.05, m], ['tap_speed', 'Lunge speed', 4, 25, 0.5, ms], ['hand_reach', 'Hand reach', 0.5, 2, 0.02, m], ['foot_reach', 'Foot reach', 0.5, 2, 0.02, m],
    ['tap_recover_hit', 'Recovery after a hit', 0.05, 0.8, 0.01, s], ['tap_recover_miss', 'Recovery after a miss', 0.05, 1, 0.01, s],
  ],
  'Charge and dash': [
    ['charge_time', 'Time to full', 0.2, 2, 0.05, s], ['charge_speed', 'Speed while charging', 0, 1, 0.02, x], ['dash_min', 'Shortest dash', 1, 5, 0.1, m], ['dash_max', 'Longest dash', 2, 10, 0.1, m], ['dash_speed', 'Dash speed', 6, 35, 0.5, ms],
    ['dash_width', 'Dash width', 0.3, 1.6, 0.05, m], ['dash_steer', 'Dash steering', 0, 6, 0.1], ['dash_recover_miss', 'Recovery after a miss', 0.05, 1, 0.01, s],
  ],
  'Evade': [
    ['step.distance', 'Sidestep length', 0.5, 4, 0.05, m], ['step.span', 'Sidestep time', 0.12, 0.8, 0.01, s], ['spin.distance', 'Spin length', 0.5, 4, 0.05, m], ['leap.distance', 'Leap length', 1, 5, 0.05, m], ['leap.height', 'Leap height', 0.3, 2, 0.05, m],
    ['slide.distance', 'Slide length', 1, 5, 0.05, m], ['evade_stamina', 'Stamina cost', 0, 1, 0.01], ['stamina_regen', 'Stamina back per second', 0, 1, 0.01],
  ],
  'Slow motion': [
    ['phantom_ticks', 'Phantom length', 0, 150, 1, tk], ['phantom_flow', 'Phantom flow', 0.05, 1, 0.01, x], ['phantom_raider', 'Raider speed in it', 0.1, 1, 0.01, x], ['stop_tap', 'Hit stop, tap', 0, 20, 1, tk], ['stop_dash', 'Hit stop, dash', 0, 20, 1, tk],
    ['stop_grab', 'Hit stop, grab', 0, 20, 1, tk], ['stop_burst', 'Hit stop, burst', 0, 20, 1, tk], ['finish_ticks', 'Finish length', 0, 120, 1, tk], ['finish_flow', 'Finish flow', 0.05, 1, 0.01, x], ['charge_flow', 'Flow while charging', 0.3, 1, 0.01, x],
  ],
  'Breath and meter': [
    ['breath', 'Breath', 5, 40, 0.5, s], ['breath_tag', 'Back per touch', 0, 8, 0.1, s], ['charge_burn', 'Burn while charging', 1, 5, 0.1, x], ['held_burn', 'Burn while held', 0.5, 4, 0.1, x], ['awake_burn', 'Burn while awakened', 0, 2, 0.05, x],
    ['meter_tag', 'Meter per touch', 0, 1, 0.01], ['meter_phantom', 'Meter per phantom', 0, 1, 0.01], ['awake_time', 'Awakened time', 1, 15, 0.5, s], ['awake_range', 'Awakened range', 1, 2, 0.05, x], ['awake_strength', 'Awakened strength', 1, 4, 0.1, x],
  ],
  'Held': [
    ['grip_start', 'First grip', 0, 1, 0.01], ['grip_join', 'Grip per extra man', 0, 0.5, 0.01], ['grip_rate', 'Grip growth', 0, 1.5, 0.005], ['pull', 'Pulling', 0, 1, 0.01], ['heave', 'Heave', 0, 1, 0.01], ['drag_speed', 'Drag speed', 0, 4, 0.05, ms],
    ['clasp_ticks', 'Late slip window', 0, 20, 1, tk], ['max_holders', 'Most holders', 1, 6, 1],
  ],
  'Defenders': [
    ['defender.forward', 'Top speed', 3, 12, 0.1, ms], ['defender.accel', 'Acceleration', 8, 70, 1], ['defender.turn_run', 'Turn rate running', 2, 20, 0.5], ['near_radius', 'First row distance', 1.5, 6, 0.05, m], ['creep_radius', 'Creep distance', 0.8, 4, 0.05, m],
    ['spacing', 'Spacing', 0.5, 3.5, 0.05, m], ['anger', 'Bolder per touch', 0, 2, 0.05], ['charge_fear', 'Fear of a charge', 0, 5, 0.1, m], ['last_stand', 'Last stand from', 0, 7, 1, ' men'], ['stand_speed', 'Last stand speed', 1, 2, 0.02, x],
    ['stand_windup', 'Last stand wind-up', 0.4, 1.2, 0.02, x], ['stand_grip', 'Last stand grip', 1, 3, 0.05, x],
  ],
  ...Object.fromEntries(['Easy', 'Normal', 'Hard'].map((name, i): [string, readonly Row[]] => [`Difficulty: ${name}`, [
    [`levels[${i}].reaction_ticks`, 'Reaction', 0, 40, 1, tk], [`levels[${i}].windup`, 'Tackle wind-up', 0.1, 1, 0.01, s], [`levels[${i}].coordination`, 'Coordination', 0, 1, 0.01], [`levels[${i}].aim_error`, 'Aim error', 0, 1, 0.01, m],
    [`levels[${i}].feint`, 'Feints', 0, 1, 0.01], [`levels[${i}].phantom_window`, 'Phantom window', 0, 0.6, 0.01, s],
  ]])),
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
  private readonly at: ReadonlyMap<string, number>;

  constructor(private readonly raw: LabExports) {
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
