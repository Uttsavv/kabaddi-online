import * as THREE from 'three';
import { BONES, COURT, LIMBS, type GameEvent, type Limb, type PlayerView, type Pose, type RaidView, type Side } from '../contract';
import type { Ghosts } from './ghosts';
import { CELL, FACE, FADE, SLOT, look, type Look, type Particles } from './particles';
import { Paper } from './paper';
import type { Ribbon, Ribbons } from './ribbons';
import { JOINT, type Shades } from './shades';
import { WAVES, PHANTOM, clamp, damp, hash, ramp, smooth, type Ramp, type Shared } from './shared';

export interface Shock {
  x: number; y: number; z: number;
  age: number; span: number; reach: number; amp: number;
}

/** What the picture does on contact: 0 nothing, 1 dark ink on white, 2 light ink on black, 3 the world drops away behind the bodies. */
export type Ink = 0 | 1 | 2 | 3;
/** How the ink is laid: rays about the man, slashes across him, a blow from above, or streaks along the mat. */
export const LAID = { rays: 0, slashes: 1, blow: 2, streaks: 3 } as const;

const INK = new THREE.Color(0.012, 0.01, 0.018);
const WHITE = new THREE.Color(1, 0.97, 0.92);
const DUST = new THREE.Color(0.46, 0.52, 0.72);
/** How much of his fire is left to a man who is losing the fight against a hold. */
const SMOULDERS = 0.5;
/** The fire of a raider as he is caught, and the seconds into the struggle at which it starts to sink and has sunk into the fire of the fight. */
const CAUGHT = [0.62, 0.3, 1] as const;
/** How much a raider's fire grows as he tears a hold open, by the square of his lead, and once more just before it gives. */
const SURGES = [0.35, 0.15] as const;
/** Seconds a raider who has torn free leaves shapes behind him, and the metres between them. */
const FLEES = { lasts: 1.1, every: 0.55 } as const;
/** How far a pile must have swung to one side before the floor under it gives, seconds between its cracks, and metres and brightness of one at the end of the fight. */
const GROANS = { from: 0.45, every: 0.45, lasts: 0.18, size: 1.5, bright: 0.8 } as const;
/** The ring, cracks, dust and chips thrown out where a raider is driven into the mat. */
const DRIVEN = { ring: 0.6, grows: 5, cracks: 2.1, puffs: 16, chips: 18 } as const;
/** How much of the winners' fire shows on a man who still lies on the raider: more would hide the man they caught. */
const SMOTHERS = 0.05;
/** What the first touch of a raid leaves in the air and on the mat, in seconds, metres a second and embers. */
const LINGERS = { strokes: 0.36, ring: 0.5, grows: 3, embers: 22, cut: 0.95 } as const;
/** A clean run home: the star behind him and what each point adds, the second ring's speed and wait, and the cracks underfoot. */
const FINISHES = { star: 0.5, more: 0.13, grows: 5, after: 0.12, cracks: 1.8 } as const;
/** Seconds for which a gain in the hold counts, and the least that does. */
const TIDES = { lasts: 0.5, least: 0.03 } as const;
/** Strength of the rings over a pile at the end of a fight and at the start, the raider's chances between which they fade, seconds until one may be as strong as the last, and the faintest. */
const QUIETS = { end: 0.15, starts: 0.85, from: [0.08, 0.36], between: 0.7, least: 0.12 } as const;
/** Seconds after a man takes hold in which the holders have the upper hand, whatever the struggle says. */
const TURNS_IT = 0.6;
/** How much more fire a man who tore himself free carries to the line. */
const RUNS_FREE = 0.8;
/** The one broad ribbon behind a man who leaps. */
const SWATH = { width: 0.2, ink: 0.25, bright: 0.85, span: 0.6 } as const;
/** Seconds between the heaves of an even struggle at first and at last, the seconds over which they grow and then swell, how far they swell, and the strength that splits the mat, with its cracks and sparks. */
const CLASHES = { every: [0.42, 0.24], grows: 1.5, swells: [1.7, 2.8], more: 0.55, splits: 0.7, cracks: 2.4, sparks: 16, yields: 0.45 } as const;
/** Seconds a raider burns on after he has torn himself free. */
const ESCAPES = 1.3;
/** How much of the losing side's fire is gone when the struggle is all but lost. */
const DWINDLES = 0.95;
/** How much sooner than the bar the fire of losing holders sinks. */
const SINKS = 1.6;
/** How much weaker a shove looks the further behind the man is who makes it. */
const SPENDS = 0.6;
/** Seconds into a struggle at which its fire starts to mount and stands highest, and how much that adds for the raider, for his holders, and for them once they are winning. */
const MOUNTS = [0.5, 3.5, 0.55, 0.3, 0.9] as const;
/** How much higher his fire stands in the first moments after he tears free. */
const FREED = 2;
/** How much of his fire shows while he is still held, so that tearing free is the peak, and how far it leaps up as he does. */
const PENT = 0.7, LEAPS_FREE = 0.6;
/** The share of that when only one man held him. */
const ALONE_FREED = 0.3;
/** Metres towards the lens, along the line of sight to his chest, that the burst of a man who tears out of a pile is drawn. */
const OUT_OF = { nearer: -0.9 } as const;
const SWEAT = new THREE.Color(0.75, 0.85, 1);
const LIGHT = new THREE.Color();
const FRAME = 1 / 60;
/** How long the picture of a beaten man holds. */
const STILL = 5 * FRAME;
/** How long the bodies stand in their own light on a dark hall before the ink lets go. */
const GLIMPSE = 2 * FRAME;
/** Metres a dodging man covers between one afterimage and the next. */
const SHEDS = 1.3;
/** How much larger a grab's star is when the tackler's own back is in front of it. */
const OUTGROWS = 1.6;
/** Height of a held man's chest below which the men on him hide him. */
const SLUMPS = 0.95;
/** The share below which the finish is so near that its own ink picture is the next one. */
const ALL_BUT = 0.2;
/** Metres up to which a grab is a low one, at the shin or ankle. */
const SHINS = 0.45;
/** Height of the chest under which a man has dived flat for the legs. */
const FLAT_OUT = 0.6;
/** Metres towards the lens that the star of a grip on a leg is drawn, so that no leg hides it. */
const FORWARD = 0.45;
/** Seconds after one grab in which the next man's star is drawn small. */
const ECHOES = 0.5;
/** Men other than the two in a grab who stand this near it, in metres, and how many of them count: the star grows and rises by this much for each, so that it shows past them. */
const THRONGS = { near: 1.3, most: 3, more: 0.24, up: 0.1 } as const;
/** How high over the gripped leg, and how big, the star behind both men is, so that its points show round them. */
const LEGS = { up: 0.4, size: 0.95 } as const;
/** How far over his hands the star of a man who joins a heap shows, how far over the heads in front of it, how near those are, and its size, in metres, and the most it rises for each metre that the camera is away. */
const ATOP = { up: 0.16, over: 0.22, near: 1, size: 0.32, most: 0.1 } as const;
/** The white heart of a grab: its share of the star behind the men, seconds it lasts, and metres towards the lens it is drawn. */
const HEART = { size: 0.3, lasts: 0.13, near: 0.6 } as const;
/** Height up to which a grab's star is raised to clear the tackler's back, so that it stays off the raider's face. */
const RIBS = 1;
/** Seconds the world stays violet after a clean dodge at most. */
const VIOLET = 0.26;
/** From the head joint to just outside each eye, in the head's own axes. */
const EYES = [new THREE.Vector3(0.062, 0.075, 0.085), new THREE.Vector3(-0.062, 0.075, 0.085)] as const;
const SPINE = (['hips', 'spine1', 'spine2', 'chest', 'neck', 'head'] as const).map((n) => BONES.findIndex(([b]) => b === n) * 4);
/** Metres above the mat under which the lens looks at the men through whatever lies on it, and the share of its size that dust then keeps. */
const LOW_LENS = 1.9, SHRINKS = 0.5;
const DRIFT = new THREE.Vector2();
const LENS = new THREE.Matrix4(), EYE = new THREE.Vector3(), LIFT = new THREE.Vector3(), HEAD = new THREE.Quaternion(), TURN = new THREE.Quaternion();

/** How thick a puff of dust is at most. */
const HAZES = 0.42;
/** How low dust lies for its length. */
const LOW_DUST = 0.55;
const K = {
  ring: look({ cell: CELL.ring, face: FACE.ground, real: 1, fade: FADE.line, add: 0.6 }),
  blast: look({ cell: CELL.ring, face: FACE.ground, real: 1, fade: FADE.line, add: 0.7, heat: 1 }),
  puff: look({ cell: CELL.dustA, grow: 1.2, stretch: 2.2 / LOW_DUST, add: 0, bright: 1, fade: FADE.puff, drag: 5, behind: 1.4, opacity: HAZES }),
  blot: look({ stretch: 1.7, grow: 1.25, bright: 1, add: 0, fade: FADE.star, real: 1, behind: -1.4 }),
  blotBack: look({ stretch: 1.7, grow: 1.25, bright: 1, add: 0, fade: FADE.star, real: 1, behind: 1.1 }),
  starBack: look({ stretch: 1.7, grow: 1.25, bright: 1.5, add: 0.1, heat: 1, fade: FADE.star, real: 1, behind: 1 }),
  blotFlat: look({ face: FACE.ground, stretch: 1.7, grow: 1.25, bright: 1, add: 0, fade: FADE.star, real: 1 }),
  starFlat: look({ face: FACE.ground, stretch: 1.7, grow: 1.25, bright: 1.5, add: 0.1, heat: 1, fade: FADE.star, real: 1 }),
  star: look({ stretch: 1.7, grow: 1.25, bright: 1.5, add: 0.1, heat: 1, fade: FADE.star, real: 1, behind: -1.6 }),
  mark: look({ stretch: 3.4, bright: 1.6, add: 0.1, heat: 1, fade: FADE.stroke, real: 1, behind: -0.9, drag: 14 }),
  slash: look({ bright: 1.6, add: 0.5, heat: 0.5, fade: FADE.slash, real: 1, behind: 0.7, drag: 9 }),
  quill: look({ stretch: 13, bright: 2, add: 0.1, heat: 1, fade: FADE.stroke, real: 1, behind: -0.9, drag: 14 }),
  needle: look({ cell: CELL.needle, face: FACE.velocity, drag: 4, gravity: 7, stretch: 3.4, bright: 4, heat: 0.7, fade: FADE.soft, real: 1 }),
  dash: look({ cell: CELL.needle, face: FACE.velocity, drag: 9, stretch: 5, bright: 2.4, heat: 0.7, fade: FADE.soft, real: 1, behind: 0.5 }),
  wake: look({ cell: CELL.needle, face: FACE.velocity, drag: 3, stretch: 16, bright: 3, heat: 0.6, fade: FADE.soft, behind: 0.3 }),
  flare: look({ cell: CELL.needle, face: FACE.velocity, drag: 16, stretch: 2.6, bright: 5, heat: 0.95, fade: FADE.soft, real: 1, behind: -1.1 }),
  sweat: look({ cell: CELL.glow, face: FACE.velocity, drag: 1.4, gravity: 7, stretch: 1.6, bright: 1.1, add: 0.8, heat: 0.8, fade: FADE.soft }),
  halo: look({ cell: CELL.glow, grow: 1.2, bright: 0.45, fade: FADE.soft, real: 1, behind: 1 }),
  crack: look({ cell: CELL.crack, face: FACE.ground, bright: 2.6, heat: 0.9, fade: FADE.reveal }),
  rift: look({ cell: CELL.crack, face: FACE.ground, bright: 2.6, heat: 0.9, fade: FADE.reveal, real: 1 }),
  scar: look({ cell: CELL.crack, face: FACE.ground, add: 0, opacity: 0.6, fade: FADE.reveal }),
  mote: look({ cell: CELL.shard, bright: 2.2, real: 1, fade: FADE.soft }),
  ember: look({ cell: CELL.shard, bright: 3, real: 1, fade: FADE.soft, drag: 0.6 }),
  rise: look({ cell: CELL.needle, face: FACE.velocity, drag: 0.7, stretch: 3.8, bright: 4, heat: 0.7, real: 1 }),
  ripple: look({ cell: CELL.ripple, face: FACE.ground, drag: 1.6, stretch: 4.2, grow: 1.5, heat: 0.7, real: 1 }),
  jump: look({ cell: CELL.needle, face: FACE.velocity, drag: 1.5, stretch: 4, heat: 0.6 }),
  gash: look({ cell: CELL.skid, face: FACE.ground, real: 1, bright: 1.6, stretch: 3.6, drag: 5, fade: FADE.stroke }),
  skid: look({ cell: CELL.skid, face: FACE.ground, add: 0, opacity: 0.55, stretch: 1.9, fade: FADE.soft }),
} as const;

interface Track {
  id: number;
  act: string;
  /** Until when his feet draw the way he cut. */
  cutsTill: number;
  /** When he last tore himself out of a hold. */
  freeAt: number;
  leaptAt: number;
  /** When the raider he held was given out, and how high his fire stands for it. */
  wonAt: number;
  wins: number;
  /** He is down on the mat, or not yet. */
  fell: boolean;
  /** The hold is going against him. */
  beaten: boolean;
  swayedAt: number;
  lit: boolean;
  /** He missed and is on his way down. */
  slides: boolean;
  /** The nearest his dive has come to the raider, and when the raider got by him. */
  nearest: number;
  passedAt: number;
  /** His hand or foot is on its way and has touched no one. */
  swings: boolean;
  stepAt: number;
  ghostAt: number;
  /** Where he left his last afterimage as he dodges. */
  leftX: number; leftZ: number;
  /** Until when a feint is only an arm drawn back from a strike. */
  struckTill: number; struck: Limb;
  skidAt: number;
  skidX: number;
  skidZ: number;
  riseAt: number;
  crack: number;
  /** The way he has been going. */
  wayX: number;
  wayZ: number;
  scuffAt: number;
  sparkAt: number;
}

/** Turns what happens in the raid into light, ink and dust. Shapes stand behind the bodies; only sparks cross in front, at the point of contact. */
/** Seconds after its moment that a swipe counts as a miss, seconds the blow of a grab waits for the hands, and how near a joint they are when they have him. */
const MISSES = 0.015, LATE = 0.08, CLOSED = 0.24;
/** Puffs in the air at which the next are half as thick, and how fast they are forgotten. */
const CLOUDY = 9, SETTLES = 1.6;
/** Seconds that paper falls on a raider who brings points home. */
const RAINS = 1.6;
/** How many streaks run beside a dive, over how many metres, and the seconds his feet tear the air. */
const PLUNGES = { streaks: 7, wide: 1.1, tears: 0.12 } as const;
/** Metres from a dive within which the raider slips it, how much further off he must be again, how far ahead of it he may still be, and seconds in which one dive is slipped once. */
const GETS_BY = { near: 0.9, parts: 0.05, ahead: 0.5, once: 1 } as const;
/** Metres from a dive at which the raider is lit by the miss. */
const NEAR_MISS = 2.2, GRAZES = [1.4, 0.8] as const, RICH = 2;
/** Metres a sliding body goes between two dark marks on the mat, and the seconds a mark stays. */
const SKIDS = { apart: 0.45, stays: 1.4 };
/** The same for a touch: his hand's own swipe, laid on the mat behind the man he caught. */
const SWIPE = [[0, 0.17, 0.13, 'main'], [0.07, 0.09, 0.1, 'hot']] as const;
/** The share of a holder's fire that goes when he lies flat, so that it stays on him. */
const LIES_LOW = 0.2;
/** The fire of the only man who holds. */
const ALONE = 0.8;
/** Strokes of a missed dive as metres to the side, size, seconds and paint, and the size of the wake the raider leaves. */
const SWATHE = { wake: 0.8, full: 7, strokes: [[0, 0.95, 1.4, 'ink'], [0.3, 0.17, 0.26, 'main'], [-0.02, 0.24, 0.2, 'hot'], [-0.36, 0.11, 0.16, 'main']] } as const;
/** Seconds the picture rushes after a dive goes past him. */
const ELUDES = 0.22;
/** How strongly a raider burns who has just let a dive go past him, and for how many seconds. */
const FLARES = [0.95, 0.5] as const;
/** Seconds the star of a touch stands. */
/** Metres a second at which the player's man begins to trail light from his heels, and trails it in full. */
const PACES = [2.6, 4.8] as const;
const TEARS = 1.4, TORN = 0.28;
const TOPPLES = 0.9;
const STAR = 0.26;
/** The least one shove moves the hold. */
const SHOVED = 0.02;
/** How far a struggle must swing back from its furthest for the turn to burst over the pile, the shares between which it can, the size of the burst in metres and seconds since the last man joined. */
const SWUNG = { by: 0.25, from: 0.08, to: 0.9, size: 0.42, clear: 0.2 } as const;
/** Seconds after an impact picture before a mere glimpse of one may follow: two in a row are a flicker. */
const RESTS = 0.75;
/** Metres from the middle line within which a leap gets none: the picture of his escape comes next. */
const ENDS = 2;
/** Metres his ghost runs on the way a feint sells. */
const SOLD = 1.2;
/** How much bigger the star of each further touch in one raid is. */
const BUILDS = 0.32;
/** Metres higher another holder must be to take the pile's fire over. */
const CRESTS = 0.2;
/** How much fire each point he carries gives a raider on his run home, the most that can be, what the last metres to the line add, and how many those are. */
const BLAZES = [0.3, 0.6, 0.65, 4] as const;
/** The share of his fire that goes down while a tackler comes at him. */
const HEEDS = 0.25;
/** Seconds the fire of a raider who got home with points stands, how strong it is, and how much each point adds. */
const CROWNS = [1.5, 0.1, 0.37, 1.7] as const;
/** The most fire the men who hold a raider have between them while they stand, and once they lie on him. */
const PILED = 0.85, LOWS = 1.15;
/** The fire over a pile climbs in steps: how many, the share of the struggle each takes, how much smaller it is for each still to come, and how far it leaps up at one. */
const RUNGS = [3, 0.13, 0.1, 0.5] as const;
/** Metres the chest of the raider is up as the fire starts to spread over the pile and once it has, how much wider than him it burns, how far it stands over from him to the man on top, how much of the way it follows in one picture, the share of the pile's height it stands on, and the metres it is off the mat at least. */
const HEAPS = { down: [0.8, 0.5], spreads: 0.95, leans: 0.35, most: 0.2, along: 0.35, follows: 0.12, lifts: 1.15, least: 0.2 } as const;
/** Metres his chest is up between which the fire of a winner who was on the mat comes back. */
const RISES = [0.7, 1.05] as const;
/** Seconds the fire of the men who brought a raider down stands, how strong it is on the highest of them and on the rest, and what a super tackle adds. */
const TRIUMPHS = [0.5, 0.8, 0.15, 0.3] as const;
/** How many times longer and stronger it is while it rises from the whole pile, and the seconds for which it leaps up first, and how far. */
const ERUPTS = [2.4, 2.3, 0.12, 1] as const;
/** Metres the camera moves in one picture only when it cuts. */
const JUMPS = 0.7;
/** Seconds for which a man who stands and cheers a catch burns, how strong, and how long after the catch he may still catch fire. */
const CHEERS = [2.4, 0.66, 4.5, 0.9, 0.06, 0.8] as const;
/** How high the fire of the man who will roar stands once he is up, and how far it leaps as he does. */
const ROARS = [0.62, 0.9] as const;
/** The share of his fire a raider keeps as his hand lands, and the seconds until it is back. */
const HUSHES = [0.3, 0.32] as const;
/** From how many touches in one raid the raider burns, how bright, and how much each further touch adds. */
const KINDLES = [2, 0.42, 0.22] as const;
/** How much bigger the star of each further man in a pile is. */
const PILES = 0.32;
/** How big the dust is that a pushing foot throws back, and in how many clouds. */
const FANS = 3;
const KICKS = { raider: 0.34, defender: 0.24, dive: 0.42 } as const;
/** The share of the dust asked for that is drawn, each puff being a whole cloud. */
const DRAWS = 0.4, BILLOWS = 0.6;
/** Drawn clouds that may hang over the mat at once, and how fast they are forgotten. */
const CLOUDS = 8, WAFTS = 3;
/** Seconds after a touch in which another gets a small burst and no ring of its own. */
const AGAIN = 0.28;
/** Metres from the lens past which a touch and the fire it lights are drawn larger, and by how much at most. */
const REACHES = [7, 1.6] as const;
/** How high the fire of a leap stands, and the seconds after the landing over which it dies. */
const LEAPT = [0.8, 0.4, 1] as const;
/** How large the two curved cuts of a second touch are. */
const CUTS_THROUGH = [0.95, 0.58] as const;
/** Metres to the side of the raider within which his back hides the burst from the lens, and how far it then moves out and up. */
const HIDES = 0.4, PEEKS = 0.42;
/** How far past even a struggle must swing before the fire changes sides, and seconds until the new fire is up. */
const SWAYS = 0.03, CATCHES = 0.12, HOLDS_ON = 0.6;
/** Seconds in which his feet draw the way he cut. */
const CARVES = 0.2;
/** Metres up at which a man's chest is when he is not yet down. */
const UPRIGHT = 0.6;
/** Metres to either side of a won pile, and behind it from the lens, from which paper goes up. */
const TOSSES = { wide: 2.6, back: [1, 3] } as const;
/** Seconds the drawn picture at the end of a raid has to itself. */
const CARD = 9 * FRAME;
/** Seconds after the hit at which a hand stops leaving light behind it. */
const SPENT = 0.05;
/** Metres from the middle line at which a raider with points begins to burn for home, and burns in full. */
const HOMING = [6, 3] as const;
/** Seconds into the run home at which the picture stops rushing. */
const BREAKS = [0.25, 0.5] as const;
/** Change of pace, in metres a second, that makes a shoe bite the mat. */
const CUTS = { raider: 1.7, defender: 1.35 } as const;
/** Seconds after the last strain in which getting home still tears a grip open. */
const SNAPS = 0.6;
/** Seconds the star of a grab has the picture to itself. */
const CLEARS = 0.22;
const GRIPPED = [JOINT.hips, JOINT.chest, JOINT.calfL, JOINT.calfR, JOINT.footL, JOINT.footR];
const TRUNK = [JOINT.hips, JOINT.chest];
/** Hands this low have a leg, whatever the man went for. */
const LOW_HANDS = 0.5;
const SHANKS = [JOINT.calfL, JOINT.calfR, JOINT.footL, JOINT.footR];
/** Height of a grab from which it is his trunk that is held, and no leg. */
const GRABS_HIGH = 0.75;
const TOUCHED = [...GRIPPED, JOINT.spine2, JOINT.upperArmL, JOINT.upperArmR];
const FEET = ['footL', 'footR'] as const;
/** A touch by hand shows at this height or above, wherever the arm still is as it lands. */
const CHESTS = 1.1;
/** A hand further than this from the touch is not the one that made it. */
const REACH = 0.5;
const TIP: Readonly<Record<Limb, number>> = { handL: JOINT.fingers1L, handR: JOINT.fingers1R, footL: JOINT.toeL, footR: JOINT.toeR };

export class Effects {
  readonly shocks: Shock[] = Array.from({ length: 3 }, () => ({ x: 0, y: 0, z: 0, age: 1, span: 1, reach: 1, amp: 0 }));
  readonly paper: Paper;
  ink: Ink = 0;
  flash = 0;
  /** Drives the radial blur. Only dashes, hits and blasts raise it. */
  rip = 0;
  excite = 0.25;
  /** Where the camera stands and which way is up for it. */
  readonly lens = new THREE.Matrix4();
  /** How far the picture reaches to either side, as a share of the distance. */
  wide = 1;
  /** How much of each man is left out of the picture, 0 to 1. */
  unseen: ArrayLike<number> = [];
  phantom = 0;
  readonly inkColor = new THREE.Color();
  readonly inkMan = new THREE.Color();
  /** The colour of the man a pack brings down. */
  readonly inkPrey = new THREE.Color();
  /** The ink colours the men who hold, not the raider. */
  inkPack = false;
  readonly inkAt = new THREE.Vector3();
  private phantomOn = false;
  private phantomFor = 0;
  inkLaid: number = LAID.rays;
  private inkT = 1;
  private inkSpan = 0;
  /** How much of a feat his last escape from a hold was. */
  private freedBy = 1;
  /** The ink holds as a still picture instead of running through its frames. */
  private inkStill = false;
  private wasOpening = false;
  private seed = 1;
  private turn = 0;
  private readonly tracks: Track[] = Array.from({ length: 16 }, (_, id) => ({ id, act: '', fell: false, slides: false, nearest: 9, passedAt: -9, swings: false, stepAt: 0, ghostAt: 0, leftX: 0, leftZ: 0, struckTill: 0, struck: 'handR', skidAt: 0, skidX: 99, skidZ: 99, riseAt: 0, swayedAt: 0, lit: false, crack: 0, wayX: 0, wayZ: 0, scuffAt: 0, sparkAt: 0, cutsTill: 0, freeAt: -9, leaptAt: -9, wonAt: -9, wins: 0, beaten: false }));

  constructor(private readonly p: Particles, private readonly ribbons: Ribbons, private readonly shades: Shades, private readonly ghosts: Ghosts, private readonly shared: Shared) { this.paper = new Paper(shared); }

  reset(): void {
    this.phantomOn = false;
    this.inkT = 1;
    this.inkSpan = 0;
    this.flash = this.rip = 0;
    this.excite = 0.4;
    this.ghosts.clear();
    for (const w of this.shared.waves.value) w.w = 0;
  }

  private r(lo = 0, hi = 1): number {
    this.seed = (this.seed + 1) % 65536;
    return lo + (hi - lo) * hash(this.seed, 3);
  }

  private shock(x: number, y: number, z: number, span: number, reach: number, amp: number): void {
    let s = this.shocks[0]!;
    for (const q of this.shocks) if (q.age / q.span > s.age / s.span) s = q;
    s.x = x; s.y = y; s.z = z; s.age = 0; s.span = span; s.reach = reach; s.amp = amp;
  }

  private hushes(keeps: THREE.Color): void {
    const { waves, waveColors } = this.shared;
    waves.value.forEach((w, i) => { if (!waveColors.value[i]!.equals(keeps)) w.w = 0; });
  }
  /** Sends a ring of light out through the seams of the mat. */
  /** How loud the rings on the mat may be: less and less over a pile as the catch comes near, so that the catch itself is heard. */
  private quiet = 1;
  private ringAt = -9;
  private hushed(): number {
    if (this.quiet === 1) return 1;
    const now = this.shared.time.value, k = this.quiet * smooth(0, QUIETS.between, now - this.ringAt);
    if (k > QUIETS.least) this.ringAt = now;
    return k;
  }

  private wave(x: number, z: number, c: THREE.Color, strength: number): void {
    const k = this.hushed();
    if (k < QUIETS.least) return;
    const { waves, waveColors } = this.shared;
    this.turn = (this.turn + 1) % WAVES;
    waves.value[this.turn]!.set(x, z, 0, strength * k);
    waveColors.value[this.turn]!.copy(c);
  }

  /** A thick closed ring that breaks up as it runs out. */
  private blast(x: number, z: number, c: THREE.Color, size: number, grow: number, life: number, delay = 0): void {
    const k = this.hushed();
    if (k < QUIETS.least) return;
    const o = this.p.emit(K.blast, c, x, 0.022, z, size, life, 0, 0, 0, this.r(0, 6.28), 0.4, 2 * k), d = this.p.data;
    d[o + SLOT.grow] = grow * (0.4 + 0.6 * k);
    d[o + SLOT.delay] = d[o + SLOT.delay]! + delay;
  }

  private ring(x: number, z: number, c: THREE.Color, size: number, grow: number, life: number, bright: number, delay = 0): void {
    const o = this.p.emit(K.ring, c, x, 0.02, z, size, life, 0, 0, 0, this.r(0, 6.28), 0.7, bright), d = this.p.data;
    d[o + SLOT.grow] = grow;
    d[o + SLOT.delay] = d[o + SLOT.delay]! + delay;
  }

  private dust(x: number, z: number, n: number, speed: number, size: number, dx = 0, dz = 0, opacity = 0.17): void {
    const from = n > 6 ? 0.38 : 0.12, thin = 1 / (1 + this.haze / CLOUDY), small = this.shrinks();
    this.haze += n;
    for (let i = 0; i < Math.min(2, Math.ceil(n * DRAWS * thin)); i++) {
      const a = this.r(0, 6.283), v = speed * this.r(0.4, 1), c = Math.cos(a), s = Math.sin(a), wide = size * this.r(0.5, 0.85) * small;
      const to = this.shuns(x, z, c * v + dx, s * v + dz), l = to.length() || 1;
      const o = this.p.emit(K.puff, DUST, x + (to.x / l) * from, wide * LOW_DUST, z + (to.y / l) * from, wide * LOW_DUST, this.r(0.24, 0.4), to.x, this.r(0.05, 0.35), to.y, this.r(-0.1, 0.1));
      this.p.data[o + SLOT.opacity] = Math.min(0.8, 4 * opacity) * HAZES;
    }
  }

  /** Dust thrown back from a planted foot, rolling out low from the sole. */
  private kick(x: number, z: number, dx: number, dz: number, size: number): void {
    this.puffs(x + dx * size * 0.5, z + dz * size * 0.5, FANS, 0.9, size * 0.85, 0, dx * 1.6, dz * 1.6);
  }

  /** Turns dust that would drift toward a low lens the other way, so that it rolls out behind the men and never over them. */
  private shuns(x: number, z: number, vx: number, vz: number): THREE.Vector2 {
    EYE.setFromMatrixPosition(this.lens);
    const ex = EYE.x - x, ez = EYE.z - z, l = Math.hypot(ex, ez) || 1, near = EYE.y < LOW_LENS ? Math.max(0, (vx * ex + vz * ez) / l) * 2 : 0;
    return DRIFT.set(vx - (ex / l) * near, vz - (ez / l) * near);
  }

  /** How much of its size dust keeps in front of this lens. */
  private shrinks(): number { return EYE.setFromMatrixPosition(this.lens).y < LOW_LENS ? SHRINKS : 1; }

  /** Drawn clouds that roll out low from under a body and are eaten away from above. */
  private puffs(x: number, z: number, n: number, speed: number, size: number, delay = 0, dx = 0, dz = 0): void {
    const from = this.r(0, 6.283), small = this.shrinks();
    n = Math.ceil(Math.min(n * BILLOWS, CLOUDS - this.smoke));
    if (n <= 0) return;
    this.smoke += n;
    for (let i = 0; i < n; i++) {
      const a = from + ((i + this.r(-0.3, 0.3)) / n) * 6.283, c = Math.cos(a), s = Math.sin(a), v = speed * this.r(0.7, 1.1), r = size * this.r(0.6, 1) * small;
      const to = this.shuns(x, z, c * v * 0.6 + dx * 1.8, s * v * 0.6 + dz * 1.8);
      const o = this.p.emit(K.puff, DUST, x + to.x * 0.1, r * 0.9 * LOW_DUST, z + to.y * 0.1, r * 0.9 * LOW_DUST, this.r(0.28, 0.46), to.x, this.r(0.4, 1) * Math.min(0.8, 0.3 + 0.12 * v), to.y, this.r(-0.1, 0.1));
      this.p.data[o + SLOT.delay] = this.p.data[o + SLOT.delay]! + delay;
      this.p.data[o + SLOT.opacity] = HAZES;
    }
  }

  /** Puffs raised lately: the more there are, the thinner each new one is, so a pile of men never sinks into fog. */
  /** How hard he is running home with points, 0 to 1. */
  private crownedAt = -9;
  /** The star behind the scorer, which goes where he goes: its slots, and when it was born. */
  private riding: { slots: readonly number[]; born: number } | null = null;
  private crown = 0;
  private downedAt = -9;
  private downedBy: Side = 0;
  homing = 0;

  /** What a raider has to bring home: his touches, and as much as two more once he has torn himself free. */
  private carries(raid: RaidView, t: { readonly freeAt: number }): number { return raid.tags + (t.freeAt >= 0 ? 2 : 0); }
  private far(x: number, z: number): number { return THREE.MathUtils.clamp(Math.hypot(this.lens.elements[12]! - x, this.lens.elements[14]! - z) / REACHES[0], 1, REACHES[1]); }
  private heeded = 0;
  /** How fresh his break for home is: the picture rushes as he breaks, not all the way. */
  breaking = 0;
  private homed = 0;
  private haze = 0;
  private fought = 0;
  /** How far the struggle has built up, 0 to 1. It never drops back while the raider is held. */
  get fury(): number { return smooth(MOUNTS[0], MOUNTS[1], this.fought); }
  private smoke = 0;
  private eluded = 0;

  /** A diver has just gone past him. */
  get slipped(): boolean { return this.shared.time.value < this.eluded; }

  /** Short bold strokes standing out from a point as in a comic, fanned round `way` (radians from straight up). */
  private strokes(c: Ramp, x: number, y: number, z: number, n: number, size: number, way: number, fan: number, life: number, rough = 0, delay = 0): void {
    EYE.setFromMatrixColumn(this.lens, 0); LIFT.setFromMatrixColumn(this.lens, 1);
    for (let i = 0; i < n; i++) {
      const a = way + (n > 1 ? (i + rough * this.r(-0.7, 0.7)) / (n - 1) - 0.5 : 0) * fan, s = Math.sin(a), u = Math.cos(a), k = size * (rough ? this.r(1 - rough, 1 + rough) : n % 2 && i === (n - 1) / 2 ? 1.35 : 1), d = rough ? size * 0.9 + k * 0.8 : k * 1.5;
      const o = this.p.emit(rough ? K.quill : K.mark, c.main, x + EYE.x * s * d + LIFT.x * u * d, y + EYE.y * s * d + LIFT.y * u * d, z + EYE.z * s * d + LIFT.z * u * d, k * (rough ? 0.075 : 0.26), life, (EYE.x * s + LIFT.x * u) * k * 4, (EYE.y * s + LIFT.y * u) * k * 4, (EYE.z * s + LIFT.z * u) * k * 4, Math.PI / 2 - a);
      this.p.data[o + SLOT.delay] = this.p.data[o + SLOT.delay]! + delay;
    }
  }

  /** Two hands shut on nothing: the cut air flies on from between them. */
  private snap(c: Ramp, w: Float32Array, dx: number, dz: number): void {
    const l = TIP.handL, r = TIP.handR;
    this.slash(c.main, (w[l]! + w[r]!) / 2, (w[l + 1]! + w[r + 1]!) / 2, (w[l + 2]! + w[r + 2]!) / 2, dx, dz, 0.62);
  }

  /** A swipe through empty air: the wind of it flies on past the hand. */
  /** One curved cut of air, bowed the way the hand went. */
  private slash(main: THREE.Color, x: number, y: number, z: number, dx: number, dz: number, size: number): void {
    EYE.setFromMatrixColumn(this.lens, 0); LIFT.setFromMatrixColumn(this.lens, 1);
    this.p.emit(K.slash, main, x, y, z, size, 0.17, dx * 1.6, 0, dz * 1.6, -Math.atan2(dx * EYE.x + dz * EYE.z, dx * LIFT.x + dz * LIFT.z));
  }

  private whoosh(p: PlayerView, i: number, w: Float32Array, c: Ramp): void {
    const limb = this.tracks[i & 15]!.struck, j = TIP[limb], h = limb.startsWith('hand') ? JOINT.chest : JOINT.hips, dx = w[j]! - w[h]!, dz = w[j + 2]! - w[h + 2]!, l = Math.hypot(dx, dz) || 1, x = dx / l, z = dz / l;
    for (let n = 0; n < 12; n++) { const s = this.r(-0.3, 0.3), v = this.r(5, 9); this.p.emit(K.dash, n % 3 ? WHITE : c.hot, w[j]! - z * s, w[j + 1]! + this.r(-0.25, 0.25), w[j + 2]! + x * s, 0.03, this.r(0.14, 0.26), x * v, 0, z * v, 0, 0, 2.6); }
    this.puffs(p.x, p.z, 3, 0.8, 0.18, 0, x * 2, z * 2);
  }

  /** Droplets thrown along the blow, starting at the contact. */
  private spray(k: Readonly<Look>, c: THREE.Color, x: number, y: number, z: number, dx: number, dz: number, n: number, speed: number, size: number, life: number): void {
    for (let i = 0; i < n; i++) {
      const a = this.r(-1, 1) * this.r(0.2, 1) * 1.25, e = this.r(-0.35, 1.0), v = speed * this.r(0.35, 1);
      const c1 = Math.cos(a), s1 = Math.sin(a), ce = Math.cos(e);
      this.p.emit(k, c, x, y, z, size * this.r(0.7, 1.3), life * this.r(0.5, 1.2), (dx * c1 - dz * s1) * v * ce, Math.sin(e) * v + 0.6, (dx * s1 + dz * c1) * v * ce);
    }
  }

  /** Short blades of light thrown out all round from one point. */
  /** A diver kicks the mat away behind him and tears the air along his flight. */
  /** The raider slips a dive: a flash, a cut through the air and his image left behind. */
  private getsBy(raid: RaidView, ex: number, ez: number, ax: number, az: number, side: Side): void {
    for (const [i, q] of raid.players.entries()) if (q.raider && q.act !== 'struggle' && q.act !== 'pinned' && Math.hypot(q.x - ex, q.z - ez) < NEAR_MISS) {
      const c = ramp(q.side);
      this.light(c.hot, 0.45, q.x, 0.9, q.z);
      this.ghosts.spawn(i, c, 0.3, 1, true);
      this.eluded = this.shared.time.value + ELUDES;
      this.wave(q.x, q.z, c.main, 0.8);
      this.flash = Math.max(this.flash, 0.2);
      this.slash(c.main, q.x, 1, q.z, -ax, -az, SWATHE.wake);
      if (Math.hypot(q.x - ex, q.z - ez) < GRAZES[raid.players.filter((m) => m.touched).length < RICH ? 1 : 0] && this.inkT > RESTS) { this.punch(ramp(side).main, q.x, 0.9, q.z, c.main); this.inkSpan = 2 * FRAME; }
    }
  }

  /** The moment the raider is past a diving man, which the simulation tells only once the dive is over. */
  private passes(p: PlayerView, t: Track, w: Float32Array, raid: RaidView, x: number, z: number, now: number): void {
    const r = this.raiderAt;
    if (!r || now < t.passedAt + GETS_BY.once) return;
    let d = 9;
    for (const j of [JOINT.hips, JOINT.chest, JOINT.handL, JOINT.handR]) d = Math.min(d, Math.hypot(w[j]! - r[0]!, w[j + 2]! - r[2]!));
    t.nearest = Math.min(t.nearest, d);
    if (t.nearest > GETS_BY.near || d < t.nearest + GETS_BY.parts || (r[0]! - w[JOINT.chest]!) * x + (r[2]! - w[JOINT.chest + 2]!) * z > GETS_BY.ahead) return;
    t.passedAt = now;
    this.getsBy(raid, p.x, p.z, x, z, p.side);
  }

  private plunges(p: PlayerView, w: Float32Array, c: Ramp, now: number, pushes: boolean, t: Track, raid: RaidView): void {
    const l = Math.hypot(p.dirX, p.dirZ) || 1, x = p.dirX / l, z = p.dirZ / l;
    if (pushes) t.nearest = 9;
    this.passes(p, t, w, raid, x, z, now);
    if (pushes) {
      for (const f of [JOINT.footL, JOINT.footR]) this.kick(w[f]!, w[f + 2]!, -x, -z, KICKS.dive);
      this.p.emit(K.skid, INK, p.x - x * 0.2, 0.012, p.z - z * 0.2, 0.45, SKIDS.stays, 0, 0, 0, Math.atan2(-z, -x));
      for (let k = 0; k < PLUNGES.streaks; k++) {
        const side = (k / (PLUNGES.streaks - 1) - 0.5) * PLUNGES.wide, back = this.r(0.5, 1.1), v = this.r(5, 9);
        this.p.emit(K.dash, k % 2 ? c.hot : WHITE, p.x - x * back - z * side, this.r(0.25, 1), p.z - z * back + x * side, this.r(0.025, 0.04), 0.24, x * v, 0, z * v);
      }
    }
    if (p.actTime < PLUNGES.tears) for (const limb of FEET) this.strikeTrail(p, limb, w, c, 0.13, now, 0.3, 2.2, 0.24);
  }

  private slashes(c: Ramp, x: number, y: number, z: number, n: number, delay = 0): void {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283 + this.r(-0.3, 0.3), v = this.r(8, 13);
      const o = this.p.emit(K.dash, i % 3 ? c.main : c.hot, x, y + this.r(-0.1, 0.3), z, this.r(0.025, 0.045), 0.2, Math.cos(a) * v, this.r(-1, 5), Math.sin(a) * v);
      this.p.data[o + SLOT.delay] = this.p.data[o + SLOT.delay]! + delay;
    }
  }

  /** The one bold shape of a hit: full size in two pictures, held, then eaten from the middle until only the points fly on. Its long points go the way of the blow. */
  private star(c: Ramp, x: number, y: number, z: number, size: number, life: number, dx: number, dz: number): number {
    EYE.setFromMatrixColumn(this.lens, 0); LIFT.setFromMatrixColumn(this.lens, 1);
    return this.p.emit(K.star, c.main, x, y, z, size, life, 0, 0, 0, Math.atan2(dx * LIFT.x + dz * LIFT.z, dx * EYE.x + dz * EYE.z) + this.r(-0.2, 0.2));
  }

  /** A grip torn open: a hard star behind the man who got out, as the picture starts to move again. */
  private tear(c: Ramp, x: number, y: number, z: number, delay: number, big = 1, flat = false, lasts = TORN * (flat ? 1 : big)): number[] {
    EYE.setFromMatrixColumn(this.lens, 0);
    const way = flat ? Math.atan2(EYE.z, EYE.x) + this.r(-0.15, 0.15) : this.r(0, 6.283), d = this.p.data, slots = [
      this.p.emit(flat ? K.blotFlat : K.blotBack, INK, x, y, z, TEARS * 1.25 * big, lasts, 0, 0, 0, way),
      this.p.emit(flat ? K.starFlat : K.starBack, c.main, x, flat ? y + 0.004 : y, z, TEARS * big, lasts, 0, 0, 0, way),
    ];
    for (const o of slots) d[o + SLOT.delay] = d[o + SLOT.delay]! + delay;
    return slots;
  }

  private crack(x: number, z: number, size: number, life: number, c: THREE.Color, bright: number): void {
    this.p.emit(K.crack, c, x, 0.018, z, size, life, 0, 0, 0, this.r(0, 6), 0, bright);
  }

  /** The floor gives way: the cracks glow, then stay as dark marks. */
  private breaks(x: number, z: number, c: THREE.Color, size: number, glows = 0.9, bright = 2.6): void {
    const turn = this.r(0, 6);
    this.p.emit(K.crack, c, x, 0.018, z, size, glows, 0, 0, 0, turn, 0, bright);
    this.p.emit(K.scar, INK, x, 0.017, z, size, 3.5, 0, 0, 0, turn);
  }

  /** A few frames of ink, only for the moments that decide a raid. */
  private punch(c: THREE.Color, x: number, y: number, z: number, man = c, laid: number = LAID.rays): void {
    this.inkT = 0;
    this.inkLaid = laid;
    this.ghosts.clear();
    this.inkSpan = 4 * FRAME;
    this.inkStill = false;
    this.inkPack = false;
    this.inkColor.copy(c);
    this.inkMan.copy(man);
    this.inkPrey.copy(ramp(man.equals(ramp(0).main) ? 1 : 0).main);
    this.inkAt.set(x, y, z);
  }

  private light(c: THREE.Color, k: number, x: number, y: number, z: number): void {
    const s = this.shared;
    s.hitFlash.value = Math.max(s.hitFlash.value, k);
    s.hitColor.value.copy(c);
    s.hitPoint.value.set(x, y, z);
  }

  private strikeTrail(p: PlayerView, limb: Limb, w: Float32Array, c: Ramp, width: number, now: number, ink = 0.8, bright = 2.4, span = 0.2): void {
    const b: Ribbon = this.ribbons.take(p.id, limb);
    const j = TIP[limb];
    b.ramp = c; b.width = width; b.ink = ink; b.bright = bright; b.span = span; b.life = 1;
    b.push(w[j]!, w[j + 1]!, w[j + 2]!, now);
  }

  private reaching: { by: number; side: Side; at: readonly [number, number, number]; left: number } | null = null;

  /** The blow of a grab lands when the hands do, a few pictures after the simulation says so at most. */
  private clamp(raid: RaidView, poses: readonly Pose[], dt: number): void {
    const g = this.reaching;
    if (!g) return;
    if (raid.phase !== 'raid') { this.reaching = null; return; }
    g.left -= dt;
    const on = this.held(poses[g.by]?.world, poses[raid.players.findIndex((q) => q.raider)]?.world, g.at[1]);
    if (on && on[3] > CLOSED && g.left > 0) return;
    this.reaching = null;
    const [x, y, z] = on ?? g.at, c = ramp(g.side);
    const men = raid.players.filter((q) => q.act === 'hold').length, joins = men > 1 ? Math.min(4, men - 1) : 0, him = raid.players.find((q) => q.raider);
    this.dust(x, z, 12 + 7 * joins, 3 + 1.1 * joins, 0.36 + 0.07 * joins);
    if (him && joins && poses[raid.players.indexOf(him)]!.world[JOINT.chest + 1]! > UPRIGHT) this.shades.leap(him.id, 0.15 + 0.1 * joins);
    const by = poses[g.by]?.world, eye = EYE.setFromMatrixPosition(this.lens), hides = by && Math.hypot(by[JOINT.chest]! - eye.x, by[JOINT.chest + 2]! - eye.z) < Math.hypot(x - eye.x, z - eye.z) - 0.05;
    const chest = him && joins ? poses[raid.players.indexOf(him)]!.world[JOINT.chest + 1]! : 0, heaped = joins > 0 && chest < SLUMPS;
    if (by && (y < SHINS || by[JOINT.chest + 1]! < FLAT_OUT && y < RIBS) && !heaped) {
      this.tear(c, x, 0.022, z, 0, 0.6, true);
      const f = FORWARD / (Math.hypot(eye.x - x, eye.y - y, eye.z - z) || 1);
      this.bite(c, x + (eye.x - x) * f, y + (eye.y - y) * f + LEGS.up, z + (eye.z - z) * f, LEGS.size, y);
    } else if (by && heaped) {
      const off = Math.hypot(x - eye.x, z - eye.z);
      let top = y + ATOP.up;
      for (const { world: w } of poses) {
        if (Math.hypot(w[JOINT.chest]! - x, w[JOINT.chest + 2]! - z) < ATOP.near && Math.hypot(w[JOINT.chest]! - eye.x, w[JOINT.chest + 2]! - eye.z) < off) top = Math.max(top, w[JOINT.head + 1]! + ATOP.over);
      }
      this.bite(c, x, Math.min(top, y + Math.max(ATOP.up, ATOP.most * off * Math.min(1, (joins - 1) / 3))), z, ATOP.size * (1 + PILES * (joins - 1)), y);
    }
    else {
      const press = Math.min(THRONGS.most, Math.max(0, poses.filter(({ world: w }) => Math.hypot(w[JOINT.chest]! - x, w[JOINT.chest + 2]! - z) < THRONGS.near).length - 2));
      this.bite(c, x, (hides ? Math.min(y + 0.25, RIBS) : y) + THRONGS.up * press, z, (1 + THRONGS.more * press) * (joins ? (this.shared.time.value - this.struckAt < ECHOES ? 0.2 : 0.34) * (1 + PILES * (joins - 1)) : 0.78) * (hides ? OUTGROWS : 1), y);
    }
    if (joins > 1) this.p.emit(K.scar, INK, x, 0.016, z, 0.5 + 0.2 * joins, 0.6, 0, 0, 0, this.r(0, 6));
    this.struckAt = this.shared.time.value;
    if (!joins) this.ring(x, z, c.main, 0.4, 1.8, 0.24, 1);
    this.p.emit(K.halo, c.main, x, y, z, joins ? 0.3 : 0.5, 0.16, 0, 0, 0, 0, 0, joins ? 0.7 : 1.4);
    this.light(c.hot, 0.45 + 0.1 * joins, x, y, z);
    this.rip = Math.max(this.rip, 0.35 + 0.1 * joins);
    this.shock(x, y, z, 0.3, 0.4 + 0.15 * joins, 0.4 + 0.1 * joins);
    this.wave(x, z, c.main, 1 + 0.25 * joins);
    if (joins) {
      const lies = him ? poses[raid.players.indexOf(him)]?.world : undefined;
      this.crack(lies?.[JOINT.chest] ?? x, lies?.[JOINT.chest + 2] ?? z, 0.55 + 0.18 * joins, 0.35 + 0.08 * joins, c.main, 0.6 + 0.08 * joins);
      this.blast(x, z, c.main, 0.3 + 0.08 * joins, 3 + joins, 0.3);
    }
  }

  private rain = 0;

  /** Paper goes on falling round the raider wherever he runs with his points. */
  private shower(raid: RaidView, dt: number): void {
    if (this.rain <= 0) return;
    this.rain -= dt;
    const r = raid.players.find((q) => q.raider);
    if (!r || raid.phase === 'raid') return;
    const c = ramp(r.side);
    this.paper.throw(this.r() < 0.3 ? WHITE : this.r() < 0.5 ? c.hot : c.main, r.x + r.vx * 0.5 + this.r(-2, 2), this.r(2.4, 3.2), r.z + r.vz * 0.5 + this.r(-2, 2), this.r(-0.5, 0.5), 0, this.r(-0.5, 0.5), 2.6);
  }


  private pull = 0;
  private strainAt = 0;
  private gripped: readonly [number, number, number, number] | null = null;
  private grippedAt = -1;
  private struckAt = -1;
  private touchedAt = -1;

  /** The least and the most the raider has had of the struggle since it last turned. */
  private tideLow = 1;
  private tideHigh = 0;

  /** The side that takes a fight back bursts over the pile in its colour. */
  private turned(raid: RaidView, r: PlayerView, w: Float32Array, now: number): void {
    const at = raid.struggle;
    this.tideLow = Math.min(this.tideLow, at); this.tideHigh = Math.max(this.tideHigh, at);
    const up = at - this.tideLow > SWUNG.by;
    if (!up && this.tideHigh - at <= SWUNG.by || now < this.struckAt + SWUNG.clear) return;
    this.tideLow = this.tideHigh = at;
    if (at < SWUNG.from || at > SWUNG.to) return;
    const c = ramp(up ? r.side : (1 - r.side) as Side), j = JOINT.chest, x = w[j]!, y = Math.max(0.55, w[j + 1]! - 0.1), z = w[j + 2]!, strength = Math.min(1, Math.abs(at - (up ? 0 : 1)) + 0.2);
    this.bite(c, x, y, z, SWUNG.size * (0.8 + 0.4 * strength), w[j + 1]!);
    this.shades.leap(up ? r.id : this.crest, 0.8);
    this.ring(x, z, c.main, 0.5, 3, 0.34, 1);
    this.crack(x, z, 1, 0.5, c.main, 0.9);
    this.blast(x, z, c.main, 0.45, 4, 0.34);
    this.wave(x, z, c.main, 1.3);
    this.light(c.hot, 0.8, x, 0.8, z);
    this.shock(x, y, z, 0.3, 0.55, 0.5);
    this.rip = Math.max(this.rip, 0.5);
    this.excite = Math.min(1.1, this.excite + 0.25);
  }

  /** Each shove sends a ring out from under the raider in the colour of the side that gained, stronger the nearer the hold is to its end. */
  private heave(raid: RaidView, poses: readonly Pose[]): void {
    const was = this.pull, gained = raid.struggle - was, r = raid.players.find((q) => q.raider);
    this.pull = raid.struggle;
    if (!r || r.act !== 'struggle' || was <= 0 || this.reaching) { if (r?.act !== 'struggle') { this.tideLow = 1; this.tideHigh = 0; } return; }
    const ahead = (raid.struggle - 0.5) * (gained > 0 ? 2 : -2), near = ahead > 0 ? ahead : ahead * SPENDS, shoved = Math.abs(gained) >= SHOVED, c = ramp((shoved ? gained > 0 : raid.struggle > 0.5) ? r.side : (1 - r.side) as Side), w = poses[raid.players.indexOf(r)]?.world, now = this.shared.time.value;
    if (w) this.turned(raid, r, w, now);
    if (now > this.struckAt + CLEARS && (shoved || now > this.strainAt)) {
      this.strainAt = now + 0.1;
      let grip: ReturnType<Effects['held']> = null;
      for (let i = 0; i < raid.players.length; i++) {
        const on = raid.players[i]!.act === 'hold' ? this.held(poses[i]?.world, w, raid.players[i]!.tackle === 'ankle' || raid.players[i]!.tackle === 'thigh' ? 0 : 1) : null;
        if (on && (!grip || on[3] < grip[3])) grip = on;
      }
      if (grip) { this.gripped = grip; this.grippedAt = now; }
      const mine = c === ramp(r.side), j = JOINT.chest;
      if (shoved && mine && w) this.strokes(c, w[j]!, w[j + 1]!, w[j + 2]!, 7 + Math.round(4 * near), 0.24 + 0.2 * near, this.r(-0.6, 0.6), 3, 0.2, 0.55);
      else if (shoved && grip) this.bite(c, grip[0], grip[1], grip[2], 0.32 + 0.3 * near);
    }
    if (!shoved) return;
    const owner = gained > 0 ? r.id : this.crest;
    this.shades.leap(owner, 0.35 + 0.4 * near);
    this.dust(r.x, r.z, 3 + Math.round(3 * near), 2.6 + 1.5 * near, 0.24, 0, 0, 0.16);
    this.wave(r.x, r.z, c.main, 0.4 + 0.5 * near);
    this.light(c.hot, 0.25 + 0.4 * near, r.x, 0.6, r.z);
    this.rip = Math.max(this.rip, 0.12 + 0.3 * near);
    this.excite = Math.min(1.1, this.excite + 0.08 + 0.1 * near);
  }

  /** Hands shut: a hard flash where they grip. */
  private bite(c: Ramp, x: number, y: number, z: number, size: number, heart = y): void {
    const way = this.r(0, 6.283);
    this.p.emit(K.blotBack, INK, x, y, z, size * 1.3, 0.28, 0, 0, 0, way);
    this.p.emit(K.starBack, c.main, x, y, z, size * 1.05, 0.28, 0, 0, 0, way);
    const eye = EYE.setFromMatrixPosition(this.lens), f = HEART.near / (Math.hypot(eye.x - x, eye.y - heart, eye.z - z) || 1);
    this.star(c, x + (eye.x - x) * f, heart + (eye.y - heart) * f, z + (eye.z - z) * f, size * HEART.size, HEART.lasts, Math.cos(way), Math.sin(way));
    this.strokes(c, x, y, z, 6, size * 0.6, way, 5.2, 0.2, 0.5);
  }

  /** The place on the touched man that the hand or foot is at. */
  private struck(him: Float32Array | undefined, x: number, y: number, z: number): readonly [number, number, number, number] {
    if (!him) return [x, y, z, JOINT.chest];
    let best = Infinity, at = 0;
    for (const j of TOUCHED) { const d = Math.hypot(him[j]! - x, him[j + 1]! - y, him[j + 2]! - z); if (d < best) { best = d; at = j; } }
    return [him[at]!, him[at + 1]!, him[at + 2]!, at];
  }

  /** The middle of the tackler's hands, and how near they are to the raider. */
  private held(by: Float32Array | undefined, him: Float32Array | undefined, aims: number): readonly [number, number, number, number] | null {
    if (!by || !him) return null;
    const L = TIP.handL, R = TIP.handR, low = Math.max(by[L + 1]!, by[R + 1]!) < LOW_HANDS;
    let best = Infinity, x = 0, y = 0, z = 0;
    for (const j of low ? SHANKS : aims > GRABS_HIGH ? TRUNK : GRIPPED) for (const h of [L, R]) {
      const d = Math.hypot(him[j]! - by[h]!, him[j + 1]! - by[h + 1]!, him[j + 2]! - by[h + 2]!);
      if (d >= best) continue;
      best = d; x = (by[h]! + him[j]!) / 2; y = (by[h + 1]! + him[j + 1]!) / 2; z = (by[h + 2]! + him[j + 2]!) / 2;
    }
    return [x, y, z, best];
  }

  private event(e: GameEvent, raid: RaidView, poses: readonly Pose[]): void {
    const P = raid.players, id = 'actor' in e ? e.actor : -1;
    let at = -1;
    for (let i = 0; i < P.length; i++) if (P[i]!.id === id) at = i;
    const actor = at >= 0 ? P[at]! : null, world = at >= 0 ? poses[at]?.world : undefined;
    const c = ramp(actor?.side ?? raid.raidingSide), { p } = this;
    const l = Math.hypot(actor?.dirX ?? 1, actor?.dirZ ?? 0) || 1, ax = (actor?.dirX ?? 1) / l, az = (actor?.dirZ ?? 0) / l;
    switch (e.kind) {
      case 'feint':
        for (const f of [JOINT.footL, JOINT.footR]) this.kick(world?.[f] ?? e.x, world?.[f + 2] ?? e.z, -ax, -az, KICKS.raider);
        if (actor?.raider && world) {
          const cuts = this.tracks[at & 15]!, sold = this.shared.worldTime.value > cuts.struckTill;
          const plant = actor.limb.endsWith('L') ? JOINT.footL : JOINT.footR;
          this.scorch(world[plant]!, world[plant + 2]!, ax, az, c, 0.09);
          const l = JOINT.upperArmL, r = JOINT.upperArmR, x = world[l]! - world[r]!, z = world[l + 2]! - world[r + 2]!, k = (actor.limb.endsWith('L') ? SOLD : -SOLD) / (Math.hypot(x, z) || 1);
          if (sold) this.ghosts.spawn(at, c, 0.45, 1.3, true, [x * k, z * k]);
        }
        break;
      case 'bite':
        {
          const fooled = poses[P.findIndex((q) => q.id === e.target)]?.world;
          if (fooled) {
            const k = ramp((1 - (actor?.side ?? 0)) as Side);
            for (const f of FEET) {
              const x = fooled[JOINT[f]]!, z = fooled[JOINT[f] + 2]!;
              this.puffs(x, z, 3, 1.2, 0.18, 0, ax * 1.8, az * 1.8);
              for (let i = 0; i < 6; i++) { const v = this.r(3, 7); p.emit(K.dash, i % 2 ? WHITE : k.hot, x, 0.03 + 0.03 * i, z, 0.04, this.r(0.16, 0.26), ax * v - az * this.r(-1, 1), this.r(0.2, 1), az * v + ax * this.r(-1, 1), 0, 0, 1.8); }
            }
            this.light(k.hot, 0.35, fooled[JOINT.chest]!, 1, fooled[JOINT.chest + 2]!);
          }
        }
        break;
      case 'strike':
        this.dust(e.x, e.z, 3 + Math.round(4 * e.power), 1.6, 0.22, -ax * 1.4, -az * 1.4);
        if (e.power > 0.45) this.rip = Math.max(this.rip, 0.5 * e.power);
        break;
      case 'tag': {
        this.tracks[at & 15]!.swings = false;
        const k = 0.45 + 0.55 * e.power, { dirX: dx, dirZ: dz } = e, limb = poses[at]?.limb ?? e.limb, foot = limb.startsWith('foot');
        const j = TIP[limb], him = poses[P.findIndex((q) => q.id === e.target)]?.world;
        const near = world && this.struck(him, world[j]!, world[j + 1]!, world[j + 2]!), reached = !!near && Math.hypot(near[0] - world[j]!, near[1] - world[j + 1]!, near[2] - world[j + 2]!) < REACH;
        const on = [...(reached ? near : this.struck(him, e.x, foot ? 0.35 : Math.max(e.y, CHESTS), e.z))] as [number, number, number, number];
        const x = reached ? world[j]! : on[0], y = reached ? world[j + 1]! : on[1], z = reached ? world[j + 2]! : on[2];
        for (let i = 0; i < 5; i++) { const a = this.r(-0.35, 0.35), v = 10 + 4 * k; p.emit(K.dash, i % 2 ? c.hot : c.main, x, y + this.r(-0.12, 0.12), z, 0.03, 0.16, (dx * Math.cos(a) - dz * Math.sin(a)) * v, this.r(-1, 1.6), (dx * Math.sin(a) + dz * Math.cos(a)) * v); }
        const mid = [(x + on[0]) / 2, (y + on[1]) / 2, (z + on[2]) / 2] as const;
        let veiled = 0;
        const way = Math.atan2(dz, dx), since = this.shared.time.value - this.touchedAt, again = since >= 0 && since < AGAIN && e.combo !== 3, far = this.far(e.x, e.z), burst = (0.37 + 0.15 * k) * far * (again ? 0.9 : 1) * (1 + 0.5 * BUILDS * Math.min(3, e.combo - 1));
        this.touchedAt = this.shared.time.value;
        if (world) {
          EYE.setFromMatrixColumn(this.lens, 0);
          const aside = (on[0] - world[JOINT.chest]!) * EYE.x + (on[2] - world[JOINT.chest + 2]!) * EYE.z, nearer = (on[0] - world[JOINT.chest]!) * EYE.z - (on[2] - world[JOINT.chest + 2]!) * EYE.x;
          const hidden = nearer > 0 ? Math.max(0, 1 - Math.abs(aside) / HIDES) : 0;
          veiled = hidden;
          if (hidden > 0) { const m = (aside < 0 ? -1 : 1) * PEEKS * hidden; on[0] += EYE.x * m; on[1] += 0.4 * PEEKS * hidden; on[2] += EYE.z * m; }
        }
        const shows = veiled > 0 ? on : mid;
        this.star(c, shows[0], shows[1], shows[2], 0.14 + 0.05 * k, STAR, dx, dz);
        if (!again && e.combo === 2) {
          this.slash(c.main, on[0] + dx * 0.1, on[1], on[2] + dz * 0.1, dx, dz, CUTS_THROUGH[0]);
          this.slash(WHITE, on[0], on[1] + 0.05, on[2], dx, dz, CUTS_THROUGH[1]);
        }
        if (!again || e.combo === 2) p.emit(K.blotBack, INK, on[0], on[1], on[2], burst * 1.3, STAR, 0, 0, 0, way);
        p.emit(K.starBack, c.main, on[0], on[1], on[2], burst * 1.05, STAR, 0, 0, 0, way);
        if (!again && e.combo === 3) {
          if (!raid.warning) {
            this.p.emit(K.rift, c.main, x, 0.018, z, 0.85, 0.7, 0, 0, 0, this.r(0, 6), 0, 2);
            this.blast(x, z, c.main, 0.6, 3.4, 0.36);
          }
          this.shock(x, 0.9, z, 0.3, 0.7, 0.3);
        }
        if (!again && e.combo > 3 && this.inkT > RESTS) {
          this.punch(c.main, on[0], on[1], on[2], c.main, LAID.rays);
          this.inkSpan = 3 * FRAME;
        }
        p.emit(K.halo, c.main, x, y, z, 0.18 + 0.1 * k, 0.16, 0, 0, 0, 0, 0, 1.1);
        this.spray(K.needle, c.hot, x, y, z, dx, dz, Math.round(8 + 12 * e.power), 5 + 4 * e.power, 0.022, 0.3);
        this.spray(K.sweat, SWEAT, x, y, z, dx, dz, 7, 4.5, 0.02, 0.3);
        for (let i = 0; i < 7; i++) { const a = this.r(-0.8, 0.8), v = this.r(1.2, 2.6); p.emit(K.mote, i % 3 ? c.main : c.hot, x, y, z, this.r(0.018, 0.035), this.r(0.35, 0.5), (dx * Math.cos(a) - dz * Math.sin(a)) * v, this.r(-0.2, 1.4), (dx * Math.sin(a) + dz * Math.cos(a)) * v, this.r(0, 6), this.r(-5, 5)); }
        this.dust(x, z, 3 + Math.round(4 * e.power), 2.4, 0.3, dx * 1.6, dz * 1.6);
        this.light(c.hot, 0.35 * k, x, y, z);
        if (!again) {
          this.wave(x, z, c.main, 0.6 + 0.6 * k + 0.2 * (e.combo - 1));
          this.swathe(x, z, dx, dz, c, SWIPE, (raid.warning ? 0.75 : 1) * (0.85 + 0.12 * Math.min(3, e.combo)));
        }
        if (e.combo === 1 && !again) {
          this.strokes(c, on[0], on[1], on[2], 7, 0.34, 0, 5.8, LINGERS.strokes, 0.5);
          if (!raid.warning) this.blast(x, z, c.main, 0.45, LINGERS.grows, LINGERS.ring);
          this.slash(c.main, on[0] + dx * 0.1, on[1], on[2] + dz * 0.1, dx, dz, LINGERS.cut);
          for (let i = 0; i < LINGERS.embers; i++) { const b = this.r(-1.1, 1.1), v = this.r(0.8, 2.4); p.emit(K.mote, i % 3 ? c.main : c.hot, on[0], on[1] + this.r(-0.3, 0.3), on[2], this.r(0.025, 0.05), this.r(0.6, 1), (dx * Math.cos(b) - dz * Math.sin(b)) * v, this.r(0.4, 1.8), (dx * Math.sin(b) + dz * Math.cos(b)) * v, this.r(0, 6), this.r(-5, 5)); }
        }
        if (e.combo > 1 && !again) this.strokes(c, on[0], on[1], on[2], 5 + 2 * e.combo, (0.26 + 0.06 * e.combo) * far, 0, 5.8, 0.26, 0.5);
        for (const q of P) this.ribbons.drop(q.id);
        this.flash = Math.max(this.flash, 0.15 * k);
        this.rip = Math.max(this.rip, 0.3);
        this.excite = Math.min(1.1, this.excite + 0.3 + 0.1 * e.combo);
        break;
      }
      case 'phantom':
        this.phantomOn = actor?.raider === true;
        this.phantomFor = 0;
        this.ghosts.spawn(at, PHANTOM, 0.45, 1, true);
        this.ring(e.x, e.z, PHANTOM.main, 0.35, 5, 0.6, 0.35);
        this.shock(e.x, 1, e.z, 0.5, 1.1, 0.4);
        this.wave(e.x, e.z, PHANTOM.main, 0.5);
        this.flash = Math.max(this.flash, 0.25);
        for (let i = 0; i < 14; i++) p.emit(K.mote, PHANTOM.hot, e.x + this.r(-0.8, 0.8), this.r(0.2, 1.8), e.z + this.r(-0.8, 0.8), this.r(0.015, 0.04), 1.3, this.r(-0.3, 0.3), this.r(0.1, 0.5), this.r(-0.3, 0.3), 0, this.r(-2, 2));
        this.excite = Math.min(1.1, this.excite + 0.3);
        break;
      case 'dodge':
        this.dust(e.x, e.z, 4, 1.8, 0.24, -ax * 1.5, -az * 1.5);
        if (actor?.raider || actor?.human) this.shoves(e.x, e.z, ax, az, c);
        break;
      case 'leapOver':
        this.dust(e.x, e.z, 7, 2.2, 0.28);
        break;
      case 'bonus':
        this.lineRipple(Math.sign(e.x) * COURT.bonus, e.z, c.hot, c.hot, 2.4);
        this.excite = Math.min(1.1, this.excite + 0.2);
        break;
      case 'broke': {
        const him = P.findIndex((q) => q.id === e.target), w = poses[him]?.world;
        this.punch(c.main, w?.[JOINT.chest] ?? e.x, w?.[JOINT.chest + 1] ?? 0.6, w?.[JOINT.chest + 2] ?? e.z);
        this.inkSpan = STILL;
        this.inkStill = true;
        this.dust(e.x, e.z, 10, 2.6, 0.36);
        this.excite = Math.min(1.1, this.excite + 0.4);
        break;
      }
      case 'stray': {
        const over = Math.abs(e.x) > COURT.halfLength - 0.3;
        this.lineRipple(over ? Math.sign(e.x) * COURT.halfLength : e.x, e.z, c.hot, c.hot, 2.4);
        break;
      }
      case 'tackleMiss':
        this.puffs(e.x, e.z, 7, 1.8, 0.28, 0, ax * 3, az * 3);
        this.dust(e.x + ax * 0.5, e.z + az * 0.5, 12, 3.2, 0.4, ax * 2.4, az * 2.4);
        if (actor) this.tracks[at & 15]!.slides = true;
        this.rip = Math.max(this.rip, 0.6);
        if (at < 0 || this.shared.worldTime.value > this.tracks[at & 15]!.passedAt + GETS_BY.once) this.getsBy(raid, e.x, e.z, ax, az, actor?.side ?? 0);
        if (world) this.snap(c, world, ax, az);
        { const vx = actor?.vx ?? 0, vz = actor?.vz ?? 0, v = Math.hypot(vx, vz), goes = v > 1; this.swathe(e.x, e.z, goes ? vx : ax, goes ? vz : az, c, SWATHE.strokes, clamp(v / SWATHE.full, 0.35, 0.85)); }
        for (let i = 0; i < 20; i++) { const s = this.r(-0.5, 0.5), v = this.r(5, 9); p.emit(K.dash, i % 3 ? WHITE : c.hot, e.x - az * s, this.r(0.08, 0.6), e.z + ax * s, 0.032, this.r(0.16, 0.28), ax * v, 0, az * v, 0, 0, 2.6); }
        break;
      case 'grab':
        this.reaching = { by: at, side: actor?.side ?? raid.raidingSide, at: [e.x, e.y, e.z], left: LATE };
        this.excite = Math.min(1.1, this.excite + 0.25);
        break;
      case 'burst':
      case 'breakFree': {
        this.gripped = null;
        const x = world?.[JOINT.chest] ?? e.x, z = world?.[JOINT.chest + 2] ?? e.z, y = world?.[JOINT.chest + 1] ?? 0.9, more = e.kind === 'breakFree' ? clamp(e.holders - 1, 0, 4) : 0;
        this.freedBy = more ? 1 : ALONE_FREED;
        if (more) { this.punch(c.main, x, y, z, c.main, LAID.slashes); this.inkSpan = 3 * FRAME; } else this.inkSpan = 0;
        this.slashes(c, x, y, z, 14, this.inkSpan);
        this.strokes(c, x, y, z, 10, 0.8, 0, 5.8, 0.3, 0.5, this.inkSpan);
        this.blast(x, z, c.main, 0.55, 3.4 + 0.5 * more, 0.3, this.inkSpan);
        const off = Math.hypot(this.lens.elements[12]! - x, this.lens.elements[14]! - z) || 1, out = more ? OUT_OF.nearer / off : 0;
        this.tear(c, x + (this.lens.elements[12]! - x) * out, Math.max(y, 0.6) + (this.lens.elements[13]! - Math.max(y, 0.6)) * out, z + (this.lens.elements[14]! - z) * out, this.inkSpan, more ? 0.95 + 0.09 * more : 0.55);
        if (more) { this.breaks(x, z, c.main, 0.8 + 0.2 * more, 0.3); this.shades.leap(e.actor, LEAPS_FREE); }
        this.shock(x, y, z, 0.4, 1, 0.35);
        this.wave(x, z, c.main, 1);
        for (let i = 0; i < 4; i++) this.spray(K.sweat, SWEAT, x, y, z, Math.cos(i * 1.57), Math.sin(i * 1.57), 5, 5, 0.02, 0.3);
        this.dust(x, z, 20 + 7 * more, 5.5 + more, 0.46);
        this.light(c.hot, 0.6, x, y, z);
        this.flash = 0.5;
        this.rip = Math.max(this.rip, 0.7);
        this.excite = Math.max(this.excite, 0.9);
        break;
      }
      case 'land': {
        const f = clamp(e.force, 0, 1);
        if (actor?.act === 'hold') this.reaching = { by: at, side: actor.side, at: [e.x, 0.4, e.z], left: LATE };
        this.dust(e.x, e.z, 3 + Math.round(6 * f), 1.2 + 2.4 * f, 0.24 + 0.14 * f);
        if (f > 0.35) {
          p.emit(K.scar, INK, e.x, 0.016, e.z, 0.5 + 0.7 * f, 1.6, 0, 0, 0, this.r(0, 6));
          if (actor?.act === 'whiff') this.blast(e.x, e.z, WHITE, 0.35, 3.2, 0.2);
        }
        break;
      }
      case 'awaken': {
        const { x, z } = e;
        this.punch(c.main, x, 1, z);
        for (let i = 0; i < 4; i++) this.ring(x, z, i % 2 ? c.hot : c.main, 0.4, 3.4 + i * 1.3, 0.5 + i * 0.13, 1.3 - i * 0.25, i * 0.09);
        this.crack(x, z, 2.0, 3.2, c.main, 3.4);
        for (let i = 0; i < 40; i++) {
          const a = this.r(0, 6.283), d = this.r(0.5, 2.0);
          p.emit(K.rise, c.hot, x + Math.cos(a) * d, 0.05, z + Math.sin(a) * d, this.r(0.04, 0.08), this.r(0.5, 1.1), -Math.sin(a) * 1.4, this.r(2.2, 6), Math.cos(a) * 1.4);
        }
        this.dust(x, z, 11, 4.2, 0.4);
        this.shock(x, 1, z, 0.6, 1.3, 0.7);
        this.wave(x, z, c.hot, 1.6);
        this.light(c.hot, 0.8, x, 0.6, z);
        this.flash = 0.8;
        this.rip = 0.7;
        this.excite = 1.1;
        break;
      }
      case 'raidEnd': {
        const won = e.result === 'escape';
        this.excite = won ? 1.2 : 1;
        this.phantomOn = false;
        const dragged = e.result === 'out' && P.some((q, i) => q.raider && this.tracks[i & 15]!.act === 'struggle');
        if (e.result === 'caught' || dragged) for (const q of P) if (q.raider) {
          const w = poses[P.indexOf(q)]?.world, [x, z] = w ? this.landing(w) : [q.x, q.z];
          this.punch(ramp(e.side).main, x, w?.[JOINT.chest + 1] ?? 0.4, z, ramp(e.side).main, LAID.blow);
          this.inkPack = true;
          this.inkSpan = 7 * FRAME;
          this.breaks(x, z, ramp(e.side).main, 2.6, 0.5, 1.6);
          this.dust(x, z, 22, 5.5, 0.5);
          this.haze = 0;
          for (const [size, turn] of [[2.6, 0], [1.6, 2]] as const) {
            const o = this.p.emit(K.rift, ramp(e.side).main, x, 0.018, z, size, 0.2, 0, 0, 0, turn, 0, 1.5);
            this.p.data[o + SLOT.delay] = this.p.data[o + SLOT.delay]! + 6 * FRAME;
          }
          this.blast(x, z, ramp(e.side).main, 0.7, 5, 0.28, 7 * FRAME);
          this.tear(ramp(e.side), w?.[0] ?? x, 0.022, w?.[2] ?? z, 7 * FRAME, 1.1 + 0.24 * Math.min(6, P.filter((m, i) => m.side !== q.side && this.tracks[i & 15]!.act === 'hold').length), true);
          for (let i = 0; i < 12; i++) {
            const a = (i / 12) * 6.283;
            this.dust(x + Math.cos(a), z + Math.sin(a), 1, 1, 0.42, Math.cos(a) * 7, Math.sin(a) * 7, 0.09);
          }
          this.downedAt = this.shared.time.value;
          this.downedBy = e.side;
          P.forEach((m, i) => {
            const k = this.tracks[i & 15]!;
            if (m.side === q.side || k.act !== 'hold') return;
            k.wonAt = this.shared.time.value + this.inkSpan;
            k.wins = TRIUMPHS[m.id === this.crest ? 1 : 2] + (e.superTackle ? TRIUMPHS[3] : 0);
          });
          for (let i = 0; i < 46; i++) {
            const a = this.r(0, 6.283), d = this.r(0.6, 2.4);
            this.p.emit(K.ember, i % 3 ? ramp(e.side).main : ramp(e.side).hot, q.x + Math.cos(a) * d, this.r(0.02, 0.5), q.z + Math.sin(a) * d, this.r(0.014, 0.03), this.r(0.8, 1.7), Math.cos(a) * 0.4, this.r(0.5, 1.7), Math.sin(a) * 0.4, this.r(0, 6), this.r(-4, 4));
          }
          this.p.emit(K.halo, ramp(e.side).main, q.x, 0.05, q.z, 1.6, 0.9, 0, 0, 0, 0, 0, 0.16);
        }
        if (e.superTackle) this.rip = 0.8;
        const torn = won ? P.findIndex((q, i) => q.raider && this.tracks[i & 15]!.act === 'struggle') : -1;
        if (torn >= 0) {
          const q = P[torn]!, k = ramp(e.side), t = poses[torn]?.world, y = t?.[JOINT.chest + 1] ?? 0.9;
          this.punch(k.main, t?.[JOINT.chest] ?? q.x, y, t?.[JOINT.chest + 2] ?? q.z, k.main, LAID.slashes);
          this.inkSpan = 7 * FRAME;
          this.slashes(k, q.x, y, q.z, 24);
          this.strokes(k, q.x, y, q.z, 16, 0.66, 0, 5.8, 0.24, 0.5);
          this.blast(q.x, q.z, k.main, 0.7, 6, 0.36, 7 * FRAME);
          const holders = P.filter((m, i) => m.side !== q.side && this.tracks[i & 15]!.act === 'hold').length;
          this.tear(k, t?.[JOINT.chest] ?? q.x, Math.max(y, 0.5), t?.[JOINT.chest + 2] ?? q.z, 7 * FRAME, 1.05 + 0.08 * Math.min(4, holders), false, TORN * 0.8);
          this.breaks(q.x, q.z, k.main, 1.1);
          this.tracks[torn & 15]!.freeAt = this.shared.worldTime.value;
          this.shock(q.x, y, q.z, 0.4, 1.1, 0.4);
          this.dust(q.x, q.z, 22, 5.5, 0.46);
          this.light(k.hot, 0.5, q.x, y, q.z);
          this.flash = 0.45;
          this.rip = Math.max(this.rip, 0.8);
        } else if (won && this.gripped && this.shared.time.value - this.grippedAt < SNAPS) {
          const [x, y, z] = this.gripped, k = ramp(e.side);
          this.slashes(k, x, y, z, 9);
          this.blast(x, z, k.main, 0.5, 5, 0.34);
          this.light(k.hot, 0.6, x, y, z);
          this.rip = Math.max(this.rip, 0.6);
        }
        this.gripped = null;
        if (won) for (let i = 0; i < clamp(e.points, 1, 4); i++) this.lineRipple(0, (P.find((q) => q.raider)?.z ?? 0) + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 1.7, ramp(e.side).main, ramp(e.side).main, 2);
        if (e.points > 0 || e.superTackle) {
          const team = ramp(e.side);
          let cx = 0, cz = 0;
          for (const q of P) if (q.raider) { cx = q.x; cz = q.z; }
          this.hushes(team.main);
          this.wave(cx, cz, team.main, 1.6);
          this.rain = RAINS;
          if (won) {
            const home = poses[P.findIndex((q) => q.raider)]?.world;
            this.punch(team.main, home?.[JOINT.chest] ?? cx, home?.[JOINT.chest + 1] ?? 1, home?.[JOINT.chest + 2] ?? cz, team.main, torn >= 0 ? LAID.slashes : LAID.streaks);
            this.inkSpan = (e.points > 2 ? 7 : e.points > 1 ? 5 : 4) * FRAME;
            this.crownedAt = this.shared.time.value + this.inkSpan;
            this.crown = Math.min(CROWNS[3], CROWNS[1] + CROWNS[2] * e.points);
            if (e.points > 1) for (const q of P) if (q.raider) this.shades.leap(q.id, 0.5 * this.crown);
            if (torn < 0) this.crack(cx, cz, 0.7 + 0.2 * Math.min(3, e.points), 0.9, team.main, 2);
            this.shock(cx, 0.9, cz, 0.3, 0.8, 0.35);
            this.blast(cx, cz, team.main, 0.8, 3 + e.points, 0.5, this.inkSpan);
            if (torn < 0) {
              const slots = this.tear(team, home?.[JOINT.chest] ?? cx, Math.max(home?.[JOINT.chest + 1] ?? 1, 1), home?.[JOINT.chest + 2] ?? cz, this.inkSpan, FINISHES.star + FINISHES.more * Math.min(6, e.points));
              this.riding = { slots, born: this.p.data[slots[0]! + SLOT.delay]! };
              this.blast(cx, cz, team.hot, 0.5, FINISHES.grows + e.points, 0.7, this.inkSpan + FINISHES.after);
              this.breaks(cx, cz, team.main, FINISHES.cracks);
            }
          }
          if (e.result === 'breathless') {
            const i = P.findIndex((q) => q.raider), w = poses[i]?.world, x = w?.[JOINT.chest] ?? cx, y = w?.[JOINT.chest + 1] ?? 1, z = w?.[JOINT.chest + 2] ?? cz;
            this.punch(team.main, x, y, z, P[i] ? ramp(P[i].side).main : team.main, LAID.blow);
            this.inkSpan = 6 * FRAME;
            this.crack(cx, cz, 1.6, 1.8, team.main, 2.4);
            this.blast(cx, cz, team.main, 0.8, 5, 0.5, this.inkSpan);
            this.shock(x, y, z, 0.4, 1, 0.4);
            this.rip = Math.max(this.rip, 0.7);
          }
          const across = new THREE.Vector3().setFromMatrixColumn(this.lens, 0).setY(0).normalize(), away = new THREE.Vector3(across.z, 0, -across.x);
          for (let i = 0; i < 70 + 40 * Math.min(4, e.points); i++) {
            const s = i % 2 ? 1 : -1, tint = i % 5 === 0 ? WHITE : i % 3 ? team.main : team.hot;
            if (e.result !== 'escape') {
              const side = s * this.r(0.3, TOSSES.wide), back = this.r(TOSSES.back[0], TOSSES.back[1]), fx = across.x * side + away.x * back, fz = across.z * side + away.z * back;
              this.paper.throw(tint, cx + fx, this.r(0.2, 0.7), cz + fz, across.x * side * 1.1, this.r(5, 11), across.z * side * 1.1, this.r(2.4, 3.4), 7 * FRAME + this.r(0, 0.1));
              continue;
            }
            this.paper.throw(tint, cx + s * this.r(1.6, 2.2), this.r(0.4, 0.9), cz + s * this.r(-1.2, 1.2), -s * this.r(0.5, 6), this.r(5, 11), this.r(-3, 3), this.r(2.4, 3.4), CARD + this.r(0, 0.12));
          }
        }
        break;
      }
    }
  }

  private lineRipple(x: number, z: number, main: THREE.Color, hot: THREE.Color, bright: number): void {
    const d = this.p.data;
    for (let s = -1; s < 2; s += 2)
      for (let i = 0; i < 2; i++) {
        const o = this.p.emit(K.ripple, i ? hot : main, x, 0.02, z + s * 0.1, 0.3, 0.45, 0, 0, s * (2 + i * 0.8), Math.PI / 2, 0, bright);
        d[o + SLOT.delay] = d[o + SLOT.delay]! + i * 0.05;
      }
    for (let i = 0; i < 10; i++) { const off = this.r(-1, 1), tall = 1 - Math.abs(off) * 0.7; this.p.emit(K.jump, hot, x + this.r(-0.04, 0.04), 0.03, z + off * 1.6, 0.03 + 0.025 * tall, this.r(0.3, 0.7), this.r(-1.2, 1.2), this.r(1.5, 6.5) * tall, off * 2.2, 0, 0, bright * 1.3); }
  }

  /** The man on top of the pile, whose fire stands for all who hold. */
  private crest = -1;
  /** How many of the steps to a catch the men on the raider have climbed. */
  private rung = 0;
  private crowns(raid: RaidView, poses: readonly Pose[]): void {
    const high = (i: number) => raid.players[i]?.act === 'hold' ? poses[i]?.world[JOINT.chest + 1] ?? 0 : -1;
    const now = raid.players.findIndex((q) => q.id === this.crest);
    let best = now, top = now < 0 ? -1 : high(now);
    if (top >= 0) top += CRESTS;
    for (let i = 0; i < raid.players.length; i++) if (high(i) > top) { best = i; top = high(i); }
    const to = top < 0 ? -1 : raid.players[best]!.id;
    if (now >= 0 && to >= 0 && to !== this.crest) {
      this.shades.handOver(this.crest, to);
      const a = this.tracks[now & 15]!, b = this.tracks[best & 15]!;
      [a.wins, b.wins] = [b.wins, a.wins];
    }
    this.crest = to;
  }

  private cheerer = -1;
  private cheersAt = 0;
  private kindles = false;
  private readonly cheersFrom = new THREE.Vector3();
  private inPicture(w: Float32Array): boolean {
    EYE.set(w[JOINT.chest]!, w[JOINT.chest + 1]!, w[JOINT.chest + 2]!).applyMatrix4(LENS.copy(this.lens).invert());
    return EYE.z < 0 && Math.abs(EYE.x) < -EYE.z * this.wide * 0.8;
  }

  /** The fire of a won tackle goes to the man who got up to roar, or else to the first in the picture who throws his hands up, and after a cut to one in the new picture. */
  private cheering(p: PlayerView, i: number, w: Float32Array, raid: RaidView, real: number): number {
    if (raid.phase === 'raid') { this.cheerer = -1; return 0; }
    if (p.act !== 'celebrate' || p.side !== this.downedBy || real - this.downedAt > CHEERS[2]) return 0;
    EYE.setFromMatrixPosition(this.lens);
    if (EYE.distanceTo(this.cheersFrom) > JUMPS) { this.cheerer = -1; this.cheersAt = real; }
    this.cheersFrom.copy(EYE);
    const raised = Math.max(w[JOINT.handL + 1]!, w[JOINT.handR + 1]!) > w[JOINT.neck + 1]!;
    if (this.cheerer < 0 && real - this.cheersAt > CHEERS[4] && !(this.unseen[i]! > 0.3) && (raised || p.id === this.gathers || Math.min(p.actTime, real - this.cheersAt) > CHEERS[3]) && this.inPicture(w)) { this.cheerer = p.id; this.cheersAt = real; this.kindles = true; }
    const since = real - this.cheersAt;
    if (this.kindles && this.cheerer === p.id && since > 0) { this.kindles = false; this.shades.leap(p.id, CHEERS[5]); }
    return this.cheerer === p.id ? CHEERS[1] * smooth(0, 0.14, since) * smooth(CHEERS[0], CHEERS[0] * 0.5, since) : 0;
  }

  private groansAt = 0;
  private clashAt = 0;
  private turns = 0;
  /** The floor under a pile cracks wider, and sparks jump out from between the bodies, the nearer one side is to winning. */
  private gains = 0;
  /** Whether the hold goes the raider's way: by what was gained of late, or by who is ahead when it stands still. */
  private surging(raid: RaidView): boolean {
    const since = this.shared.time.value - this.struckAt;
    if (since >= 0 && since < TURNS_IT) return false;
    return Math.abs(this.gains) > TIDES.least ? this.gains > 0 : raid.struggle > 0.5;
  }

  /** While neither side is winning, each heaves in turn: a jolt of its colour through the mat and sparks at the grip, stronger the longer it lasts. */
  private clashes(p: PlayerView, w: Float32Array, real: number, ahead: boolean): void {
    if (real < this.clashAt && real > this.clashAt - 1) return;
    const late = smooth(CLASHES.swells[0], CLASHES.swells[1], p.actTime);
    this.clashAt = real + THREE.MathUtils.lerp(CLASHES.every[0], CLASHES.every[1], late);
    this.turns++;
    const c = ramp((this.turns % 2 ? p.side : 1 - p.side) as Side), x = w[JOINT.hips]!, z = w[JOINT.hips + 2]!, y = Math.max(0.35, w[JOINT.chest + 1]!), leads = (this.turns % 2 === 1) === ahead, k = (0.35 + 0.65 * smooth(0, CLASHES.grows, p.actTime) + CLASHES.more * late) * (leads ? 1 : CLASHES.yields);
    if (leads) {
      this.wave(x, z, c.main, 1.5 * k);
    }
    if (leads && k > CLASHES.splits) this.ring(x, z, c.main, 0.5, 2.8 * k, 0.24, 1.6 * k);
    if (leads && k > CLASHES.splits) this.crack(x, z, CLASHES.cracks * k, 0.3, c.main, 1.5 * k);
    this.light(c.hot, 0.45 * k, x, y, z);
    this.shock(x, y, z, 0.24, 0.45 * k, 0.4 * k);
    for (let i = 0; i < CLASHES.sparks * k; i++) {
      const a = this.r(0, 6.283), v = this.r(3, 7) * k, ca = Math.cos(a), sa = Math.sin(a);
      this.p.emit(K.needle, i % 3 ? c.main : c.hot, x + ca * 0.3, y + this.r(-0.2, 0.2), z + sa * 0.3, this.r(0.025, 0.045), this.r(0.2, 0.4), ca * v, this.r(0.5, 4), sa * v);
    }
  }

  private groans(w: Float32Array, c: Ramp, k: number, real: number): void {
    if (k < 0.02 || real < this.groansAt && real > this.groansAt - 1) return;
    this.groansAt = real + GROANS.every;
    const x = w[JOINT.chest]!, z = w[JOINT.chest + 2]!;
    EYE.setFromMatrixPosition(this.lens);
    const far = smooth(3, 6.5, Math.hypot(EYE.x - x, EYE.y, EYE.z - z));
    this.crack(x, z, GROANS.size * (0.45 + 0.55 * k) * (0.6 + 0.4 * far), GROANS.lasts, c.main, GROANS.bright * (0.4 + 0.6 * k) * (0.35 + 0.65 * far));
    for (let i = 0; i < 3 + 7 * k; i++) {
      const a = this.r(0, 6.283), v = this.r(3, 4 + 4 * k), ca = Math.cos(a), sa = Math.sin(a);
      this.p.emit(K.needle, i % 3 ? c.main : c.hot, x + ca * 0.6, this.r(0.1, 0.4), z + sa * 0.6, this.r(0.02, 0.035), this.r(0.25, 0.4), ca * v, this.r(1, 2 + 2 * k), sa * v);
    }
  }

  /** Whoever gets up nearest the lens after a win, and until when he has not roared. */
  private gathers = -1;
  private roarsTill = 0;
  /** His fire comes back while he gets up, fed by sparks off the mat, and breaks out as he roars. */
  private gathering(p: PlayerView, w: Float32Array, c: Ramp, raid: RaidView, real: number): number {
    if (raid.phase === 'raid') { this.gathers = -1; return 0; }
    if (p.side !== this.downedBy || real - this.downedAt > CHEERS[2]) return 0;
    if (this.gathers < 0 && p.act === 'rise') {
      EYE.setFromMatrixPosition(this.lens);
      const off = (q: PlayerView) => Math.hypot(q.x - EYE.x, q.z - EYE.z);
      if (raid.players.some((q) => q !== p && q.side === p.side && q.act === 'rise' && off(q) < off(p))) return 0;
      this.gathers = p.id; this.roarsTill = real + CHEERS[2];
    }
    if (this.gathers !== p.id) return 0;
    if (p.act === 'celebrate' && real < this.roarsTill) {
      this.roarsTill = 0;
      this.shades.leap(p.id, ROARS[1]); this.ring(p.x, p.z, c.main, 0.3, 5, 0.4, 1.4); this.dust(p.x, p.z, 8, 3.4, 0.3);
      this.slashes(c, p.x, 0.5, p.z, 9);
    }
    if (p.act !== 'rise') return 0;
    const up = smooth(0.35, 1.25, w[JOINT.chest + 1]!), a = this.r(0, 6.283), d = this.r(0.8, 1.5), ca = Math.cos(a), sa = Math.sin(a);
    if (this.r() < 0.5) this.p.emit(K.ember, c.hot, p.x + ca * d, 0.05, p.z + sa * d, this.r(0.02, 0.04), 0.55, -ca * d * 1.6, this.r(0.8, 2), -sa * d * 1.6);
    return ROARS[0] * (0.35 + 0.65 * up);
  }

  private readonly heap = new Float32Array(BONES.length * 3);
  private raiderAt: Float32Array | undefined;
  private readonly leaning = [0, 0, 0];
  /** Once the raider is down, the fire of those who hold him spreads over all of the pile. */
  private bonfire(w: Float32Array, raid: RaidView): Float32Array {
    const r = this.raiderAt, { heap } = this, k = JOINT.chest + 1;
    if (!r || !raid.players.some((q) => q.raider)) return w;
    const down = smooth(HEAPS.down[0], HEAPS.down[1], r[k]!), { leaning } = this;
    const ox = (w[0]! - r[0]!) * HEAPS.leans, oz = (w[2]! - r[2]!) * HEAPS.leans, short = Math.min(1, HEAPS.most / (Math.hypot(ox, oz) || 1)), c = JOINT.chest;
    const goal = [ox * short + (r[0]! - r[c]!) * HEAPS.along, raid.phase === 'result' ? 0 : (raid.chance < 0.5 ? 1 : 0.3) * Math.max(HEAPS.least, HEAPS.lifts * (w[k]! - r[k]!)), oz * short + (r[2]! - r[c + 2]!) * HEAPS.along];
    for (let a = 0; a < 3; a++) leaning[a] = down > 0 ? THREE.MathUtils.lerp(leaning[a]!, goal[a]!, HEAPS.follows) : goal[a]!;
    for (let j = 0; j < heap.length; j++) { const a = j % 3; heap[j] = THREE.MathUtils.lerp(w[j]!, r[j]! + leaning[a]! + (a === 1 ? 0 : (r[j]! - r[JOINT.chest + a]!) * (HEAPS.spreads - 1)), down); }
    return heap;
  }

  private body(p: PlayerView, i: number, w: Float32Array, raid: RaidView, limb: Limb): void {
    const t = this.tracks[i & 15]!, c = ramp(p.side), now = this.shared.worldTime.value, real = this.shared.time.value;
    if (now < t.passedAt) t.passedAt = -9;
    if (now < t.ghostAt - 1) t.ghostAt = t.struckTill = t.stepAt = t.skidAt = t.scuffAt = t.sparkAt = t.cutsTill = 0, t.freeAt = t.leaptAt = -9;
    if (p.act === 'leap' && t.act !== 'leap') this.springs(w, p, c);
    if (t.act === 'leap' && p.act !== 'leap' && raid.phase === 'raid') this.touchesDown(w, p, c);
    const drawn = t.swings && t.act === 'strike' && p.act === 'feint';
    if (t.act === 'struggle' && p.act !== 'struggle' && p.act !== 'pinned' && raid.phase === 'raid') t.freeAt = now;
    const pushes = p.act === 'tackle' && t.act !== 'tackle';
    t.act = p.act;
    const speed = Math.hypot(p.vx, p.vz);
    const live = raid.phase === 'raid';
    if (live && p.act === 'tackle') this.plunges(p, w, c, now, pushes, t, raid);
    if (raid.phase !== 'result') this.paper.sweep(0.25);
    if (p.act === 'pinned') t.beaten = true; else if (p.act !== 'struggle') t.beaten = t.lit = false; else if (Math.abs(raid.chance - 0.5) > SWAYS && real > t.swayedAt + HOLDS_ON) { const beaten = raid.chance < 0.5; if (beaten !== t.beaten && live) { this.turnover(w, ramp((beaten ? 1 - p.side : p.side) as Side)); t.swayedAt = real; } t.beaten = beaten; }
    const near = Math.abs(raid.chance - 0.5) * 2, lies = smooth(0.85, 0.5, w[JOINT.chest + 1]!), fights = live && p.act === 'struggle' && (t.lit ||= !this.reaching) ? PENT * (0.14 + 0.36 * lies + (raid.chance > 0.5 ? SURGES[0] * near * near + SURGES[1] * smooth(0.78, 0.99, near) : 0.48 * near) + 0.1 * Math.min(4, raid.players.filter((q) => q.act === 'hold').length - 1) + MOUNTS[2] * this.fury) : 0;
    if (p.act === 'struggle' && t.freeAt >= 0) this.ribbons.drop(p.id);
    if (p.act === 'burst') t.freeAt = now; else if (p.act === 'struggle' || p.act === 'pinned' || p.act === 'down') t.freeAt = -9;
    if (fights > 0 && near < GROANS.from + 0.15) this.clashes(p, w, real, this.surging(raid));
    if (fights > 0 && lies > 0.5) this.groans(w, ramp((this.surging(raid) ? p.side : 1 - p.side) as Side), smooth(GROANS.from, 0.95, near), real);
    const caught = live && p.act === 'struggle' ? CAUGHT[0] * smooth(CAUGHT[2], CAUGHT[1], p.actTime) : 0;
    if (p.act === 'leap') t.leaptAt = now;
    const leaps = live && p.raider && now >= t.leaptAt ? LEAPT[0] * smooth(LEAPT[2], LEAPT[1], now - t.leaptAt) : 0;
    const freed = p.raider && now >= t.freeAt ? 0.4 * smooth(ESCAPES, ESCAPES * 0.4, now - t.freeAt) + FREED * this.freedBy * smooth(ESCAPES * 0.26, ESCAPES * 0.1, now - t.freeAt) : 0;
    const touches = live && p.raider ? raid.tags - KINDLES[0] : -1, hot = touches < 0 ? 0 : (raid.warning ? 0.7 : 1) * KINDLES[1] + KINDLES[2] * Math.min(3, touches), nears = live && p.raider && p.act !== 'struggle' && this.carries(raid, t) > 0 ? smooth(BLAZES[3], 0.3, Math.abs(p.x)) : 0, blazes = live && p.raider && p.act !== 'struggle' ? Math.max(this.homing, nears) * (Math.min(BLAZES[1], BLAZES[0] * this.carries(raid, t)) + BLAZES[2] * nears) : 0;
    const landed = real - this.touchedAt, hush = landed < 0 || landed > HUSHES[1] ? 1 : THREE.MathUtils.lerp(HUSHES[0], 1, smooth(HUSHES[1] * 0.4, HUSHES[1], landed));
    const hands = raid.players.filter((q) => q.act === 'hold').length;
    const sunk = hands > 1 && this.raiderAt ? Math.max(lies, smooth(0.85, 0.5, this.raiderAt[JOINT.chest + 1]!)) : lies;
    const heads = p.id === this.crest && p.act === 'hold';
    if (live && heads) {
      const rung = raid.chance < 0.5 ? Math.min(RUNGS[0], Math.floor((0.5 - raid.chance) / RUNGS[1])) : 0;
      if (rung > this.rung && hands > 1) this.shades.leap(p.id, RUNGS[3]);
      this.rung = rung;
    }
    const grips = live && heads && !(hands === 1 && raid.chance > 0.5 && lies > 0.9) ? Math.min((PILED - (PILED - LOWS) * sunk) * (raid.chance < 0.5 ? 1 - RUNGS[2] * (RUNGS[0] - this.rung) : 1), (raid.chance < 0.5 ? 0.5 + 0.6 * near + 0.45 * sunk * (0.5 + 0.5 * near) : (hands > 1 ? 0.26 + 0.2 * Math.min(5, hands) : ALONE) * (1 - DWINDLES * near) ** SINKS) * (hands > 1 ? 1 - LIES_LOW * lies / Math.max(1, hands - 1) : raid.chance > 0.5 ? 1 - lies : 1) + (raid.chance < 0.5 ? MOUNTS[4] * (0.3 + 0.7 * near) : MOUNTS[3] * (1 - near) ** SINKS) * this.fury) : 0;
    if (p.raider && this.riding) {
      const { slots, born } = this.riding;
      if (this.p.data[slots[0]! + SLOT.delay] !== born || real > born + TORN * 2) this.riding = null;
      else for (const o of slots) this.p.move(o, w[JOINT.chest]!, Math.max(w[JOINT.chest + 1]!, 1), w[JOINT.chest + 2]!);
    }
    const since = real - this.crownedAt, crowned = !p.raider ? 0 : since >= 0 ? this.crown * smooth(CROWNS[0], CROWNS[0] * 0.35, since) : since > -1 ? Math.min(1, this.crown) : 0;
    const stood = real - t.wonAt, lasts = TRIUMPHS[0] * (heads ? ERUPTS[0] : 1), triumphs = !live && stood >= 0 ? t.wins * (heads ? ERUPTS[1] : 1) * smooth(lasts, lasts * 0.4, stood) : 0;
    if (triumphs > 0 && heads && stood < ERUPTS[2]) this.shades.leap(p.id, ERUPTS[3]);
    const cheers = this.cheering(p, i, w, raid, real);
    const heeds = 1 - HEEDS * this.heeded;
    const missed = real - this.eluded + ELUDES, slips = live && p.raider && missed >= 0 ? heeds * FLARES[0] * smooth(FLARES[1], FLARES[1] * 0.3, missed) : 0;
    const rests = SMOTHERS + (1 - SMOTHERS) * smooth(RISES[0], RISES[1], w[JOINT.chest + 1]!);
    const aura = Math.max(this.gathering(p, w, c, raid, real), slips, crowned * rests, triumphs * (heads ? 1 : rests), cheers * rests, fights, caught, leaps, freed, Math.min(1.25 + (t.freeAt >= 0 ? RUNS_FREE * nears : 0), this.far(p.x, p.z) * Math.max(hot, heeds * blazes * (t.freeAt >= 0 ? 1 + RUNS_FREE : 1))) * hush, grips, live && p.awake ? (raid.zone > 0 ? 0.2 : 0.5) : 0);
    this.shades.aura(p.id, (grips > 0 || triumphs > 0 && heads) && hands > 1 ? this.bonfire(w, raid) : w, c, t.beaten && (fights > 0 || p.act === 'pinned') ? Math.min(0.8, aura) * SMOULDERS * (1 - DWINDLES * (p.act === 'pinned' ? 1 : near)) : aura, p.awake ? (live ? 0.8 : 0) : 0);

    if (aura > 0.05 && real > t.riseAt) {
      t.riseAt = real + 0.05 / (0.3 + aura);
      const a = this.r(0, 6.283), d = this.r(0.35, 0.95), ca = Math.cos(a), sa = Math.sin(a);
      this.p.emit(K.rise, c.hot, p.x + ca * d, 0.03, p.z + sa * d, this.r(0.025, 0.05), this.r(0.45, 0.9), -ca * 0.5 - sa * 0.9, this.r(1.4, 3.6) * (0.5 + aura), -sa * 0.5 + ca * 0.9, 0, 0, 3.6 * aura);
      if (this.r() < 0.2) this.dust(p.x + ca * d, p.z + sa * d, 1, 1.4, 0.24, ca, sa, 0.2);
    }
    if (!drawn && (p.act !== 'strike' || p.actTime < p.actHit)) t.swings = p.act === 'strike';
    else if (drawn || t.swings && p.actTime > p.actHit + MISSES) { t.swings = false; this.whoosh(p, i, w, c); }
    if (p.act === 'strike' && !raid.still) {
      t.struckTill = now + 0.35; t.struck = limb;
      if (p.actTime < p.actHit + SPENT) this.strikeTrail(p, limb, w, c, 0.1 + 0.05 * p.charge, now, 0.25, 2.2, 0.19);
    } else if ((p.act === 'dodge' || p.act === 'leap') && (p.raider || p.human)) {
      const k = this.phantomOn && p.raider ? PHANTOM : c;
      if (k === c || p.act === 'leap') for (const l of FEET) this.strikeTrail(p, l, w, k, p.act === 'leap' ? 0.035 : 0.15, now, p.act === 'leap' ? 0 : 0.3, p.act === 'leap' ? 0.75 : 2.2, p.act === 'leap' ? 0.16 : 0.26);
      if (p.act === 'dodge' && k === PHANTOM && Math.hypot(p.x - t.leftX, p.z - t.leftZ) > SHEDS) {
        t.leftX = p.x; t.leftZ = p.z;
        this.ghosts.spawn(i, k, 0.26, 1, true);
      }
      if (p.act === 'leap') {
        const b = this.ribbons.take(p.id, 'arc'), j = JOINT.hips;
        b.ramp = k; b.width = SWATH.width; b.ink = SWATH.ink; b.bright = SWATH.bright; b.span = SWATH.span; b.life = 1;
        b.push(w[j]!, w[j + 1]! - 0.25, w[j + 2]!, now);
      }
      if (now > t.ghostAt) {
        t.ghostAt = now + (p.act === 'leap' ? 0.13 : 0.07);
        if (p.act === 'leap') this.ghosts.spawn(i, k, 0.28, 0.65);
      }
    } else if (p.act === 'blown') {
      const b = this.ribbons.take(p.id, 'core'), j = JOINT.chest;
      b.ramp = ramp((1 - p.side) as Side); b.width = 0.08; b.ink = 0.2; b.bright = 1; b.span = 0.3; b.life = 1;
      b.push(w[j]!, w[j + 1]!, w[j + 2]!, now);
      if (w[JOINT.hips + 1]! < 0.55 && speed > 1.5 && now > t.skidAt) {
        this.skid(p, t, now, 0.5);
        this.dust(p.x, p.z, 2, 0.8, 0.24, p.vx * 0.3, p.vz * 0.3);
      }
    } else if (p.awake && speed > 2 && raid.zone === 0) {
      for (const l of LIMBS) this.strikeTrail(p, l, w, c, l === 'handL' || l === 'handR' ? 0.04 : 0.03, now, 0.15, 1.4, 0.26);
    }
    if (live && p.raider && t.freeAt >= 0 && now >= t.freeAt && now - t.freeAt < FLEES.lasts && speed > 1 && p.act !== 'leap') {
      const b = this.ribbons.take(p.id, 'core'), j = JOINT.chest;
      b.ramp = c; b.width = 0.2; b.ink = 0.3; b.bright = 2.2; b.span = 0.42; b.life = 1;
      b.push(w[j]!, w[j + 1]!, w[j + 2]!, now);
      if (Math.hypot(p.x - t.leftX, p.z - t.leftZ) > FLEES.every) {
        t.leftX = p.x; t.leftZ = p.z;
        this.ghosts.spawn(i, c, 0.3, 1, true);
        for (const l of FEET) this.p.emit(K.gash, c.main, w[JOINT[l]]!, 0.02, w[JOINT[l] + 2]!, 0.1, 0.4, 0, 0, 0, Math.atan2(p.vz, p.vx), 0, 2.4);
        this.dust(p.x, p.z, 2, 1.6, 0.26, -p.vx * 0.3, -p.vz * 0.3);
      }
    }
    if (live && !p.awake && p.act === 'move' && (p.raider || p.human)) {
      const run = smooth(PACES[0], PACES[1], speed);
      if (run > 0.05) for (const l of FEET) this.strikeTrail(p, l, w, c, 0.04 + 0.07 * run, now, 0, 0.8 + run, 0.13 + 0.12 * run);
    }
    if (p.awake && speed > 4 && now > t.ghostAt) {
      t.ghostAt = now + 0.1;
      this.ghosts.spawn(i, c, 0.3, 0.6);
    }

    const low = Math.min(w[JOINT.hips + 1]!, w[JOINT.chest + 1]!) < (t.fell ? 0.55 : 0.32);
    if (low && !t.fell && now > 0.1) this.fall(p, w, speed, raid.chance);
    t.fell = low;
    if (live && p.act === 'hold' && lies > 0.5 && speed > 0.35 && now > t.skidAt) { this.skid(p, t, now, 0.6); this.dust(p.x, p.z, 2, 0.8, 0.26, p.vx * 0.4, p.vz * 0.4, 0.15); }
    if (low && speed > 1.2 && now > t.skidAt) { this.skid(p, t, now, 0.5); this.dust(p.x, p.z, 2, 0.7, 0.24, p.vx * 0.35, p.vz * 0.35, 0.14); }

    const turnX = p.vx - t.wayX, turnZ = p.vz - t.wayZ, turn = Math.hypot(turnX, turnZ);
    t.wayX += turnX * 0.12; t.wayZ += turnZ * 0.12;
    if (p.act === 'move' && turn > (p.raider ? CUTS.raider : CUTS.defender) && now > t.scuffAt) {
      const f = w[JOINT.footL + 1]! < w[JOINT.footR + 1]! ? JOINT.footL : JOINT.footR, x = -turnX / turn, z = -turnZ / turn;
      if (w[f + 1]! < 0.13) {
        t.scuffAt = now + 0.35;
        if (p.raider) { this.shoves(w[f]!, w[f + 2]!, -x, -z, c, 0.7); t.cutsTill = now + CARVES; this.ghosts.spawn(i, c, 0.26, 0.5); }
        this.scorch(w[f]!, w[f + 2]!, x, z, c, p.raider ? 0.08 : 0.06);
        this.kick(w[f]!, w[f + 2]!, x, z, p.raider ? KICKS.raider : KICKS.defender);
        for (let k = 0; k < (p.raider ? 9 : 4); k++) { const v = this.r(3, 7); this.p.emit(K.dash, k % 2 ? WHITE : c.hot, w[f]!, 0.03 + 0.02 * k, w[f + 2]!, p.raider ? 0.045 : 0.032, this.r(0.14, 0.24), x * v + z * this.r(-1, 1), this.r(0.2, 1), z * v - x * this.r(-1, 1), 0, 0, 1.6); }
      }
    }
    const home = p.raider && live && this.carries(raid, t) > 0 && p.act === 'move' ? smooth(2, 4, -p.vx * Math.sign(p.x)) * smooth(HOMING[0], HOMING[1], Math.abs(p.x)) : 0;
    if (p.raider) {
      this.heeded = damp(this.heeded, raid.warning ? 1 : 0, raid.warning ? 14 : 4, 1 / 60);
      this.homing = damp(this.homing, home, home > this.homing ? 9 : 1.6, 1 / 60);
      this.homed = home > 0.1 ? this.homed + 1 / 60 : 0;
      this.breaking = this.homing * (1 - smooth(BREAKS[0], BREAKS[1], this.homed));
    }
    if (home > 0.1) {
      for (const l of FEET) this.strikeTrail(p, l, w, c, 0.1 * (0.5 + 0.5 * home), now, 0, 2, 0.16 + 0.1 * home);
      if (now > t.sparkAt) {
        t.sparkAt = now + 0.05;
        const f = w[JOINT.footL + 1]! < w[JOINT.footR + 1]! ? JOINT.footL : JOINT.footR;
        for (let i = 0; i < 5; i++) this.p.emit(K.dash, i % 2 ? c.hot : c.main, w[f]!, 0.04, w[f + 2]!, 0.04, this.r(0.16, 0.3), -p.vx * this.r(0.3, 0.9), this.r(0.5, 2.6), -p.vz * 0.5 + this.r(-2, 2), 0, 0, 2.4);
        for (const s of [-1, 1]) { const off = s * this.r(0.1, 0.6), run = p.vx / speed, side = p.vz / speed; this.p.emit(K.wake, off * off > 0.4 ? c.main : c.hot, p.x - run * 0.5 - side * off, this.r(0.03, 0.9), p.z - side * 0.5 + run * off, 0.03 + 0.03 * home, 0.2, -p.vx * 1.7, 0, -p.vz * 1.7); }
      }
    }
    if (now < t.cutsTill && p.act === 'move') for (const l of FEET) this.strikeTrail(p, l, w, c, 0.1, now, 0.5, 2, 0.13);
    if (p.act === 'move' && speed > 4.6 && now > t.stepAt) {
      const f = w[JOINT.footL + 1]! < w[JOINT.footR + 1]! ? JOINT.footL : JOINT.footR;
      if (w[f + 1]! < 0.13) {
        t.stepAt = now + 0.17;
        this.dust(w[f]!, w[f + 2]!, p.raider ? 2 : 1, 0.5, 0.11 + 0.014 * speed, -p.vx * 0.16, -p.vz * 0.16, 0.12);
      }
    }
  }

  /** He goes up off the floor: it cracks under him, and light and dust are thrown out low and wide. */
  private springs(w: Float32Array, p: PlayerView, c: Ramp): void {
    const x = (w[JOINT.footL]! + w[JOINT.footR]!) / 2, z = (w[JOINT.footL + 2]! + w[JOINT.footR + 2]!) / 2;
    this.crack(x, z, 1.5, 0.1, c.main, 2);
    this.blast(x, z, c.main, 0.6, 3.4, 0.2);
    for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.283, v = this.r(2.6, 6); this.p.emit(K.jump, i % 3 ? c.main : c.hot, x + Math.cos(a) * 0.5, 0.04, z + Math.sin(a) * 0.5, 0.05, 0.24, Math.cos(a) * 2.6, v, Math.sin(a) * 2.6, 0, 0, 1.8); }
    this.dust(x, z, 14, 3.6, 0.36);
    this.light(c.hot, 0.45, x, 0.4, z);
    this.wave(x, z, c.main, 0.9);
    this.rip = Math.max(this.rip, 0.3);
    if (p.raider) { if (this.inkT > RESTS && Math.abs(p.x) > ENDS) { this.punch(c.main, x, 0.9, z); this.inkSpan = 2 * FRAME; } this.shades.leap(p.id, 0.9); }
  }

  /** He comes down: the mat rings under the foot that takes him, and his fire flares once more. */
  private touchesDown(w: Float32Array, p: PlayerView, c: Ramp): void {
    const f = w[JOINT.footL + 1]! < w[JOINT.footR + 1]! ? JOINT.footL : JOINT.footR, x = w[f]!, z = w[f + 2]!, k = p.raider ? 1 : 0.6;
    this.crack(x, z, 0.9 * k, 0.16, c.main, 1.8);
    this.blast(x, z, c.main, 0.3, 2.4 * k, 0.18);
    this.dust(x, z, Math.round(9 * k), 3, 0.3);
    for (let i = 0; i < 10 * k; i++) { const a = this.r(0, 6.283), v = this.r(3, 6.5); this.p.emit(K.dash, i % 3 ? c.main : WHITE, x, 0.04, z, 0.04, this.r(0.12, 0.2), Math.cos(a) * v, this.r(0.3, 1.6), Math.sin(a) * v, 0, 0, 1.6); }
    if (p.raider) { this.shades.leap(p.id, 0.55); this.rip = Math.max(this.rip, 0.2); }
  }

  /** Where the chest of a man who is going down meets the mat. */
  private landing(w: Float32Array): [number, number] {
    const sx = w[JOINT.upperArmL]! - w[JOINT.upperArmR]!, sz = w[JOINT.upperArmL + 2]! - w[JOINT.upperArmR + 2]!, far = TOPPLES * smooth(0.35, 1, w[JOINT.chest + 1]!) / (Math.hypot(sx, sz) || 1);
    return [w[JOINT.chest]! - sz * far, w[JOINT.chest + 2]! + sx * far];
  }

  /** They drive him chest first into the mat, and it jumps under him. */
  private driven(p: PlayerView, w: Float32Array, chance: number): void {
    const x = w[JOINT.chest]!, z = w[JOINT.chest + 2]!, c = ramp((1 - p.side) as Side), near = 0.6 + 0.4 * smooth(3, 6.5, EYE.setFromMatrixPosition(this.lens).distanceTo(LIFT.set(x, 0, z)));
    if (this.inkT > RESTS && chance > ALL_BUT) { this.punch(c.main, x, 0.3, z, c.main, LAID.blow); this.inkPack = true; this.inkSpan = 2 * FRAME; }
    this.blast(x, z, c.main, DRIVEN.ring, DRIVEN.grows, 0.3);
    this.crack(x, z, DRIVEN.cracks * near, 0.24, c.main, 1.3 * near);
    this.p.emit(K.scar, INK, x, 0.016, z, 1.3, 1.6, 0, 0, 0, this.r(0, 6));
    this.puffs(x, z, DRIVEN.puffs, 6.5, 0.42, 0);
    this.dust(x, z, 16, 5, 0.4);
    for (let i = 0; i < DRIVEN.chips; i++) {
      const a = (i / DRIVEN.chips) * 6.283 + this.r(-0.15, 0.15), v = this.r(3, 7);
      this.p.emit(K.dash, i % 3 ? c.hot : WHITE, x + Math.cos(a) * 0.4, 0.08, z + Math.sin(a) * 0.4, 0.05, this.r(0.2, 0.4), Math.cos(a) * v, this.r(1, 3), Math.sin(a) * v, 0, 0, 2.4);
    }
    this.light(c.hot, 0.7, x, 0.4, z);
    this.shock(x, 0.3, z, 0.3, 0.8, 0.7);
    this.wave(x, z, c.main, 1.6);
    this.rip = Math.max(this.rip, 0.7);
  }

  private turnover(w: Float32Array, c: Ramp): void {
    const x = w[JOINT.hips]!, z = w[JOINT.hips + 2]!;
    const stands = w[JOINT.chest + 1]! > UPRIGHT;
    if (stands) this.ring(x, z, c.main, 0.4, 4.4, 0.34, 1.3, CATCHES);
    if (stands) for (let i = 0; i < 26; i++) {
      const a = (i / 26) * 6.283 + this.r(-0.1, 0.1), d = this.r(0.35, 0.8);
      const o = this.p.emit(K.rise, i % 3 ? c.main : c.hot, x + Math.cos(a) * d, 0.04, z + Math.sin(a) * d, this.r(0.03, 0.06), this.r(0.3, 0.6), Math.cos(a) * 1.6, this.r(3, 7), Math.sin(a) * 1.6);
      this.p.data[o + SLOT.delay] = this.p.data[o + SLOT.delay]! + CATCHES;
    }
    this.wave(x, z, c.main, 1.2);
    this.rip = Math.max(this.rip, 0.4);
    this.dust(x, z, 8, 3.2, 0.3);
  }

  /** The push that throws him aside: blades of light fan out behind the foot, the longest straight back. */
  private shoves(x: number, z: number, dx: number, dz: number, c: Ramp, k = 1): void {
    const l = Math.hypot(dx, dz) || 1, way = Math.atan2(-dz / l, -dx / l);
    for (let i = -1; i <= 1; i++) {
      const a = way + i * 0.42, size = k * (0.17 - 0.05 * Math.abs(i)), ca = Math.cos(a), sa = Math.sin(a), far = 0.06 + size * 1.5;
      this.p.emit(K.gash, i % 2 ? c.main : c.hot, x + ca * far, 0.016, z + sa * far, size, 0.13, ca * 1.6 * k, 0, sa * 1.6 * k, a, 0, 2.6);
    }
    for (let i = 0; i < 16 * k; i++) {
      const a = way + this.r(-0.8, 0.8), v = this.r(5, 11) * k;
      this.p.emit(K.dash, i % 3 ? c.main : WHITE, x, this.r(0.03, 0.4), z, this.r(0.035, 0.06), this.r(0.16, 0.28), Math.cos(a) * v, this.r(0, 1.6), Math.sin(a) * v, 0, 0, 1.6);
    }
    this.puffs(x, z, Math.round(4 * k), 1.6, 0.3 * k, 0, Math.cos(way) * 3, Math.sin(way) * 3);
  }

  /** The bright streak a shoe burns into the floor as it bites, running out the way the foot was going. */
  private scorch(x: number, z: number, dx: number, dz: number, c: Ramp, size: number): void {
    for (let i = -1; i < 2; i++) this.p.emit(K.gash, i ? c.main : c.hot, x + dx * this.r(0.05, 0.3) - dz * i * size * 0.7, 0.014, z + dz * this.r(0.05, 0.3) + dx * i * size * 0.7, size * (i ? 0.16 : 0.26), this.r(0.08, 0.13), dx * 1.2, 0, dz * 1.2, Math.atan2(dz, dx), 0, 2.4);
  }

  /** The broad torn mark of a dive that caught nothing: ink with his colour laid beside it, along the way he flew. */
  private swathe(x: number, z: number, dx: number, dz: number, c: Ramp, strokes: typeof SWATHE.strokes | typeof SWIPE = SWATHE.strokes, big = 1): void {
    const l = Math.hypot(dx, dz);
    if (l < 0.1) return;
    const ux = dx / l, uz = dz / l, a = Math.atan2(uz, ux);
    for (const [s, size, life, how] of strokes) {
      const o = how === 'ink' ? INK : how === 'hot' ? c.hot : c.main;
      this.p.emit(how === 'ink' ? K.skid : K.gash, o, x + ux * 0.7 - uz * s, how === 'ink' ? 0.012 : 0.018, z + uz * 0.7 + ux * s, size * big, life, how === 'ink' ? 0 : ux * 2.6, 0, how === 'ink' ? 0 : uz * 2.6, a, 0, how === 'ink' ? 1 : 2.6);
    }
  }

  /** A body meets the mat: dust runs out low, further the way he slides. */
  private fall(p: PlayerView, w: Float32Array, speed: number, chance: number): void {
    const t = this.tracks[p.id & 15]!;
    if (p.raider && (p.act === 'struggle' || p.act === 'pinned')) { this.driven(p, w, chance); return; }
    if (t.slides) {
      t.slides = false;
      const x = w[JOINT.chest]!, z = w[JOINT.chest + 2]!, slid = speed > 1;
      this.p.emit(K.scar, INK, x, 0.016, z, 0.8, 1.6, 0, 0, 0, this.r(0, 6));
      if (slid) this.p.emit(K.gash, ramp(p.side).main, x - p.vx * 0.06, 0.014, z - p.vz * 0.06, 0.26, 0.3, p.vx * 0.7, 0, p.vz * 0.7, Math.atan2(p.vz, p.vx));
      this.puffs(x, z, 4, 4.6, 0.24, 0, p.vx * 0.6, p.vz * 0.6);
      if (slid) for (const s of [-0.34, -0.12, 0.1, 0.3]) this.p.emit(K.gash, s === 0.1 ? WHITE : ramp(p.side).hot, x - (p.vz / (speed || 1)) * s, 0.017, z + (p.vx / (speed || 1)) * s, (0.17 - 0.25 * Math.abs(s)) * this.r(0.8, 1.2), this.r(0.14, 0.26), p.vx * 1.6 - p.vz * s * 0.9, 0, p.vz * 1.6 + p.vx * s * 0.9, Math.atan2(p.vz + p.vx * s * 0.6, p.vx - p.vz * s * 0.6), 0, 2.6);
      for (const s of [-1, 1]) this.puffs(x - p.vz / (speed || 1) * 0.35 * s, z + p.vx / (speed || 1) * 0.35 * s, 4, 1.2, 0.34, 0.05, p.vx * 0.5 - p.vz * 0.35 * s, p.vz * 0.5 + p.vx * 0.35 * s);
      this.light(ramp(p.side).hot, 0.2, x, 0.3, z);
      if (slid) for (let i = 0; i < 6; i++) { const s = this.r(-0.7, 0.7), v = this.r(4, 8), ux = p.vx / (speed || 1), uz = p.vz / (speed || 1); this.p.emit(K.dash, i % 3 ? WHITE : ramp(p.side).hot, x - uz * s, this.r(0.03, 0.16), z + ux * s, 0.04, this.r(0.16, 0.3), ux * v - uz * s * 4, this.r(0, 0.8), uz * v + ux * s * 4, 0, 0, 2.2); }
      this.rip = Math.max(this.rip, 0.25);
    }
    const x = w[JOINT.chest]!, z = w[JOINT.chest + 2]!, ux = p.vx / (speed || 1), uz = p.vz / (speed || 1), k = clamp(speed / 5, 0.4, 1);
    this.dust(x, z, 5, 3.4 * k, 0.26, ux * speed * 0.6, uz * speed * 0.6, 0.14 * k);
    this.puffs(x, z, 7, 5 * k, 0.26 * k + 0.06, 0, ux * speed * 0.5, uz * speed * 0.5);
    this.spray(K.sweat, SWEAT, x, 0.2, z, ux, uz, 6, 3.5 * k, 0.02, 0.3);
  }

  /** Two thin lines of light that hang where his eyes have been. */
  private eyes(p: PlayerView, pose: Pose, now: number, flow: number): void {
    HEAD.identity();
    for (const o of SPINE) HEAD.multiply(TURN.fromArray(pose.rot, o));
    EYES.forEach((at, i) => {
      EYE.copy(at).applyQuaternion(HEAD);
      const b = this.ribbons.take(p.id, i ? 'eyeR' : 'eyeL'), j = JOINT.head;
      b.ramp = ramp(p.side); b.width = 0.026; b.ink = 0; b.bright = 4.5; b.life = 1;
      b.span = 0.34 * clamp(flow, 0.05, 1);
      b.push(pose.world[j]! + EYE.x, pose.world[j + 1]! + EYE.y, pose.world[j + 2]! + EYE.z, now);
    });
  }

  /** The hall comes back all at once. */
  private slam(r: PlayerView): void {
    const c = ramp(r.side);
    this.shock(r.x, 1.2, r.z, 0.6, 1.3, 0.7);
    this.light(c.hot, 0.8, r.x, 1.2, r.z);
    for (let i = 0; i < 2; i++) this.ring(r.x, r.z, i ? c.hot : c.main, 0.4, 5 + i * 1.6, 0.5 + i * 0.12, 1.2 - i * 0.3, i * 0.06);
    for (let i = 0; i < 24; i++) {
      const a = this.r(0, 6.283), d = this.r(0.4, 1.7);
      this.p.emit(K.rise, c.hot, r.x + Math.cos(a) * d, 0.05, r.z + Math.sin(a) * d, this.r(0.03, 0.06), this.r(0.4, 0.9), -Math.sin(a) * 1.2, this.r(2, 5), Math.cos(a) * 1.2);
    }
    this.flash = 0.7;
    this.rip = 0.9;
    this.excite = 1.1;
  }

  private skid(p: PlayerView, t: Track, now: number, size: number): void {
    t.skidAt = now + 0.09;
    if (Math.hypot(p.x - t.skidX, p.z - t.skidZ) < SKIDS.apart) return;
    t.skidX = p.x; t.skidZ = p.z;
    this.p.emit(K.skid, INK, p.x, 0.012, p.z, size * 0.55, SKIDS.stays, 0, 0, 0, Math.atan2(-p.vz, -p.vx));
  }

  update(raid: RaidView, events: readonly GameEvent[], poses: readonly Pose[], dt: number): void {
    this.inkT += dt;
    this.flash = Math.max(0, this.flash - dt * 4.6);
    this.rip = Math.max(0, this.rip - dt * 3.6);
    const s = this.shared;
    s.hitFlash.value = damp(s.hitFlash.value, 0, 13, dt);
    for (const q of this.shocks) q.age += dt;
    this.quiet = raid.phase === 'raid' && raid.low > 0.5 && raid.chance < 0.5 && raid.players.some((q) => q.raider && q.act === 'struggle') ? THREE.MathUtils.lerp(QUIETS.end, QUIETS.starts, smooth(QUIETS.from[0], QUIETS.from[1], raid.chance)) : 1;
    for (const e of events) this.event(e, raid, poses);
    this.clamp(raid, poses, dt);
    this.raiderAt = poses[raid.players.findIndex((q) => q.raider)]?.world;
    this.gains = this.gains * Math.exp(-dt / TIDES.lasts) + (this.pull > 0 && raid.struggle > 0 ? raid.struggle - this.pull : 0);
    this.heave(raid, poses);
    this.fought = raid.phase === 'raid' && raid.players.some((q) => q.raider && q.act === 'struggle') ? this.fought + dt : 0;
    this.haze *= Math.exp(-dt * SETTLES);
    this.smoke *= Math.exp(-dt * WAFTS);
    this.paper.flush();
    this.shower(raid, dt);
    const t = this.inkT;
    this.ink = t >= this.inkSpan ? 0 : this.inkStill ? 2 : t < 1.5 * FRAME ? 1 : t < Math.max(2.5 * FRAME, this.inkSpan - GLIMPSE) ? 2 : 3;
    s.impact.value = this.ink ? 1 : 0;

    this.phantomFor += dt;
    if (this.phantomOn && (this.phantomFor > VIOLET || this.phantomFor > 0.15 && raid.flow > 0.7)) this.phantomOn = false;
    this.phantom = damp(this.phantom, this.phantomOn ? raid.players.some((q) => q.raider && q.act === 'leap') ? 0.6 : 1 : 0, this.phantomOn ? 16 : 6, dt);
    s.phantom.value = this.phantom;

    let energy = 0;
    const P = raid.players;
    this.crowns(raid, poses);
    for (let i = 0; i < P.length; i++) {
      const p = P[i]!, w = poses[i]?.world;
      if (!w || p.act === 'bench') continue;
      this.body(p, i, w, raid, poses[i]?.limb ?? p.limb);
      if (p.raider && raid.zone > 0 && raid.opening === 0) this.eyes(p, poses[i]!, s.worldTime.value, raid.flow);
      if (p.raider && this.wasOpening && raid.opening === 0 && raid.zone > 0) this.slam(p);
      const e = (raid.phase === 'raid' ? 1 : 0) * (p.awake ? 0.45 : 0);
      if (e > energy) {
        energy = e;
        s.energyPoint.value.set(p.x, 0.9, p.z);
        s.energyColor.value.copy(ramp(p.side).main);
      }
      if (p.act === 'blown' && p.actTime < 0.25) this.rip = Math.max(this.rip, 0.35);
    }
    for (const w of s.waves.value) { w.z += dt * 9; w.w = damp(w.w, 0, raid.warning ? 11 : 2.4, dt); }
    this.wasOpening = raid.opening > 0;
    const flicker = 0.82 + 0.12 * Math.sin(s.time.value * 31) + 0.08 * Math.sin(s.time.value * 53);
    let want = energy * flicker;
    if (s.hitFlash.value > want) {
      want = s.hitFlash.value;
      s.energyPoint.value.copy(s.hitPoint.value);
      s.energyColor.value.copy(LIGHT.copy(s.hitColor.value));
    }
    s.energy.value = Math.max(want, damp(s.energy.value, want, 14, dt));
    const calm = raid.phase === 'intro' ? 0.5 : 0.24 + 0.22 * raid.danger + 0.05 * raid.tags;
    this.excite = this.excite > calm ? Math.max(calm, this.excite - dt * (raid.phase === 'result' ? 0.04 : 0.16)) : damp(this.excite, calm, 1.5, dt);
    s.excitement.value = damp(s.excitement.value, Math.min(1, this.excite), 7, dt);
  }
}
