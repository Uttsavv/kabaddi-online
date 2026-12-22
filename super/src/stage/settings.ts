import type { Ground } from './ground';

type Triple = readonly [number, number, number];
interface Lamp { readonly colour: number; readonly power: number }

/** The light on the men and the air round them. What falls on the walls and the floor is baked or drawn with each place. */
export interface Setting {
  /** `turns` keeps a roof full of lamps behind the lens. The sun stays where it is. */
  readonly key: Lamp & { readonly from: Triple; readonly turns: boolean };
  readonly rim: Lamp;
  /** Rides with the lens, so faces never fall into the dark. */
  readonly fill: Lamp;
  readonly sky: Lamp & { readonly ground: number };
  /** Strength of the panorama of the place on the men. */
  readonly round: number;
  /** Brightness of the lamps overhead in that panorama, or null under open sky. */
  readonly roof: Triple | null;
  readonly exposure: number;
  readonly dust: { readonly colour: Triple; readonly opacity: number; readonly size: number; /** Metres a second at which feet start to raise it. */ readonly from: number };
  readonly skid: Triple;
}

export const SETTINGS: Record<Ground, Setting> = {
  arena: {
    key: { colour: 0xfff4e6, power: 3.3, from: [-0.5, 1.25, 0.42], turns: true }, rim: { colour: 0xe6eeff, power: 1.1 }, fill: { colour: 0xfff6ec, power: 0.55 },
    sky: { colour: 0xf2f5ff, power: 0.35, ground: 0x3a4a42 }, round: 0.4, roof: [3.2, 3.15, 3.05], exposure: 1,
    dust: { colour: [0.52, 0.5, 0.46], opacity: 0.2, size: 1, from: 3.6 }, skid: [0.02, 0.02, 0.025],
  },
  mud: {
    key: { colour: 0xffdcb0, power: 4.2, from: [-0.22, 0.56, 0.8], turns: false }, rim: { colour: 0xffc890, power: 0.5 }, fill: { colour: 0xffeedd, power: 0.75 },
    sky: { colour: 0xc4d6ff, power: 0.5, ground: 0x7a4a30 }, round: 0.55, roof: null, exposure: 1.08,
    dust: { colour: [0.62, 0.40, 0.25], opacity: 0.14, size: 1.6, from: 1.7 }, skid: [0.09, 0.045, 0.028],
  },
  hall: {
    key: { colour: 0xf6faff, power: 2.7, from: [-0.3, 1.25, 0.55], turns: true }, rim: { colour: 0xdceaff, power: 1.0 }, fill: { colour: 0xfff8ee, power: 0.6 },
    sky: { colour: 0xeaf3ff, power: 0.55, ground: 0x5a5040 }, round: 0.55, roof: [2.2, 2.4, 2.35], exposure: 1,
    dust: { colour: [0.52, 0.5, 0.46], opacity: 0.2, size: 1, from: 3.6 }, skid: [0.02, 0.02, 0.025],
  },
};
