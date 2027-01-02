import { ON, PLANTS, Steps } from './steps.ts';
import type { Ask } from './steps.ts';
import type { Act, Limb, PlayerView, RaidView, Skeleton, Temper } from '../contract.ts';
import { Body } from './body.ts';
import type { Hand, Neck } from './body.ts';
import { DIMS, GROUPS, J, JOINTS, PARENT } from './db.ts';
import type { Clip, Match, MotionDb, Stretch } from './db.ts';
import { Flesh } from './flesh.ts';
import { Gait } from './gait.ts';
import { Bearing } from './manner.ts';
import { Rest } from './stances.ts';
import { Nerve } from './nerve.ts';
import { STAND, MAT } from './pile.ts';
import type { Role } from './pile.ts';
import { TAU, clamp, damp, fractions, hypot, lerp, qaxis, qbetween, qdiv, qexp, qlog, qmix, qmul, qnorm, qrot, qset, Random, smooth, wrap } from './math.ts';

const FPS = 30;
/** Metres a second below which a waiting man is standing. */
const STROLL = 0.35;
/** Metres a second above which a winner still runs before he cheers on the spot. */
const RUNS_ON = 1.2;
/** How often a man on his toes claps his team mate on. */
const CLAPS = 0.4;
/** How often a man keeps to his own way of standing even when it gets tense. */
const OWN_WAY = 0.4;
/** Metres from the raider at which an attack on him alarms his waiting mates, the quickest and the slowest of them to crouch, in seconds, the seconds it lasts, and the share who take it standing. */
const PERIL = { near: 3, quick: 0.12, slow: 0.7, lasts: 1.8, cool: 0.2 } as const;
/** Seconds before he comes within touch of a man at which a raider starts to reach and has reached, that distance in metres, and how far his arm goes. */
const FORESEES = { most: 0.24, least: 0.05, near: 1.08, arm: 0.9 } as const;
/** Metres from which a touch makes the defenders around its target drop low, the quickest and the slowest to do it, the seconds until they ease, and how low they go. */
const TENSES = { near: 6.5, quick: 0.07, slow: 0.34, lasts: 1.1, sinks: 1.6 } as const;
const CHARGES: ReadonlySet<Act> = new Set(['windup', 'tackle', 'whiff']);
const WALK = GROUPS.indexOf('PendulumHands');
/** How a man who grabbed at air ends up. */
const MISS: Record<RaidView['players'][number]['tackle'], readonly string[]> = { ankle: ['mid'], thigh: ['mid'], waist: ['mid', 'high'], block: ['high'], dash: ['mid', 'high'] };
/** The take in which both feet leave the mat. */
const FLAT_DIVE = '90_16', TURNS_AWAY = '82_06';
/** Metres to the side of the raider's chest that a tackler's head goes in. */
const SIDLES = 0.27;
/** The lean from which a missed tackle ends on the chest; short of it he stumbles on. */
const DIVES = 1.05;
/** Seconds from which a miss has put him on the mat. */
const SPRAWLS = 1;
/** Radians a holder's trunk pitches over while the man he holds goes down. */
const DRAGS = 1.4;
/** Hips of a man lying on his front. */
const LAID = 0.118;
/** Seconds a hop takes; the least speed and the greatest height of a dive that he hops over. */
const HOP = 0.44, SWEEPS = 2.2, SKIMMING = 0.95;
const HOPS: ReadonlySet<string> = new Set(['move', 'ready', 'feint', 'dodge']);
/** Metres from his hips at which the head of a diving teammate makes him jump, and the acts in which he can. */
const CLEARS_MATE = 0.9;
/** Metres he jumps to let a diving teammate through under him. */
const STEPS_OVER = 0.2;
/** How far a leaping man's legs pass each other, in leg lengths, and his arms come down, in arm lengths, from take-off to landing. */
const SCISSORS = 0.45, FLAPS = 0.9;
const HOPS_MATES: ReadonlySet<string> = new Set([...HOPS, 'watch', 'windup', 'tackle']);
/** Height of the ankles of a man who slides in on his belly. */
const HEELS_UP = 0.21;
const LEGS = [[J.thighL, J.thighR], [J.thighR, J.thighR + 4]] as const;
/** From the wrist to the line. */
const SHORT = 0.285;
/** Rolling clear of the heap, before he lies still. */
const settling = (p: PlayerView): boolean => p.act === 'down' && p.actTime < 0.4;
const HELD: ReadonlySet<Act> = new Set(['hold', 'struggle', 'pinned', 'blown', 'down', 'rise']);
/** How far a pinned man may shift under one sitting on him before that one moves with him, metres. */
const SITS = 0.1;
const LYING: ReadonlySet<Act> = new Set(['blown', 'down', 'rise', 'pinned']);
/** Acts in which a foot is only planted once it has slowed down. */
/** Acts in which a man takes real steps. */
const STEPS: ReadonlySet<Act> = new Set(['move', 'feint', 'windup', 'watch', 'ready', 'bench', 'dejected', 'dodge']);
const HAULS: ReadonlySet<Act> = new Set(['move', 'feint', 'windup']);
const STEPPING: ReadonlySet<Act> = new Set(['move', 'feint', 'windup', 'celebrate', 'dejected', 'watch']);
/** Acts whose arms may whip. */
const QUICK: ReadonlySet<Act> = new Set(['strike', 'blown', 'burst', 'tackle', 'awaken']);
/** How long a touch rests on a man before he jolts away from it, so that the contact is seen. */
const FELT = 0.07;
/** Seconds in which a touch snaps him back in real time; from its peak on he hangs with the rest of the picture. */
const FLINCHES = 0.1;
/** How hard a touch throws the trunk of a man who totters from it as well. */
const REELED = 1.4;
/** Seconds a touched man totters before he moves again. */
const TOTTERS = 0.36;
/** Seconds after a touch between which a man gets his balance back. */
const REELS = [0.2, 0.55] as const;
/** Metres his weight may be off one foot before a touched man throws the other out past it, how far for each metre more, and how far at most. */
const CATCHES = [0.1, 1.6, 0.4] as const;
/** The part of each celebration worth showing, in frames after its start and before its end. */
const CHEERS: Readonly<Record<string, readonly [number, number]>> = { roar: [9, 6], clap: [16, 18], aloft: [18, 4], jump: [0, 14] };
/** How little each kind of man cares for each way to celebrate his own raid. */
const TRIUMPHS: Readonly<Record<Temper, Readonly<Record<string, number>>>> = {
  locked: { roar: 0, aloft: 1, jump: 3, clap: 9 }, serious: { aloft: 0, roar: 0.3, jump: 2, clap: 9 }, loose: { aloft: 0, jump: 0.8, roar: 1, clap: 9 }, joker: { jump: 0, aloft: 0.6, roar: 0.8, clap: 9 },
};
/** Seconds until the last man of a team joins the cheering. */
const CATCHES_ON = 0.2;
/** A team roars once he lies this flat, each man after his own moment. */
const FLAT = 0.5, ROARS = 0.3;
/** The share of team mates who shout for a raider who is held, and the seconds until the last of them does. */
const ROOTS = [0.6, 0.8] as const;
/** Seconds a man draws breath between one shout and the next, the shortest and the longest. */
const BREATHES = [0.35, 1.5] as const;
/** What the men of a waiting team do with their arms to urge their raider on, and the shortest and longest they keep it up, in seconds. */
const URGES = ['shout', 'cups', 'points', 'head'] as const, URGED = [0.9, 2] as const;
/** Share of real time at which men in a hold wrestle on at least, however slowly the game runs. */
const FIGHTS_ON = 0.7;
/** Metres from the middle of a floored man's trunk that a wrist on him keeps. */
const GIRTH = 0.2;
/** Arm lengths his shoulder is up between which a man who gets up takes a hand off the mat, how high a hand may be that he still puts there, and how high a wrist is on a flat palm. */
const PROPS_UP = { reach: [0.95, 1.2], hand: [0.35, 0.55], palm: 0.07 } as const;
/** Metres a holder gives way at most to the bodies round him, and the room each man past the third takes in a pile. */
const YIELDS = 0.75, SPREADS = 0.12;
/** Seconds a beaten man stands one way before he shifts, and one who waits at the side. */
const MOPES = [1.5, 3.2] as const, IDLES = [4, 8] as const;
/** How much deeper and faster a beaten man breathes, and how far he shakes his head. */
/** Seconds after a catch before a man on the mat looks up from it, and how far his chest and head come up. */
const EXULTS = [0.35, 0.9] as const, PROUD = [0.24, 0.2, 0.42] as const;
const PANTS = [0.034, 3] as const, REGRETS = 0.24;
/** How far the hold must swing at once to be a heave. */
const HEAVES = 0.02;
/** Share of real time in which hands close on a man however slowly the game runs. */
const CLAMPS = 0.6;
/** Times a holder's arms are set again after his joints have had their say. */
const REGRIPS = 3;
/** How far a raider's weight may hang outside his feet when he is not speeding up or braking, and how much further each m/s² of that takes it. */
const HANGS = [0.08, 0.03, 0.12] as const;
/** Radians his back is round at most when he brings his weight over his feet with his trunk. */
const CURLS_IN = 0.2;
/** Metres between two men who greet at which the hand comes up and at which they slap, the speed they may still have, the seconds until the palms meet, they stay together and the arm is down, and how high they meet at 1.80 m. */
const MEETS = { sees: 2, near: 1.2, slow: 1.4, slaps: 0.2, holds: 0.16, leaves: 0.3, tall: 0.08, high: [1.66, 1.28, 1.5] } as const;
/** Radians between the thighs of a man who lies face down at most, seen from above. */
const KNEES_APART = 1.5;
/** Metres over the mat under which a foot may bear him through a touch, and the share of his leg at which it has to let go. */
const PROPS_AT = 0.06, PROPS_TO = 0.97;
/** Radians a man who leans back out over nothing brings his trunk forward to. */
const TILTS_IN = 0.3;
const POISED: ReadonlySet<Act> = new Set<Act>(['strike', 'feint', 'move', 'dodge']);
/** What a defender does on his feet between tackles, his weight never behind his heels. */
const BIDES = new Set<Act>(['move', 'windup', 'dodge']);
/** How fast a raider who has just been grabbed gives while the picture hangs, against real time, and for how many seconds. */
const GIVES = [0.6, 0.25] as const;
/** How far short of the raider's chest the head of a man who holds him on his feet stays. */
const BESIDE = 0.24;
/** Reaches for the line in a second while he is held down. */
/** How hard a man held by the trunk throws himself forward, against one held by the leg. */
const SURGES = 0.8;
const CLAW = 1.45, SHOVES = 2.1, TUGS = 8.5;
/** What that does to a man who hangs on to him: radians he is turned and tipped. */
const TOSSES = [0.4, 0.12] as const;
/** Radians a standing held man twists his shoulders, and leans away from whoever has the best hold of him. */
const WRENCHES = [0.6, 0.2] as const;
/** The share of a knee drive left to a man with two or more on him. */
const UNDER = 0.85;
/** How much fight is left in a pile once the whistle has gone. */
const BEATEN = 0.75;
/** How far a man who is being brought down topples to the side he already leans to, in radians. */
const KEELS = 0.5;
/** Radians a second at which a man held by one leg stamps with the other. */
const STAMPS = 14;
/** How deep, in metres, a man who cheers sinks at the knees with every beat. */
const JOYS = 0.05;
/** The share of its length to which the leg of a man who cheers is straight between beats. */
const UPSTANDS = 0.993;
/** The same lift for one who leaps, who has to bend his knees between leaps. */
const LEAPERS = 0.5;
/** Metres a second at which a swinging foot goes round the leg it would run into. */
const PARTS = 4;
/** How far a tackler who misses twists after the raider, in radians, the distances in metres at which he does fully and not at all, for how many seconds, and how long into the tackle he begins. */
const GROPES = [1.1, 1, 1.8, 0.45, 0.1] as const;
/** How deep, in metres, a raider about to go in loads one leg and then the other. */
const LOADS = 0.06;
/** Metres from spine to spine of two men who lie on each other, and how far a man climbs onto the others at most. */
const THICK = 0.24, MOUNTS = 0.4;
const BACKS = [J.hips, J.spine2, J.chest] as const;
/** Metres from a free raider at which a defender's hands are out for him, and at which they start to come up. */
const HARRY = [1.6, 2.5, 0.8, 1.2] as const;
/** A man thrown off a raider grabs after him: seconds after the throw at which his arms come out, are out furthest and are back, metres from him up to which he tries, and the radians he leans. */
const REGAINS = { from: 0.12, full: 0.34, until: 0.75, far: [3.2, 2.5], leans: 0.42 } as const;
/** Seconds a man who breaks out from under a pile takes to stand, and how low he starts, in leg lengths. */
const GETS_UP = [0.85, 0.35] as const;
/** How firmly a raider who has broken free keeps to his first driving steps, and the seconds over which he gives them up for his run, how far a foot trails, in leg lengths, before the other swings, the seconds ahead it lands, how far behind he pushes off, and the most of a swing he makes in a second. */
const THRUSTS = [1.7, 0.6, 0.72, -0.05, 0.24, 0.55, 7] as const;
/** How far a raider's trunk bends along the way of a man who meets him from the front or high, and against it for one who takes him low from behind, and the seconds until it is bent, until it gives and until it is over. One who leans that way by so much already bends less. */
const CRASHES = { back: 0.45, over: -0.5, up: 0.06, stays: 0.13, lasts: 0.45, bent: [0.5, 1.1] } as const;
/** A man in whose face a hold bursts open: metres at which it starts to throw him and does so fully, his hips in leg lengths, the lean towards the burst that is too deep to come out of and the one that is not, radians he is thrown back to and may be turned by, the shares of it that the chin and the arms stay behind, and the seconds he takes to get there, stays and needs to come back. */
const LASHBACK = { reach: [2.6, 1.2], hips: [0.3, 0.5], folded: [-1.6, -0.9], leans: 1.1, most: 1.8, chin: 0.5, arms: 0.7, up: 0.07, stays: 0.22, lasts: 0.65 } as const;
/** How far a break-out reaches the men who stand by, how hard it jolts them and how fast it drives them back, in metres and metres a second. */
const BLOWN_BACK = { reach: 4.4, slam: 1.5, push: 3.4, slide: 4, dies: 0.08 } as const;
/** Where the hands of a man who rolls lie from the middle of his chest: ahead of it, to their own side, and towards his hips, in metres. */
const ARMS_IN = [0.17, 0.05, 0.1] as const;
/** How hard a man is thrown back whose grip is torn open. */
const TORN_OFF = 2.6;
/** An ankle hold that a man still on his feet, his hips this high in leg lengths, could only get into through a sit. */
const LIES_OVER = '140_01', FALLS_IN = 0.55;
/** A jump on the spot, which is no way out of a hold. */
const JUMPS_UP = '75_09';
/** How far a leaping man leans on the way up and as he lands, in radians, how much of that may be added to the capture, and the share that his legs trail by. */
const HURLS = { up: 0.85, lands: 0.5, most: 0.7, legs: 0.55 } as const;
/** How high the hips of a raider may be, in leg lengths, as he tears free, how hard he leans into it, and for how many seconds. */
const DRIVES_OUT = { hips: 0.74, coil: 1.9, lasts: 0.35 } as const;
/** Seconds after a raider starts to burst out from under a pile in which his hands leave the mat, at which they are as high as they go, and until which he throws the men off him with them. */
const RIPS = { lets: [0.07, 0.15], throws: 0.24, to: 0.5 } as const, FLUNG_UP = 0.9;
/** How high the hips of a man may be, in leg lengths, as he loads to join a hold: low for a leg, higher for the trunk. */
const JOINS = { leg: 0.66, trunk: 0.74 } as const;
/** The share of those men who catch themselves on a hand, when they go down to it and come up again in parts of the stagger, how high their hips stay and how far they bend. */
const SAVES = { share: 0.65, down: [0.04, 0.3], up: [0.6, 1], hips: 0.5, bend: 0.7 } as const;
/** The share of men who come off a finished pile by rolling onto their backs, the seconds a roll takes when he chooses it, when a held raider bursts home and when he is thrown, the speed that throws him, and how far it lifts the hips. */
const ROLLS = { from: 0.36, share: 0.4, takes: 0.5, spills: 0.5, thrown: [0.32, 0.1], flung: 0.8, flips: 0.35, lifts: 0.05 } as const;
/** How much longer a man who rolled onto his back takes to stand once the raid is decided. */
const UNHURRIED = 1.7;
/** Metres a lying man's foot may rise over his knee. */
const SHIN_UP = 0.1;
/** Metres over the mat that a knee of his may stay then. */
const KNEE_DOWN = 0.22;
/** The height of a holder's hips, in metres, from which, and by which, his shins are down on the mat. */
const SHINS_DOWN = [0.55, 0.42] as const;
/** How high, in metres, a rising raider lifts the hips of a man who lies on him as that man's knees start to sag to the mat and once they have, and how high his knees then are and his ankles over them. */
const HEFTED = [0.16, 0.26, 0.07, 0.03] as const;
/** How low the hips of a man already told to move must be, in leg lengths, for him to push himself up off the mat first, and how much quicker than a man under a pile he does it. */
const PUSHES_UP = [0.4, 0.8, 0.8] as const;
/** Metres the simulation may shove a man in one tick before the rest is walked off, and how fast a man on the mat is drawn back to where it has him. */
const NUDGES = 0.03, RETURNS = 1.5;
const SHOVABLE = new Set<PlayerView['act']>(['rise', 'down', 'move', 'watch', 'celebrate', 'dejected']);
/** Metres a man held by one leg covers in a hop on the other, and how high it takes him. */
const HOPS_EVERY = 1, HOPS_HIGH = 0.07;
/** Metres a second at which a man held by one thigh steps instead of hopping, and at which he only hops. */
const HOPS_AT = [1, 0.4] as const;
/** Seconds until a beaten man has no fight left, and how fast he still moves then. */
const GIVES_UP = [0.9, 0.15] as const;
/** How hard a man works his knees while he is dragged along by an ankle. */
const HAULED = 0.85, SCRABBLES = 0.9;
/** Radians a held man tips forward from the hips against the men he drags behind him. */
const TOWS = 0.25;
/** Radians a held man on his feet bends towards where he is going, and the most he bends for it. */
/** Metres the hips are up at least for a foot to take his weight. */
const BEARS_UP = 0.6;
const BENT = 0.75, STRAINS = 0.35;
/** Over a man who has his thigh: radians he bends further, metres over the spine his hands land, and the share of his arm that reaches. */
const BEARS_ON = { bends: 0.3, over: 0.1, reach: 0.96 };
/** Metres a second at which a held man can pick up a foot. */
const LIFTS_AT = 1.5;
/** Acts in which a man gives way to a body he runs into. */
const YIELDING: ReadonlySet<Act> = new Set(['move', 'feint', 'windup', 'celebrate', 'dejected', 'ready', 'watch', 'strike', 'tackle', 'whiff', 'rise', 'stagger', 'burst', 'dodge']);
/** Metres a second he gives for each metre of overlap. */
const GIVE = 26;
/** Metres a second that a man who cheers on the spot may still drift. */
const ROOTED = 0.08;

const q0 = new Float64Array(4);
const q1 = new Float64Array(4);
const q2 = new Float64Array(4);
const v0 = new Float64Array(3);
const v1 = new Float64Array(3);
const out2 = new Float64Array(2);
const TIPTOE = 0.8;
/** Metres his hips come down on a leg that is too short for a man who only stands, before he goes up on his toes. */
const GIVES_IN = 0.07;
/** Height of an ankle over which the foot hangs free of the mat. */
const CARRIED = 0.16;
/** Metres that a free man may be pushed off his place by team-mates who hold the raider: the heap spreads further than the simulation knows. */
const OFF_PILE = 1.1;
/** Metres at most by which a man setting off puts his foot further along for the speed he will have gained. */
const OUTRUN = 0.45;
/** Metres from his middle line at which he sets each foot down, on guard and at a run. */
const BASE = 0.2, TRACK = 0.04;
/** Radians a second at which hips turn at most. */
const PIVOTS = 7.5;
/** Metres between two feet that pass each other. */
/** Metres a man who is not running sets his feet apart at least. */
const SQUARE = 0.44;
/** The share of free defenders who roar over a man held flat; the rest bend over him by so many radians. */
const CRIES = 0.12, LEANS = 0.3;
const PASSING = 0.17, SHUFFLES = 0.34;
/** Metres a foot comes up before it moves along. */
const PEEL = 0.013;
/** The least an ankle keeps from the hip, in leg lengths. */
const FOLDS = 0.27;
/** Radians toes point up off a flat foot at most. */
const CURLS = 0.12;
/** What a hand does while it waits: open to catch, half shut, a loose fist, flat, the forefinger leading. */
const FIGHTS: Neck = [40, 35, 22, 70], CALM: Neck = [14, 18, 6, 60], ALERT: Neck = [15, 30, 10, 65];
const NECKS: Partial<Record<Act, Neck>> = { ready: ALERT, watch: CALM, bench: CALM, move: [15, 28, 7, 65], feint: ALERT, windup: ALERT, dodge: ALERT, dejected: [34, 2, 7, 25], celebrate: [14, 20, 12, 40], awaken: [20, 25, 10, 40], strike: FIGHTS };
const IDLE_HANDS: readonly Required<Hand>[] = [{ curl: 0.28, spread: 0.6, thumb: 0.05, point: 0.2 }, { curl: 0.7, spread: 0.1, thumb: 0.4, point: 0.35 }, { curl: 1.15, spread: 0, thumb: 0.7, point: 0.1 }, { curl: 0.12, spread: 0.25, thumb: 0.25, point: 0 }, { curl: 0.85, spread: 0.2, thumb: 0.2, point: 0.35 }];
/** How high a running foot comes up behind, in leg lengths. */
const KICK = 0.5;
/** How firmly a body follows the simulation, the most it can speed up in metres a second squared, and the furthest it may trail. */
const PULL = 17, THRUST = 24, TRAILS = 0.12;
/** Metres a foot goes out for each metre a second squared, the most it does, and how far the hips sink with it. */
/** Metres out from his middle at which a held man keeps each foot. */
const STRADDLES = 0.2;
/** How thick a hand is, how far past the wrist its palm is in forearms, the seconds it takes to close, and how far off the skin it gives up. */
const CLOSES_ON = { skin: 0.03, palm: 0.3, takes: 0.04, far: [0.25, 0.4] } as const;
/** Metres the knee joint of a lying man is off the mat. */
const KNEE_LIES = 0.05;
/** Metres of shoe in front of the toe joint. */
const SHOE_TIP = 0.05;
/** How far over the mat the ankle of a dragged man's loose leg may be, and how much of any more he keeps. */
const TOES_DRAG = [0.08, 0.3] as const;
/** Heights of the hips between which a man getting up counts as squatting, the frames looked ahead, the metres a frame that count as rising, and how many times faster he goes through a rest there. */
const RESTS_UP = { from: [0.4, 0.46], sees: 6, climbs: 0.01, skips: 2.2 } as const;
/** How much further he bends at the waist than his trunk leans, radians a man caught on the run pitches for each metre a second he had, and at most, and the seconds by which he is there, until which he stays and by which he has come up. */
const PITCHES_ON = { waist: 1.5, each: 0.3, most: 0.95, by: 0.14, stays: 0.3, ends: 0.65 } as const;
/** Leg lengths behind his hips at which a holder on his feet keeps the foot he drives off, and at most the other, and metres out of place at which a foot steps there. */
const BUTTRESS = [0.5, 0.12] as const, REPLANTS = 0.2;
/** Shares of his leg from hip to foot at which such a foot goes down at most, and at which it steps again before the leg drags it. */
const SPANS = [0.92, 0.95] as const;
/** How deep a held raider sits against one man and against three, in decimetres, how far he rocks there, and his rocks a second. */
const DIGS = { one: 0.7, three: 1.9, rocks: 0.35, beat: 1.3 } as const;
/** Metres in front of his hips at which his other foot comes down after the first has caught him. */
const CATCHES_UP = 0;
/** Leg lengths a raider keeps between his feet, front to back, as he pulls out of a touch, how far behind his hips the rear one is, and the seconds after the touch in which it goes there. */
const BASES = { apart: 0.6, behind: 0.25, from: 0, by: 0.06 } as const;
const BRACE = 0.018, WIDEST = 0.36, SINKS = 0.13;
/** The share of a lean away from where he faces that he allows himself while he brakes. */
const TIPS = 0.8;
/** Hip height, for a man of standard size, below which he could not spring. */
const SPRUNG = 0.67;
/** Hips no lower than this, in metres on a man of full size, when he bows to a touch or folds away from a dive on his feet. */
const HIPS_BOW = 0.62;
/** Hip height that the dip of a landing keeps. */
const DIPS_TO = 0.66;
/** Metres at which a man on the bench steps back from a body, metres he goes at most, and how fast he goes and comes back. */
const MAKES_WAY = { near: 1.25, most: 1.5, goes: 2.2, comes: 0.5, eases: 0.12 } as const;
/** Hip height his legs hold him at as he lands, and the share of the landing over which they let go of it. */
const BEARS_AT = [0.7, 0.4] as const;
/** Metres a second from which, and by which, a man who lands runs out of it, and the share of his knee bend that this saves him. */
const RUNS_OUT = [2, 6, 0.8] as const;
/** Where a dodging man's hips are as his feet pass, in his own heights of hip, and the most they rise to get there. */
const SPRINGS_UP = [0.88, 0.22] as const;
/** Radians a man low on guard keeps his trunk forward over his hips. */
const OVER = 0.3;
const warped = new Float64Array(2);
const match: Match = { frame: -1, mirror: 0, cost: 0 };
const query = new Float32Array(DIMS);
/** How much better the other leg or hand must be before a hold changes to it, in metres. */
const REGRIP = 0.3;
const bias = new Float32Array(GROUPS.length);
const upRot = new Float64Array(JOINTS * 4);
const upHips = new Float64Array(3);
const oldRot = new Float64Array(JOINTS * 4);
const oldHips = new Float64Array(3);
const grip = new Float64Array(6);
const stood = new Float64Array(4);
const stood3 = new Float64Array(3);
/** Metres a second at which a standing man starts to run in strides, and below which he stands again. */
const SETS_OFF = 0.45, PULLS_UP = 0.25;
/** How much quicker than captured a man who is about to go shifts on his guard. */
const LIVELY = 1.7;
/** Seconds without pace after which he has stopped and is not merely turning about. */
const STAYS = 0.4;

const spring = (x: Float64Array, v: Float64Array, i: number, halflife: number, dt: number) => {
  const y = (2 * 0.6931) / halflife, j = v[i] + x[i] * y, e = Math.exp(-y * dt);
  x[i] = e * (x[i] + j * dt);
  v[i] = e * (v[i] - j * y * dt);
};

/** Springs three channels home together, and says whether they still have any way to go. */
const springs = (x: Float64Array, v: Float64Array, i: number, halflife: number, dt: number): boolean => {
  if (Math.abs(x[i]) + Math.abs(x[i + 1]) + Math.abs(x[i + 2]) < 1e-5 && Math.abs(v[i]) + Math.abs(v[i + 1]) + Math.abs(v[i + 2]) < 1e-4) {
    x[i] = x[i + 1] = x[i + 2] = v[i] = v[i + 1] = v[i + 2] = 0;
    return false;
  }
  const y = (2 * 0.6931) / halflife, e = Math.exp(-y * dt);
  for (let k = i; k < i + 3; k++) {
    const j = v[k] + x[k] * y;
    x[k] = e * (x[k] + j * dt);
    v[k] = e * (v[k] - j * y * dt);
  }
  return true;
};

const put = (i: number, x: number, y: number, z: number) => { grip[i * 3] = x; grip[i * 3 + 1] = Math.max(0.05, y); grip[i * 3 + 2] = z; };

/** Which knock-downs suit a tap and a full blow; lower is likelier. */
const BLOWN = [
  { flat: 0.2, stumble: 0, roll: 0.4, wheel: 1, flip: 2 },
  { flat: 0.5, stumble: 1.8, roll: 0.5, wheel: 0, flip: 0.1 },
] as const;
/** Height of a knocked-out body: thrown low and hard, it meets the mat, skips once and is down when the simulation says so. */
const flight = (s: number, span: number) => {
  const at = landing(span), top = Math.min(0.36, 0.06 + span * span * 0.36);
  if (s < at) { const u = s / at; return top * 4 * u * (1 - u); }
  const u = (s - at) / (1 - at + 1e-6);
  return at < 1 ? top * 0.42 * 4 * u * (1 - u) : 0;
};
/** Frame of the stumble at which the legs give out. */
const FALLING = 54;
/** Share of a flight after which the body first meets the mat. */
/** The shape a holder takes on the mat for each grip. */
/** Men who go down with the raider before the next ones stay on their knees over him, and how many do. */
const KNEELERS = [2, 2] as const;
/** Metres from the head of a raider who lies, along his back, at which a man on his shoulders has his hips, how fast he makes for it, and how far at most. */
const OFF_HEAD = { clear: 0.36, pace: 10, most: 0.5 } as const;
/** Hip height of a man who kneels over a pile. */
const KNEELS_OVER = 0.44;
/** Seconds in which a man who lets go of the raider comes into his next move. */
const FLOWS = 0.35;
/** Metres a second at most that his hips go up while he lets go. */
const RISES_BY = 2.2;
const landing = (span: number) => (span > 0.62 ? 0.58 : 1);

/** Pose searches left in this frame; the rest wait their turn. */
export const budget = { searches: 0 };

/** A hand holds on no further back than this share of an arm in front of the chest. */
const FRONT = 0.1;
/** Height at which each tackle takes hold, for a raider of ordinary size. */
const SEIZES: Record<PlayerView['tackle'], number> = { ankle: 0.16, thigh: 0.58, waist: 0.95, block: 1.0, dash: 0.85 };
/** Radians a tackler throws his chest down and forward behind his hands. */
const THROWS: Record<PlayerView['tackle'], number> = { ankle: 0.1, thigh: 0.35, waist: 0.3, block: 0.12, dash: 0.4 };
/** Radians a man bends into a reach at most, or his arm has to go up past his ear. */
/** Radians a second he can turn with no foot on the mat. */
const TWISTS = 3;
/** How much slower the legs of a man lying on a raider turn: he presses with them, he does not kick. */
const LIES_CALM = 0.12;
/** The lean past which a tackler's trunk would point into the mat. */
const DIPS = 1.35;
/** The lean with which any tackler comes in: a man who straightens up first sits back on nothing. */
const LEANS_AT_LEAST = 0.7;
/** Seconds a man drives on with his shoulder after his hands arrive, seconds until he has straightened to wrestle, and how far over he is as he hits a man who stands and one who is down. */
const RAMS = [0.14, 0.42, 0.95, 1.25] as const;
/** How much of his strength a pinned man still struggles with. */
const SPENT = 0.8;
/** How hard each tackle knocks the raider as it lands. */
const SLAMS: Record<RaidView['players'][number]['tackle'], number> = { ankle: 2.6, thigh: 3.8, waist: 4.4, block: 4.6, dash: 5 };
/** How hard a man lurches on as the hold on him gives. */
const BOLTS = 3.4;
/** How far over a man who has torn free drives for the line, and the seconds from which and until which he comes up out of it. */
const TEARS = [0.8, 0.12, 0.85] as const;
/** Seconds in which a man about to dive has squared up to the raider. */
const SIGHTS = 0.2;
/** How much of his leg a dodging man may stretch to the spot he lands on. */
const FULL = 0.92, SNAPS = 8;
/** Metres a foot may be from where a new act wants it. */
const BEHINDS = 1.3;
/** Metres of flesh pressed in at which a man feels that he ran into somebody, how hard it knocks him, and the seconds until he can feel the next. */
const JOSTLES = [0.03, 2.4, 0.5] as const;
/** Height of the hips over which nothing but the feet and hands can be on the mat. */
const NEARS_MAT = 0.55;
/** How fast he gets that foot there, as a share of the time an ordinary step takes. */
const HASTE = 0.825;
/** Seconds into a dodge at which his other foot takes his weight, and at which the first gives it up. */
const PASSES = [0.24, 0.28] as const;
/** Metres a second from which a reach is a lunge, with a foot thrown out ahead to land on. */
const DASHES = 4;
/** Seconds after a hand lands from which he walks out of the reach. */
const WALKS_OUT = 0.12;
/** Metres in front of his hips that a man who reaches keeps one foot at least. */
const RESTS = 0.22;
/** The heights of his hips between which a held man comes to stand, and how much of his weight he then brings back over his feet. */
const STANDS_UP = [0.48, 0.62] as const, HAULS_UP = 0.4;
/** Metres behind that at which the foot steps up, in real time, so that a stopped picture never leaves him on his knees. */
const LEAVES = 0.12;
/** Seconds into a lunge from which he gathers a foot under him again. */
const STEPS_UP = 0.17;
/** Metres off the mat by which a foot has rolled off its toes. */
const PEELED = 0.07;
/** Metres a second at which a loose foot may pass the hips. */
const WHIPS = 12;
const STRIDES = 0.38, FLINGS = 0.09;
/** How far a floored man's shins fly up as a weight lands on him, and as he kicks; and his face. */
const KICKS = [0.95, 0.5] as const, FACE_UP = 0.85, FLUNG = 0.5, FOLDED = 1.9;
/** Seconds in which a man who joins a pile leads with his chest. */
const FLOPS = 0.22;
/** Metres a man's hips go in behind the hand he reaches with. */
const DRIVES_IN = 0.17;
/** How far the men on a floored raider press his chest down, and the jolt of one more. */
const PRESSES = [0.2, 0.3] as const;
/** How far over his hips a man goes as he shapes to join a pile and as he lands on it, and seconds in which his hips follow his chest down. */
const PLUNGES = [1.2, 1.5] as const, TRAILS_IN = [0.05, 0.3] as const;
/** Hips under which a man is in his dive, and seconds he takes to finish it once the raid is decided. */
const UNDER_WAY = 0.68, FINISHES = 0.95;
const OUTCOME: ReadonlySet<Act> = new Set(['celebrate', 'dejected', 'watch', 'ready']);
/** Radians across his own chest at which a man leaves the touch to his other hand, how far an arm reaches by itself, and how far the ribs turn to help it. */
const SWAPS = 1.05, ACROSS = 0.2, OPENS = 0.9;
/** Metres within which a man touched in passing is touched with a hand. */
const BRUSHES = 1.2;
const BRUSHING: ReadonlySet<Act> = new Set(['dodge', 'move', 'leap', 'burst']);
/** Seconds a hand stays on the man it touches. */
const LINGERS = 0.11, PAYS_OUT = 0.08, PULLS_IN = 0.03;
const VEERS = 0.9, SQUARES = 13, SKIDS = 0.24, TOPPLES = 0.54, DROPPING = 0.76, LANDS = 0.27, ABSORBS = 0.36, PROBES = 0.35;
const BENDS = 0.8;
/** Metres up at which a man who has begun his next move still has to come down first. Metres a leap carries him up, the share of it he spends pushing off, and how hard he comes down. */
/** Share of the fastest a joint may turn that a leg gets while he is on his feet: about what a sprinter's reaches. */
const SWINGS = 0.8;
const STRIDING: ReadonlySet<Act> = new Set(['strike', 'dodge']);
/** Metres of height between which a man still on his way down from a leap keeps his knees up. */
const TUCKS = [0.12, 0.4] as const;
/** Balls down a leg in the air: from the foot or the shin, how far along, and how thick. */
const SPARES = [[0, 1, 0.04], [0, 0, 0.05], [1, 0.5, 0.06], [1, 0, 0.07]] as const;
/** Radians a holder can turn his chest to what he holds. */
const FACES = 0.6;
const VAULTS = 0.25;
/** Head heights of men he can get over, and of those he can only clip. */
const CLEARED = [1.25, 1.4] as const;
const out3 = new Float64Array(3);
/** Height of his hips over the feet he leaps off, which from there on fly one arc however his legs fold. */
const HIPS_UP = 0.82;
/** The shares of a leap over which the pushing leg lets go of the mat and the landing leg reaches for it, seconds in which that leg then gives, and shares of a leg. */
const BOUNDING = { leaves: [0.17, 0.36], reaches: [0.6, 0.88], gives: 0.05, heel: 0.11, long: 0.975, ahead: 0.24 } as const;
/** Seconds on his feet before a man can hop over a team-mate. */
const FINDS_FEET = 0.4;
/** Metres a second the hips of a man who leaps rise at first and at most, and seconds between the two. */
const PUSHES_OFF = [1.5, 5.5, 0.07] as const;
const DROPS = 0.15, LEAPS = 0.5, CROUCHES = 0.09, GRAVITY = 11;
/** Metres from a held raider within which a free defender crouches with his hands out, and how low. */
/** Where spare men press on a raider who is down. */
const PRESSED = [J.hips, J.spine2, J.chest, J.thighL, J.thighR, J.calfL, J.calfR, J.upperArmL, J.upperArmR] as const;
const PALM_UP = 0.08, GETS_DOWN = 0.2;
/** Metres up at which a wrist still lies on the mat and not in it. */
const HAND_LIES = 0.035;
/** Seconds in which the side a striker holds his chest back from goes round him, when the two men pass each other. */
const FACES_OFF = 0.05;
/** Radians a second of a man's beat on a pile, and metres his hips come up, his body goes on and his chest lifts. */
const CLAMBERS = { beat: 4.2, hips: 0.26, on: 0.06, chest: 0.14 } as const;
/** Shares of the struggle from which a raider who is winning on his feet can no longer be dragged down, how far down he must be for it to be too late, and how fast he sinks otherwise. */
const STAYS_UP = [0.78, 0.9, 0.5, 4, 0.55, 1.2] as const;
/** How far down he is when his fall alone bends him, no longer the men who hang on him. */
const BOWS_OUT = 0.35;
/** How much of that speed a man has as he starts to go over, and once he is falling. */
const KEELS_IN = [0.7, 3] as const;
/** How far down a flat raider still is when he has worked himself up onto his knees. */
const KNEES_UP = 0.8;
/** Metres the man at the raider's trunk hauls back, drives in and sinks, how far he bends with it, and how far behind the raider's own surge he is, in radians. */
const WRENCH = { hauls: 0.1, drives: 0.02, sinks: 0.08, bends: 0.26, late: 0.7 } as const;
/** Radians a second at which the men on a downed raider are heaved about, how far each bends with it, how far his hips are lifted and pushed, and how far apart in the beat they are. */
const ROCKS = { beat: 7.5, bends: 0.3, lifts: 0.1, on: 0.11, apart: 0.9 } as const;
/** Metres at which a man who cheers a catch turns to the nearest team mate who does, radians off him he leaves it at, radians a second he turns, and seconds in which he gets up to that. */
const HUDDLES = { sees: 3, off: 0.35, turns: 3.2, eases: 0.08 } as const;
/** Metres of floor a raider who got home has to himself, how hard a beaten man backs off it each frame for each metre he is inside, and the most he gives. */
const HAILED = { room: 1.35, backs: 0.14, most: 1.9 } as const;
/** How fast a fight on the mat goes between heaves and at one, against a fight on the feet, and the seconds in which half of a heave is spent. */
const BURSTS = { rests: 0.15, goes: 1.25, dies: 0.22 } as const;
/** One heave at a downed raider lifts every man on him at once and drops them together: seconds it takes, the share of them going up, metres up, how far each bends with it, how much of it the drop is, and the swing of the hold that makes it a full one. */
const HEFTS = { takes: 0.6, rises: 0.42, lifts: 0.1, bends: 0.4, drops: 0.35, full: 0.15 } as const;
/** Metres a held raider's hips rise on each heave, how far his chest comes up with them, and the leg lengths his hips sink to between heaves when only a leg is held. */
const BUCKS = { lifts: 0.09, opens: 0.12, legged: 0.76 } as const;
/** Metres a held raider's foot may be from its place before he steps. */
const SHIFTS = 0.24;
/** Metres that the hips of a man who helps keep from the hips of a team-mate who already holds. */
const ASTRIDE = 0.62;
/** Metres between two men who press in on a raider side by side. */
const SHOULDERS = 0.7;
/** Metres up from which a man helps at a raider who is still on his feet, and metres of way that each metre below it counts for. */
const WAISTS = { up: 0.75, costs: 2 } as const;
/** A spare man reaches the pile: how far he is in when his weight comes on, the seconds it lasts, its depth and the most of it with a scrum, and metres a second it shoves the raider. */
const WADES = { on: 0.5, lasts: 0.36, deep: 0.8, most: 1.3, shoves: 1.1 } as const;
/** Seconds after which a spare man helps one who holds the raider alone, metres from which he joins a scrum, how far he throws himself into it, how far his hips sink and how much further he bends. */
const SCRUMS = { alone: 0.9, near: 1.25, leans: 0.2, sinks: 0.1, bends: 0.3 } as const;
/** Metres under the small of the raider's back at which a man locks his arms about his waist. */
const BELT = 0.14;
/** Metres from him at which a spare man comes in, how near his chest gets, how far he may step for it, and how much his hips drop. */
const COMES = 1.7, ARRIVES = 0.47, STEPS_IN = 1.1, SQUATS = 0.18, HUNCHES = 0.35;
/** Metres further he would go for the raider than for a man lying on him, and before he changes what he presses on. */
const SECOND = 0.35, KEEPS = 0.2;
/** What of a team mate in the pile a man puts his hands on: his back, not his legs. */
const BACKED: readonly number[] = [J.spine2, J.chest, J.upperArmL, J.upperArmR];
/** Metres a man may move in a picture as he takes hold, by how much more than in the picture before, for how many seconds of play, and how far his chest may close in at the same time. */
const ENTERS = [0.1, 0.02, 0.4, 0.04] as const;
/** The longest a man stays down before he starts to get up, as a share of the time he has for it, so that men thrown off together do not rise as one. */
const LAZES = 0.4;
const OUTSTRETCHED = { out: 0.99, holds: 0.14 } as const;
const DROVE = { by: 0.3, every: 1 } as const;
const STILL_UP = 0.6;
const KNEELT = { rot: new Float64Array(JOINTS * 4), hips: new Float64Array(3) } as const;
/** By what share of a roll the whole body is straight: a bent trunk, or a limb left out to the side, would prop him up in the air. */
const STRAIGHTENS = 0.35;
/** Where the feet of a man who rolls over go: how far from his hips the upper and the lower one is drawn, and how high each may be. */
const KNEES_IN = { drawn: [0.55, 0.62], high: [0.16, 0.1] } as const;
/** Half-life of straightening up from a finished pile, for the quickest and the slowest man. */
const UNBENDS = [0.24, 0.36] as const;
/** Half-life of the change from flat on his back to sitting: the captured men start sitting up already. */
const SITS_UP = 0.17;
/** How many limbs on the mat a man looks out for, how low they lie, and how near their owner is. */
const HURDLED = [40, 0.6, 1.8] as const;
const HURDLE = [[J.hips, J.chest, 0.21], [J.thighL, J.calfL, 0.16], [J.calfL, J.footL, 0.13], [J.thighR, J.calfR, 0.16], [J.calfR, J.footR, 0.13]] as const;
/** Metres one foot goes back and the other one forward for a man who goes down on one knee, and how high his hips are then. */
const GENUFLECTS = [0.6, 0.1, 0.48] as const;
const RINGS = 2.6, CROUCHED = 1.3;
/** Metres a second he can add to go in and out again. */
const DARTS = 1.5;
/** Radians his chest goes forward over his knees in a leap. */
const BOUNDS = 0.55;
/** Metres his hips sink before a leap. */
const COILS = 0.18;
/** Metres the hips of a waiting man go over the leg he rests on, and radians his trunk comes back over them. */
const SWAYS = 0.055, TILTS = 0.07;
/** Radians a man at full pace leans on, and how much more for each metre a second squared. */
const PITCHED = 0.3, DRIVES = 0.015;
/** How much later than the reaching arm the rest of the body gets there, and the seconds in which he bows half way after it. */
/** Metres between the chests at a touch, radians his trunk stays bent at least, and how far it straightens at most. */
const OFFISH = 0.78, UPRIGHT = 0.12, REARS = 0.7;
/** Metres a second a touch throws a man back at. */
const KNOCKS = 6.3, SPRINGS_OFF = 1.6;
/** Seconds a raider keeps his eyes on a tackler who has just missed him, and his arms out. */
const MARKS = 0.5, STARTLES = 0.45;
/** Metres from his man at which a raider need not bow to reach him, and at which he bows all he can. */
const NEARLY = 0.85, FAR_OFF = 1.6;
const FOLLOWS = 2.8, BOWS = 0.08;
/** Radians a man on guard bows at most, and a held man on his feet bends to the line at least. */
/** The deepest a raider bows as he jumps out of reach: his eyes stay on the men he left. */
const LOOKS_UP = 0.65;
/** The share of a reach's bow that a raider puts into a fake. */
const FAKES = 0.15;
/** Metres a defender keeps between his feet as he shuffles sideways, and the speeds from which he starts to cross them and does so freely. */
const SIDESTEPS = [0.34, 3.5, 5] as const;
const HALTS = 0.14, STOOPS = 1, LEVEL = 1.5, DRIVEN = 0.3, ARCHES = 0.12;
/** Metres that a feint plants the near foot out towards the man it is shown to. */
const JABS = 0.42;
/** Share of long dodges that he turns through; the rest push off a planted foot. */
const SPINS = 0.33;
/** Seconds of his way ahead of the hips a foot comes down while the other is left behind, whatever the clip says. */
const OVERTAKES = 0.08;
const OVERTAKERS: ReadonlySet<Act> = new Set(['move', 'strike']);
/** The lean at which a raider scrambles out of a pile. */
const SCRAMBLES = 1.2;
/** Leg lengths ahead of his hips that a man who drives himself up off the mat puts his foot, and behind them that he leaves it; the hip heights between which he no longer needs to; how far behind them the other foot pushes, how many metres its heel is up, and how far he tips his hips forward. */
const LUNGES = [0.34, 0.3, 0.7, 0.92, 0.38, 0.1, 0.75] as const;
/** Metres within which a fight stirs a man who is out of play. */
const LOOKS_ON = 4;
/** How much of the bar his side must still have for a man beside the court to cheer them on in a hold. */
const LOSES_HEART = 0.3;
/** Seconds of that before the last of them throws his hands up, and the most he goes on once it is over. */
const DREADS = [0.5, 1.2] as const;
/** Seconds a man keeps his hands to his head, shortest and longest, and how long they stay down before he does it again. */
const GRIEVES = [1, 1.5, 2.2] as const;
/** The most a man is spun round on the mat as the raider throws him off, in radians, and the seconds it takes. */
const SPINS_OFF = [1.3, 0.4] as const;
/** How far behind his hip the foot of a man's drawn-up leg lies, least and most, and how far beside it, in leg lengths, and how much his knee turns out. */
const DRAWS = [0.55, 0.78, 0.16, 0.25] as const;
/** Seconds from which a shaken-off man's hand slides, and by which it is off, and how far from his shoulder he still reaches the ankle. */
const SLIPS = [0.15, 0.5, 1] as const;
/** Seconds in which a man who takes hold on his feet goes down with his grip. */
const SINKS_IN = 0.2;
/** How fast a man goes down with his grip against how fast he was filmed, and the seconds over which that limit is lifted. */
const HASTES = [1.05, 0.3, 0.6] as const;
/** How far back a man's trunk may lean while he celebrates, in radians. */
const ROARS_BACK = 0.08;
/** The lean at which a diving man's front leg starts to follow the rest of him, and at which it has. */
const DRIVEN_TO = [0.95, 1.35] as const;
/** How hard a dive that runs into the raider without taking him rocks him. */
const BRUSHED = 2.2;
/** What a man does as the raider flies over: metres at which he ducks, and at which he snatches at him, how far he sinks and folds, and seconds he takes to see it at least and at most. */
const OVERHEAD = { ducks: [1.6, 1.15], snatches: [3.2, 2.2], sinks: 0.2, folds: 0.4, sees: [0.03, 0.13] } as const;
const SEES_LEAPS: ReadonlySet<Act> = new Set(['move', 'feint', 'stagger', 'rise', 'dejected']);
/** A leap that passes within so many metres of a man clips him, how hard, and how fast it throws him aside. */
const CLIPS = [0.65, 1.3, 5] as const;
/** Stamina under which a dodge covers too little ground to turn right round in. */
const DIZZY = 0.5;
/** How far he tips forward before a dive opens his legs, and when his pushing foot leaves the mat. */
/** Radians a diver has tipped over as he takes off and as he comes down, hands and chest first, and how fast he is falling by then. */
const TIPS_FROM = 1.05, TIPS_TO = 1.7, PLUMMETS = 1.3;
const LAUNCHES = [0.95, 1.3] as const, SHOVES_OFF = [0.05, 0.2] as const, COMMITS = 0.05;
/** How far a straight leg keeps its heel above the line of the thigh. */
const SOFT = 0.12;
/** Radians a second at which a heel can come up. */
const PEELS = 6;
/** Metres from his spine to the side of a man that a holder clutches when he cannot reach round him. */
const NEAR_SIDE = 0.14;
/** How far his shoulders may be from the grip, in arm lengths, before the other man's chest can push him no further off it, and how high above it he bends down to. */
const HELD_BY = 0.8, STOOPS_TO = 0.55;
/** Metres the man he holds may haul him along in a picture. */
const HAULED_BY = 0.08;
/** Hands locked round a trunk: metres each is off the middle, how much one follows when the other cannot reach, metres one is over the other. */
const LOCKED = { off: 0.045, follows: 0.8, over: 0.03 } as const;
/** Where a holder's elbow can point (outward, up, ahead), tried when his hand ends up more than MISSES from its grip; the last choice is kept unless another is ELBOW_STAYS better. */
const POLES = [[0, -1, 0], [1, 0.6, 0], [1, 0, -1], [0, 1, 0], [1, -0.5, 1], [-0.6, -1, 0]] as const, MISSES = 0.08, ELBOW_STAYS = 0.22, ELBOW_HOLDS = 0.3, ELBOW_RESTS = 0.35, armP = new Float64Array(9), armG = new Float64Array(12);
/** How deep in the raider's trunk the straight way to the far grip runs, in metres, before a holder takes hold on the near side. */
const BARS = [0.03, 0.1] as const;
/** How far a raider's hips go from a diver, in metres, and how far he folds over them, in radians. */
const SHIES = 0.1, FOLDS_OVER = 0.34, SHY: ReadonlySet<Act> = new Set(['move', 'dodge', 'feint', 'strike']);
const NOSES = 0.26, HEELS = 0.55;
/** Seconds a man who missed lies flat after he lands, how long each leg takes to drop, and how long he takes to draw them up again. */
const SPLATS = 0.2, SLAPS = [0.075, 0.12], GATHERS = 0.24;
/** Height under which his feet have found the mat. */
const ALIGHTS = 0.035;
/** Seconds a feint keeps the reaching arm out before it is snatched back. */
const SHOWS = 0.11;
/** Metres from the line at which a held man stretches for it. */
const CLAWS = 1.5;
/** Metres between two hands about to close, and seconds they stay out after closing on nothing. */
const JAWS = 0.44, SNATCHES = 0.14;
/** Metres from the raider at which a man who is about to dive already has his hands out for him, in full and at all, how far, and how much sooner once a team-mate holds him. */
const PAWS = [0.9, 1.5, 1, 0.8] as const;
/** Seconds a man who missed on his feet keeps grabbing, when he starts to turn after the raider, and the radians he stays bent over. */
const CLUTCHES = 0.34, TURNS = 0.12, STAYS_LOW = 0.6, OVERSHOOTS = 0.38, HUGS = 0.42;
/** Seconds after a missed dive in which he still swipes at an ankle, how far off it may be and how far short he stays, in metres, and the seconds his arm takes. */
const SWIPES = { lasts: 0.36, near: 0.85, far: 1.15, short: 0.1, takes: 0.045, drops: 0.1 } as const;
/** Metres a man in his stride comes down at most to reach the mat. */
const SAGS = 0.05;
/** Metres from the nearest body in a pile at which a man begins to go down to it, and at which he has. */
const KNEELS_AT = [1.2, 0.6] as const;
/** Each way to press on a pile: how much he squats, how much he folds, and how far his far hand is on it. */
const HEAPS = [{ squats: 0, folds: 0.7, second: 1, kneels: 1 }, { squats: 0.1, folds: 1.4, second: 1, kneels: 0 }, { squats: 0, folds: 0.9, second: 1, kneels: 1 }] as const;
/** How near a tackler makes a raider raise his hands, and how far over his knees he bends. */
const WARDS_AT = 2.8, WARDS_BENT = 0.45;
/** Metres that the bones of a holder's leg keep from the middle of the head under him. */
const HEADROOM = 0.19;
/** When the raid is decided a man who is low comes up no faster than this, in metres a second, for these seconds at least; and the hips' height he may have at once. */
const CLIMBS = { least: 0.1, speed: 1.7, from: 0.35 } as const;
/** Seconds in which half of a full lunge is gone once a man straightens out of it. */
const UNWINDS = 0.26, UNWINDING: ReadonlySet<Act> = new Set(['move', 'celebrate', 'dejected', 'watch']);
/** Height of a knee that a man kneels on. */
const KNEE = 0.07;
/** Radians a knee may point away from the toes under it. */
const TOES = 0.05;
const TOED: ReadonlySet<Act> = new Set<Act>(['ready', 'watch', 'bench', 'dejected', 'celebrate', 'move', 'feint']);
/** How far out a lowered arm hangs so that it lies on the ribs instead of in them. */
const RIBS = 0.16;
/** A sliding foot is kept this far off the mat. */
const CLEAR = 0.04;
/** Metres a held man's lower foot may skim over the mat. */
const SKIMS = 0.025;
/** Metres a holder is dragged off a foot before he steps after it. */
const TRAILS_BY = 0.17;
/** Seconds of that step. */
const TREADS = 0.14;
/** Metres from the mat to the bone of a knee that lies on it. */
const KNEELS = 0.062;

const MADE_OF = [Body, Gait, Nerve, Bearing, Flesh, Steps, Rest];
export class Actor {
  readonly body: Body;
  readonly index: number;
  private readonly db: MotionDb;
  private readonly rng: Random;
  private readonly seed: number;

  act: Act = 'ready';
  private actTime = 1e9;
  private fresh = true;
  clip: Clip;
  mirror = 0;
  /** Frames into the clip. */
  time = 0;
  private overlay: Clip;
  private overlayTime = 0;
  private overlayMirror = 0;
  private overlayWeight = 0;
  private overlayGoal = 0;
  private readonly used: Float32Array;
  private uses = 1;

  x = 0;
  z = 0;
  private vx = 0;
  private vz = 0;
  private ax = 0;
  private az = 0;
  private theta = 0;
  private turn = 0;
  private facing = 0;
  private facingFree = 0;
  private searchIn = 0;
  private rate = 1;
  private stride = 1;
  private skew = 0;

  private readonly want = new Float64Array(JOINTS * 4);
  private readonly wantHips = new Float64Array(3);
  readonly now = new Float64Array(JOINTS * 4);
  readonly nowHips = new Float64Array(3);
  private readonly before = new Float64Array(JOINTS * 4);
  private readonly beforeHips = new Float64Array(3);
  private beforeDt = 0;
  private readonly offRot = new Float64Array(JOINTS * 3);
  private readonly offRotVel = new Float64Array(JOINTS * 3);
  private readonly offHips = new Float64Array(3);
  private readonly offHipsVel = new Float64Array(3);
  private halflife = 0.1;
  /** The least half-life of the blend out of a lunge, by how far over he was. */
  private unwinds = 0;
  /** Is he still on his way up from where the end of the raid found him? */
  private climbing = true;

  private readonly locked = new Uint8Array(2);
  private readonly barred = new Uint8Array(2);
  /** Planted feet that the leg can no longer reach. */
  private readonly strained = new Uint8Array(2);
  /** Seconds before a foot that could not reach its hold on the mat tries again. */
  private readonly tired = new Float64Array(2);
  private readonly lock = new Float64Array(4);
  /** Where the clip alone had the feet last frame. */
  private readonly bare = new Float64Array(4);
  private readonly slip = new Float64Array(6);
  private readonly slipVel = new Float64Array(6);
  private readonly foot = new Float64Array(6);
  private readonly footOlder = new Float64Array(6);
  private readonly footBefore = new Float64Array(6);
  private readonly step = new Float64Array(2);

  readonly nerve: Nerve;
  private readonly temper: Temper;
  private readonly carriage: Bearing;
  private readonly rest = new Rest();
  readonly flesh: Flesh;
  /** This holder's grip in the pile, and his place round the raider as an angle in the court plane. */
  role: Role | null = null;
  /** The man he has hold of, or -1. */
  holds = -1;
  ring = 0;
  /** How far his hold has come to rest since the raider was beaten. */
  private atRest = 0;
  /** Where each hand meets a neighbour's, and how firmly. */
  readonly clasp = new Float64Array(8);
  /** How far down on the mat the hold has taken him: 0 on his feet, 1 on hands and knees. */
  low = 0;
  private actBefore: Act = 'ready';
  private readonly press = new Float64Array(2);
  /** How deep he stood in others last frame. */
  private squeeze = 0;
  private jostledAt = -9;
  /** How far the body stands from where the simulation has it: a planted hand or foot, or a place in the pile, outranks the root. */
  private driftX = 0;
  private driftZ = 0;
  private phase: RaidView['phase'] | null = null;
  private strayX = 0;
  private strayZ = 0;
  private rootX = 0;
  private rootZ = 0;
  private prop = -1;
  private readonly anchor = new Float64Array(2);
  private spin = 0;
  /** Where the eyes are, when `gazing`. */
  readonly gaze = new Float32Array(3);
  gazing = false;

  private guarding = 0;
  private leanX = 0;
  private leanZ = 0;
  private coil = 0;
  /** The limb that is striking, which stays the one the act began with if the simulation only changes sides. */
  get limb(): Limb { return this.strikeFoot ? (this.strikeSide ? 'footR' : 'footL') : this.strikeSide ? 'handR' : 'handL'; }

  private lookYaw = 0;
  private lookPitch = 0;
  private lookPower = 0.92;
  private lookAt = -1;
  private lookFor = 0;
  private lookWeight = 1;
  private breathing = 0;
  private clock = 0;
  /** The clock of a struggle, which slow motion slows less than everything else. */
  private fight = 0;
  /** This athlete's flow of time against everyone's: a phantom step runs at full speed while the rest crawl. */
  private haste = 1;
  /** Seconds this athlete lived through in the last update. */
  tick = 0;

  private strikePart = -1;
  private readonly strikePoint = new Float64Array(3);
  private strikeWeight = 0;
  private strikeFrozen = 0;
  /** Radians by which he holds his trunk back from the captured lean. */
  private rears = 0;
  private strikeSide = 0;
  private strikeFoot = false;
  private readonly holdWeight = new Float64Array(2);
  leg = 0;
  private crossed = false;
  private holdSide = 1;
  /** 0 to 1 as he stands at ease on straight legs. */
  private upright = 0;
  private readonly neck: [number, number, number, number] = [...FIGHTS];
  private readonly hands: [Required<Hand>, Required<Hand>] = [{ curl: 0.4, spread: 0.3, thumb: 0.2, point: 0 }, { curl: 0.4, spread: 0.3, thumb: 0.2, point: 0 }];

  constructor(db: MotionDb, skel: Skeleton, index: number, seed: number) {
    this.db = db;
    this.index = index;
    this.body = new Body(db, skel);
    this.gait = new Gait(db);
    this.rng = new Random(index + 11 + seed * 131);
    this.seed = this.rng.next();
    this.nerve = new Nerve(this.rng, this.seed, this.index);
    this.temper = skel.temper ?? 'serious';
    this.carriage = new Bearing(this.temper, this.seed);
    this.flesh = new Flesh(this.body.scale);
    this.used = new Float32Array(db.clips.length);
    this.clip = db.byAct.get('ready')![0];
    this.overlay = this.clip;
    this.breathing = this.rng.next() * 6;
    this.mirror = this.rng.next() < 0.5 ? 1 : 0;
    this.time = this.rng.next() * 100;
    fractions(this, ...Object.values(this).filter((v) => MADE_OF.some((part) => v instanceof part)));
  }

  private clips(act: string) { return this.db.byAct.get(act) ?? []; }

  private pick(act: string, score: (c: Clip, mirror: number) => number): Clip {
    let best = Infinity, clip = this.clip, side = 0;
    for (const c of this.clips(act)) for (let m = 0; m < 2; m++) {
      const recent = this.used[c.id] ? 1.6 / (1 + (this.uses - this.used[c.id]) * 0.8) : 0;
      const s = score(c, m) + recent + this.rng.next() * 0.5;
      if (s < best) { best = s; clip = c; side = m; }
    }
    this.used[clip.id] = this.uses++;
    this.mirror = side;
    return clip;
  }

  /** Whether he is on his feet and going about, not in the middle of a move. */
  private get afoot() { return this.striding || this.clip.act === 'loco'; }

  /** The captured pose so many frames ago. */
  private draw(ago: number, rot: Float64Array, hips: Float64Array) {
    if (this.striding) this.gait.sample(ago / FPS, rot, hips); else this.db.sample(this.clip, Math.max(0, this.time - ago), this.mirror, rot, hips);
  }

  /** Runs in whole strides. */
  private run(lvx: number, lvz: number, dt: number) {
    const { gait, foot, body: b } = this, k = b.legScale, s = Math.sin(this.theta), c = Math.cos(this.theta);
    if (!this.striding) {
      this.striding = this.fresh = true;
      this.halflife = lerp(0.18, 0.1, smooth(b.p[1] / b.scale, 0.45, 0.65));
      for (let e = 0; e < 2; e++) { const x = foot[e * 3] - this.x, z = foot[e * 3 + 2] - this.z; stood[e * 2] = (x * c - z * s) / k; stood[e * 2 + 1] = (x * s + z * c) / k; }
      gait.start(lvx / k, lvz / k, stood);
    } else gait.update(lvx / k, lvz / k, dt);
    this.clip = gait.main; this.time = gait.frame; this.mirror = 0;
    this.rate = 1; this.stride = gait.stretch; this.skew = 0;
    this.facing = this.theta;
  }
  private striding = false;
  private halted = 0;
  private readonly gait: Gait;

  /** Stands on guard in one long captured take, and takes up another when it runs out. */
  private guard(dt: number) {
    const { foot, body: b, db } = this, k = b.legScale, s = Math.sin(this.theta), c = Math.cos(this.theta), at = this.watching;
    this.time += dt * FPS;
    this.rate = this.stride = 1; this.skew = 0;
    this.facing = this.theta;
    if (at && this.clip === at.clip && this.time < at.to) return;
    let best = Infinity;
    for (const w of db.stands) for (let i = 0; i < 3; i++) {
      const t = this.rng.range(w.from, Math.max(w.from, w.to - 30)), m = this.rng.next() < 0.5 ? 1 : 0, a = (w.clip.at + Math.round(t)) * 6;
      let far = this.rng.next() * 0.15 + (w === at ? 0.15 : 0);
      for (let e = 0; e < 2; e++) {
        const o = a + (m ? 1 - e : e) * 3, x = foot[e * 3] - this.x, z = foot[e * 3 + 2] - this.z;
        far += hypot((x * c - z * s) / k - db.toes[o] * (m ? -1 : 1), (x * s + z * c) / k - db.toes[o + 2]);
      }
      if (far >= best) continue;
      best = far; this.watching = w; this.play(w.clip, t, 0.16); this.mirror = m;
    }
  }
  private watching: Stretch | undefined;

  private play(clip: Clip, time: number, halflife: number) {
    this.striding = false;
    this.clip = clip;
    this.time = time;
    this.halflife = halflife;
    this.fresh = true;
  }

  private bearing(p: PlayerView) { return Math.atan2(p.dirX, p.dirZ); }

  /** A man about to dive turns with the raider until he goes. One who has caught his balance after a miss turns to the raider and stands on guard again, though the simulation still holds him. */
  private regain(raid: RaidView, p: PlayerView): PlayerView {
    if (p.act !== 'whiff') {
      this.regained = false;
      if (OUTCOME.has(p.act) && this.finishing >= 0) {
        if (this.finishing + p.actTime < FINISHES) return { ...p, act: 'whiff', actTime: this.finishing + p.actTime, actSpan: FINISHES };
        this.finishing = -1;
      } else this.finishing = p.act === 'tackle' && !p.raider && this.body.p[1] < UNDER_WAY * this.body.scale ? 0.001 : -1;
      const prey = p.act === 'windup' ? raid.players.find((q) => q.raider) : undefined;
      return prey ? { ...p, yaw: p.yaw + wrap(Math.atan2(prey.z - p.z, prey.x - p.x) - p.yaw) * smooth(p.actTime, 0, SIGHTS) } : p;
    }
    this.finishing = this.body.p[1] < UNDER_WAY * this.body.scale ? p.actTime : -1;
    if (this.act === 'whiff' && this.clip.act === 'whiff' && this.clip.style !== 'flat' && this.time > this.clip.n - 3 && p.actTime > this.actTime) this.regained = true;
    const foe = this.regained ? raid.players.find((q) => q.raider) : undefined;
    if (this.act === 'whiff' && p.actTime > this.actTime && this.clip.style !== 'flat' && p.actTime > TURNS) {
      const away = raid.players.find((q) => q.raider);
      if (away && !foe) return { ...p, yaw: Math.atan2(away.z - p.z, away.x - p.x) };
    }
    return foe ? { ...p, act: 'move', yaw: Math.atan2(foe.z - p.z, foe.x - p.x) } : p;
  }
  /** A defender who is touched on his feet staggers from it before he does anything else. */
  private reels(raid: RaidView, p: PlayerView): PlayerView {
    const thrown = this.thrownAs;
    this.thrownAs = p.act === 'stagger' && !p.raider ? p : undefined;
    if (thrown && OUTCOME.has(p.act) && thrown.actTime + p.actTime < thrown.actSpan) {
      this.thrownAs = thrown;
      return { ...p, act: 'stagger', actTime: thrown.actTime + p.actTime, actSpan: thrown.actSpan, dirX: thrown.dirX, dirZ: thrown.dirZ };
    }
    const since = this.felt - FELT;
    if (!p.touched || p.raider || p.act !== 'move' && p.act !== 'dodge' || raid.phase !== 'raid' || since < 0 || since >= TOTTERS || this.scrambling > 0.02 || this.body.p[1] < PUSHES_UP[0] * this.body.leg) return p;
    const by = raid.players.find((q) => q.raider), dx = by ? p.x - by.x : 0, dz = by ? p.z - by.z : 0, d = hypot(dx, dz) || 1;
    return { ...p, act: 'stagger', actTime: since, actSpan: TOTTERS, dirX: dx / d, dirZ: dz / d };
  }
  /** Nobody hurries a man who lies on his back after the raid: he stands up in his own time, also when the simulation has him on his feet. */
  private standsUp(raid: RaidView, p: PlayerView): PlayerView {
    const { standing } = this, slow = !p.raider && raid.phase !== 'raid';
    if (slow && p.act === 'rise' && this.act === 'rise' && this.rolling !== 0) {
      this.standing = p.actSpan;
      return { ...p, actSpan: p.actSpan * UNHURRIED };
    }
    this.standing = 0;
    if (!standing || !slow || !OUTCOME.has(p.act) || standing + p.actTime >= standing * UNHURRIED || hypot(p.vx, p.vz) > STROLL) return p;
    this.standing = standing;
    return { ...p, act: 'rise', actTime: standing + p.actTime, actSpan: standing * UNHURRIED };
  }
  /** A man on the bench steps back when a pile spills over the line to his feet, and returns to his place once it is clear. */
  private makesWay(p: PlayerView, others: readonly Actor[], dt: number): PlayerView {
    const w = this.wayOut;
    if (p.act !== 'bench') { w.fill(0); return p; }
    let x = 0, z = 0, near: number = MAKES_WAY.near;
    for (const o of others) {
      if (o === this || o.act === 'bench') continue;
      const q = o.body.p;
      for (const j of [J.hips, J.chest, J.head, J.calfL, J.calfR, J.footL, J.footR]) {
        const dx = p.x + w[0] - q[j * 3], dz = p.z + w[1] - q[j * 3 + 2], d = hypot(dx, dz);
        if (d < near) { near = d; x = dx / (d || 1); z = dz / (d || 1); }
      }
    }
    const far = hypot(w[0], w[1]), crowded = near < MAKES_WAY.near, pace = crowded ? MAKES_WAY.goes * smooth(near, MAKES_WAY.near, MAKES_WAY.near * 0.6) * smooth(far, MAKES_WAY.most, MAKES_WAY.most * 0.8) : 0;
    const back = crowded || far < 0.02 ? 0 : -MAKES_WAY.comes * smooth(far, 0, 0.3) / far, k = damp(MAKES_WAY.eases, dt);
    w[2] += (x * pace + w[0] * back - w[2]) * k; w[3] += (z * pace + w[1] * back - w[3]) * k;
    w[0] += w[2] * dt; w[1] += w[3] * dt;
    return far + hypot(w[2], w[3]) < 1e-3 ? p : { ...p, x: p.x + w[0], z: p.z + w[1], vx: p.vx + w[2], vz: p.vz + w[3] };
  }
  /** How far he stands from his place on the bench, and how fast he moves there. */
  private readonly wayOut = new Float64Array(4);
  /** The seconds that the simulation gives a man who is standing up slowly, 0 for anyone else. */
  private standing = 0;
  /** The stagger he was in when the raid was decided: he finishes it before he shows what he thinks of the result. */
  private thrownAs: PlayerView | undefined;
  private regained = false;
  /** Seconds since his dive missed, for one who was in it when the raid was decided. */
  private finishing = -1;

  update(raid: RaidView, seen: PlayerView, others: readonly Actor[], shared: number) {
    const p = this.makesWay(this.standsUp(raid, this.reels(raid, this.regain(raid, seen))), others, shared);
    this.real = clamp(raid.tick - this.seenTick, 1, 3) / 60;
    const gone = p.actTime - this.actTime, own = p.act === this.act && p.actTime > 0 && gone >= 0 && gone < 0.1 ? gone : Math.min(shared * this.haste, Math.max(shared, this.real));
    this.caught = p.act === 'struggle' ? this.caught + this.real : 0;
    const dt = own > 0 && this.caught > 0 && this.caught < GIVES[1] ? Math.max(own, this.real * GIVES[0]) : own;
    this.tore += dt; this.ripped += dt;
    this.tick = dt;
    if (shared > 1e-4 && p.act === this.act && gone > 0) this.haste = clamp(own / shared, 0.02, 30);
    const jumped = this.drifts(raid, p, others, dt, shared);
    this.changes(raid, p, others, dt, jumped);
    this.settleRoot(p, others, dt);
    const watched = p.raider ? undefined : others.find((o) => raid.players[o.index]?.raider)?.nerve;
    this.nerve.eased = this.roused > 0 ? this.overlayWeight : 0;
    this.nerve.update(raid, p, watched, this.flinch(p, dt), hypot(p.vx, p.vz));
    this.frights(raid, p, dt);
    this.advance(raid, p, others, dt);

    this.draw(0, this.want, this.wantHips);
    this.blendOverlay(dt);
    this.toWorld();
    this.inertialise(dt, jumped);
    this.solve(raid, p, others, dt, jumped, shared);
  }

  /** Follows the man in the simulation: where he is, how fast he goes and turns. Returns whether he was put somewhere else. */
  private drifts(raid: RaidView, p: PlayerView, others: readonly Actor[], dt: number, shared: number): boolean {
    const rootTheta = this.stance(p, dt) + this.turnsIn(raid, p, others, dt);
    const jumped = hypot(p.x - this.rootX, p.z - this.rootZ) > 1.5 || this.actTime === 1e9 || ((raid.phase === 'intro' || raid.phase === 'over' && p.actTime < this.actTime) && this.phase !== null && this.phase !== raid.phase);
    this.phase = raid.phase;
    if (!jumped && SHOVABLE.has(p.act)) {
      const x = p.x - this.rootX - p.vx * shared, z = p.z - this.rootZ - p.vz * shared, l = hypot(x, z), k = Math.max(0, 1 - (NUDGES * Math.min(1, shared * 60)) / (l || 1));
      this.driftX -= x * k; this.driftZ -= z * k;
    }
    this.rootX = p.x; this.rootZ = p.z;
    if (jumped) { this.driftX = this.driftZ = 0; this.heft.fill(0); this.going[0] = p.vx; this.going[1] = p.vz; this.aim[0] = p.x; this.aim[1] = p.z; }
    this.clock += dt;
    this.fight += (dt > 0 && !raid.still ? Math.max(dt, FIGHTS_ON * clamp(raid.tick - this.seenTick, 1, 3) / 60) : dt) * (p.act === 'pinned' ? lerp(1, GIVES_UP[1], smooth(p.actTime, 0, GIVES_UP[0])) : lerp(1, lerp(BURSTS.rests, BURSTS.goes, this.burst), smooth(this.low, 0.6, 1)));
    this.heaves(raid, p, others, dt);
    if (p.act === 'hold' && this.holds >= 0 && others[this.holds]) this.fight = others[this.holds].fight;
    if (jumped) { this.vx = p.vx; this.vz = p.vz; this.theta = rootTheta; this.facing = rootTheta; this.locked.fill(0); this.slip.fill(0); this.slipVel.fill(0); }
    if (dt > 1e-5) {
      const k = damp(0.035, dt);
      this.ax += ((p.vx - this.vx) / dt - this.ax) * k;
      this.az += ((p.vz - this.vz) / dt - this.az) * k;
      this.turn += (wrap(rootTheta - this.theta) / dt - this.turn) * damp(0.05, dt);
    }
    this.vx = p.vx; this.vz = p.vz; this.theta = rootTheta;
    return jumped;
  }

  /** Takes up a new act when the man does, and how far down he is in it. */
  private changes(raid: RaidView, p: PlayerView, others: readonly Actor[], dt: number, jumped: boolean) {
    const flying = this.act === 'leap' && p.act === 'dodge' && this.height > 0.02;
    const changed = !flying && (p.act !== this.act || p.actTime < this.actTime - 0.03 || (p.act === 'strike' && this.strikeFoot !== p.limb.startsWith('foot') && this.strikeWeight < 0.3));
    const was = this.act;
    if (changed || jumped) {
      this.act = p.act;
      this.switched = this.reseat = true;
      this.enter(raid, p, others, was);
    }
    this.actTime = p.actTime;
    this.sinking = raid.low < 0.01 ? 0 : this.sinking > STAYS_UP[2] ? this.sinking + clamp(raid.low * lerp(1, STAYS_UP[4], smooth(raid.struggle, STAYS_UP[0], STAYS_UP[1])) - this.sinking, -STAYS_UP[5] * dt, STAYS_UP[3] * dt) : Math.min(raid.low, this.sinking + dt * STAYS_UP[3] * lerp(KEELS_IN[0], KEELS_IN[1], smooth(this.sinking, 0, 0.5)) * (1 - smooth(raid.struggle, STAYS_UP[0], STAYS_UP[1])));
    this.low = p.raider || p.act === 'hold' ? this.sinking : 0;
    this.pinners = 0;
    if (p.raider) for (const q of raid.players) if (q.act === 'hold') this.pinners++;
    this.seenTick = raid.tick;
  }

  /** The way the hips point: at the man he faces while he shuffles, along his path once he runs. */
  private stance(p: PlayerView, dt: number) {
    const face = Math.PI / 2 - p.yaw, speed = hypot(p.vx, p.vz), free = p.act === 'move' || p.act === 'feint';
    const off = speed > 0.3 ? wrap(Math.atan2(p.vx, p.vz) - face) : 0, side = Math.abs(off) > 2.4 && Math.abs(this.twist) > 0.2 ? Math.sign(this.twist) : Math.sign(off);
    const strolls = p.act === 'watch' && Math.abs(off) < 2.4;
    const drives = p.raider ? Math.min(1, this.scrambling * 2) : 0;
    const goal = free ? side * Math.min(Math.abs(off), 1.7) * smooth(speed, lerp(1.4, 0.2, drives), lerp(3, 0.9, drives)) : strolls ? side * Math.min(Math.abs(off), 1.4) * smooth(speed, 0.5, 1) : 0;
    const step = wrap(goal - this.twist) * damp(free ? lerp(0.07, 0.03, drives) : strolls ? 0.12 : 0.05, dt);
    this.twist += clamp(step, -9 * dt, 9 * dt);
    const way = wrap(face + this.twist);
    const chases = p.act === 'whiff' && this.act === 'whiff' && this.clip.style !== 'flat';
    const springs = p.act === 'dodge' && !p.raider;
    if (!free && !chases && !springs || this.actTime === 1e9) return (this.pointed = way);
    const short = wrap(way - this.pointed), most = (this.height > 0.02 || chases || springs ? TWISTS : PIVOTS) * dt;
    return (this.pointed = wrap(this.pointed + clamp(short, -most, most)));
  }

  /** He comes at the raider off his feet, too low to hold him by anything but the legs. */
  get diving(): boolean { return (this.act === 'tackle' || this.act === 'hold') && this.clip.take === FLAT_DIVE; }

  private pointed = 0;
  /** Seconds he has been in their hands, by the clock on the wall. */
  private caught = 0;
  private readonly knock = new Float64Array(2);
  private readonly knockVel = new Float64Array(2);
  private readonly flung = new Float64Array(2);
  private landed = 0;
  /** Metres he moved in the last picture. */
  private gone = 0;

  /** Metres he has moved down the raider's back to keep off his head. */
  private offHead = 0;

  /** Where the body stands: the simulated root, plus what the pile or a planted limb asks for. */
  private settleRoot(p: PlayerView, others: readonly Actor[], dt: number) {
    const r = p.act === 'hold' && this.holds >= 0 ? others[this.holds] : undefined;
    this.atRest = r?.act === 'pinned' ? smooth(r.actTime, 0, GIVES_UP[0]) : 0;
    if (r && this.role) {
      const far = (lerp(STAND[this.role], MAT[this.role], this.low) + SPREADS * Math.max(0, r.pinners - 3) * this.low) * (this.body.scale + r.body.scale) * 0.5, k = damp(p.actTime < 0.3 ? 0.03 : 0.05, dt);
      const q = r.body.p, h = J.head * 3, ux = q[0] - q[h], uz = q[2] - q[h + 2], long = hypot(ux, uz) || 1;
      const short = this.role === 'high' && this.low > 0.5 ? OFF_HEAD.clear - ((this.leftAt[0] - q[h]) * ux + (this.leftAt[2] - q[h + 2]) * uz) / long : 0;
      this.offHead = clamp(this.offHead + clamp(short, -0.2, 0.2) * OFF_HEAD.pace * dt, 0, OFF_HEAD.most);
      const tx = r.x + Math.cos(this.ring) * far + this.press[0] + (ux / long) * this.offHead, tz = r.z + Math.sin(this.ring) * far + this.press[1] + (uz / long) * this.offHead;
      const offX = tx - p.x - this.driftX, offZ = tz - p.z - this.driftZ, settles = k * Math.max(0, 1 - (r.act === 'pinned' ? SITS : 0) / (hypot(offX, offZ) || 1));
      this.driftX += offX * settles; this.driftZ += offZ * settles;
      this.theta = Math.atan2(r.x - p.x - this.driftX, r.z - p.z - this.driftZ);
    } else {
      this.offHead = 0;
      const pace = Math.max(hypot(p.vx, p.vz), dt > 1e-4 && this.squeeze > 0 ? Math.min(14, hypot(p.x + this.driftX - this.x, p.z + this.driftZ - this.z) / dt) : 0);
      const w = this.nerve.weight, side = this.nerve.aside * w + this.shut, on = this.nerve.ahead * w + this.dart, s = Math.sin(this.theta), c = Math.cos(this.theta);
      const stay = p.act === 'rise' || p.act === 'down' ? 1 : 0, dx = this.press[0] + this.goes[0] + c * side + s * on - this.driftX * (1 - stay), dz = this.press[1] + this.goes[1] - s * side + c * on - this.driftZ * (1 - stay), l = hypot(dx, dz), fromX = this.driftX, fromZ = this.driftZ;
      if (l > 1e-6 && (p.act === 'rise' || settling(p) || !(LYING.has(p.act) && this.prop >= 0))) {
        const cheers = p.act === 'celebrate' && !this.striding && hypot(p.vx, p.vz) < STROLL;
        const k = Math.min(1, ((cheers ? ROOTED + GIVE * this.squeeze : p.act === 'blown' ? 5 : 0.35 + 0.4 * pace + l + (this.ringing || this.piling > 0.1 ? DARTS : 0) + GIVE * (stay ? 3 : 1) * this.squeeze + w * Math.min(1, l * 9)) * dt) / l);
        this.driftX += dx * k; this.driftZ += dz * k;
        if (settling(p)) { this.anchor[0] += dx * k; this.anchor[1] += dz * k; }
      }
      if (dt > 1e-4) { const f = damp(0.03, dt); this.strayX += ((this.driftX - fromX) / dt - this.strayX) * f; this.strayZ += ((this.driftZ - fromZ) / dt - this.strayZ) * f; }
    }
    this.driftX += this.flung[0] * dt; this.driftZ += this.flung[1] * dt;
    for (let k = 0; k < 2; k++) this.flung[k] *= p.act === 'rise' ? 1 - damp(BLOWN_BACK.dies, dt) : 0;
    for (let k = 0; k < 2; k++) spring(this.knock, this.knockVel, k, p.raider ? 0.13 : 0.18, this.flinch(p, dt));
    const toX = p.x + this.driftX + this.knock[0] - this.x, toZ = p.z + this.driftZ + this.knock[1] - this.z, far = hypot(toX, toZ);
    const most = r && this.act === 'hold' && p.actTime < ENTERS[2] ? Math.max(ENTERS[0], this.gone + ENTERS[1]) * this.real * 60 : far;
    if (far > most) { this.driftX -= toX * (1 - most / far); this.driftZ -= toZ * (1 - most / far); }
    this.gone = Math.min(far, most);
    this.x = p.x + this.driftX + this.knock[0]; this.z = p.z + this.driftZ + this.knock[1];
    this.haul(p, dt);
  }

  /** A body has weight: it gathers and loses speed no faster than legs can push it, a hand's breadth behind the simulation at most. */
  private haul(p: PlayerView, dt: number) {
    const { heft, going } = this;
    if (dt < 1e-4) { this.x += heft[0]; this.z += heft[1]; return; }
    if (!HAULS.has(p.act) || !p.onMat) {
      const k = 1 - damp(0.04, dt);
      heft[0] *= k; heft[1] *= k; going[0] = p.vx; going[1] = p.vz;
    } else {
      let ax = -PULL * PULL * heft[0] + 2 * PULL * (p.vx + this.strayX - going[0]), az = -PULL * PULL * heft[1] + 2 * PULL * (p.vz + this.strayZ - going[1]);
      const a = hypot(ax, az), most = Math.min(1, THRUST / (a || 1));
      ax *= most; az *= most;
      going[0] += ax * dt; going[1] += az * dt;
      heft[0] += going[0] * dt - (this.x - this.aim[0]); heft[1] += going[1] * dt - (this.z - this.aim[1]);
      const l = hypot(heft[0], heft[1]), k = Math.min(1, TRAILS / (l || 1));
      heft[0] *= k; heft[1] *= k;
    }
    this.aim[0] = this.x; this.aim[1] = this.z;
    this.x += heft[0]; this.z += heft[1];
  }
  /** Metres the body is from where it is wanted, its own speed, and where it was wanted a frame ago. */
  private readonly heft = new Float64Array(2);
  private readonly going = new Float64Array(2);
  private readonly aim = new Float64Array(2);

  /** Blows, bumps and near misses that reach this body in this frame. */
  /** Seconds since the raider's hand landed on him. */
  private felt = 0;

  /** The one who is touched flinches in real time, while the rest of the picture hangs. */
  private flinch(p: PlayerView, dt: number): number {
    return dt > 0 && p.touched && this.felt < FLINCHES ? Math.max(dt, this.real) : dt;
  }

  /** The men whose weight he has already taken. */
  private readonly felled = new Set<number>();

  /** Share of himself a man can put into his next tackle: one who has just been hit has to find his feet first. */
  private gathers(p: PlayerView) { return p.touched ? smooth(this.felt, REELS[0], REELS[1]) : 1; }

  /** Men whose dive has already run into him. */
  private readonly brushedBy = new Set<number>();
  /** Men whose leap has already clipped him. */
  private readonly vaulted = new Set<number>();

  private frights(raid: RaidView, p: PlayerView, dt: number) {
    const was = this.felt;
    this.felt = p.touched ? was + this.flinch(p, dt) : 0;
    const struck = was < FELT && this.felt >= FELT;
    if (dt <= 0 || !p.onMat || raid.phase !== 'raid') return;
    for (const o of raid.players) {
      if (o.act !== 'hold') this.felled.delete(o.id);
      if (o.act !== 'whiff') this.brushedBy.delete(o.id);
      if (o.act !== 'leap' && o.y <= 0) this.vaulted.delete(o.id);
      if (o.id === p.id || !o.onMat) continue;
      const dx = p.x - o.x, dz = p.z - o.z, d = hypot(dx, dz) || 1;
      if (d > (o.act === 'burst' ? BLOWN_BACK.reach : 2.4)) continue;
      if (struck && o.raider) { this.nerve.hit(dx / d, dz / d, p.act === 'dodge' ? 0.9 : p.act === 'move' ? REELED : 2, false); if (STEPPING.has(p.act) || p.act === 'dodge') this.nerve.sting(dx / d, dz / d, o.limb.endsWith('R') ? 1 : -1); const k = p.act === 'move' ? KNOCKS * 0.4 : KNOCKS; this.knockVel[0] += (dx / d) * k; this.knockVel[1] += (dz / d) * k; }
      const fresh = o.actTime < dt * 1.5, foe = o.side !== p.side;
      if (foe && o.act === 'strike' && o.actTime >= Math.max(0.06, o.actHit) && o.actTime - dt < Math.max(0.06, o.actHit) && p.act === 'move') this.nerve.hit(dx / d, dz / d, (2.4 + o.charge) * smooth(d, 2.4, 0.9), true);
      else if (foe && o.act === 'whiff' && fresh && p.act !== 'struggle') {
        const near = smooth(d, 2.4, 1);
        this.nerve.hit(dx / d, dz / d, 1.6 * near, true);
        if (p.raider && near > 0.1) { this.alarm = Math.max(this.alarm, near); this.lookAt = o.id; this.lookFor = MARKS; this.marking = true; }
      }
      else if (foe && o.act === 'leap' && o.actTime > 0.08 && d < CLIPS[0] && !this.vaulted.has(o.id) && !LYING.has(p.act)) {
        const v = hypot(o.vx, o.vz) || 1, aside = o.vx * dz - o.vz * dx > 0 ? 1 : -1, x = dx / d * 0.5 - o.vz / v * aside, z = dz / d * 0.5 + o.vx / v * aside, l = hypot(x, z) || 1;
        this.vaulted.add(o.id); this.nerve.slam(x / l, z / l, CLIPS[1]);
        this.knockVel[0] += (x / l) * CLIPS[2]; this.knockVel[1] += (z / l) * CLIPS[2];
      }
      else if (foe && o.act === 'burst' && fresh) {
        const near = smooth(d, BLOWN_BACK.reach, 0.8);
        this.whip[0] = dx / d; this.whip[1] = dz / d; this.whip[2] = smooth(d, LASHBACK.reach[0], LASHBACK.reach[1]) * smooth(this.body.p[1] / this.body.leg, LASHBACK.hips[0], LASHBACK.hips[1]); this.whipped = 0;
        if (near > 0 && p.act !== 'stagger' && !LYING.has(p.act)) {
          this.nerve.slam(dx / d, dz / d, BLOWN_BACK.slam * near);
          this.knockVel[0] += (dx / d) * BLOWN_BACK.push * near; this.knockVel[1] += (dz / d) * BLOWN_BACK.push * near;
        } else {
          this.nerve.hit(dx / d, dz / d, 2.6 * near, false);
          if (p.act === 'rise') { const ax = this.x - o.x, az = this.z - o.z, l = hypot(ax, az) || 1; this.flung[0] = (ax / l) * BLOWN_BACK.slide * near; this.flung[1] = (az / l) * BLOWN_BACK.slide * near; }
        }
      }
      else if (o.act === 'hold' && (p.act === 'struggle' || p.act === 'pinned') && fresh && !this.felled.has(o.id)) { this.felled.add(o.id); this.nerve.slam(o.dirX, o.dirZ, SLAMS[o.tackle] * (1 - 0.8 * this.low)); this.crash[0] = o.dirX; this.crash[1] = o.dirZ; this.crash[2] = CRASHES[o.tackle === 'block' || o.tackle === 'dash' || o.dirX * Math.sin(this.theta) + o.dirZ * Math.cos(this.theta) < 0.5 ? 'back' : 'over'] * (1 - 0.7 * this.low); this.crashed = 0; }
      else if (d < 0.75 && (p.act === 'move' || p.act === 'feint')) {
        const close = ((o.vx - p.vx) * dx + (o.vz - p.vz) * dz) / d;
        if (close > 1.2) this.nerve.hit(dx / d, dz / d, Math.min(1.2, close * 0.25) * dt * 12, false);
      }
    }
  }

  private enter(raid: RaidView, p: PlayerView, others: readonly Actor[], was: Act) {
    this.overlayGoal = 0;
    this.strikePart = -1;
    this.unwinds = UNWINDS * Math.max((was === 'tackle' || was === 'whiff') && UNWINDING.has(p.act) ? smooth(this.body.pitch(this.theta), 0.35, 1) : 0, p.act === 'celebrate' || p.act === 'dejected' ? smooth(this.body.p[1] / this.body.scale, 0.75, 0.55) : 0);
    this.strikeFrozen = 0;
    const speed = hypot(p.vx, p.vz);
    const target = p.target >= 0 && p.target < others.length ? p.target : -1;
    this.facingFree = 0;
    if (was === 'hold') {
      this.driftX += this.closing[0] + this.shove[0]; this.driftZ += this.closing[1] + this.shove[1];
      this.closing.fill(0); this.shove.fill(0);
      this.flowsOn = 0;
    }
    if (this.dipped > 0 && was === 'tackle') { this.nowHips[1] -= this.dipped; this.beforeHips[1] -= this.dipped; this.dipped = 0; }
    switch (p.act) {
      case 'move':
      case 'feint':
        this.searchIn = 0;
        this.halflife = 0.1;
        this.dodged = was === 'dodge';
        if (was === 'struggle') { this.nerve.hit(p.dirX, p.dirZ, BOLTS, false); this.tore = 0; }
        if (p.act === 'feint' && was === 'strike') { this.overlay = this.clip; this.overlayMirror = this.mirror; this.overlayTime = Math.min(this.time, this.clip.hit); this.overlayGoal = this.overlayWeight = 1; }
        break;
      case 'ready': {
        const c = this.pick('ready', () => 0);
        this.play(c, this.rng.range(0, c.n * 0.7), 0.15);
        break;
      }
      case 'windup': {
        const c = this.pick(p.act, () => 0);
        this.overlay = c; this.overlayMirror = this.mirror; this.overlayTime = Math.max(0, c.hit - 8);
        this.overlayGoal = 1;
        if (speed < 0.6) this.play(c, Math.max(0, c.hit - 9), 0.07); else this.searchIn = 0;
        break;
      }
      case 'strike':
        for (let i = 0; i < raid.players.length; i++) if (raid.players[i].touched && i !== target) this.wereTouched.add(i);
        this.enterStrike(p, target);
        break;
      case 'dodge': {
        if (!p.raider) { this.searchIn = 0; this.halflife = 0.1; break; }
        const spin = p.actSpan > 0.4 && p.stamina >= DIZZY && was !== 'dodge' && this.rng.next() < SPINS, a = wrap(this.bearing(p) - this.theta);
        const c = this.pick('dodge', (k, m) => Math.abs(wrap(a - (m ? -k.dir : k.dir))) * 1.6 + ((k.style === 'spin') === spin ? 0 : 50));
        const own = this.mirror ? -c.dir : c.dir;
        this.facing = this.theta + clamp(wrap(a - own), -0.9, 0.9);
        this.facingFree = 1;
        this.play(c, Math.max(0, c.hit - 7), 0.06);
        break;
      }
      case 'leap': {
        this.facingFree = 1;
        this.facing = this.theta + clamp(wrap(this.bearing(p) - this.theta), -VEERS, VEERS);
        const c = this.pick('leap', () => 0);
        this.play(c, Math.max(0, c.hit - 14), 0.06);
        break;
      }
      case 'tackle': {
        const c = this.pick('tackle', (k) => (k.style !== p.tackle ? 50 : k.take === TURNS_AWAY ? 40 : 0));
        this.heading(p, 0);
        this.play(c, Math.max(0, c.hit - 6), 0.05);
        break;
      }
      case 'whiff': {
        this.falling = lerp(TOPPLES, DROPPING, smooth(this.tilt(), 0.8, 1.3));
        const last = this.clip, styles = this.tilt() > DIVES || this.stretched > 0.5 || p.actSpan > SPRAWLS ? ['flat'] : MISS[p.tackle];
        const c = this.pick('whiff', (k) => (!styles.includes(k.style) ? 50 : k.take === last.take ? -3 : 0));
        this.heading(p, 0);
        this.play(c, c.take === last.take ? Math.min(4, c.hit) : Math.max(0, c.hit - 9), 0.18);
        break;
      }
      case 'hold': {
        const style = this.role ?? 'waist', down = (shape: string) => others.filter((o) => o !== this && o.act === 'hold' && o.grapples === shape).length;
        this.grapples = style !== 'ankle' && down('lie') >= KNEELERS[0] && down('kneel') < KNEELERS[1] ? 'kneel' : 'lie';
        const tall = this.body.p[1] > FALLS_IN * this.body.leg, c = this.pick('hold', (k) => (k.style === style || style === 'high' && k.style === 'waist' ? 0 : 50) + (tall && k.take === LIES_OVER ? 20 : 0));
        this.play(c, this.rng.range(0, c.n * 0.5), lerp(style === 'ankle' ? 0.1 : 0.09, SINKS_IN, smooth(this.body.p[1] / this.body.leg, 0.35, 0.75)));
        this.holdSide = this.rng.next() < 0.5 ? -1 : 1;
        break;
      }
      case 'struggle': {
        const c = this.pick('struggle', () => 0);
        this.play(c, this.rng.range(0, c.n * 0.4), this.role === 'waist' || this.role === 'high' ? 0.24 : 0.12);
        break;
      }
      case 'burst': this.play(this.pick('burst', (k) => (k.take === JUMPS_UP ? 50 : 0)), 0, lerp(0.04, 0.1, this.low)); this.time = Math.max(0, this.clip.hit - lerp(5, 14, this.low)); break;
      case 'awaken': this.play(this.pick('awaken', () => 0), 0, 0.07); this.time = this.clip.hit - 12; break;
      case 'blown': {
        const power = clamp((p.actSpan - 0.4) / 0.6, 0, 1), like = BLOWN[power > 0.45 ? 1 : 0];
        const c = this.pick('blown', (k) => (like[k.style as keyof typeof like] ?? 2) + (others.some((o) => o !== this && o.act === 'blown' && o.clip === k) ? 3 : 0));
        const a = this.bearing(p);
        this.facing = hypot(p.dirX, p.dirZ) > 0.1 ? a - (this.mirror ? -c.dir : c.dir) : this.theta;
        this.facingFree = 1;
        this.spin = c.style === 'flat' && this.rng.next() < 0.3 + power * 0.5 ? (this.rng.next() < 0.5 ? -1 : 1) * this.rng.range(3.4, 6.3) * (0.4 + power * 0.6) : 0;
        this.play(c, 1, 0.045);
        const by = others.find((o) => o.act === 'strike' && raid.players[o.index].target === p.id) ?? others.find((o) => raid.players[o.index].raider);
        const at = by?.touching ?? -1;
        this.nerve.hit(p.dirX, p.dirZ, at === J.head ? 1 : at === J.hips || at >= J.thighL ? -1.5 : 2.2, false);
        break;
      }
      case 'stagger': {
        const a = wrap((hypot(p.dirX, p.dirZ) > 0.1 ? this.bearing(p) : Math.atan2(p.vx, p.vz)) - this.theta);
        const c = this.pick('stagger', (k, m) => Math.abs(wrap(a - (m ? -k.dir : k.dir))));
        this.play(c, Math.max(0, c.hit - 4), was === 'move' ? 0.11 : 0.05);
        if (was === 'hold') this.nerve.slam(p.dirX, p.dirZ, TORN_OFF); else if (was !== 'move') this.nerve.hit(p.dirX, p.dirZ, 1.4, false);
        this.savesOn = was === 'hold' && (this.seed * 5 + this.clock * 0.61) % 1 < SAVES.share ? (this.seed < 0.5 ? 0 : 1) : -1;
        if (was === 'hold') this.nerve.sting(p.dirX, p.dirZ, this.seed < 0.5 ? 1 : -1);
        break;
      }
      case 'down':
        if (was === 'blown') { this.facingFree = 1; break; }
        this.rolls = ROLLS.spills;
        this.rolling = !p.raider && was === 'hold' && this.nowHips[1] < ROLLS.from * this.body.scale && !this.supine() && (this.index * 0.618) % 1 < ROLLS.share ? this.clearSide(others) : 0;
        if (this.rolling) { this.rollFrom.set(this.now); this.rollFromHeight = this.nowHips[1]; }
        this.lie('down', this.rolling !== 0 || this.supine());
        break;
      case 'rise': {
        const kneels = was === 'hold' && this.grapples === 'kneel' && this.low > 0.5 || this.body.p[J.chest * 3 + 1] > STILL_UP * this.body.scale, shed = !p.raider && was === 'hold' && !kneels && !this.supine(), flung = shed && raid.phase === 'raid' && hypot(p.vx, p.vz) > ROLLS.flung && (this.index * 0.382) % 1 < ROLLS.flips;
        const rolls = flung || (shed && raid.phase !== 'raid' && (this.index * 0.618) % 1 < ROLLS.share);
        this.rolls = flung ? ROLLS.thrown[0] + ROLLS.thrown[1] * ((this.index * 0.618) % 1) : ROLLS.takes;
        this.rolling = !rolls ? 0 : flung ? this.rollsWith(p.vx, p.vz) : this.clearSide(others);
        if (rolls) { this.rollFrom.set(this.now); this.rollFromHeight = this.nowHips[1]; }
        this.lie(rolls ? 'down' : 'rise', !kneels && (rolls || this.supine()));
        if (kneels) this.time = this.upFrom(was === 'hold' ? this.leftAt[1] : this.nowHips[1]);
        break;
      }
      case 'pinned':
        if (this.clip.act === 'crawl' && this.clip.style === 'flat') this.facingFree = 1; else this.lie('pinned', false);
        break;
      case 'watch':
        if (speed > STROLL) this.searchIn = 0; else this.standEasy(p.intent, others);
        break;
      default: {
        if (p.act === 'dejected' && speed > STROLL || p.act === 'celebrate' && speed > RUNS_ON) { this.searchIn = 0; break; }
        if (p.act === 'celebrate' && this.roused > 0 && this.overlayWeight > 0.3) { this.mirror = this.overlayMirror; this.play(this.overlay, this.overlayTime, 0.16); break; }
        if (p.act === 'celebrate' && !p.raider && this.piling < 0.3 && raid.players.some((q) => q !== p && q.side === p.side && q.act !== 'bench')) { this.play(this.pick('ready', () => 0), 0, 0.12); break; }
        const c = this.pick(p.act, (k) => (k.act === 'bench' && k.style !== this.temper ? 50 : p.raider && k.act === 'celebrate' ? TRIUMPHS[this.temper][k.style] : 0));
        if (p.act === 'celebrate') { this.play(c, CHEERS[c.style][0], 0.16); break; }
        this.play(c, c.loop ? this.rng.range(0, c.n * 0.6) : 0, 0.18);
      }
    }
  }

  private enterStrike(p: PlayerView, target: number) {
    this.dashed = this.leads = this.rests = -1;
    this.strikeSide = p.limb.endsWith('L') ? 0 : 1;
    this.strikeFoot = p.limb.startsWith('foot');
    const dash = p.actHit < 0.02;
    const want = p.limb;
    const c = this.pick('strike', (k, m) => {
      const limb = m ? (k.limb.endsWith('L') ? `${k.limb.slice(0, -1)}R` : `${k.limb.slice(0, -1)}L`) : k.limb;
      let s = limb === want ? 0 : 50;
      const st = k.style;
      if (this.strikeFoot) return s + (st === 'low' ? 0 : 20);
      if (dash) s += st === 'lunge low' || st === 'flying' || st === 'whirl' ? 0 : st === 'lunge' || st === 'low lunge' ? 0.4 : 0.9;
      else if (st === 'flying' || st === 'whirl') s += 8;
      if (this.height > 0.1 || this.landed > 0) s += st.includes('low') ? 5 : 0;
      else if (!st.includes('low') && !dash) s += 0.8;
      if (!st.includes('lunge')) s += 0.4;
      return s;
    });
    this.facingFree = 1;
    this.play(c, Math.max(0, c.hit - (dash ? 4 : 5)), dash ? 0.05 : 0.055);
    this.strikePart = 0;
    this.strikeJoint = -1;
    this.strikeOn = target;
  }

  /** The joint of the other man that the strike is on, or -1. */
  get touching(): number { return this.strikeJoint < 0 ? -1 : (this.strikeFoot ? KICKED : TOUCHED)[this.strikeJoint][0]; }

  private heading(p: PlayerView, own: number) {
    this.facingFree = 1;
    this.facing = hypot(p.dirX, p.dirZ) > 0.1 ? this.bearing(p) - own : this.theta;
  }

  /** Radians between his trunk and upright. */
  private tilt() {
    const g = this.body.p, h = J.head * 3, up = g[h + 1] - g[1];
    return Math.acos(clamp(up / hypot(g[h] - g[0], up, g[h + 2] - g[2]), -1, 1));
  }

  /** Which way he rolls onto his back, 0 when he does not. */
  private rolling = 0;
  private rolls: number = ROLLS.takes;
  /** How he lay as he began to roll: he turns over as one piece and only then draws up his legs. */
  private readonly rollFrom = new Float64Array(JOINTS * 4);
  private rollFromHeight = 0;
  /** The way he rolls when he is thrown along (vx, vz). */
  private rollsWith(vx: number, vz: number): number {
    const g = this.body.p, h = J.head * 3;
    return vx * (g[h + 2] - g[2]) - vz * (g[h] - g[0]) > 0 ? 1 : -1;
  }
  /** A man in a roll, or on his back after one, lies level: a shoulder lower than the hips would be under the mat, and lift him off it. */
  private levels() {
    const rolls = this.turnsOver, onBack = this.clip.lie === 'supine' && (this.act === 'rise' || this.act === 'down');
    if (!rolls && !onBack) return;
    const b = this.body, { p } = b, c = J.chest * 3, x = p[c] - p[0], y = p[c + 1] - p[1], z = p[c + 2] - p[2], l = hypot(x, y, z) || 1, flat = hypot(x, z);
    const u = this.actTime / this.rolls, tips = -Math.atan2(y, flat) * (rolls ? smooth(u, 0, 0.2) : 1) * (onBack ? 1 : smooth(u, 1, 0.8));
    if (tips <= 0 || flat < 0.3 * l) return;
    qaxis(q0, 0, -z / flat, 0, x / flat, tips);
    b.swing(0, JOINTS, q0);
  }
  private get turnsOver() { return this.rolling !== 0 && (this.act === 'rise' || this.act === 'down') && this.actTime < this.rolls; }
  /** A man who rolls over folds his arms on his chest: one left out in front of him would prop him up in the air. */
  private tucks() {
    if (!this.turnsOver) return;
    const b = this.body, { p, g } = b, w = smooth(this.actTime, 0, 0.22 * this.rolls) * smooth(this.actTime, this.rolls, 0.7 * this.rolls), c = J.chest * 3;
    if (w < 0.01) return;
    const ahead = new Float64Array(3), aside = new Float64Array(3);
    qrot(ahead, 0, g, J.chest * 4, 0, 0, 1); qrot(aside, 0, g, J.chest * 4, 1, 0, 0);
    const down = [p[0] - p[c], p[1] - p[c + 1], p[2] - p[c + 2]].map((d) => d / (hypot(p[0] - p[c], p[1] - p[c + 1], p[2] - p[c + 2]) || 1));
    for (let e = 0; e < 2; e++) {
      const a = J.upperArmL + e * 4, h = (a + 2) * 3, m = e === 0 ? 1 : -1, at = (k: number) => lerp(p[h + k], p[c + k] + (ahead[k] * ARMS_IN[0] + aside[k] * m * ARMS_IN[1] + down[k]! * ARMS_IN[2]) * b.scale, w), to = (k: number) => down[k]! + aside[k] * m * 0.6;
      b.limb(a, at(0), Math.max(0.06, at(1)), at(2), to(0), to(1) + 0.8 * w, to(2), w, 0.99);
      b.human(a, a + 3);
    }
  }
  /** A man who rolls over draws his knees in and keeps his feet by the mat: straight legs would swing up through the air. */
  private foldsKnees() {
    if (!this.turnsOver) return;
    const b = this.body, { p, g } = b, w = smooth(this.actTime, 0, 0.25 * this.rolls) * smooth(this.actTime, this.rolls, 0.75 * this.rolls), c = J.chest * 3;
    if (w < 0.01) return;
    const x = p[0] - p[c], z = p[2] - p[c + 2], l = hypot(x, z) || 1, ahead = new Float64Array(3);
    qrot(ahead, 0, g, 0, 0, 0, 1);
    for (const a of [J.thighL, J.thighR]) {
      const f = (a + 2) * 3, k = (a === J.thighL) === this.rolling < 0 ? 0 : 1, far = KNEES_IN.drawn[k] * b.scale, high = KNEES_IN.high[k] * b.scale;
      b.limb(a, lerp(p[f], p[a * 3] + x / l * far, w), Math.min(p[f + 1], lerp(p[f + 1], high, w)), lerp(p[f + 2], p[a * 3 + 2] + z / l * far, w), ahead[0] + (p[a * 3] - p[0]) * 2, Math.max(0.15, ahead[1]), ahead[2] + (p[a * 3 + 2] - p[2]) * 2, w, 0.99);
      b.human(a, a + 3);
    }
  }
  /** The side of a lying man with more room to roll to: 1 turns him about the line from hips to head, -1 the other way. */
  private clearSide(others: readonly Actor[]): number {
    const g = this.body.p, h = J.head * 3, ax = g[h] - g[0], az = g[h + 2] - g[2], l = hypot(ax, az) || 1;
    let left = 0;
    for (const o of others) if (o !== this) { const dx = o.x - g[0], dz = o.z - g[2], d = hypot(dx, dz); if (d < 1.5) left += (dx * az - dz * ax) / l / (0.2 + d); }
    return left > 0 ? -1 : 1;
  }

  private supine() {
    qrot(v0, 0, this.body.g, J.chest * 4, 0, 0, 1);
    return v0[1] > 0;
  }

  /** Where in a get-up a man is who never went all the way down. */
  private upFrom(hips: number) {
    for (let k = 0; k < this.clip.n - 1; k++) { this.db.sample(this.clip, k, this.mirror, KNEELT.rot, KNEELT.hips); if (KNEELT.hips[1]! >= hips) return k; }
    return 0;
  }

  /** Starts a floor clip along the line the body already lies on. */
  /** Where the man in the clip rests in a squat half way up, this one goes on. */
  private hurriesUp(dt: number) {
    const { clip: c, db } = this, k = Math.min(c.n - 1, Math.floor(this.time)), ahead = Math.min(c.n - 1, k + RESTS_UP.sees), y = (n: number) => db.hips[(c.at + n) * 3 + 1]!;
    const rests = smooth(y(k), RESTS_UP.from[0], RESTS_UP.from[1]) * (1 - smooth((y(ahead) - y(k)) / RESTS_UP.sees, RESTS_UP.climbs / 2, RESTS_UP.climbs));
    this.time = Math.min(c.n - 1, this.time + dt * FPS * RESTS_UP.skips * rests);
  }
  /** A man pulled down to his knees by the one he holds trails his feet along the mat. */
  private trailsToes() {
    const b = this.body, w = this.role === 'ankle' ? 0 : smooth(this.low, 0.03, 0.1) * (1 - smooth(this.low, 0.45, 0.5)) * (1 - smooth(b.p[1] / b.scale, 0.58, 0.7));
    if (w < 0.01) return;
    for (let t = J.thighL; t <= J.thighR; t += 4) {
      const f = (t + 2) * 3, k = f + 3, rests = b.ankle + TOES_DRAG[0] * b.scale, over = b.p[f + 1] - rests;
      if (over <= 0) continue;
      b.limb(t, b.p[f], b.p[f + 1] - over * (1 - TOES_DRAG[1]) * w, b.p[f + 2], Math.sin(this.theta), -0.3, Math.cos(this.theta), 0);
      const tx = b.p[k] - b.p[f], ty = b.p[k + 1] - b.p[f + 1], tz = b.p[k + 2] - b.p[f + 2], l = hypot(tx, ty, tz) || 1e-6, least = b.toe - b.p[f + 1];
      if (ty < least) { const flat = hypot(tx, tz) || 1e-6, along = Math.sqrt(Math.max(0, l * l - least * least)) / flat; qbetween(q0, 0, tx / l, ty / l, tz / l, (tx * along) / l, least / l, (tz * along) / l); b.swing(t + 2, t + 4, q0); }
      b.human(t, t + 1);
    }
  }
  private lie(act: string, supine: boolean, longest = Infinity) {
    const g = this.body.p;
    const along = Math.atan2(g[J.head * 3] - g[0], g[J.head * 3 + 2] - g[2]);
    const c = this.pick(act, (k) => (k.lie === (supine ? 'supine' : 'prone') ? 0 : 20) + (k.n > longest ? 10 : 0));
    this.facing = along - (this.mirror ? -c.axis : c.axis);
    this.facingFree = 1;
    this.play(c, 0, act !== 'rise' ? 0.14 : supine ? SITS_UP : 0.1);
  }

  /** Which way he waits: at his ease while nothing happens, on his toes or clapping when it does, and not like the man beside him. */
  private standEasy(keen: number, others: readonly Actor[]) {
    this.tense = keen > (this.tense ? 0.35 : 0.55);
    const same = (k: Clip) => others.reduce((n, o) => n + (o !== this && o.act === 'watch' && o.clip === k ? 1.5 : 0), 0);
    const c = this.pick(!this.tense || this.rng.next() < (this.fretting ? 0 : OWN_WAY) ? 'bench' : this.rng.next() < CLAPS ? 'celebrate' : 'ready', (k) => same(k) + (k.act === 'bench' && k.style !== this.temper ? 50 : 0) + (k.act === 'celebrate' && k.style !== 'clap' ? 50 : 0));
    this.play(c, this.rng.range(0, c.n * 0.6), 0.22);
    this.easeIn = this.rng.range(3.5, 8);
  }
  /** He walks with his arms the way he had them while he stood. */
  private strollArms(dt: number) {
    if (this.overlayGoal === 0) {
      const stood = this.clip.act === 'bench';
      this.overlay = stood ? this.clip : this.clips('bench').find((k) => k.style === this.temper)!;
      this.overlayMirror = this.mirror;
      this.overlayTime = stood ? this.time : this.rng.range(0, this.overlay.n * 0.6);
      this.overlayGoal = 1;
    }
    this.overlayTime = Math.min(this.overlay.n - 1.05, this.overlayTime + dt * FPS);
  }
  private tense = false;
  /** From 0 at his ease to 1 when his raider is in trouble. */
  private peril = 0;
  private fretting = false;
  private frets(raid: RaidView, dt: number): boolean {
    const r = raid.phase === 'raid' ? raid.players.find((q) => q.raider) : undefined;
    const hot = !!r && (r.act === 'struggle' || raid.players.some((q) => q.side !== r.side && CHARGES.has(q.act) && hypot(q.x - r.x, q.z - r.z) < PERIL.near));
    this.peril = clamp(this.peril + (hot ? dt / lerp(PERIL.quick, PERIL.slow, this.seed) : -dt / PERIL.lasts), 0, 1);
    return this.peril > (this.fretting ? 0 : 0.99) && this.seed < 1 - PERIL.cool;
  }
  /** From 0 at his ease to 1 when the raider reaches for one of his team. */
  private readied = 0;
  private readies(raid: RaidView, p: PlayerView, dt: number): number {
    const r = p.raider || p.act !== 'move' ? undefined : raid.players.find((q) => q.raider), far = r && r.side !== p.side ? hypot(r.x - p.x, r.z - p.z) : 99;
    const hot = r?.act === 'strike' && far < TENSES.near && raid.players.some((q) => q.side === p.side && q.id !== p.id && hypot(r.x - q.x, r.z - q.z) < far);
    this.readied = clamp(this.readied + (hot ? dt / lerp(TENSES.quick, TENSES.slow, (this.seed * 7.3) % 1) : -dt / TENSES.lasts), 0, 1);
    return TENSES.sinks * smooth(this.readied, 0, 0.6) * (1 - 0.35 * smooth(far, 3, TENSES.near));
  }
  private restlessAt = -1;

  /** He stands another way every so often, never the way he stood before. */
  private restless(p: PlayerView, [least, most]: readonly [number, number]) {
    const turn = Math.floor(p.actTime / lerp(least, most, this.seed) + this.seed * 0.5);
    if (p.actTime < 0.1 || this.restlessAt < 0) this.restlessAt = turn;
    if (turn === this.restlessAt) return;
    this.restlessAt = turn;
    const own = this.clips(p.act).filter((k) => p.act !== 'bench' || k.style === this.temper), next = own[(own.indexOf(this.clip) + 1 + (own.length > 2 ? turn % (own.length - 1) : 0)) % own.length];
    if (next) this.play(next, this.time % next.n, 0.24);
  }

  /** Seconds before he shifts into another way of standing. */
  private easeIn = 0;

  private locomotion(p: PlayerView, dt: number, gait: 'guard' | 'sad' | 'walk') {
    const sad = gait === 'sad', walk = gait === 'walk';
    const db = this.db, s = Math.sin(this.theta), c = Math.cos(this.theta);
    const vx = p.vx + this.strayX, vz = p.vz + this.strayZ, lvx = vx * c - vz * s, lvz = vx * s + vz * c, speed = hypot(lvx, lvz);
    this.halted = speed > PULLS_UP ? 0 : this.halted + dt;
    if (gait === 'guard' && (this.striding ? this.halted < STAYS : speed > SETS_OFF)) { this.run(lvx, lvz, dt); return; }
    if (gait === 'guard') { this.guard(dt * lerp(1.2, LIVELY, p.intent)); return; }
    const lax = this.ax * c - this.az * s, laz = this.ax * s + this.az * c;
    this.searchIn -= dt;
    const inLoco = this.clip.act === 'loco';
    const frame = this.clip.at + Math.min(this.clip.n - 1, Math.round(this.time));
    const m = this.mirror ? -1 : 1;
    let cx = inLoco ? db.vel[frame * 3] * m : 0, cz = inLoco ? db.vel[frame * 3 + 1] : 0;
    const off = hypot(cx * this.rate * this.stride - lvx, cz * this.rate * this.stride - lvz);
    if (inLoco && !(this.dodged && p.actTime < 0.15) && off > 2.6 + speed * 0.12) this.searchIn = Math.min(this.searchIn, 0.03);
    if (!inLoco || (this.searchIn <= 0 && budget.searches > 0) || this.time > this.clip.n - 4) {
      budget.searches--;
      this.searchIn = 0.35 + this.rng.next() * 0.07;
      const limit = Math.min(1, 5.3 / Math.max(0.1, speed));
      const boost = speed > 2.2 && Math.abs(Math.atan2(lvx, lvz)) > 0.9 ? 2.6 / speed : 1;
      const scale = Math.min(limit, boost < 1 ? boost * 1.15 : 1);
      for (let h = 0; h < 3; h++) {
        const t = h === 0 ? 0.2 : h === 1 ? 0.4 : 0.667, k = 0.11, g = k * (t - k * (1 - Math.exp(-t / k)));
        let px = lvx * t + lax * g * 0.8, pz = lvz * t + laz * g * 0.8;
        const far = hypot(px, pz), cap = 6.9 * t;
        if (far > cap) { px *= cap / far; pz *= cap / far; }
        const a = this.turn * 0.16 * (1 - Math.exp(-t / 0.16));
        query[h * 2] = px * scale; query[h * 2 + 1] = pz * scale;
        query[6 + h * 2] = Math.sin(a); query[7 + h * 2] = Math.cos(a);
      }
      const hx = this.x, hz = this.z, b = this.body;
      for (let e = 0; e < 2; e++) {
        const o = e * 3, fx = this.foot[o] - hx, fz = this.foot[o + 2] - hz;
        query[12 + o] = (fx * c - fz * s) / b.legScale; query[13 + o] = this.foot[o + 1]; query[14 + o] = (fx * s + fz * c) / b.legScale;
        const d = this.beforeDt > 1e-4 ? 1 / this.beforeDt : 0;
        const wx = clamp((this.foot[o] - this.footBefore[o]) * d, -9, 9), wz = clamp((this.foot[o + 2] - this.footBefore[o + 2]) * d, -9, 9);
        query[18 + o] = wx * c - wz * s; query[19 + o] = clamp((this.foot[o + 1] - this.footBefore[o + 1]) * d, -4, 4); query[20 + o] = wx * s + wz * c;
      }
      const tense = Math.max(this.nerve.tension, p.raider ? 0.2 : 0.4 + p.intent * 0.5);
      query[24] = lerp(sad || walk ? 0.95 : lerp(0.86, 0.7, tense), 0.86, smooth(speed, 1.8, 5));
      query[25] = sad || walk ? 0.1 : lerp(lerp(0.36, 0.58, tense), 0.42, smooth(speed, 1.8, 5));
      for (let d = 0; d < DIMS; d++) query[d] *= db.scale[d];
      if (sad) { bias.fill(Infinity); bias[6] = 0; } else if (walk) { bias.fill(Infinity); bias[WALK] = 0; } else {
        bias[0] = speed < 1.2 ? 1.2 : 0; bias[1] = 0; bias[2] = p.raider ? 0.35 : -0.6; bias[3] = speed < 0.5 ? -0.5 : 0;
        bias[4] = p.raider ? 0.3 : 0; bias[5] = p.raider ? 0 : 0.5; bias[6] = Infinity;
        const t = this.nerve.tension * (1 - smooth(speed, 2, 4));
        bias[7] = p.raider ? 0.6 - 2.6 * t : 0.6 - 1.2 * t; bias[8] = p.raider ? 0.6 - 1.5 * t : 1 - 0.9 * t; bias[3] += t * 1.2;
      }
      const stay = inLoco && this.time < this.clip.n - 6 ? db.cost(frame, this.mirror, query, bias) : Infinity;
      db.search(query, bias, match, Math.min(1e9, stay * 0.35 - 5));
      if (match.frame >= 0) {
        const next = db.clips[db.clipOf[match.frame]], t = match.frame - next.at;
        if (!(next === this.clip && match.mirror === this.mirror && Math.abs(t - this.time) < 5)) {
          const hl = inLoco ? 0.085 : this.halflife;
          this.play(next, t, hl);
          this.mirror = match.mirror;
        }
      }
      const f = this.clip.at + Math.min(this.clip.n - 1, Math.round(this.time)), q = this.mirror ? -1 : 1;
      cx = db.vel[f * 3] * q; cz = db.vel[f * 3 + 1];
    }
    const cs = hypot(cx, cz), live = smooth(Math.min(cs, speed), 0.2, 0.7);
    const w = cs > 0.15 ? speed / cs : 1;
    const rate = lerp(1, clamp(Math.pow(w, 0.4), 0.72, 1.3), live), stride = lerp(1, clamp(w / rate, 0.5, 1.8), live);
    const skew = clamp(wrap(Math.atan2(lvx, lvz) - Math.atan2(cx, cz)), -0.75, 0.75) * live;
    const k = this.fresh && !inLoco ? 1 : damp(0.07, dt);
    this.rate += (rate - this.rate) * k; this.stride += (stride - this.stride) * k; this.skew += (skew - this.skew) * k;
    this.time += dt * FPS * this.rate * (0.98 + this.seed * 0.04);
    if (this.time > this.clip.n - 1) this.time = this.clip.n - 1.01;
    this.facing = this.theta;
  }

  /** A defender with no part in the hold throws his arms up once the raider is flat. */
  private urge(raid: RaidView, p: PlayerView, dt: number) {
    const won = !p.raider && raid.phase === 'raid' && this.sinking > FLAT && raid.players.some((q) => q.raider && q.side !== p.side && (q.act === 'struggle' || q.act === 'pinned'));
    this.roused = won ? this.roused + dt : 0;
    this.hovering = won && this.seed > CRIES;
    if (this.hovering) { this.overlayGoal = 0; return; }
    if (this.roused < ROARS * this.seed) { if (!won) this.overlayGoal = 0; return; }
    if (won) this.hollers(dt);
  }
  private dreading = 0;
  private grief = 0;
  /** Whether his hands are at his head now: for a moment, then down for a while. */
  private grieves(fears: boolean, dt: number): boolean {
    const holds = lerp(GRIEVES[0], GRIEVES[1], this.seed);
    this.grief = fears ? (this.grief + dt) % (holds + GRIEVES[2] * (0.8 + 0.4 * this.seed)) : 0;
    return fears && this.grief < holds;
  }
  /** Hands to his head while his side loses a hold. */
  private dreads(dt: number) {
    if (this.overlay.act !== 'dejected') {
      this.overlayGoal = 0;
      if (this.overlayWeight > 0.05) return;
      this.overlay = this.pick('dejected', (k) => (k.stance?.hands.includes('crown') ? 0 : 50)); this.overlayMirror = this.mirror; this.overlayTime = 0;
    }
    this.overlayGoal = 1;
    this.overlayTime = Math.min(this.overlay.n - 1.05, this.overlayTime + dt * FPS);
  }
  /** Shouts and beats time with his arms, whatever his legs do. */
  private hollers(dt: number) {
    this.breath -= dt;
    if (this.breath > 0) { this.overlayGoal = 0; return; }
    if (this.act === 'watch' && this.urgesBy !== 'shout') {
      this.overlayGoal = 0; this.urging += dt;
      if (this.urging > lerp(URGED[0], URGED[1], this.seed)) { this.urging = 0; this.breath = lerp(BREATHES[0], BREATHES[1], (this.seed * 7) % 1); }
      return;
    }
    if (this.overlayGoal === 0 || this.overlay.act !== 'celebrate' || this.overlayTime >= this.overlay.n - CHEERS[this.overlay.style][1]) {
      if (this.overlayGoal > 0 && this.overlay.act === 'celebrate') { this.breath = lerp(BREATHES[0], BREATHES[1], (this.seed * 7) % 1); this.overlayGoal = 0; return; }
      this.overlay = this.pick('celebrate', (k) => (k.style === 'jump' ? 50 : k.style === 'clap' ? 1.5 : 0));
      this.overlayMirror = this.rng.next() < 0.5 ? 1 : 0;
      this.overlayTime = CHEERS[this.overlay.style][0];
      this.overlayGoal = 1;
    }
    this.overlayTime += dt * FPS;
  }
  private breath = 0;
  /** Seconds into calling to his raider with his hands. */
  private urging = 0;
  private urged = 0;
  private get urgesBy(): (typeof URGES)[number] { return this.act === 'bench' ? (this.index % 2 ? 'points' : 'cups') : URGES[this.index % URGES.length]; }
  /** Hands cupped round his mouth, an arm thrown out toward his raider, or both hands to his head: neighbours never do the same. */
  private calls(raid: RaidView, others: readonly Actor[], dt: number) {
    const b = this.body, on = (this.act === 'bench' || this.act === 'watch' && this.breath <= 0) && this.urging > 0 && raid.phase === 'raid', r = others[raid.players.findIndex((q) => q.raider)]?.body;
    if (!on) this.urging = 0;
    this.urged += ((on ? 1 : 0) - this.urged) * damp(0.08, dt);
    const w = this.urged, how = this.urgesBy, head = J.head * 3;
    if (w < 0.02 || !r || how === 'shout') return;
    const beat = Math.sin(this.clock * 11 + this.seed * 6), lead = this.index % 2;
    for (let e = 0; e < 2; e++) {
      const a = J.upperArmL + e * 4, s = a * 3, h = s + 6, m = e === 0 ? 1 : -1;
      if (how === 'points') {
        if (e !== lead) continue;
        const dx = r.p[0] - b.p[s], dz = r.p[2] - b.p[s + 2], l = hypot(dx, dz) || 1, far = b.arm * (0.86 + 0.08 * beat);
        b.limb(a, lerp(b.p[h], b.p[s] + (dx / l) * far, w), lerp(b.p[h + 1], b.p[s + 1] + (0.02 + 0.05 * beat) * b.scale, w), lerp(b.p[h + 2], b.p[s + 2] + (dz / l) * far, w), 0, -1, 0, 0.5 * w, 0.97);
      } else {
        const cups = how === 'cups';
        qrot(v1, 0, b.g, J.head * 4, m * (cups ? 0.075 : 0.12) * b.scale, (cups ? 0.02 : 0.17 + 0.01 * beat) * b.scale, (cups ? 0.17 : 0.03) * b.scale);
        b.limb(a, lerp(b.p[h], b.p[head] + v1[0], w), lerp(b.p[h + 1], b.p[head + 1] + v1[1], w), lerp(b.p[h + 2], b.p[head + 2] + v1[2], w), Math.cos(this.theta) * m, cups ? -0.8 : -0.1, -Math.sin(this.theta) * m, 0.6 * w, 0.97);
      }
    }
    b.human(J.clavL, J.thighL);
  }
  private cowering = 0;
  private snatches = 0;
  /** The nearest the raider has come in this flight. */
  private flownBy = 9;
  /** As the raider flies over, a man close under him ducks behind his forearm, and one a step away snatches at his legs. */
  private cowers(raid: RaidView, p: PlayerView, others: readonly Actor[], dt: number) {
    const b = this.body, i = raid.players.findIndex((q) => q.raider), r = raid.players[i], him = others[i];
    const flies = !!r && !!him && r.side !== p.side && p.onMat && SEES_LEAPS.has(p.act) && (r.act === 'leap' ? r.actTime > lerp(OVERHEAD.sees[0], OVERHEAD.sees[1], this.seed) : him.height > 0.25);
    const d = this.flownBy = flies ? Math.min(this.flownBy, hypot(him.body.p[0]! - b.p[0]!, him.body.p[2]! - b.p[2]!)) : 9, stands = p.act === 'move' || p.act === 'feint' ? 1 : 0;
    const ducks = stands * smooth(d, OVERHEAD.ducks[0], OVERHEAD.ducks[1]), snatches = (1 - ducks) * smooth(d, OVERHEAD.snatches[0], OVERHEAD.snatches[1]);
    this.cowering += (ducks - this.cowering) * damp(ducks > this.cowering ? 0.045 : 0.13, dt);
    this.snatches += (snatches - this.snatches) * damp(snatches > this.snatches ? 0.035 : 0.1, dt);
    const low = this.cowering, out = this.snatches;
    if (!him || low + out < 0.02) return;
    if (low > 0.02) {
      this.crouches(b.p[1]! - OVERHEAD.sinks * b.scale, low);
      qaxis(q0, 0, Math.cos(this.theta), 0, -Math.sin(this.theta), Math.min(OVERHEAD.folds, Math.max(0, BENDS - b.pitch(this.theta))) * low);
      b.swing(J.spine1, J.thighL, q0);
    }
    const q = him.body.p, c = J.chest * 3, e = (q[0]! - b.p[c]!) * Math.cos(this.theta) - (q[2]! - b.p[c + 2]!) * Math.sin(this.theta) > 0 ? 0 : 1, a = J.upperArmL + e * 4, s = a * 3, h = s + 6, head = J.head * 3, f = (q[J.footL * 3 + 1]! < q[J.footR * 3 + 1]! ? J.footL : J.footR) * 3;
    const ax = q[0]! - b.p[head]!, az = q[2]! - b.p[head + 2]!, al = hypot(ax, az) || 1;
    const x = q[f]! - b.p[s]!, y = q[f + 1]! - b.p[s + 1]!, z = q[f + 2]! - b.p[s + 2]!, k = Math.min(1, (0.95 * b.arm) / (hypot(x, y, z) || 1)), w = low + out, u = low / w;
    const tx = lerp(b.p[s]! + x * k, b.p[head]! + (ax / al) * 0.14 * b.scale, u), ty = lerp(b.p[s + 1]! + y * k, b.p[head + 1]! + 0.17 * b.scale, u), tz = lerp(b.p[s + 2]! + z * k, b.p[head + 2]! + (az / al) * 0.14 * b.scale, u), on = Math.min(1, w);
    b.limb(a, lerp(b.p[h]!, tx, on), lerp(b.p[h + 1]!, ty, on), lerp(b.p[h + 2]!, tz, on), Math.cos(this.theta) * (e ? -1 : 1), -0.3, -Math.sin(this.theta) * (e ? -1 : 1), 0.6 * on, 0.97);
    b.human(J.clavL, J.thighL);
  }

  private huddled = 0;
  private huddling = 0;
  private huddlesWith = -1;
  /** Radians he has turned in to the team mate next to him since they began to cheer. */
  private turnsIn(raid: RaidView, p: PlayerView, others: readonly Actor[], dt: number): number {
    if (p.act !== 'celebrate') { this.huddled *= 1 - damp(0.15, dt); this.huddling = 0; this.huddlesWith = -1; return this.huddled; }
    if (p.raider || this.meeting(raid, p) >= 0) return this.huddled;
    const joins = (q: PlayerView | undefined) => q && q.id !== p.id && q.side === p.side && !q.raider && q.act === 'celebrate' && q.id < others.length;
    if (!joins(raid.players[this.huddlesWith])) {
      let near: number = HUDDLES.sees; this.huddlesWith = -1;
      for (const q of raid.players) if (joins(q)) { const d = hypot(others[q.id].x - this.x, others[q.id].z - this.z); if (d < near) { near = d; this.huddlesWith = q.id; } }
    }
    const o = others[this.huddlesWith], off = o ? wrap(Math.atan2(o.x - this.x, o.z - this.z) - this.theta) : 0, left = Math.sign(off) * Math.max(0, Math.abs(off) - HUDDLES.off);
    this.huddling += (clamp(left * 5, -HUDDLES.turns, HUDDLES.turns) - this.huddling) * damp(HUDDLES.eases, dt);
    return this.huddled += this.huddling * dt;
  }

  /** The man he meets after a won raid, or -1. */
  private meeting(raid: RaidView, p: PlayerView): number {
    const { greets = -1 } = raid;
    if (raid.phase !== 'result' || greets < 0) return -1;
    return p.raider ? greets : greets === this.index ? raid.players.findIndex((q) => q.raider) : -1;
  }

  /** Two men who meet after a won raid draw a hand back, slap palms halfway between them and hold on for a moment. */
  private meets(raid: RaidView, p: PlayerView, others: readonly Actor[], dt: number) {
    const b = this.body, i = this.meeting(raid, p), o = raid.players[i], mate = others[i]?.body, a = J.upperArmR, w = J.handR;
    if (!o || !mate) this.met = 0;
    else {
      const gap = hypot(o.x - p.x, o.z - p.z);
      if (this.met > 0 || gap < MEETS.near && hypot(o.vx - p.vx, o.vz - p.vz) < MEETS.slow) this.met += dt;
      if (gap < MEETS.sees && this.met < MEETS.slaps + MEETS.holds) { this.lookAt = i; this.lookFor = 0.2; }
    }
    const goal = o && mate ? smooth(hypot(o.x - p.x, o.z - p.z), MEETS.sees, MEETS.near) * (1 - smooth(this.met, MEETS.slaps + MEETS.holds, MEETS.slaps + MEETS.holds + MEETS.leaves)) : 0;
    this.greeting += (goal - this.greeting) * damp(0.05, dt);
    const on = this.greeting;
    if (on < 0.01 || !mate) return;
    const c = J.chest * 3, s = a * 3, h = w * 3, tall = (b.scale + mate.scale) / 2, high = MEETS.high[(this.index + i) % MEETS.high.length]! * tall;
    let dx = mate.p[c]! - b.p[c]!, dz = mate.p[c + 2]! - b.p[c + 2]!;
    const l = hypot(dx, dz) || 1; dx /= l; dz /= l;
    const bows = Math.max(0, b.pitch(Math.atan2(dx, dz)) - MEETS.tall) * on;
    if (bows > 0.01) { qaxis(q0, 0, dz, 0, -dx, -bows); b.swing(J.spine1, J.thighL, q0); }
    const swings = smooth(this.met, MEETS.slaps * 0.3, MEETS.slaps) ** 2, turn = (swings * 0.3 - 0.15) * on;
    qaxis(q0, 0, 0, 1, 0, turn);
    b.swing(J.spine1, J.thighL, q0);
    const up = smooth(high / tall, 1.1, 1.5), fy = lerp(0.35, 0.95, up), ff = Math.sqrt(1 - fy * fy);
    const x = (b.p[c]! + mate.p[c]!) / 2 - dx * (0.02 + 0.09 * ff) * tall, y = high - 0.09 * fy * tall, z = (b.p[c + 2]! + mate.p[c + 2]!) / 2 - dz * (0.02 + 0.09 * ff) * tall;
    const back = lerp(0.3, 0.1, up), out = lerp(0.24, 0.16, up), cx = b.p[s]! + (dx * back - dz * out) * b.scale, cy = b.p[s + 1]! + lerp(-0.2, 0.3, up) * b.scale, cz = b.p[s + 2]! + (dz * back + dx * out) * b.scale;
    b.limb(a, lerp(b.p[h]!, lerp(cx, x, swings), on), lerp(b.p[h + 1]!, lerp(cy, y, swings), on), lerp(b.p[h + 2]!, lerp(cz, z, swings), on), -dz * 0.8, -0.7, dx * 0.8, 0.6 * on, 0.985);
    b.human(a, a + 2);
    qrot(v0, 0, b.g, w * 4, -1, 0, 0);
    qbetween(q0, 0, v0[0]!, v0[1]!, v0[2]!, lerp(v0[0]!, dx * ff, on), lerp(v0[1]!, fy, on), lerp(v0[2]!, dz * ff, on));
    b.swing(w, w + 1, q0);
    qrot(v0, 0, b.g, w * 4, -1, 0, 0); qrot(v1, 0, b.g, w * 4, 0, -1, 0);
    const along = dx * v0[0]! + dz * v0[2]!, nx = dx - v0[0]! * along, ny = -v0[1]! * along, nz = dz - v0[2]! * along;
    const roll = Math.atan2((v1[1]! * nz - v1[2]! * ny) * v0[0]! + (v1[2]! * nx - v1[0]! * nz) * v0[1]! + (v1[0]! * ny - v1[1]! * nx) * v0[2]!, v1[0]! * nx + v1[1]! * ny + v1[2]! * nz);
    qaxis(q0, 0, v0[0]!, v0[1]!, v0[2]!, roll * on);
    b.swing(w, w + 1, q0);
    b.human(w, w + 1);
  }
  /** Seconds since he met his man, and how far his hand is out for him. */
  private met = 0;
  private greeting = 0;

  /** Seconds he has watched the raider fight a hold. */
  private rooting = 0;
  /** Seconds since he saw the raider flat. */
  private roused = 0;
  /** He stands over the pile ready to drop on it. */
  private hovering = false;
  private loom = 0;
  /** He is one of those who stand round a raider who is still fighting. */
  private ringing = false;
  /** How far a spare man is down over the raider with his hands on him, and how he has stepped in to get there. */
  private piling = 0;
  private readonly goes = new Float64Array(2);
  private readonly under = new Float64Array(3);
  private pressed = 0;
  /** Metres his hands still lack to the man he presses on, which his hips make up by going down. */
  private lacks = 0;
  private presses = -1;
  /** Seconds since he got his weight onto the men in a pile. */
  private arrived = 9;
  /** How far he has his shoulder in a scrum round a raider who still stands. */
  private scrummed = 0;
  /** Men side by side over a pile are not alike: one squats deep, one stands and folds over it, one kneels in with a single hand. */
  private get manner() { return HEAPS[this.index % HEAPS.length]!; }
  /** Metres he has gone in for a snatch at the raider, and across to shut the way out. */
  private dart = 0;
  private shut = 0;

  /** Men who step in on the same raider each find a place of their own beside the others on their feet. */
  private makesRoom(raid: RaidView, others: readonly Actor[], dt: number) {
    for (const o of others) {
      const q = raid.players[o.index]!, holds = q.act === 'hold', x = holds ? this.body.p[0] - o.body.p[0] : this.x - o.x, z = holds ? this.body.p[2] - o.body.p[2] : this.z - o.z, d = hypot(x, z) || 1, lacks = (holds ? ASTRIDE : SHOULDERS) - d;
      if (o === this || lacks <= 0 || q.side !== raid.players[this.index]!.side || !q.onMat || LYING.has(q.act)) continue;
      const k = (lacks / d) * damp(0.05, dt);
      this.goes[0] += x * k; this.goes[1] += z * k;
    }
  }

  /** Leans over the men on the mat with both hands out for him, beating time as he shouts them on. */
  private looms(raid: RaidView, p: PlayerView, others: readonly Actor[], dt: number) {
    const i = raid.players.findIndex((q) => q.raider), him = others[i], r = raid.players[i];
    this.ringing = !!r && r.act === 'struggle' && r.side !== p.side && p.act === 'move' && hypot(r.x - p.x, r.z - p.z) < RINGS;
    const on = (this.hovering || this.ringing || !!r && r.act === 'pinned' && r.side !== p.side && hypot(r.x - p.x, r.z - p.z) < RINGS) && p.act === 'move', turn = this.clock * (0.55 + 0.3 * this.seed) + this.seed * 17, snatch = this.ringing ? smooth(turn % 1, 0.5, 0.68) * (1 - smooth(turn % 1, 0.76, 1)) : 0;
    const roams = 1 - this.piling; this.dart = 0.42 * snatch * roams; this.shut = this.ringing ? 0.2 * Math.sin(turn * 2.3) * (1 - snatch) * roams : 0;
    const leaves = raid.phase === 'result' && this.piling > 0.02 ? lerp(UNBENDS[0], UNBENDS[1], (this.index * 0.618) % 1) : 0.12;
    this.loom += ((on ? 1 : 0) - this.loom) * damp(on ? 0.1 : leaves > 0.12 ? leaves : p.act === 'stagger' ? 0.035 : 0.08, dt);
    const downed = !!him && him.low > 0.35, scrum = !downed && !!him && (him.pinners > 1 || him.pinners > 0 && r!.actTime > SCRUMS.alone), heap = !!r && (r.act === 'struggle' || r.act === 'pinned') && (downed || scrum) && r.side !== p.side && p.act === 'move', near = heap ? this.reachable(others, i) : 9, joins = near < (scrum ? SCRUMS.near : COMES), { under } = this;
    this.scrummed += ((joins && scrum ? 1 : 0) - this.scrummed) * damp(0.1, dt);
    const before = this.piling;
    this.piling += ((joins ? 1 : 0) - this.piling) * damp(joins ? 0.1 : leaves, dt);
    this.arrived = joins && before < WADES.on && this.piling >= WADES.on ? 0 : this.arrived + dt;
    const slams = Math.sin(Math.PI * Math.min(1, this.arrived / WADES.lasts)) * (joins && raid.phase === 'raid' ? 1 : 0);
    this.stooping += ((joins && downed ? smooth(near, KNEELS_AT[0], KNEELS_AT[1]) : 0) - this.stooping) * damp(joins ? 0.12 : leaves, dt);
    if (joins) {
      const x = under[0] - this.body.p[J.chest * 3], z = under[2] - this.body.p[J.chest * 3 + 2], step = (Math.max(0, near - lerp(ARRIVES, ARRIVES + 0.2, smooth(this.piling, 0.5, 0.9))) / (near || 1)) * damp(0.08, dt), stays = dt * this.piling;
      this.goes[0] += x * step - p.vx * stays; this.goes[1] += z * step - p.vz * stays;
      this.makesRoom(raid, others, dt);
      const far = hypot(this.goes[0], this.goes[1]);
      if (far > STEPS_IN) { this.goes[0] *= STEPS_IN / far; this.goes[1] *= STEPS_IN / far; }
    } else { const k = 1 - damp(0.12, dt); this.goes[0] *= k; this.goes[1] *= k; }
    if (!joins) this.lacks -= this.lacks * damp(0.1, dt);
    if (this.loom < 0.02 || !him) return;
    let lack = -1;
    const grips = raid.phase === 'result' ? smooth(this.loom, 0.5, 0.95) : 1;
    const b = this.body, w = this.loom, o = him.body.p, c = J.chest * 3, dx = o[c] - b.p[c], dz = o[c + 2] - b.p[c + 2], l = hypot(dx, dz) || 1, fx = dx / l, fz = dz / l;
    const beat = Math.sin(this.clock * (9 + 4 * this.seed) + this.seed * 30), bowed = Math.atan2((b.p[c] - b.p[0]) * fx + (b.p[c + 2] - b.p[2]) * fz, b.p[c + 1] - b.p[1]), fell = smooth(him.low, 0.3, 0.8), bend = clamp(lerp(0.62, 0.95, fell) + HUNCHES * this.manner.folds * this.piling * (1 - 0.5 * this.lacks / GETS_DOWN) - bowed, 0, (LEANS + HUNCHES * this.manner.folds * this.piling * (1 - 0.5 * this.lacks / GETS_DOWN) + 0.05 * beat) * lerp(this.ringing ? 0.45 + 0.6 * this.seed + 0.5 * snatch : 1, 1.6, fell)) * w * smooth(l, 4.5, 2.2);
    qaxis(q0, 0, fz, 0, -fx, bend);
    b.swing(J.spine1, J.thighL, q0);
    if (this.arrived === 0 && raid.phase === 'raid') { him.knockVel[0] += fx * WADES.shoves; him.knockVel[1] += fz * WADES.shoves; }
    const heaves = Math.min(WADES.most, this.scrummed * w + WADES.deep * slams);
    if (heaves > 0.02) this.heavesIn(fx, fz, heaves, heaves - this.scrummed * w);
    b.hinge(w);
    qaxis(q0, 0, fz, 0, -fx, -bend * 0.7);
    b.swing(J.neck, J.clavL, q0);
    for (let e = 0; e < 2; e++) {
      const a = J.upperArmL + e * 4, h = (a + 2) * 3, m = e === 0 ? 1 : -1, lx = fz * m, lz = -fx * m, goes = snatch * ((Math.floor(turn) + e) % 2 ? 1 : 0.2), r = b.arm * Math.min(0.96, 0.72 + 0.1 * beat * (e === 0 ? 1 : 0.6) + 0.24 * goes), shut = this.ringing ? fell * (1 - goes) : 0, k = 0.85 * w * grips, wide = lerp(this.ringing ? lerp(0.14 + 0.6 * (this.seed * 3.7 % 1), 0.1, goes) : 0.14, 0.34, shut), out = Math.sqrt(0.725 - wide * wide);
      const x = b.p[a * 3] + (fx * out + lx * wide) * r, y = b.p[a * 3 + 1] - (0.5 + 0.12 * beat + 0.2 * shut) * r, z = b.p[a * 3 + 2] + (fz * out + lz * wide) * r;
      b.limb(a, lerp(b.p[h], x, k), lerp(b.p[h + 1], y, k), lerp(b.p[h + 2], z, k), lx - fx * 0.4, -0.5, lz - fz * 0.4, 0.6 * k, 0.97);
      if (this.piling > 0.02) {
        const w = this.piling * grips * (e === this.index % 2 ? 1 : this.manner.second), wide = 0.13 * b.scale, s = a * 3;
        lack = Math.max(lack, hypot(under[0] + lx * wide - b.p[s], under[1] + PALM_UP * b.scale - b.p[s + 1], under[2] + lz * wide - b.p[s + 2]) - 0.93 * b.arm);
        b.limb(a, lerp(b.p[h], under[0] + lx * wide, w), lerp(b.p[h + 1], under[1] + PALM_UP * b.scale, w), lerp(b.p[h + 2], under[2] + lz * wide, w), lx - fx * 0.3, 0.2, lz - fz * 0.3, 0.5 * w, 0.97);
      }
    }
    if (joins) this.lacks = clamp(this.lacks + lack * 1.5 * damp(0.35, dt), 0, GETS_DOWN * b.scale);
  }

  private harried = 0;
  private thrownFor = 9;
  /** Beside a raider who is free he keeps his hands out for him and snatches with the nearer one, both while he shuffles and one while he runs. */
  private harries(raid: RaidView, p: PlayerView, others: readonly Actor[], dt: number) {
    const i = raid.players.findIndex((q) => q.raider), r = raid.players[i], b = this.body, c = J.chest * 3, o = others[i]?.body.p;
    if (!r || !o) return;
    const dx = o[c] - b.p[c], dz = o[c + 2] - b.p[c + 2], l = hypot(dx, dz) || 1, fx = dx / l, fz = dz / l;
    this.thrownFor = p.act === 'stagger' && r.act !== 'struggle' ? p.actTime : this.thrownFor + dt;
    const again = smooth(this.thrownFor, REGAINS.from, REGAINS.full) * (1 - smooth(this.thrownFor, REGAINS.full + 0.1, REGAINS.until)) * smooth(l, REGAINS.far[0], REGAINS.far[1]);
    const on = (p.act === 'move' || p.act === 'stagger' && again > 0) && raid.phase === 'raid' && r.side !== p.side && r.act !== 'struggle' && r.act !== 'pinned' && r.act !== 'leap';
    const goal = on ? Math.max(again, p.act === 'stagger' ? 0 : smooth(l, HARRY[1], HARRY[0])) * smooth(fx * Math.sin(this.theta) + fz * Math.cos(this.theta), -0.3, 0.3) : 0;
    this.harried += (goal - this.harried) * damp(goal > this.harried ? 0.09 : 0.12, dt);
    const w = this.harried;
    if (w < 0.02) return;
    const turn = this.clock * (0.8 + 0.5 * this.seed) + this.seed * 23, snatch = Math.max(again, smooth(turn % 1, 0.45, 0.6) * (1 - smooth(turn % 1, 0.68, 0.95))), runs = smooth(hypot(p.vx, p.vz), 2, 3.5) * smooth(l, HARRY[2], HARRY[3]), lead = fz * Math.sin(this.theta) - fx * Math.cos(this.theta) > 0 ? 1 : 0;
    qaxis(q0, 0, fz, 0, -fx, (0.1 + Math.max(0.22 * snatch, REGAINS.leans * again)) * w);
    b.swing(J.spine1, J.thighL, q0);
    for (let e = 0; e < 2; e++) {
      const a = J.upperArmL + e * 4, h = (a + 2) * 3, m = e === 0 ? 1 : -1, first = e === lead, k = w * (first ? 0.9 : 0.8 * (1 - runs)), far = b.arm * (first ? 0.68 + 0.27 * snatch : 0.6 + 0.08 * snatch) * Math.min(1, Math.max(0.5, l - 0.25)), wide = 0.2 * m * (1 - snatch);
      b.limb(a, lerp(b.p[h], b.p[a * 3] + (fx + fz * wide) * far, k), lerp(b.p[h + 1], b.p[a * 3 + 1] - (0.35 + 0.15 * snatch) * far, k), lerp(b.p[h + 2], b.p[a * 3 + 2] + (fz - fx * wide) * far, k), fz * m, -0.7, -fx * m, 0.6 * k, 0.97);
    }
  }

  /** Off feet that stay where they are he throws his weight forward and down into the scrum. */
  private heavesIn(fx: number, fz: number, w: number, drops = 0) {
    const b = this.body, at = Float64Array.from(b.p), by = (SCRUMS.leans + 0.04 * Math.sin(this.clock * 5 + this.seed * 9)) * (w - drops) * b.scale;
    b.shift(0, JOINTS, fx * by, -SCRUMS.sinks * w * b.scale, fz * by);
    qaxis(q0, 0, fz, 0, -fx, SCRUMS.bends * (w - 0.6 * drops)); b.swing(J.spine1, J.thighL, q0);
    for (const t of [J.thighL, J.thighR]) {
      const f = (t + 2) * 3;
      b.limb(t, at[f], at[f + 1], at[f + 2], fx, 0.2, fz, 0.6 * w);
      b.p[f + 3] = b.p[f] + at[f + 3] - at[f]; b.p[f + 4] = b.p[f + 1] + at[f + 4] - at[f + 1]; b.p[f + 5] = b.p[f + 2] + at[f + 5] - at[f + 2];
    }
  }

  /** A holder's knee and shin go beside the head of the man he lies on. */
  private sparesHead(o: Body) {
    const b = this.body, n = J.neck * 3, h = J.head * 3, r = HEADROOM * b.scale;
    const x = 1.5 * o.p[h] - 0.5 * o.p[n], y = 1.5 * o.p[h + 1] - 0.5 * o.p[n + 1], z = 1.5 * o.p[h + 2] - 0.5 * o.p[n + 2];
    for (const t of [J.thighL, J.thighR]) for (const j of [t, t + 1]) {
      const s = j * 3, e = s + 3, bx = b.p[e] - b.p[s], by = b.p[e + 1] - b.p[s + 1], bz = b.p[e + 2] - b.p[s + 2], l = bx * bx + by * by + bz * bz;
      const u = clamp(((x - b.p[s]) * bx + (y - b.p[s + 1]) * by + (z - b.p[s + 2]) * bz) / l, 0.15, 1);
      const px = b.p[s] + bx * u - x, py = b.p[s + 1] + by * u - y, pz = b.p[s + 2] + bz * u - z, off = hypot(px, pz) || 1, far = hypot(px, py, pz);
      if (far >= r) continue;
      const out = (Math.sqrt(Math.max(0, r * r - py * py)) - off) / off, hip = t * 3, cx = px + x - b.p[hip], cy = py + y - b.p[hip + 1], cz = pz + z - b.p[hip + 2];
      qbetween(q0, 0, cx, cy, cz, cx + px * out, cy, cz + pz * out); b.swing(t, t + 4, q0);
    }
  }

  /** Each time the raider surges, the man who has him round the trunk sinks and hauls him back, then drives in again. */
  private wrenches(him: Actor, dt: number) {
    const goal = this.role === 'waist' || this.role === 'high' ? 1 - smooth(him.low, 0.05, 0.3) : 0;
    this.wrenched += (goal - this.wrenched) * damp(0.08, dt);
    if (this.wrenched < 0.02) return;
    const dx = him.body.p[0]! - this.body.p[0]!, dz = him.body.p[2]! - this.body.p[2]!, l = hypot(dx, dz) || 1, turn = Math.sin(this.fight * TUGS - WRENCH.late), hauls = Math.max(0, turn) ** 2, drives = Math.max(0, -turn) ** 2;
    const { body: b, wrenched: w } = this, by = (WRENCH.drives * drives - WRENCH.hauls * hauls) * w * b.scale;
    b.shift(0, JOINTS, (dx / l) * by, -WRENCH.sinks * hauls * w * b.scale, (dz / l) * by);
    qaxis(q0, 0, dz / l, 0, -dx / l, WRENCH.bends * (drives - hauls) * w); b.swing(J.spine1, J.thighL, q0);
  }
  private wrenched = 0;

  /** Caught on the run he is stopped at the legs while his chest goes on: he pitches the way he was going, then fights his way up again. */
  private topples(p: PlayerView, others: readonly Actor[], dt: number) {
    const { went, body: b } = this;
    if (p.act !== 'struggle') { went[0] = p.vx; went[1] = p.vz; }
    const v = hypot(went[0], went[1]), t = p.actTime, goal = p.act === 'struggle' && v > 1 && others.some((o) => o.act === 'hold' && o.holds === this.index && (o.role === 'ankle' || o.role === 'thigh' || (o.x - this.x) * went[0] + (o.z - this.z) * went[1] < 0)) ? smooth(t, 0, PITCHES_ON.by) * (1 - smooth(t, PITCHES_ON.stays, PITCHES_ON.ends)) * (1 - smooth(this.low, 0.2, 0.5)) : 0;
    this.toppled += (goal - this.toppled) * damp(0.03, dt);
    if (this.toppled < 0.02 || v < 0.1) return;
    const x = went[0] / v, z = went[1] / v, c = J.chest * 3, leans = Math.atan2((b.p[c] - b.p[0]) * x + (b.p[c + 2] - b.p[2]) * z, b.p[c + 1] - b.p[1]);
    const more = Math.max(0, Math.min(PITCHES_ON.most, PITCHES_ON.each * v) - leans) * PITCHES_ON.waist * this.toppled;
    qaxis(q0, 0, z, 0, -x, Math.min(more, 1));
    b.swing(J.spine1, J.thighL, q0);
  }
  private toppled = 0;
  private readonly went = new Float64Array(2);

  /** He catches himself from a touch on the front foot with the other well behind him, ready to drive back off. */
  private bases(p: PlayerView, dt: number) {
    const on = p.raider && p.act === 'strike' && !this.strikeFoot, goal = on ? smooth(p.actTime - p.actHit, BASES.from, BASES.by) : 0;
    this.based += (goal - this.based) * damp(on ? 0.03 : 0.08, dt);
  }
  private based = 0;
  /** The foot a man who holds on his feet drives off, or -1. */
  private digsIn = -1;
  /** Metres each of his feet stands off from where the clip has it, and whether it must step there. */
  private readonly dugAt = new Float64Array(2);
  private readonly replants = new Float64Array(2);

  /** A downed raider who still fights heaves the men on him up and back, and each drops his weight on again just after. */
  private rocks(him: Actor, raid: RaidView, dt: number) {
    const goal = him.act === 'struggle' ? smooth(him.low, 0.3, 0.55) * lerp(0.6, 1, raid.struggle) : 0;
    this.rocked += (goal - this.rocked) * damp(0.12, dt);
    if (this.rocked < 0.02) return;
    const b = this.body, w = this.rocked, dx = him.body.p[J.chest * 3]! - b.p[0]!, dz = him.body.p[J.chest * 3 + 2]! - b.p[2]!, l = Math.max(0.2, hypot(dx, dz));
    const u = this.swell / HEFTS.takes, all = u >= 1 ? 0 : this.swells * (u < HEFTS.rises ? Math.sin(Math.PI * u / HEFTS.rises) : -HEFTS.drops * Math.sin(Math.PI * (u - HEFTS.rises) / (1 - HEFTS.rises))), own = u >= 1 ? 1 : 1 - this.swells * Math.sin(Math.PI * u);
    const turn = own * Math.sin(him.fight * ROCKS.beat - (this.index % 7) * ROCKS.apart), up = Math.max(0, turn) * w * b.scale;
    b.shift(0, JOINTS, -(dx / l) * ROCKS.on * turn * w, ROCKS.lifts * up + HEFTS.lifts * Math.max(0, all) * w * b.scale, -(dz / l) * ROCKS.on * turn * w);
    qaxis(q0, 0, dz / l, 0, -dx / l, -(ROCKS.bends * turn + HEFTS.bends * all) * w); b.swing(J.spine1, J.thighL, q0);
  }
  private rocked = 0;

  /** On top of a downed raider a man draws his hips up under him, then lets his chest fall back on: each to his own beat. */
  private clambers(him: Actor, dt: number) {
    this.clambered += ((him.act === 'pinned' ? 0 : lerp(1, this.burst, smooth(him.low, 0.6, 1))) * this.laid(0.35, 0.7) * smooth(him.low, 0.3, 0.6) * (1 - this.plunged) - this.clambered) * damp(0.12, dt);
    if (this.clambered < 0.02) return;
    const { body: b, clambered: w } = this, turn = Math.sin(this.fight * CLAMBERS.beat + this.index * 2.3), up = Math.max(0, turn) ** 2 * w * b.scale, off = Math.max(0, -turn) ** 4 * w * b.scale;
    const s = J.upperArmL * 3, e = J.upperArmR * 3, fx = (b.p[s]! + b.p[e]!) / 2 - b.p[0]!, fy = (b.p[s + 1]! + b.p[e + 1]!) / 2 - b.p[1]!, fz = (b.p[s + 2]! + b.p[e + 2]!) / 2 - b.p[2]!, l = hypot(fx, fz) || 1, rise = CLAMBERS.hips * up;
    b.shift(0, JOINTS, (fx / l) * CLAMBERS.on * up, rise, (fz / l) * CLAMBERS.on * up);
    qbetween(q0, 0, fx, fy, fz, fx, fy - rise + CLAMBERS.chest * off, fz); b.swing(J.spine1, J.thighL, q0);
  }
  private clambered = 0;

  /** Finds the part of the raider, or of a man lying on him, that this one can best press down on, and says how far his chest is from it. */
  private reachable(others: readonly Actor[], raider: number) {
    const c = J.chest * 3, { p } = this.body;
    let best = Infinity, near = Infinity, pressed = 0, presses = raider;
    const stands = others[raider]!.low <= 0.35;
    for (let i = 0; i < others.length; i++) {
      const o = others[i];
      if (i !== raider && (o.act !== 'hold' || o.holds !== raider)) continue;
      for (const j of i === raider ? PRESSED : BACKED) {
        const q = o.body.p, d = hypot(q[j * 3] - p[c], q[j * 3 + 2] - p[c + 2]), costs = d + (i === raider ? 0 : SECOND) + (stands ? WAISTS.costs * Math.max(0, WAISTS.up - q[j * 3 + 1]) : 0) + (j === this.pressed && i === this.presses ? -KEEPS : 0);
        if (costs < best) { best = costs; near = d; pressed = j; presses = i; }
      }
    }
    this.pressed = pressed; this.presses = presses;
    const q = others[this.presses].body.p, k = this.piling < 0.05 ? 1 : 0.25;
    for (let n = 0; n < 3; n++) this.under[n] += (q[this.pressed * 3 + n] - this.under[n]) * k;
    return near;
  }

  private advance(raid: RaidView, p: PlayerView, others: readonly Actor[], dt: number) {
    const c = this.clip, t = p.actTime, speed = hypot(p.vx, p.vz);
    switch (p.act) {
      case 'feint':
        if (t > SHOWS) this.overlayGoal = 0; else this.overlayTime = Math.max(0, this.overlayTime - dt * FPS * 0.5);
        this.locomotion(p, dt, 'guard'); return;
      case 'move':
        if (this.height > 0.02 && (c.act === 'leap' || this.height > DROPS)) { this.comeDown(dt); return; }
        this.urge(raid, p, dt);
        this.locomotion(p, dt, 'guard'); return;
      case 'watch': {
        this.rooting = raid.phase === 'raid' && raid.players.some((q) => q.raider && q.act === 'struggle') ? this.rooting + dt : 0;
        const shouts = this.rooting > ROOTS[1] * this.seed && this.seed < ROOTS[0];
        this.fretting = this.frets(raid, dt);
        if (speed > (this.afoot ? STROLL * 0.6 : STROLL)) {
          if (shouts) this.hollers(dt); else { if (this.fretting || this.overlay.act === 'celebrate') this.overlayGoal = 0; if (!this.fretting) this.strollArms(dt); }
          this.locomotion(p, dt, this.fretting ? 'guard' : 'walk'); return;
        }
        if (shouts) this.hollers(dt); else this.overlayGoal = 0;
        this.easeIn -= dt;
        const keen = this.fretting ? 1 : p.intent;
        if (this.afoot || this.easeIn <= 0 || this.tense !== keen > (this.tense ? 0.35 : 0.55)) this.standEasy(keen, others);
        this.settle(dt); this.cycle(dt); this.facing = this.theta;
        return;
      }
      case 'windup':
        if (speed > 0.6 || this.afoot) { this.locomotion(p, dt, 'guard'); this.overlayTime = Math.min(this.overlay.n - 2, this.overlayTime + dt * FPS); return; }
        this.settle(dt); this.cycle(dt, 1); this.overlayTime = this.time; return;
      case 'dejected':
        if (speed > (this.afoot ? STROLL * 0.6 : STROLL)) { this.locomotion(p, dt, 'sad'); return; }
        if (this.afoot) { const next = this.pick('dejected', () => 0); this.play(next, 0, 0.3); }
        this.restless(p, MOPES);
        this.settle(dt); this.cycle(dt); return;
      case 'strike': {
        this.settle(dt);
        const flying = speed > 6 && t > p.actHit;
        const hit = Math.max(p.actHit, 0.07);
        if (t < hit) this.until(t, dt, c.hit, hit, 4.5);
        else if (flying || t < p.actHit + 0.05) this.time += clamp(c.hit + 1.2 - this.time, 0, 1) * dt * 14;
        else this.until(t, dt, c.n - 2, Math.max(p.actSpan, hit + 0.16), 1.5);
        const target = p.target >= 0 ? raid.players[p.target] : undefined;
        const aim = target && this.strikeFrozen <= 0 ? Math.atan2(target.x - p.x, target.z - p.z) : hypot(p.dirX, p.dirZ) > 0.1 && t > p.actHit ? this.bearing(p) : this.theta;
        this.facing += clamp(wrap(aim - this.facing) * damp(0.025, dt), -SQUARES * dt, SQUARES * dt);
        return;
      }
      case 'dodge':
        if (!p.raider) { this.locomotion(p, dt, 'guard'); return; }
        if (this.act === 'leap') { this.comeDown(dt); return; }
        this.settle(dt); this.until(t, dt, c.n - 1, p.actSpan * (c.style === 'spin' ? 1.02 : 1.25)); this.facing += wrap(this.theta - this.facing) * smooth(t / p.actSpan, 0.4, 1) * damp(0.08, dt); return;
      case 'leap': this.settle(dt); this.turnHome(t, p.actSpan, dt); if (t < p.actSpan * 0.5) this.until(t, dt, c.hit, p.actSpan * 0.5); else this.until(t, dt, c.n - 1, p.actSpan * 1.08); return;
      case 'tackle': this.settle(dt); if (t < p.actSpan * 0.7) this.until(t, dt, c.hit, p.actSpan * 0.7, 2.6); else this.time = Math.min(Math.max(this.time, Math.min(c.n - 1, c.hit + 2)), this.time + dt * FPS * 0.8); return;
      case 'whiff': case 'stagger': case 'burst':
        this.settle(dt);
        if (p.act === 'whiff' && c.style !== 'flat') { this.until(t, dt, c.n - 1, Math.min(p.actSpan, (c.n - 1) / FPS), 2.2); this.turnHome(t, p.actSpan, dt); return; }
        if (p.act === 'whiff' && c.style === 'flat') {
          if (this.time < c.hit) { this.time = Math.min(c.hit + 0.5, this.time + dt * FPS * this.falling); this.splat = 0; return; }
          this.splat += dt;
          if (this.splat < SPLATS || t < SKIDS) { this.time = Math.min(c.hit + 6, this.time + dt * FPS * 0.15); return; }
        }
        this.until(t, dt, c.n - 1, Math.max(p.actSpan, 0.2), p.act === 'burst' ? 2 : 2.8); this.turnHome(t, p.actSpan, dt); return;
      case 'rise': this.settle(dt); if (!p.raider && raid.phase === 'raid' && t < SPINS_OFF[1]) { const u = t / SPINS_OFF[1], k = (this.index * 0.618) % 1 - 0.5; this.facing += SPINS_OFF[0] * (k + 0.5 * Math.sign(k)) * 6 * u * (1 - u) * dt / SPINS_OFF[1]; }
        if (!p.raider && t < LAZES * p.actSpan * ((this.index * 0.382) % 1) || c.act === 'down' && t < this.rolls) this.time += dt * FPS * 0.15; else if (c.act === 'down') this.lie('rise', true, (p.actSpan - t) * FPS * 2); else { this.until(t, dt, c.n - 1, p.actSpan * 0.97, 3.2); this.hurriesUp(dt); } this.turnHome(t, p.actSpan, dt); return;
      case 'awaken':
        this.settle(dt);
        if (t < p.actHit) this.until(t, dt, c.hit + 6, p.actHit, 2.4); else this.until(t, dt, Math.min(c.n - 1, c.hit + 42), p.actSpan, 2);
        return;
      case 'blown': {
        const first = p.actSpan * landing(p.actSpan);
        if (c.style === 'stumble') { const k = damp(0.03, dt); this.rate += (1.7 - this.rate) * k; this.stride += (clamp(speed / 3.6, 0.8, 1.65) - this.stride) * k; } else this.settle(dt);
        if (c.style === 'stumble') {
          if (this.time < FALLING) {
            this.until(t, dt, FALLING - 24, p.actSpan * 0.6, 2.6);
            if (t > p.actSpan * 0.6) this.play(c, FALLING, 0.09);
          } else this.time = Math.min(c.n - 1.05, this.time + dt * FPS * 1.7);
          return;
        }
        if (t < first) { this.until(t, dt, c.hit, first, 3.2); this.facing += (this.spin / first) * dt; } else this.until(t, dt, c.n - 1.05, Math.max(p.actSpan, first + 0.35), 1.7);
        return;
      }
      case 'down':
        this.settle(dt);
        if (c.act !== 'blown') this.cycle(dt, 0.7);
        else if (this.time < c.n - 1.1) this.time = Math.min(c.n - 1.05, this.time + dt * FPS * 1.25);
        else this.lie('down', this.supine());
        return;
      case 'hold': case 'struggle': {
        const v = speed;
        this.facing = this.theta;
        if (this.low > 0 && (c.act === 'hold' || c.act === 'struggle' || c.act === 'fall' || c.act === 'grapple' && c.style !== this.grapples)) { this.sink(p.act === 'hold', dt); return; }
        if (p.act === 'struggle' && this.low >= 1 && this.pinners > 1 && c.style !== 'flat') this.play(this.pick('crawl', (k) => (k.style === 'flat' ? 0 : 50)), 0, 0.06);
        else if (p.act === 'struggle' && this.low > 0 && this.low < KNEES_UP && c.act === 'crawl' && c.style === 'flat') this.play(this.pick('crawl', (k) => (k.style === 'knees' ? 0 : 50)), 0, 0.3);
        if (this.low > 0) { this.settle(dt); this.cycle(dt, p.act === 'hold' ? 0.8 + v : clamp(1.1 + v, 1.1, 2)); return; }
        const still = p.act === 'hold' ? 1 - smooth(v, 0.05, 0.4) : 0;
        this.stride += (lerp(clamp(v / 0.8, 0.7, 1.4), 0.4, still) - this.stride) * damp(0.05, dt); this.rate = 1; this.skew -= this.skew * damp(0.05, dt);
        this.cycle(dt, lerp(clamp(0.65 + v * 0.6, 0.65, p.act === 'hold' ? lerp(HASTES[0], 1.7, smooth(p.actTime, HASTES[1], HASTES[2])) : 1.7), 0.5, still));
        return;
      }
      case 'celebrate':
        if (c.act !== 'celebrate' && speed > (this.afoot ? STROLL : RUNS_ON)) { this.locomotion(p, dt, 'guard'); return; }
        this.settle(dt); this.facing = this.theta;
        this.cycle(dt, p.raider ? 1 : lerp(1.2, 0.85, this.seed));
        if (c.act === 'celebrate' ? this.time >= c.n - CHEERS[c.style][1] : t > CATCHES_ON * this.seed) { const greets = this.meeting(raid, p) >= 0, next = this.pick('celebrate', (k) => (p.raider ? TRIUMPHS[this.temper][k.style] : 0) + (k.style === 'jump' && greets ? 50 : k.style === c.style ? 0 : 1) + 1.5 * others.filter((o) => o !== this && o.act === 'celebrate' && o.clip === k).length); this.play(next, CHEERS[next.style][0], 0.18); }
        return;
      case 'pinned': this.settle(dt); this.cycle(dt, SPENT * lerp(1, GIVES_UP[1], smooth(p.actTime, 0, GIVES_UP[0]))); return;
      case 'bench': {
        const cheers = raid.players.some((q) => q.side === p.side && q.act === 'celebrate' || raid.phase === 'raid' && q.raider && (q.act === 'struggle' ? (q.side === p.side ? raid.struggle : 1 - raid.struggle) > LOSES_HEART : q.side === p.side && hypot(q.x - p.x, q.z - p.z) < LOOKS_ON));
        this.rooting = cheers ? this.rooting + dt : 0;
        const slips = raid.phase === 'raid' && raid.players.some((q) => q.raider && q.act === 'struggle' && (q.side === p.side ? raid.struggle : 1 - raid.struggle) <= LOSES_HEART);
        this.dreading = slips ? Math.min(DREADS[1], this.dreading + dt) : Math.max(0, this.dreading - dt);
        if (this.rooting > ROOTS[1] * this.seed) this.hollers(dt); else if (this.grieves(this.dreading > DREADS[0] * this.seed && raid.phase === 'raid', dt)) this.dreads(dt); else { this.overlayGoal = 0; this.restless(p, IDLES); this.urging = this.grief > GRIEVES[1] + 0.3 && this.grief < GRIEVES[1] + 1.5 ? this.urging + dt : 0; }
        this.settle(dt); this.cycle(dt); this.facing = this.theta;
        return;
      }
      default: this.settle(dt); this.cycle(dt); if (!LYING.has(p.act)) this.facing = this.theta;
    }
  }

  private grapples: 'lie' | 'kneel' = 'lie';
  /** Down to the mat: the raider pitches onto his hands, and each holder goes with him into the shape his grip asks for. */
  private sink(holder: boolean, dt: number) {
    this.settle(dt);
    if (holder) {
      const c = this.pick('grapple', (k) => (k.style === this.grapples ? 0 : 50));
      this.play(c, this.rng.range(0, c.n * 0.4), this.role === 'waist' || this.role === 'high' ? 0.24 : 0.12);
      return;
    }
    if (this.clip.act !== 'fall') this.play(this.pick('fall', () => 0), 0, 0.18);
    this.time = Math.max(this.time, lerp(0, this.clip.hit, this.low));
    const piled = this.pinners > 1;
    if (this.low >= (piled ? 0.6 : 1)) { const c = this.pick('crawl', (k) => (k.style === (piled ? 'flat' : 'knees') ? 0 : 50)); this.play(c, c.hit, piled ? 0.06 : 0.14); }
  }

  private settle(dt: number) {
    const k = damp(0.05, dt);
    this.rate += (1 - this.rate) * k; this.stride += (1 - this.stride) * k; this.skew -= this.skew * k;
  }

  /** The second half of a leap, timed to end as his feet meet the mat. */
  private comeDown(dt: number) {
    this.settle(dt);
    if (this.clip.act !== 'leap') { const c = this.pick('leap', () => 0); this.play(c, c.hit + 2, 0.07); }
    this.until(0, dt, this.clip.n - 1.05, (this.climb + Math.sqrt(this.climb ** 2 + 2 * GRAVITY * this.height)) / GRAVITY, 2);
  }

  /** Plays toward `frame` so as to be there at `at`, no faster than `fast` times life. */
  private until(t: number, dt: number, frame: number, at: number, fast = 3.4) {
    this.time += clamp((frame - this.time) / Math.max(at - t + dt, 1e-3), 0, FPS * fast) * dt;
  }

  private cycle(dt: number, rate = 1) {
    const c = this.clip;
    this.time += dt * FPS * rate;
    if (this.time < c.n - 1.05) return;
    if (c.loop && c.n - c.hit > 9) this.play(c, Math.min(c.n - 2, c.hit + this.rng.range(0, (c.n - c.hit) * 0.3)), 0.16); else this.time = c.n - 1.05;
  }

  private turnHome(t: number, span: number, dt: number) {
    if (span > 0 && t > span * 0.45) this.facing += wrap(this.theta - this.facing) * damp(span * 0.14, dt);
  }

  private blendOverlay(dt: number) {
    this.overlayWeight += (this.overlayGoal - this.overlayWeight) * damp(0.055, dt);
    if (this.overlayWeight < 0.01 || this.overlay === this.clip) return;
    this.db.sample(this.overlay, this.overlayTime, this.overlayMirror, upRot, upHips);
    const w = this.overlayWeight * 0.85;
    for (let j = 1; j <= J.handR; j++) qmix(this.want, j * 4, this.want, j * 4, upRot, j * 4, w);
  }

  /** From the clip's root frame to world axes about the player's position. */
  private toWorld() {
    if (!this.facingFree) this.facing = this.theta;
    const h = this.wantHips, s = Math.sin(this.facing), c = Math.cos(this.facing), k = this.body.legScale;
    const x = h[0] * k, z = h[2] * k;
    h[0] = x * c + z * s; h[2] = z * c - x * s;
    h[1] = this.body.hipHeight(this.act === 'blown' ? Math.min(h[1], lerp(1, 0.74, smooth(this.actTime, 0.02, 0.16))) : this.act === 'burst' ? Math.min(h[1], 1) : h[1]);
    qaxis(q0, 0, 0, 1, 0, this.facing);
    qmul(this.want, 0, q0, 0, this.want, 0);
    if (this.turnsOver) {
      const along = this.facing + (this.mirror ? -this.clip.axis : this.clip.axis), left = 1 - smooth(this.actTime, 0, this.rolls);
      qaxis(q0, 0, Math.sin(along), 0, Math.cos(along), Math.PI * left * this.rolling);
      qmul(this.want, 0, q0, 0, this.want, 0);
      const opens = smooth(this.actTime, 0.45 * this.rolls, this.rolls);
      qaxis(q0, 0, Math.sin(along), 0, Math.cos(along), Math.PI * (left - 1) * this.rolling);
      qmul(q1, 0, q0, 0, this.rollFrom, 0);
      qmix(this.want, 0, q1, 0, this.want, 0, opens);
      const closes = smooth(this.actTime, 0, STRAIGHTENS * this.rolls);
      for (let j = 1; j < JOINTS; j++) qmix(this.want, j * 4, this.rollFrom, j * 4, this.want, j * 4, closes);
      this.wantHips[1] = lerp(this.rollFromHeight, this.wantHips[1], opens) + ROLLS.lifts * Math.sin(Math.PI * left);
    }
  }

  private inertialise(dt: number, jumped: boolean) {
    const { now, want, nowHips, wantHips, offRot, offRotVel, offHips, offHipsVel, before, beforeHips } = this, halflife = this.actTime < 2.5 * UNWINDS ? Math.max(this.halflife, this.unwinds) : this.halflife;
    if (jumped) {
      offRot.fill(0); offRotVel.fill(0); offHips.fill(0); offHipsVel.fill(0);
      before.set(want); beforeHips.set(wantHips); now.set(want); nowHips.set(wantHips);
      this.fresh = false;
      this.beforeDt = 0;
    }
    if (this.fresh) {
      this.fresh = false;
      const back = 0.5;
      this.draw(back, oldRot, oldHips);
      this.draw(this.striding ? 0 : Math.min(0, this.time - back), upRot, upHips);
      const cd = (FPS / back) * (this.striding ? 1 : this.rate), pd = this.beforeDt > 1e-4 ? 1 / this.beforeDt : 0;
      for (let j = 0; j < JOINTS; j++) {
        const o = j * 4, r = j * 3;
        qset(q0, 0, -want[o], -want[o + 1], -want[o + 2], want[o + 3]);
        qmul(q1, 0, now, o, q0, 0);
        qlog(offRot, r, q1, 0);
        qset(q0, 0, -before[o], -before[o + 1], -before[o + 2], before[o + 3]);
        qmul(q1, 0, now, o, q0, 0);
        qlog(v0, 0, q1, 0);
        const px = v0[0] * pd, py = v0[1] * pd, pz = v0[2] * pd;
        qset(q0, 0, -oldRot[o], -oldRot[o + 1], -oldRot[o + 2], oldRot[o + 3]);
        qmul(q1, 0, upRot, o, q0, 0);
        qlog(v0, 0, q1, 0);
        const cap = 14;
        offRotVel[r] = clamp(px - v0[0] * cd, -cap, cap); offRotVel[r + 1] = clamp(py - v0[1] * cd, -cap, cap); offRotVel[r + 2] = clamp(pz - v0[2] * cd, -cap, cap);
        if (j === 0) { offRotVel[0] *= 0.5; offRotVel[1] *= 0.5; offRotVel[2] *= 0.5; }
      }
      for (let k = 0; k < 3; k++) {
        offHips[k] = nowHips[k] - wantHips[k];
        const cv = k === 1 ? (upHips[1] - oldHips[1]) * cd : 0;
        offHipsVel[k] = clamp((nowHips[k] - beforeHips[k]) * pd - cv, -3, 3);
      }
    }
    before.set(now); beforeHips.set(nowHips);
    if (dt > 1e-5) this.beforeDt = dt;
    for (let j = 0; j < JOINTS; j++) {
      const r = j * 3, o = j * 4;
      const arm = J.clavL + this.strikeSide * 4, trails = this.act === 'strike' && !this.strikeFoot && (j < arm || j > arm + 3) ? FOLLOWS : 1;
      const hl = halflife * (j === 0 ? 1.2 : j <= 3 ? 1.1 : 1) * trails;
      if (springs(offRot, offRotVel, r, hl, dt)) {
        qexp(q0, 0, offRot[r], offRot[r + 1], offRot[r + 2]);
        qmul(now, o, q0, 0, want, o);
      } else for (let k = o; k < o + 4; k++) now[k] = want[k];
      qnorm(now, o);
    }
    for (let e = 0; e < 2; e++) {
      const c = (J.calfL + e * 4) * 4, a = (J.foreArmL + e * 4) * 4;
      const knee = clamp(wrap(2 * Math.atan2(now[c], now[c + 3])), 0.04, 2.6);
      qset(now, c, Math.sin(knee / 2), 0, 0, Math.cos(knee / 2));
      const m = e === 0 ? -1 : 1, bend = wrap(2 * Math.atan2(now[a + 1], now[a + 3])) * m, fix = clamp(bend, 0.04, 2.6) - bend;
      if (fix !== 0) { qaxis(q0, 0, 0, 1, 0, fix * m); qmul(now, a, q0, 0, now, a); }
    }
    springs(offHips, offHipsVel, 0, halflife * 1.2, dt);
    for (let k = 0; k < 3; k++) nowHips[k] = wantHips[k] + offHips[k];
  }

  private restsOn = 1;
  private legIn = 0;
  private easing = 0;
  private settled = 0;

  /** Which leg a man who waits rests on, from -1 to 1. He never stands on one for long. */
  private idle(waits: boolean, dt: number): number {
    this.legIn -= dt;
    if (waits && this.legIn <= 0) { this.legIn = this.rng.range(1.1, 3.2); this.restsOn = -Math.sign(this.restsOn) * this.rng.range(0.4, 1); }
    this.easing += ((waits ? this.restsOn : 0) - this.easing) * damp(0.12, dt);
    this.settled += (this.easing - this.settled) * damp(0.12, dt);
    return this.settled;
  }

  private weight = 0;

  /** Brings a man down until a foot can bear him, but for the short flight between running steps. */
  private weigh(speed: number, dt: number, jumped: boolean, grounded: boolean) {
    const b = this.body;
    let low = Infinity;
    for (const t of [J.thighL, J.thighR]) low = Math.min(low, b.p[(t + 3) * 3 + 1] - b.toe, b.p[(t + 2) * 3 + 1] - b.ankle, b.p[(t + 1) * 3 + 1] - KNEE * b.scale);
    const goal = grounded && this.act !== 'struggle' ? Math.min(this.striding ? SAGS : 1, Math.max(0, low - (this.act === 'hold' ? 0.02 : 0.006 * speed))) : 0;
    this.weight += (goal - this.weight) * (jumped ? 1 : damp(0.022, dt));
    if (this.weight > 1e-4) b.shift(0, JOINTS, 0, -this.weight, 0);
  }

  /** Seconds into a hop, or less than none while his feet are down. */
  private hopT = -1;
  /** Metres his feet are off the mat in a hop. */
  hopping = 0;

  /** Does this teammate dive at someone else, and his legs are in the way? */
  private dodgesMate(q: PlayerView, o: Body) {
    if (!(q.act === 'tackle' || q.act === 'whiff' && q.actTime < 0.3)) return false;
    const { p } = this.body, h = J.head * 3, x = p[0] - o.p[h], z = p[2] - o.p[h + 2], far = hypot(x, z), dx = o.p[h] - o.p[0], dz = o.p[h + 2] - o.p[2], long = hypot(dx, dz) || 1;
    return far < CLEARS_MATE && Math.max(o.p[h + 1], o.p[J.chest * 3 + 1]) < SKIMMING * this.body.scale && long > 0.25 && x * dx + z * dz > 0.4 * far * long;
  }
  /** Has this man missed, and is he about to slide through his legs? */
  private undercut(p: PlayerView, q: PlayerView, o: Body, heaped: boolean) {
    if (q.side === p.side) return !heaped && this.dodgesMate(q, o);
    if (!(q.act === 'whiff' && q.actTime < 0.3)) return false;
    const h = J.head * 3, vx = q.vx - p.vx, vz = q.vz - p.vz, v = hypot(vx, vz);
    if (v < SWEEPS || Math.max(o.p[h + 1], o.p[J.chest * 3 + 1]) > SKIMMING * this.body.scale) return false;
    const x = p.x - o.p[h], z = p.z - o.p[h + 2], along = (x * vx + z * vz) / v, aside = Math.abs(x * vz - z * vx) / v;
    return aside < 0.42 && along > -0.3 && along < 0.25 + v * 0.07;
  }

  /** Seconds since he was last down, off balance or holding on. */
  private upFor = Infinity;
  /** Jumps, knees up, over a man who dives at his legs and misses. */
  private hop(raid: RaidView, p: PlayerView, others: readonly Actor[], dt: number) {
    this.upFor = LYING.has(p.act) || p.act === 'stagger' || p.act === 'hold' ? 0 : this.upFor + dt;
    const b = this.body, free = (p.raider ? HOPS : HOPS_MATES).has(p.act), heaped = raid.players.some((q) => q.act === 'hold');
    this.frog(p, dt);
    if ((p.raider || p.onMat && raid.players.some((q) => q.raider && q.side !== p.side)) && free && this.hopT < 0 && (p.raider || this.upFor > FINDS_FEET) && raid.phase === 'raid' && raid.players.some((q, i) => i < others.length && i !== this.index && !(p.raider && q.side === p.side) && this.undercut(p, q, others[i].body, heaped))) this.hopT = 0;
    if (this.hopT < 0) { this.hopping = 0; return; }
    this.hopT += dt;
    const u = this.hopT / HOP;
    const high = u < 1 ? 4 * u * (1 - u) * (free && (p.raider || !heaped) ? 1 : 0) : 0;
    this.hopping += (high * (p.raider ? 0.4 : STEPS_OVER) * b.scale - this.hopping) * damp(free ? 0.012 : 0.04, heaped && !p.raider ? this.real : dt);
    if (u >= 1 && this.hopping < 0.01) { this.hopT = -1; this.hopping = 0; return; }
    const tuck = this.hopping * 0.55, fx = Math.sin(this.theta), fz = Math.cos(this.theta);
    for (let e = 0; e < 2; e++) {
      const t = J.thighL + e * 4, f = (t + 2) * 3;
      const k = f + 3, x = b.p[k] - b.p[f], y = b.p[k + 1] - b.p[f + 1], z = b.p[k + 2] - b.p[f + 2];
      b.limb(t, b.p[f], b.p[f + 1] + tuck, b.p[f + 2], fx, 0.3, fz, 0.2);
      b.human(t, t + 1);
      b.p[k] = b.p[f] + x; b.p[k + 1] = b.p[f + 1] + y; b.p[k + 2] = b.p[f + 2] + z;
    }
    b.shift(0, JOINTS, 0, this.hopping, 0);
  }

  private vaults = 0;
  private readonly spared = new Float64Array(6);
  /** In the air he draws each leg clear of the man below, by way of the foot. */
  private spares(raid: RaidView, p: PlayerView, others: readonly Actor[], dt: number) {
    const b = this.body, flies = this.height > 0.05, soon = damp(flies ? 0.012 : 0.05, dt), fx = Math.sin(this.theta), fz = Math.cos(this.theta), foes = flies ? others.filter((q) => raid.players[q.index]?.side !== p.side && hypot(q.x - this.x, q.z - this.z) < 1.8) : [];
    let high = 0;
    for (const q of foes) for (let e = 0; e < 2; e++) for (let i = 0; i < 4; i++) {
      const h = (J.thighL + e * 4) * 3, u = i / 3;
      const deep = q.flesh.sink(lerp(b.p[h], b.p[h + 3], u), lerp(b.p[h + 1], b.p[h + 4], u), lerp(b.p[h + 2], b.p[h + 5], u), 0.085 * b.scale, v0);
      if (deep > 0) high = Math.max(high, 1.5 * deep * (1 - 0.4 * Math.abs(v0[1])) * smooth(q.body.p[J.head * 3 + 1], CLEARED[1], CLEARED[0]));
    }
    this.vaults += (Math.min(VAULTS, this.vaults * (flies ? 0.96 : 0) + high) - this.vaults) * soon;
    if (this.vaults > 0.002) b.shift(0, JOINTS, 0, this.vaults, 0);
    for (let e = 0; e < 2; e++) {
      const t = J.thighL + e * 4, f = (t + 2) * 3, k = f + 3, n = (t + 1) * 3, o = e * 3;
      out3.fill(0);
      for (const q of foes) {
        let most = 0;
        for (const [j, u, r] of SPARES) {
          const at = j === 0 ? f : n, to = j === 0 ? k : f;
          const deep = q.flesh.sink(lerp(b.p[at], b.p[to], u), lerp(b.p[at + 1], b.p[to + 1], u), lerp(b.p[at + 2], b.p[to + 2], u), r * b.scale, v0);
          if (deep <= most) continue;
          most = deep;
          out3[0] = v0[0] * deep; out3[1] = Math.max(0.5, v0[1]) * deep; out3[2] = v0[2] * deep;
        }
      }
      for (let i = 0; i < 3; i++) this.spared[o + i] += (Math.min(0.3, out3[i] * 1.3) - this.spared[o + i]) * soon;
      if (hypot(this.spared[o], this.spared[o + 1], this.spared[o + 2]) < 0.004) continue;
      const x = b.p[k] - b.p[f], y = b.p[k + 1] - b.p[f + 1], z = b.p[k + 2] - b.p[f + 2];
      b.limb(t, b.p[f] + this.spared[o], b.p[f + 1] + this.spared[o + 1], b.p[f + 2] + this.spared[o + 2], fx, 0.6, fz, 0.3);
      b.human(t, t + 1);
      b.p[k] = b.p[f] + x; b.p[k + 1] = b.p[f + 1] + y; b.p[k + 2] = b.p[f + 2] + z;
    }
  }

  private bounding = false;
  private kicks = 0;
  private alights = 0;
  private readonly kickedOff = [0, 0];
  /** A leap leaves the mat off one straight leg, and comes down on the other, which reaches for it before it gives. */
  private vault(p: PlayerView, dt: number) {
    const b = this.body, hops = p.act !== 'leap' && this.hopT >= 0, leaps = p.act === 'leap' || hops, share = hops ? lerp(CROUCHES, 1, Math.min(1, this.hopT / HOP)) : leaps && p.actSpan > 0 ? p.actTime / p.actSpan : 1;
    if (leaps && !this.bounding) {
      this.pushSide = b.p[J.toeL * 3 + 1] <= b.p[J.toeR * 3 + 1] ? 0 : 1;
      const f = (J.footL + this.pushSide * 4) * 3;
      this.kickedOff[0] = b.p[f]; this.kickedOff[1] = b.p[f + 2];
    }
    this.bounding = leaps;
    this.kicks = leaps ? smooth(share, 0, 0.05) * (1 - smooth(share, BOUNDING.leaves[0], BOUNDING.leaves[1])) : 0;
    this.alights = leaps ? smooth(share, BOUNDING.reaches[0], BOUNDING.reaches[1]) : this.alights * (1 - damp(BOUNDING.gives, dt));
    const fx = Math.sin(this.theta), fz = Math.cos(this.theta);
    if (this.kicks > 0.01) {
      const t = J.thighL + this.pushSide * 4, h = t * 3, heel = b.ankle + BOUNDING.heel * b.scale * smooth(share, 0.07, 0.17);
      const x = this.kickedOff[0] - b.p[h], y = heel - b.p[h + 1], z = this.kickedOff[1] - b.p[h + 2], k = Math.min(1, (BOUNDING.long * b.leg) / (hypot(x, y, z) || 1));
      this.extend(t, x * k, y * k, z * k, this.kicks, smooth(share, 0.07, 0.2));
    }
    if (this.alights > 0.01) {
      const t = J.thighL + (1 - this.pushSide) * 4, y = Math.max(b.ankle + 0.02 - b.p[t * 3 + 1], -Math.sqrt(BOUNDING.long ** 2 - BOUNDING.ahead ** 2) * b.leg);
      this.extend(t, fx * BOUNDING.ahead * b.leg, y, fz * BOUNDING.ahead * b.leg, this.alights, 0);
    }
  }
  /** Brings the ankle of a leg to a place measured from its hip, with the toes along his way or, as `points` goes to 1, at the mat. */
  private extend(t: number, x: number, y: number, z: number, w: number, points: number) {
    const b = this.body, h = t * 3, a = t + 2, f = a * 3, fx = Math.sin(this.theta), fz = Math.cos(this.theta);
    const dx = b.p[f + 3] - b.p[f], dy = b.p[f + 4] - b.p[f + 1], dz = b.p[f + 5] - b.p[f + 2], l = hypot(dx, dy, dz);
    b.limb(t, lerp(b.p[f], b.p[h] + x, w), lerp(b.p[f + 1], b.p[h + 1] + y, w), lerp(b.p[f + 2], b.p[h + 2] + z, w), fx, 0.3, fz, w);
    b.p[f + 3] = b.p[f] + dx; b.p[f + 4] = b.p[f + 1] + dy; b.p[f + 5] = b.p[f + 2] + dz;
    const drops = clamp(b.p[f + 1] - b.toe, 0, l * lerp(0.34, 0.89, points)), flat = Math.sqrt(l * l - drops * drops);
    qbetween(q0, 0, dx, dy, dz, lerp(dx, fx * flat, w), lerp(dy, -drops, w), lerp(dz, fz * flat, w));
    b.swing(a, a + 2, q0);
    b.human(t, a);
  }

  private tucked = 0;
  /** Over a man in one bound: chest forward, both knees drawn up under him and out again in time to land. */
  private frog(p: PlayerView, dt: number) {
    const u = p.act === 'leap' && p.actSpan > 0 ? clamp((p.actTime / p.actSpan - CROUCHES) / (1 - CROUCHES), 0, 1) : 0;
    const tucks = p.act === 'leap' ? smooth(u, 0, 0.3) * (1 - smooth(u, 0.45, 0.98)) : this.clip.act === 'leap' ? smooth(this.height, TUCKS[0], TUCKS[1]) : 0;
    this.tucked += (tucks - this.tucked) * damp(0.02, dt);
    const w = this.tucked, b = this.body, fx = Math.sin(this.theta), fz = Math.cos(this.theta), past = p.act === 'leap' ? smooth(u, 0.1, 0.9) : 0.5;
    if (w < 0.02) return;
    qaxis(q0, 0, fz, 0, -fx, Math.max(0, BOUNDS - b.pitch(this.theta)) * w);
    b.swing(J.spine1, J.thighL, q0);
    for (let e = 0; e < 2; e++) {
      const a = J.upperArmL + e * 4, s = a * 3, m = e === 0 ? 1 : -1, x = b.p[s + 3] - b.p[s], y = b.p[s + 4] - b.p[s + 1], z = b.p[s + 5] - b.p[s + 2], l = hypot(x, y, z), k = w * 0.75;
      qbetween(q0, 0, x, y, z, lerp(x, (fx * 0.6 + fz * 0.75 * m) * l, k), lerp(y, ((e === this.pushSide ? 0.3 : -0.1) + FLAPS * (0.5 - past)) * l, k), lerp(z, (fz * 0.6 - fx * 0.75 * m) * l, k));
      b.swing(a, a + 3, q0);
      b.human(a, a + 1);
    }
    for (let e = 0; e < 2; e++) {
      const t = J.thighL + e * 4, f = (t + 2) * 3, k = f + 3, h = t * 3, x = b.p[k] - b.p[f], y = b.p[k + 1] - b.p[f + 1], z = b.p[k + 2] - b.p[f + 2];
      const trails = e === this.pushSide, up = Math.max(0, b.p[h + 1] - (trails ? 0.5 : 0.6) * b.leg - b.p[f + 1]) * w, near = w * 0.85, on = ((trails ? -0.5 : 0.42) + SCISSORS * (trails ? past - 0.5 : 0.5 - past)) * b.leg;
      b.limb(t, lerp(b.p[f], b.p[h] + fx * on, near), b.p[f + 1] + up, lerp(b.p[f + 2], b.p[h + 2] + fz * on, near), fx, trails ? -0.35 : 0.8, fz, 0.6 * w);
      b.human(t, t + 1);
      b.p[k] = b.p[f] + x; b.p[k + 1] = b.p[f + 1] + y; b.p[k + 2] = b.p[f + 2] + z;
    }
  }

  /** A man with others hanging on him drops his hips and fights from there. */
  private digs(): number {
    return (lerp(DIGS.one, DIGS.three, clamp((this.pinners - 1) / 2, 0, 1)) + DIGS.rocks * Math.sin(this.caught * 2 * Math.PI * DIGS.beat)) * (1 - smooth(this.low, 0.2, 0.6));
  }

  /** The side he falls to: 1 is his left. */
  private tips = 1;
  private scrambling = 0;
  /** Seconds since he broke out from under them. */
  private uprise = 0;
  /** How far down the men in a hold are drawn. */
  private sinking = 0;
  private lastHip = Infinity;
  /** A raider who breaks out from under a pile comes up like a sprinter: hands off the mat, chest low, upright only once he runs. */
  private scramble(p: PlayerView, dt: number) {
    const b = this.body, fx = Math.sin(this.theta), fz = Math.cos(this.theta);
    const flat = p.act === 'move' && p.actTime < 0.02 && this.lastHip < PUSHES_UP[0] * b.leg;
    this.lastHip = b.p[1];
    if (flat || p.act === 'burst' && p.actTime < 0.02 && this.low > 0.4) { this.scrambling = 1; this.uprise = 0; if (!flat) this.ripped = 0; }
    else if (p.act !== 'burst') this.scrambling = p.act === 'move' || p.act === 'strike' ? this.scrambling * (1 - damp(p.raider ? 0.35 : PUSHES_UP[2], dt)) : p.act === 'dodge' && p.raider ? this.scrambling * (1 - damp(0.05, dt)) : 0;
    const w = this.scrambling, firm = p.raider ? Math.min(1, w * THRUSTS[0]) : w;
    if (w < 0.02) { this.getsUnder.fill(0); this.lungesOn = -1; return; }
    this.uprise += p.raider ? dt : dt * PUSHES_UP[1];
    this.crouches(lerp(GETS_UP[1], 1, smooth(this.uprise, -0.1, GETS_UP[0])) * b.leg, firm);
    qrot(v0, 0, b.g, 0, 0, 1, 0);
    qaxis(q0, 0, fz, 0, -fx, clamp(LUNGES[6] - Math.atan2(v0[0] * fx + v0[2] * fz, v0[1]), 0, 0.9) * w * (1 - smooth(b.p[1] / b.leg, LUNGES[2], LUNGES[3]))); b.swing(0, JOINTS, q0);
    const stoop = clamp(SCRAMBLES - b.pitch(this.theta), 0, 0.8) * firm;
    qaxis(q0, 0, fz, 0, -fx, stoop); b.swing(J.spine1, J.thighL, q0);
    this.lunges(w, fx, fz, dt, p.raider ? 1 - smooth(this.uprise, THRUSTS[1], THRUSTS[2]) : 0);
    const push = p.act === 'strike' ? 0 : w * smooth(b.p[J.chest * 3 + 1], 0.95, 0.6) * (this.ripped < RIPS.to ? 1 - smooth(this.ripped, RIPS.lets[0], RIPS.lets[1]) : 1);
    for (let e = 0; e < 2 && push > 0.02; e++) {
      const a = J.upperArmL + e * 4, h = (a + 2) * 3, m = e === 0 ? 1 : -1, x = b.p[a * 3] + fx * 0.12 + fz * m * 0.1, z = b.p[a * 3 + 2] + fz * 0.12 - fx * m * 0.1;
      b.limb(a, lerp(b.p[h], x, push), lerp(b.p[h + 1], 0.05, push), lerp(b.p[h + 2], z, push), fz * m, -0.2, -fx * m, 0.6 * push, 0.985);
    }
    const flings = FLUNG_UP * smooth(this.ripped, RIPS.lets[0], RIPS.throws) * (1 - smooth(this.ripped, RIPS.to, RIPS.to + 0.25)) * Math.min(1, w * 3);
    for (let e = 0; e < 2 && flings > 0.02; e++) {
      const a = J.upperArmL + e * 4, h = (a + 2) * 3, m = e === 0 ? 1 : -1, r = b.arm * 0.95;
      b.limb(a, lerp(b.p[h], b.p[a * 3] + fz * m * 0.86 * r, flings), lerp(b.p[h + 1], b.p[a * 3 + 1] + 0.42 * r, flings), lerp(b.p[h + 2], b.p[a * 3 + 2] - fx * m * 0.86 * r, flings), -fx, -0.3, -fz, 0.6 * flings, 0.97);
    }
  }

  /** The leg he drives off, how far each has come to its place, and where on the mat that is. */
  private lungesOn = -1;
  private readonly getsUnder = new Float64Array(2);
  private readonly lungeAt = new Float64Array(4);
  /** Leg lengths behind him each foot was when it left the mat. */
  private readonly pushedOff = new Float64Array(2);
  /** He gets a foot flat under him and drives up off it, then the other. */
  private lunges(w: number, fx: number, fz: number, dt: number, drives: number) {
    const b = this.body, ahead = (x: number, z: number) => ((x - b.p[0]) * fx + (z - b.p[2]) * fz) / b.leg;
    const pace = drives * smooth(hypot(this.vx, this.vz), 0.5, 2), on = THRUSTS[4] * pace;
    const near = (e: number) => ahead(b.p[(J.calfL + e * 4) * 3], b.p[(J.calfL + e * 4) * 3 + 2]);
    const left = this.lungesOn >= 0 && ahead(this.lungeAt[this.lungesOn * 2], this.lungeAt[this.lungesOn * 2 + 1]) < -lerp(LUNGES[1], THRUSTS[3], pace) && this.getsUnder[this.lungesOn] > 0.75 * pace;
    if (this.lungesOn < 0 || left) {
      const e = this.lungesOn < 0 ? (near(0) > near(1) ? 0 : 1) : 1 - this.lungesOn, m = e === 0 ? 0.11 : -0.11;
      if (this.lungesOn < 0) { this.lungeAt[2 - e * 2] = b.p[0] - fx * 9; this.lungeAt[3 - e * 2] = b.p[2] - fz * 9; }
      this.lungesOn = e;
      if (pace > 0.3) this.striding = false;
      this.lungeAt[e * 2] = b.p[0] + (fx * LUNGES[0] + fz * m) * b.leg + this.vx * on; this.lungeAt[e * 2 + 1] = b.p[2] + (fz * LUNGES[0] - fx * m) * b.leg + this.vz * on;
    }
    const needs = Math.max(w * (1 - smooth(b.p[1] / b.leg, LUNGES[2], LUNGES[3])), Math.min(1, w * THRUSTS[0]) * drives) * smooth(this.uprise, 0, 0.09);
    if (needs < 0.02) return;
    for (let e = 0; e < 2; e++) {
      const g = this.getsUnder[e] += clamp(((e === this.lungesOn ? 1 : 0) - this.getsUnder[e]) * damp(0.045, dt), -1, lerp(1, THRUSTS[6] * dt, pace));
      const t = J.thighL + e * 4, h = t * 3, f = h + 6, k = f + 3, m = (e === 0 ? 0.1 : -0.1) * b.leg, tiptoe = b.ankle + LUNGES[5] * (1 - g);
      if (e !== this.lungesOn) this.pushedOff[e] = clamp(-ahead(this.lungeAt[e * 2], this.lungeAt[e * 2 + 1]), -LUNGES[0], THRUSTS[5]);
      const back = lerp(LUNGES[4], this.pushedOff[e], pace) * b.leg, y = tiptoe + 0.1 * Math.sin(Math.PI * clamp(g, 0, 1));
      const x = lerp(b.p[h] - fx * back + fz * m, this.lungeAt[e * 2], g), z = lerp(b.p[h + 2] - fz * back - fx * m, this.lungeAt[e * 2 + 1], g);
      b.limb(t, lerp(b.p[f], x, needs), lerp(b.p[f + 1], y, needs), lerp(b.p[f + 2], z, needs), fx, 0.5, fz, 0.8 * needs);
      const tx = b.p[k] - b.p[f], ty = b.p[k + 1] - b.p[f + 1], tz = b.p[k + 2] - b.p[f + 2], l = hypot(tx, ty, tz) || 1e-6, dip = clamp((b.toe - b.p[f + 1]) / l, -0.9, 0), along = Math.sqrt(1 - dip * dip);
      const ux = lerp(tx / l, fx * along, needs), uy = lerp(ty / l, dip, needs), uz = lerp(tz / l, fz * along, needs), ul = hypot(ux, uy, uz) || 1e-6;
      qbetween(q0, 0, tx / l, ty / l, tz / l, ux / ul, uy / ul, uz / ul); b.swing(J.footL + e * 4, J.toeL + e * 4 + 1, q0);
      b.human(t, t + 1);
    }
  }

  /** A roaring man throws his chest open, but never so far that his weight is behind his heels. */
  private unarch() {
    const b = this.body, back = -ROARS_BACK - b.pitch(this.theta);
    if (back <= 0) return;
    qaxis(q0, 0, Math.cos(this.theta), 0, -Math.sin(this.theta), 0.85 * back); b.swing(J.spine1, J.thighL, q0);
  }

  /** A man shaken off still clutches at the nearest ankle of the raider, and his hand slides off as the raider goes. */
  private slipsOff(raid: RaidView, p: PlayerView, others: readonly Actor[]) {
    const b = this.body, r = others[raid.players.findIndex((q) => q.raider)]?.body, on = 1 - smooth(p.actTime, SLIPS[0], SLIPS[1]);
    if (!r || on < 0.02) return;
    let best: number = SLIPS[2], hand = -1, foot: number = -1;
    for (let e = 0; e < 2; e++) for (const f of [J.footL, J.footR]) {
      const s = (J.upperArmL + e * 4) * 3, d = hypot(r.p[f * 3] - b.p[s], r.p[f * 3 + 1] - b.p[s + 1], r.p[f * 3 + 2] - b.p[s + 2]);
      if (d < best) { best = d; hand = e; foot = f; }
    }
    if (hand < 0) return;
    const a = J.upperArmL + hand * 4, h = (a + 2) * 3, w = on * smooth(best, SLIPS[2], 0.6 * SLIPS[2]), m = hand === 0 ? 1 : -1;
    b.limb(a, lerp(b.p[h], r.p[foot * 3], w), lerp(b.p[h + 1], Math.max(0.07, r.p[foot * 3 + 1] + 0.06), w), lerp(b.p[h + 2], r.p[foot * 3 + 2], w), Math.cos(this.theta) * m, -0.1, -Math.sin(this.theta) * m, 0.5 * w, 0.985);
  }

  private driving = 0;
  private fronts = 0;
  /** A man who throws himself at the raider pushes off one leg and drives the other knee through in front of him. */
  private kneeDrive(p: PlayerView, dt: number) {
    const b = this.body, on = p.act === 'tackle' && p.tackle !== 'block' ? (1 - smooth(b.pitch(this.theta), DRIVEN_TO[0], DRIVEN_TO[1])) * smooth(b.p[1], 0.65 * b.leg, 0.85 * b.leg) : 0, fx = Math.sin(this.theta), fz = Math.cos(this.theta);
    const ahead = (e: number) => (b.p[(J.footL + e * 4) * 3] - b.p[0]) * fx + (b.p[(J.footL + e * 4) * 3 + 2] - b.p[2]) * fz;
    if (this.driving < 0.02) this.fronts = ahead(0) > ahead(1) ? 0 : 1;
    this.driving += (on - this.driving) * damp(on > this.driving ? 0.03 : 0.05, dt);
    const w = this.driving, t = J.thighL + this.fronts * 4, f = (t + 2) * 3, k = f + 3, h = t * 3, short = 0.3 * b.leg - ahead(this.fronts);
    if (w < 0.02 || short <= 0) return;
    const x = b.p[k] - b.p[f], y = b.p[k + 1] - b.p[f + 1], z = b.p[k + 2] - b.p[f + 2];
    b.limb(t, b.p[f] + fx * short * w, lerp(b.p[f + 1], Math.max(b.ankle + 0.15, b.p[h + 1] - 0.82 * b.leg), Math.min(1, w * 4)), b.p[f + 2] + fz * short * w, fx, 0.6, fz, 0.6 * w);
    b.human(t, t + 1);
    b.p[k] = b.p[f] + x; b.p[k + 1] = b.p[f + 1] + y; b.p[k + 2] = b.p[f + 2] + z;
  }

  private readonly soleUp = new Float64Array(2);
  /** No shoe ends up in the mat, whatever the steps before did to the leg, and one that was lifted comes down gently. */
  private soles(soon: number) {
    const b = this.body;
    for (let e = 0; e < 2; e++) {
      const t = J.thighL + e * 4;
      const h = t * 3, n = h + 3, f = n + 3, k = f + 3, x = b.p[k] - b.p[f], y = b.p[k + 1] - b.p[f + 1], z = b.p[k + 2] - b.p[f + 2];
      const sunk = b.toe + SHOE_TIP * smooth(-y / (hypot(x, y, z) || 1), 0.4, 1) * b.scale - Math.min(b.p[k + 1], b.p[f + 1]);
      const up = this.soleUp[e] = Math.max(sunk, this.soleUp[e] * (1 - soon));
      if (up < 0.001) continue;
      const knee = Math.min(b.p[n + 1], KNEE_LIES * b.scale);
      b.limb(t, b.p[f], b.p[f + 1] + up, b.p[f + 2], 0, 1, 0, 0, 0.985);
      b.p[k] = b.p[f] + x; b.p[k + 1] = b.p[f + 1] + y; b.p[k + 2] = b.p[f + 2] + z;
      const dx = b.p[n] - b.p[h], dy = b.p[n + 1] - b.p[h + 1], dz = b.p[n + 2] - b.p[h + 2], long = hypot(dx, dy, dz), rises = Math.min(0, knee - b.p[h + 1]);
      if (dy < rises - 0.002) {
        const flat = Math.sqrt(Math.max(0, long * long - rises * rises)) / (hypot(dx, dz) || 1e-6);
        qbetween(q0, 0, dx / long, dy / long, dz / long, dx * flat / long, rises / long, dz * flat / long);
        b.swing(t, t + 4, q0);
      }
      this.unhinge(t);
    }
  }

  /** A foot that is not planted in a dive passes over the mat, never through it. */
  private clearMat() {
    const b = this.body, fx = Math.sin(this.theta), fz = Math.cos(this.theta);
    for (let e = 0; e < 2; e++) {
      const t = J.thighL + e * 4, f = (t + 2) * 3, k = f + 3, up = b.toe + SKIMS - b.p[k + 1];
      if (this.locked[e] && !this.strained[e] && b.p[k + 1] > b.toe - SKIMS || up <= 0) continue;
      const x = b.p[k] - b.p[f], y = b.p[k + 1] - b.p[f + 1], z = b.p[k + 2] - b.p[f + 2];
      b.limb(t, b.p[f], b.p[f + 1] + up, b.p[f + 2], fx, 0.6, fz, 0.3);
      b.p[k] = b.p[f] + x; b.p[k + 1] = b.p[f + 1] + y; b.p[k + 2] = b.p[f + 2] + z;
    }
  }

  private hover = 0;
  /** Metres both feet of a held man would be off the mat. */
  private dangling = 0;

  /** For each foot of a man who stands while he holds on: metres it is let down, whether it bears him, where, how far it is held back there, and seconds left of a step. */
  private readonly lowers = new Float64Array(2);
  private readonly stood = new Uint8Array(2);
  private readonly stoodAt = new Float64Array(4);
  private readonly gives = new Float64Array(4);
  private readonly airs = new Float64Array(2);

  /** The solve of a tackle can leave the tackler hanging off the man he holds, so he drops until a knee or foot is all but on the mat. */
  /** Brings a thigh that trails too far behind the hips back to where a hip lets it be. */
  private unhinge(t: number): boolean {
    const b = this.body, h = t * 3, x = b.p[h + 3] - b.p[h], y = b.p[h + 4] - b.p[h + 1], z = b.p[h + 5] - b.p[h + 2], m = hypot(x, y, z);
    qrot(v0, 0, b.g, 0, 0, 0, 1);
    const back = (x * v0[0] + y * v0[1] + z * v0[2]) / m;
    if (back >= HANGS_BACK) return false;
    const rest = Math.sqrt((1 - HANGS_BACK * HANGS_BACK) / (1 - back * back)), on = m * (HANGS_BACK - back * rest);
    qbetween(q0, 0, x, y, z, x * rest + v0[0] * on, y * rest + v0[1] * on, z * rest + v0[2] * on);
    b.swing(t, t + 4, q0);
    return true;
  }

  private mounted = 0;
  /** Lies on the backs of the men who were in the pile before him, his feet where they were. */
  private mounts(raid: RaidView, p: PlayerView, others: readonly Actor[], dt: number) {
    const b = this.body, on = p.act === 'hold' ? smooth(this.low, 0.4, 0.8) : 0;
    let need = 0;
    if (on > 0) for (let i = 0; i < others.length; i++) {
      const q = raid.players[i]!;
      if (i === this.index || !(i === this.holds || q.act === 'hold' && (q.actTime > p.actTime || q.actTime === p.actTime && i < this.index))) continue;
      const o = others[i].body, thick = THICK * (b.scale + o.scale) / 2;
      for (const j of BACKS) for (const k of BACKS) {
        const flat = hypot(b.p[j * 3] - o.p[k * 3], b.p[j * 3 + 2] - o.p[k * 3 + 2]) / (thick * 1.35);
        if (flat < 1) need = Math.max(need, o.p[k * 3 + 1] + thick * Math.sqrt(1 - flat * flat) - b.p[j * 3 + 1]);
      }
    }
    const goal = Math.min(MOUNTS, need * on);
    this.mounted += (goal - this.mounted) * damp(goal > this.mounted && p.actTime < 0.2 ? 0.03 : 0.09, dt);
    if (this.mounted < 0.005) return;
    const at = Float64Array.from(b.p);
    b.shift(0, JOINTS, 0, this.mounted, 0);
    for (const t of [J.thighL, J.thighR]) {
      const f = (t + 2) * 3;
      b.limb(t, at[f], at[f + 1], at[f + 2], 0, 1, 0, 0, 0.985);
      for (let k = 0; k < 3; k++) b.p[f + 3 + k] = b.p[f + k] + at[f + 3 + k] - at[f + k];
      this.unhinge(t);
    }
  }

  private alight(holding: boolean, dt: number, jumped: boolean) {
    const b = this.body;
    if (holding && dt > 0) dt = Math.max(dt, this.real * CLAMPS);
    const stands = this.act === 'down' || this.act === 'hold' && this.role !== 'ankle' ? (1 - smooth(this.low, 0.1, 0.4)) * smooth(b.p[1] / b.scale, 0.38, 0.55) : 0, soon = jumped ? 1 : damp(0.035, dt);
    for (let e = 0; e < 2; e++) {
      const t = J.thighL + e * 4, f = (t + 2) * 3, k = f + 3, o = e * 2, { stood, gives, lowers, airs } = this;
      if (airs[e] > 0) airs[e] -= dt;
      const step = airs[e] > 0 ? 1 - airs[e] / TREADS : 1, up = stands * clamp(b.p[k + 1] - b.toe, 0, 0.24);
      lowers[e] += (up - lowers[e]) * soon;
      const gap = Math.max(0, b.p[k + 1] - b.toe), down = stood[e] ? gap * stands : Math.min(lowers[e], gap) * (1 - Math.sin(Math.PI * step));
      if (stands < 0.5 || jumped) stood[e] = 0;
      else if (!stood[e] && airs[e] < TREADS * 0.35 && gap - down < 0.03) { stood[e] = 1; this.stoodAt[o] = b.p[k] + gives[o]; this.stoodAt[o + 1] = b.p[k + 2] + gives[o + 1]; }
      const dx = this.stoodAt[o] - b.p[k], dz = this.stoodAt[o + 1] - b.p[k + 2];
      if (stood[e]) {
        gives[o] = dx; gives[o + 1] = dz;
        if (hypot(dx, dz) > TRAILS_BY || hypot(this.stoodAt[o] - b.p[t * 3], this.stoodAt[o + 1] - b.p[t * 3 + 2], b.p[t * 3 + 1] - b.toe) > b.leg * STRAINED) { stood[e] = 0; airs[e] = TREADS; }
      } else { const k = airs[e] > 0 ? Math.min(1, dt / airs[e]) * smooth(step, 0, 0.4) : soon; gives[o] -= gives[o] * k; gives[o + 1] -= gives[o + 1] * k; }
      if (down < 0.004 && hypot(gives[o], gives[o + 1]) < 0.004) continue;
      const x = b.p[k] - b.p[f], y = b.p[k + 1] - b.p[f + 1], z = b.p[k + 2] - b.p[f + 2], tx = b.p[f] + gives[o], tz = b.p[f + 2] + gives[o + 1];
      b.limb(t, tx, b.p[f + 1] - down, tz, Math.sin(this.facing), 0.15, Math.cos(this.facing), 0, 0.985);
      if (stood[e] && hypot(b.p[f] - tx, b.p[f + 2] - tz) > 0.004) { stood[e] = 0; airs[e] = TREADS; }
      b.p[k] = b.p[f] + x; b.p[k + 1] = b.p[f + 1] + y; b.p[k + 2] = b.p[f + 2] + z;
      if (this.unhinge(t)) { stood[e] = 0; airs[e] = TREADS; }
    }
    let low = holding ? Infinity : CLEAR;
    if (holding) for (let j = 0; j < JOINTS; j++) low = Math.min(low, b.p[j * 3 + 1] - (j === J.toeL || j === J.toeR ? b.toe : j === J.footL || j === J.footR ? b.ankle : j < J.clavL ? 0.14 * b.scale : KNEE * b.scale));
    const spare = Math.max(0, low - CLEAR);
    this.hover += (spare - this.hover) * (jumped || spare < this.hover ? 1 : damp(0.03, dt));
    if (this.hover > 1e-4) b.shift(0, JOINTS, 0, -this.hover, 0);
  }

  private planted(side: number) {
    const f = this.db.contact[this.clip.at + Math.min(this.clip.n - 1, Math.round(this.time))];
    return (f >> (this.mirror ? 1 - side : side)) & 1;
  }

  /** Lets go of every lean and crouch he carried from where he was. */
  private afresh() {
    this.coil = this.stretch = this.bow = this.driven = this.seize = this.rears = this.rear = this.wrestleWeight = this.guarding = this.crouch = this.leanX = this.leanZ = 0;
    this.brace.fill(0); this.leash.fill(1);
    this.nerve.steady();
  }

  private solve(raid: RaidView, p: PlayerView, others: readonly Actor[], dt: number, jumped: boolean, shared: number) {
    const stood = this.body.p[1]!;
    const b = this.body, act = p.act, lying = LYING.has(act), speed = hypot(p.vx, p.vz);
    b.roll = jumped ? 9 : 0.06 + dt * 24;
    if (jumped) this.afresh();
    b.ease = jumped ? 1 : 3 * dt;
    const holding = act === 'hold' && this.holds >= 0;
    const reel = act === 'blown' && this.clip.style === 'stumble';
    const grounded = (!lying || act === 'rise' || reel) && act !== 'leap' && this.height < 0.02 && !(this.stretched > 0.08 && (act === 'tackle' || act === 'whiff' || act === 'hold')) && !(act === 'whiff' && this.clip.style === 'flat') && !(act === 'tackle' && this.clip.take === FLAT_DIVE) && !(act === 'hold' && this.role === 'ankle') && !((act === 'hold' || act === 'struggle') && this.low > 0.2);

    const tenses = this.readies(raid, p, dt);
    const breaks = act === 'burst' || act === 'move' && this.tore < DRIVES_OUT.lasts ? 1 : 0;
    const coilGoal = act === 'move' && breaks ? DRIVES_OUT.coil : act === 'strike' && !this.strikeFoot ? 1.1 : act === 'feint' ? 0.6 : act === 'windup' ? 1.9 * this.gathers(p) : act === 'burst' ? 1.2 : act === 'dodge' ? (!p.raider ? 1.25 : this.clip.style === 'spin' ? 0.35 : 1.1) : act === 'move' ? Math.max(p.intent * 0.5, tenses, this.ringing ? CROUCHED : 0) * (p.raider ? 0 : 1) + (p.raider ? 0.7 : 0.15) * (1 - smooth(speed, 2, 5)) : act === 'watch' && this.fretting ? lerp(0.4, 1.2, this.seed) : act === 'struggle' ? this.digs() : 0;
    this.coil += (coilGoal - this.coil) * damp(act === 'windup' ? 0.04 : act === 'watch' || act === 'struggle' ? 0.12 : 0.06, dt);

    const mark = act === 'strike' && this.strikeOn >= 0 ? raid.players[this.strikeOn] : undefined, room = mark ? smooth(hypot(mark.x - p.x, mark.z - p.z), 0.6, 1.5) : 1;
    const out = act === 'strike' && !this.strikeFoot ? smooth(p.actTime, 0, Math.max(0.05, p.actHit)) * (1 - smooth(p.actTime, p.actHit + 0.08, Math.max(p.actHit + 0.2, p.actSpan))) * lerp(0.35, 1, room) : 0;
    const near = p.raider && (act === 'move' || act === 'feint') && !this.landed ? this.probes(raid, p) : 0;
    this.stretch += (Math.max(out, near) - this.stretch) * damp(out > near ? 0.013 : near > PROBES && near > this.stretch ? 0.035 : 0.09, dt);
    const bow = this.stretch * (mark ? smooth(hypot(mark.x - p.x, mark.z - p.z), NEARLY, FAR_OFF) : act === 'feint' ? FAKES : 1);
    this.bow += (bow - this.bow) * damp(bow > this.bow ? BOWS : 0.03, dt);
    this.driven += ((act === 'strike' ? this.bow : 0) - this.driven) * damp(0.03, act === 'strike' ? dt : Math.max(dt, this.real));
    if (act === 'strike' && p.actTime < p.actHit) this.reachYaw = mark ? Math.atan2(mark.x - p.x, mark.z - p.z) : this.theta;

    if (this.height > 0.02) this.landed = ABSORBS; else if (this.landed > 0) this.landed = Math.max(0, this.landed - dt);
    const lk = damp(0.05, dt), free = grounded && !holding && act !== 'struggle' ? 1 - this.landed / ABSORBS : 0;
    const run = speed / 7;
    let gx = clamp(this.ax * 0.011, -0.3, 0.3) * free, gz = clamp(this.az * 0.011, -0.3, 0.3) * free;
    if (act === 'move' && speed > 2) { gx += (p.vx / 7) * 0.11 * run; gz += (p.vz / 7) * 0.11 * run; }
    const ahead = p.vx * Math.sin(this.theta) + p.vz * Math.cos(this.theta), back = Math.min(0, gx * Math.sin(this.theta) + gz * Math.cos(this.theta)) * (1 - TIPS * smooth(ahead, 0, 1.5));
    gx -= back * Math.sin(this.theta); gz -= back * Math.cos(this.theta);
    const push = hypot(this.ax, this.az), braced = STEPS.has(act) ? (Math.min(BRACE * push, WIDEST) / (push || 1)) * free : 0, bk = jumped ? 1 : damp(0.04, dt);
    this.brace[0] -= (this.ax * braced + this.brace[0]) * bk; this.brace[1] -= (this.az * braced + this.brace[1]) * bk;
    this.leanX += (gx - this.leanX) * lk; this.leanZ += (gz - this.leanZ) * lk;

    let hx = this.x + this.nowHips[0] + Math.sin(this.reachYaw) * DRIVES_IN * this.driven, hy = this.nowHips[1], hz = this.z + this.nowHips[2] + Math.cos(this.reachYaw) * DRIVES_IN * this.driven;
    const lean = hypot(this.leanX, this.leanZ), sway = this.idle((act === 'watch' || act === 'bench' || act === 'dejected') && speed < STROLL && !this.afoot, dt);
    hx += Math.cos(this.theta) * sway * SWAYS; hz -= Math.sin(this.theta) * sway * SWAYS;
    b.fk(this.now, hx, hy, hz);
    if (Math.abs(sway) > 0.01) {
      qaxis(q0, 0, Math.sin(this.theta), 0, Math.cos(this.theta), sway * TILTS);
      b.swing(J.spine1, J.thighL, q0);
    }
    this.lean(p, dt, jumped);

    const gains = speed > 0.2 && act === 'move' ? (this.ax * p.vx + this.az * p.vz) / speed : 0;
    this.launch += (smooth(gains, 3, 10) - this.launch) * damp(0.04, dt);
    this.halt += (smooth(-gains, 5, 12) * smooth(ahead, 0.3, 1.2) - this.halt) * damp(-gains > 5 ? 0.025 : 0.12, dt);
    const soaks = Math.sin(Math.PI * Math.sqrt(this.landed / ABSORBS)) * (1 - RUNS_OUT[2] * smooth(speed, RUNS_OUT[0], RUNS_OUT[1]));
    const sinks = (1 - soaks) * (1 - 0.75 * this.launch * (1 - 0.8 * smooth(this.readied, 0, 0.6))) * this.coil * 0.11 * (this.afoot || act === 'burst' ? 1 : 0.9) + (1 - 0.85 * this.launch) * SINKS * smooth(hypot(this.brace[0], this.brace[1]), 0.08, WIDEST);
    const shut = act === 'dodge' && p.raider ? smooth(hypot(b.p[J.footL * 3] - b.p[J.footR * 3], b.p[J.footL * 3 + 2] - b.p[J.footR * 3 + 2]) / b.scale, 0.62, 0.3) : 0;
    this.rising += (shut * clamp(SPRINGS_UP[0] - b.p[1] / b.scale, 0, SPRINGS_UP[1]) - this.rising) * damp(0.045, dt);
    const dips = Math.min(LANDS * soaks, Math.max(0, b.p[1] / b.scale - DIPS_TO));
    const drop = lerp((Math.min(sinks, Math.max(0, b.p[1] / b.scale - SPRUNG - dips)) + Math.min(0.16 * this.bow, Math.max(0, b.p[1] / b.scale - HIPS_BOW)) + Math.max(SQUATS * this.manner.squats * Math.min(this.piling, this.stooping), this.lacks * (this.piling > 0.5 ? this.stooping : 1)) + dips + (act === 'leap' ? COILS * Math.sin(Math.PI * clamp(p.actTime / (p.actSpan * CROUCHES * 2), 0, 1)) : 0) - this.rising) * b.scale, Math.max(0, b.p[1] - GENUFLECTS[2] * b.scale), this.kneeling);
    if (lean > 1e-4 || Math.abs(drop) > 1e-4) {
      qaxis(q0, 0, this.leanZ / (lean || 1), 0, -this.leanX / (lean || 1), lean);
      for (let j = 0; j < J.thighL; j++) {
        qrot(v0, 0, q0, 0, b.p[j * 3] - this.x, b.p[j * 3 + 1], b.p[j * 3 + 2] - this.z);
        b.p[j * 3] = this.x + v0[0]; b.p[j * 3 + 1] = v0[1] - drop; b.p[j * 3 + 2] = this.z + v0[2];
        qmul(b.g, j * 4, q0, 0, b.g, j * 4);
      }
      for (let e = 0; e < 2; e++) {
        const t = J.thighL + e * 4;
        qrot(v0, 0, b.g, 0, b.off[t * 3], b.off[t * 3 + 1], b.off[t * 3 + 2]);
        const dx = b.p[0] + v0[0] - b.p[t * 3], dy = b.p[1] + v0[1] - b.p[t * 3 + 1], dz = b.p[2] + v0[2] - b.p[t * 3 + 2];
        b.p[t * 3] += dx; b.p[t * 3 + 1] += dy; b.p[t * 3 + 2] += dz;
      }
    }

    const prey = act === 'windup' ? others[raid.players.findIndex((q) => q.raider)] : undefined;
    const seizing = prey ? PAWS[2] * smooth(hypot(prey.x - this.x, prey.z - this.z), PAWS[1] + (prey.act === 'struggle' ? PAWS[3] : 0), PAWS[0] + (prey.act === 'struggle' ? PAWS[3] : 0)) : act === 'tackle' || act === 'whiff' && (this.clip.style === 'flat' ? this.toppling || this.splat < OUTSTRETCHED.holds : p.actTime < CLUTCHES) ? 1 : 0;
    this.seize += (seizing - this.seize) * (jumped ? 1 : damp(seizing ? 0.05 : 0.09, dt));
    this.gropes(raid, p, others, dt);
    if (this.seize > 0.02 && !prey) {
      qaxis(q0, 0, Math.cos(this.theta), 0, -Math.sin(this.theta), Math.min(Math.max(THROWS[p.tackle], act === 'tackle' ? LEANS_AT_LEAST - b.pitch(this.theta) : 0) * this.seize, Math.max(0, DIPS - b.pitch(this.theta))));
      b.swing(J.spine1, J.thighL, q0);
    }
    if (this.bow > 0.02) {
      qaxis(q0, 0, Math.cos(this.reachYaw), 0, -Math.sin(this.reachYaw), Math.min(0.72 * this.bow, Math.max(0, BENDS - b.pitch(this.reachYaw))) * smooth(Math.cos(this.reachYaw - this.facing), -0.4, 0.4));
      b.swing(J.spine1, J.thighL, q0);
    }
    if (this.coil > 0.02) {
      qrot(v0, 0, b.g, 0, 1, 0, 0);
      const f = hypot(v0[0], v0[2]) || 1;
      qaxis(q0, 0, v0[0] / f, 0, v0[2] / f, this.coil * (act === 'burst' ? 0 : this.afoot ? 0.28 : 0.12));
      b.swing(J.spine1, J.thighL, q0);
    }
    const idle = act === 'ready' ? 1 : 0;
    this.sway += (idle - this.sway) * damp(0.12, dt);
    if (this.sway > 0.02) {
      const beat = this.clock * 4.1 + this.seed * 9, side = Math.sin(beat) * (p.raider ? 0.055 : 0.03) * this.sway;
      b.shift(0, JOINTS, Math.cos(this.theta) * side, (p.raider ? -LOADS * Math.sin(beat) ** 2 : -0.012) * this.sway, -Math.sin(this.theta) * side);
    }
    this.crouch += ((act === 'strike' && this.strikeFoot ? this.nerve.tension : 0) - this.crouch) * damp(0.05, dt);
    if (this.crouch > 0.02) b.shift(0, JOINTS, 0, -clamp(b.p[1] - 0.8 * b.scale, 0, 0.2) * this.crouch, 0);
    this.nerve.body(b, p, this.theta, dt);
    this.guarding += ((act === 'move' && !holding ? smooth(0.97 * b.scale - b.p[1], 0, 0.1) : 0) - this.guarding) * damp(0.1, dt);
    const short = this.guarding * (OVER - b.pitch(this.theta));
    if (short > 0.004) { qaxis(q0, 0, Math.cos(this.theta), 0, -Math.sin(this.theta), short); b.swing(J.spine1, J.thighL, q0); }
    const pitch = b.pitch(this.theta), excess = act === 'move' ? Math.max(smooth(speed, 3, 5) * Math.max(0, pitch - PITCHED - DRIVES * push), this.halt * Math.max(0, pitch - HALTS)) : act === 'windup' || act === 'feint' || act === 'dodge' && !p.raider ? Math.max(0, pitch - STOOPS) : act === 'struggle' ? Math.min(0, pitch - DRIVEN / Math.max(1, this.pinners)) * (1 - this.low) : act === 'whiff' && this.clip.style !== 'flat' ? Math.min(0, pitch - STAYS_LOW - OVERSHOOTS * smooth(p.actTime, 0.02, 0.16) * (1 - smooth(p.actTime, 0.3, 0.55))) : act === 'dodge' && this.clip.style !== 'spin' ? Math.min(0, pitch + ARCHES) + Math.max(0, pitch - LOOKS_UP) : 0;
    const drives = act === 'move' ? Math.min(0, pitch - TEARS[0] * (1 - smooth(this.tore, TEARS[1], TEARS[2])) * smooth(speed, 2, 4)) : 0;
    this.rears += ((this.tore < TEARS[2] && drives < 0 ? drives : excess) - this.rears) * damp(0.06, dt);
    if (Math.abs(this.rears) > 0.004) { qaxis(q0, 0, Math.cos(this.theta), 0, -Math.sin(this.theta), -this.rears); b.swing(J.spine1, J.thighL, q0); }
    this.engages(raid, p, others, dt, jumped, lying, grounded, speed, mark);
    if (jumped || act !== 'celebrate' && act !== 'dejected') this.climbing = true;
    else if (this.climbing) {
      const most = Math.max(stood, CLIMBS.from * b.scale) + CLIMBS.speed * dt;
      this.climbing = p.actTime < CLIMBS.least || b.p[1]! > most;
      this.crouches(most, 1);
    }
    this.contacts(raid, p, others, dt, jumped, shared, lying, grounded, breaks);
  }

  /** What the arms, legs and trunk do about the men near him. */
  private engages(raid: RaidView, p: PlayerView, others: readonly Actor[], dt: number, jumped: boolean, lying: boolean, grounded: boolean, speed: number, mark: PlayerView | undefined) {
    const b = this.body, act = p.act, holding = act === 'hold' && this.holds >= 0;
    this.carriage.update(p, this.nerve.tension, speed, dt);
const ease = (act === 'dejected' || act === 'celebrate' ? 1 : this.carriage.weight) * (1 - smooth(speed, 0.5, 1.5));
    this.upright += (ease - this.upright) * damp(ease < this.upright ? 0.03 : 0.15, dt);
    if (grounded) this.carriage.body(b, this.theta);
    this.breathe(p, dt);
    this.exult(raid, p, dt);
    if (act === 'blown') this.trail(p);
    this.wrestleWeight += ((act === 'struggle' ? 1 - this.low : 0) - this.wrestleWeight) * damp(0.06, dt);
    if (this.wrestleWeight > 0.02) this.strain(raid, p, dt);
    this.buck(raid, p, dt);
    this.flyLow(raid, p, dt);
    this.hurls(p, dt);
    this.bellyDown(dt);
    if (act === 'hold' && this.role === 'ankle') this.hauls();
    this.lengthen(dt, jumped);
    this.shies(raid, p, dt, jumped);
    this.smother(dt);
    this.plunge(raid, p, others, dt);
    this.dragged(holding, dt);
    b.hinge(1 - this.low);
    b.human(J.spine1, J.neck);
    this.carries(raid, p, others, dt, jumped, grounded, speed, mark);
    this.attends(raid, p, others, dt, lying, grounded);
  }

  /** Where his weight and feet go, and his hold on a man. */
  private carries(raid: RaidView, p: PlayerView, others: readonly Actor[], dt: number, jumped: boolean, grounded: boolean, speed: number, mark: PlayerView | undefined) {
    const act = p.act, holding = act === 'hold' && this.holds >= 0;
    this.flows(jumped, dt);
    this.weigh(speed, dt, jumped, grounded && !this.turnsOver);
    this.fallen(p, others);
    this.bases(p, dt);
    this.feet(p, dt, jumped, grounded);
    this.standOff(mark && !this.strikeFoot ? others[this.strikeOn] : undefined, dt);
    this.poise(p, dt, jumped, grounded);
    this.reach(raid, p, others, dt);
    if (!holding) this.wrenched = this.clambered = 0;
    if (holding) { this.wrenches(others[this.holds]!, dt); this.rocks(others[this.holds]!, raid, dt); this.slump(dt); this.clinch(raid, others, dt); this.clambers(others[this.holds]!, dt); this.crowd(raid, others); } else { this.letGo(dt); this.holdWeight[0] *= 1 - damp(0.05, dt); this.holdWeight[1] *= 1 - damp(0.05, dt); }
    this.legs(grounded, dt);
  }

  /** Where he looks, and what his hands do. */
  private attends(raid: RaidView, p: PlayerView, others: readonly Actor[], dt: number, lying: boolean, grounded: boolean) {
    const b = this.body, act = p.act, holding = act === 'hold' && this.holds >= 0;
    this.stamp(p, others, dt);
    if (grounded && !holding && act !== 'struggle' && act !== 'pinned' && this.height < 0.02) this.props();
    if (!lying) this.look(raid, p, others, dt); else this.gazing = false;
    b.human(J.neck, J.clavL);
    if (!lying) { this.nerve.head(b); this.carriage.head(b, this.theta); this.nerve.hands(b, p, this.theta); this.rest.update(b, act === 'watch' || act === 'bench' || act === 'dejected' ? (act === 'bench' && this.overlay.act === 'dejected' && this.overlayWeight > 0.3 ? this.overlay : this.clip).stance : undefined, this.mirror, dt); this.link(); } else b.press.fill(0);
    this.veer(raid, p, others, dt);
    if (this.seize > 0.02) this.snatch(raid, p, others);
    if (holding || this.holdWeight[0] > 0.02) this.grips(others);
    if (holding) this.duckIn(others[this.holds].flesh);
    if (holding) for (let i = 0; i < raid.players.length; i++) { const o = raid.players[i]; if (i !== this.index && o.act === 'hold') this.duckIn(others[i].flesh); }
    if (p.raider) this.wards(raid, p, dt);
    this.strikeArm();
    this.wrung = 0;
    if (p.raider) this.topples(p, others, dt);
    if (this.wrestleWeight > 0.02) { this.bucks(); this.wrestle(raid, others, dt); }
    this.saves(p, dt);
    this.whips(dt);
    this.crashes();
  }

  /** What the mat and other bodies allow of it, and the pose that is drawn. */
  private contacts(raid: RaidView, p: PlayerView, others: readonly Actor[], dt: number, jumped: boolean, shared: number, lying: boolean, grounded: boolean, breaks: number) {
    const b = this.body, act = p.act, holding = act === 'hold' && this.holds >= 0;
    this.pushesOff(p, dt, jumped);
    this.drivesOut += (breaks - this.drivesOut) * damp(breaks ? 0.03 : 0.14, dt);
    if (this.drivesOut > 0.02 && grounded) this.crouches(DRIVES_OUT.hips * b.leg, this.drivesOut);
    const joins = act === 'windup' && raid.players.some((q) => q.raider && q.act === 'struggle') ? smooth(p.actTime / p.actSpan, 0, 0.6) : 0;
    this.joining += (joins - this.joining) * damp(holding ? 0.14 : 0.03, dt);
    if (act === 'windup') this.joinsAt = p.tackle === 'ankle' || p.tackle === 'thigh' ? JOINS.leg : JOINS.trunk;
    if (this.joining > 0.02 && (grounded || holding)) this.crouches(this.joinsAt * b.leg, this.joining);
    this.post(dt);
    this.squash(others, dt);
    if (p.raider) this.jolt(others);
    this.claw();
    this.stopShort(raid, p, dt);
    this.accents(p, dt);
    this.looms(raid, p, others, dt);
    this.harries(raid, p, others, dt);
    this.calls(raid, others, dt);
    this.meets(raid, p, others, dt);
    this.cowers(raid, p, others, dt);
    this.echo(dt, jumped);
    this.clasps(others, p, dt, jumped);
    this.comesDown(raid, p, others, dt, jumped, shared, lying, grounded);
    this.draws(raid, p, others, dt, jumped, lying, grounded);
  }

  /** How a holder's head, arms and legs close on the man he has. */
  private clasps(others: readonly Actor[], p: PlayerView, dt: number, jumped: boolean) {
    const b = this.body, act = p.act, holding = act === 'hold' && this.holds >= 0;
    const most = NECKS[act] ?? FIGHTS, soon = jumped ? 1 : damp(0.08, dt);
    for (let i = 0; i < 4; i++) this.neck[i] += (most[i] - this.neck[i]) * soon;
    b.carryHead(this.neck);
    b.human(J.clavL, J.thighL);
    this.facesGrip(holding ? others[this.holds] : undefined, dt);
    if (holding) { for (let n = 0; n < REGRIPS; n++) { this.grips(others); b.human(J.clavL, J.thighL); } }
    if (holding && others[this.holds]) this.reachRound(others[this.holds]!, dt);
    if (holding && others[this.holds]) this.closesOn(others[this.holds]!, dt); else this.graspOff.fill(0);
    if (this.slumped > 0.005 || holding && this.plunged > 0.02) this.legsLie();
    this.legsSlap(dt);
    if (holding) this.drive(Math.max(this.bucking, (this.role === 'ankle' ? HAULED : SCRABBLES * smooth(this.low, 0.3, 0.6) * lerp(1, this.burst, smooth(this.low, 0.6, 1))) * this.holdWeight[0] * (1 - this.atRest)));
    if (holding) this.trailsToes();
    if (holding && this.low > 0.2) { b.human(J.thighL, J.calfL); b.human(J.thighR, J.calfR); }
    if (holding && this.low > 0.5) { if (this.grapples === 'lie') { this.drawsUp(dt); this.kneesClose(smooth(this.low, 0.5, 0.9)); } else this.plantsKnee(smooth(this.low, 0.5, 0.9), dt); this.thighsLie(); this.shinsLie(); if (this.grapples === 'kneel') for (const [t] of LEGS) b.human(t, t + 3); } else {
      this.drawnUp = 0;
      if (holding && this.role === 'ankle') { const down = smooth(b.p[1] / b.scale, SHINS_DOWN[0], SHINS_DOWN[1]); this.kneesLie(down); this.shinsLie(down); }
    }
    if (p.raider && !this.turnsOver && (act === 'down' || act === 'rise') && !this.supine()) this.shinsLie(act === 'down' ? smooth(p.actTime, 0.1, 0.3) : 1 - smooth(p.actTime, 0.1, 0.35));
  }

  /** What the mat lets him do, at the speed a body can do it. */
  private comesDown(raid: RaidView, p: PlayerView, others: readonly Actor[], dt: number, jumped: boolean, shared: number, lying: boolean, grounded: boolean) {
    const b = this.body, act = p.act, holding = act === 'hold' && this.holds >= 0;
    this.breakFall(p, dt);
    this.swipes(raid, p, others, dt);
    this.levels();
    this.tucks();
    this.foldsKnees();
    if (holding && this.onBelly > 0.02) this.trailsLegs(this.onBelly);
    if (!grounded || lying || act === 'hold' || b.p[1] < NEARS_MAT * b.scale) this.floor(); else this.palms();
    this.pushesUp(dt);
    this.handsFlat();
    this.clear(act);
    this.kneeDrive(p, dt);
    this.scramble(p, dt);
    if (p.act === 'celebrate') this.unarch();
    if (p.act === 'rise' && !p.raider && raid.phase === 'raid') this.slipsOff(raid, p, others);
    if (holding && this.low > 0.3) this.sparesHead(others[this.holds]!.body);
    b.lashes = act === 'strike'; b.slaps = this.strikeSide; b.binds = holding || lying || act === 'rise'; b.boots = act === 'strike' && this.strikeFoot ? this.strikeSide : -1;
    b.grips = holding; for (let e = 0; e < 2; e++) b.loose[e] = this.locked[e] === 0 && this.foot[e * 3 + 1] > b.toe + 0.06;
    b.temper(clamp(shared * 60, 1, 3), act === 'strike' ? 1.7 : QUICK.has(act) ? 1 : 0.62, STRIDING.has(act) ? SWINGS : holding ? lerp(1, LIES_CALM, Math.max(smooth(this.low, 0.5, 0.9), raid.players[this.holds]!.act === 'pinned' ? smooth(raid.players[this.holds]!.actTime, 0, 0.3) : 0)) : 1, jumped, holding ? -1 : lerp(RIBS, -1, this.holdWeight[0]));
    if (holding) this.keeps();
    if (!grounded || lying || act === 'hold') { this.liftsHands(); if (!this.turnsOver) this.elbowsUp(); this.surface(this.turnsOver ? ROLLED_ON : SETTLED); }
    if (act === 'tackle' || this.dashed >= 0 || this.lungesOn >= 0) this.clearMat();
    this.alight(holding || act === 'down' || act === 'whiff' && this.clip.style === 'flat' && !this.toppling, dt, jumped);
    this.mounts(raid, p, others, dt);
    if (holding) { if (this.grapples === 'lie') { const sag = smooth(b.p[1] / b.scale, HEFTED[0], HEFTED[1]) * smooth(this.low, 0.3, 0.5) * (1 - this.drawnUp); this.kneesLie(sag, HEFTED[2]); this.shinsLie(sag, HEFTED[3]); } this.dig(smooth(p.actTime, 0, 0.1)); if (this.low > 0.5) { b.human(J.thighL, J.calfL); b.human(J.thighR, J.calfR); } }
  }

  /** The last corrections, and the pose that is drawn. */
  private draws(raid: RaidView, p: PlayerView, others: readonly Actor[], dt: number, jumped: boolean, lying: boolean, grounded: boolean) {
    const b = this.body, act = p.act, holding = act === 'hold' && this.holds >= 0;
    const hung = act === 'struggle' ? Math.max(0, Math.min(b.p[J.toeL * 3 + 1], b.p[J.toeR * 3 + 1]) - b.toe - SKIMS) * (1 - smooth(this.low, 0.1, 0.4)) : 0;
    this.dangling += (hung - this.dangling) * (jumped ? 1 : damp(0.02, dt));
    if (this.dangling > 0.002) b.shift(0, JOINTS, 0, -this.dangling, 0);
    this.hop(raid, p, others, dt);
    if (p.raider) this.spares(raid, p, others, dt);
    if (act === 'blown') this.thighsLie();
    if (this.flowsOn < FLOWS && !jumped) { const over = b.p[1]! - this.leftAt[1]! - Math.max(0.01, RISES_BY * dt); if (over > 0) b.shift(0, JOINTS, 0, -over, 0); }
    if (act === 'rise') for (const t of [J.thighL, J.thighR]) b.human(t, t + 1);
    if (!grounded || lying || holding) this.soles(jumped ? 1 : damp(0.05, dt)); else this.soleUp.fill(0);
    this.vault(p, dt);
    for (const f of [J.footL, J.footR]) if (act === 'leap' || act === 'rise' || act === 'move' && b.p[f * 3 + 1] > CARRIED * b.scale) b.human(f, f + 1);
    for (let k = 0; k < 3; k++) this.leftAt[k] = b.p[k];
    this.flesh.wrap(b);
    if (!holding) this.jostle(raid, p, others);
    b.human(J.handL, J.handL + 1); b.human(J.handR, J.handR + 1);
    this.fingers(p, dt);

    const panting = p.raider && raid.phase === 'raid' ? 0.04 + 0.03 * Math.sin(this.clock * 7) : 0;
    const roar = act === 'awaken' || act === 'burst' ? 0.42 : act === 'struggle' ? 0.2 : 0;
    b.write(this.hands, Math.max(panting, roar));
  }

  /** Seconds since he let go, where his hips were last drawn, and how far from there his next move would start. */
  private flowsOn = Infinity;
  private readonly leftAt = new Float64Array(3);
  private readonly owed = new Float64Array(3);
  /** A man who lets go moves on from where he is. */
  private flows(jumped: boolean, dt: number) {
    const b = this.body;
    if (jumped) this.flowsOn = Infinity;
    if (this.flowsOn === 0) for (let k = 0; k < 3; k++) this.owed[k] = this.leftAt[k] - b.p[k];
    const w = 1 - smooth(this.flowsOn, 0, FLOWS);
    if (w > 0) b.shift(0, JOINTS, this.owed[0] * w, this.owed[1] * w, this.owed[2] * w);
    this.flowsOn += dt;
  }

  /** How far he leans his reach toward a man he could touch next. */
  private probes(raid: RaidView, p: PlayerView): number {
    let best = 0;
    for (const q of raid.players) {
      if (q.side === p.side || !q.onMat || LYING.has(q.act)) continue;
      const dx = q.x - p.x, dz = q.z - p.z, far = hypot(dx, dz), front = (dx * Math.sin(this.theta) + dz * Math.cos(this.theta)) / (far || 1);
      const w = PROBES * (1 - smooth(far, 1.4, 2.6)) * smooth(front, 0.3, 0.8);
      const closes = ((p.vx - q.vx) * dx + (p.vz - q.vz) * dz) / (far || 1), soon = closes > 1 && raid.phase === 'raid' ? FORESEES.arm * (1 - smooth((far - FORESEES.near) / closes, FORESEES.least, FORESEES.most)) * smooth(front, 0, 0.5) : 0;
      if (Math.max(w, soon) > best) { best = Math.max(w, soon); this.reachYaw = Math.atan2(dx, dz); }
    }
    return best;
  }

  /** Keeps whatever limb is on the mat where it is and lets the body move over it. */
  private lean(p: PlayerView, dt: number, jumped: boolean) {
    const b = this.body, on = p.act === 'rise' || p.act === 'pinned' && this.pinners === 0 || p.act === 'down';
    if (!on || jumped) { this.prop = -1; return; }
    let low = Infinity, pick = -1;
    for (let i = 0; i < PROPS.length; i++) {
      const [j, r] = PROPS[i], h = b.p[j * 3 + 1] - r * b.scale - (i === this.prop ? 0.045 : 0);
      if (h < low) { low = h; pick = i; }
    }
    if (low > 0.05) { this.prop = -1; return; }
    const o = PROPS[pick][0] * 3;
    if (pick === this.prop) {
      const { anchor } = this;
      anchor[0] += p.vx * dt; anchor[1] += p.vz * dt;
      const dx = anchor[0] - b.p[o], dz = anchor[1] - b.p[o + 2], l = hypot(dx, dz) || 1, k = Math.min(1, (4 * dt) / l);
      this.driftX += dx * k; this.driftZ += dz * k; this.x += dx * k; this.z += dz * k;
      b.shift(0, JOINTS, dx * k, 0, dz * k);
      const far = hypot(this.driftX, this.driftZ), keep = Math.max(0.8, far - RETURNS * dt) / (far || 1);
      if (far > 0.8) { this.driftX *= keep; this.driftZ *= keep; }
    }
    this.prop = pick;
    this.anchor[0] = b.p[o]; this.anchor[1] = b.p[o + 2];
  }

  /** Arms stay out of the ribs and head, thighs out of each other. */
  private clear(act: Act) {
    const b = this.body;
    this.flesh.wrap(b);
    for (let e = 0; e < 2; e++) {
      const a = J.upperArmL + e * 4, el = (a + 1) * 3, h = (a + 2) * 3;
      for (let n = 0; n < 2; n++) {
        const mx = (b.p[el] + b.p[h]) / 2, my = (b.p[el + 1] + b.p[h + 1]) / 2, mz = (b.p[el + 2] + b.p[h + 2]) / 2;
        const d = this.flesh.sink(b.p[el], b.p[el + 1], b.p[el + 2], 0.045 * b.scale, v0);
        if (d > 0.004) this.nudge(a, a + 1, d);
        const f = this.flesh.sink(mx, my, mz, 0.04 * b.scale, v0);
        if (f > 0.004) this.nudge(a, a + 1, f);
        const k = this.flesh.sink(b.p[h], b.p[h + 1], b.p[h + 2], 0.04 * b.scale, v0);
        if (k > 0.004) this.nudge(a + 1, a + 2, k);
      }
      const s = a * 3, x = b.p[h] - b.p[s], y = b.p[h + 1] - b.p[s + 1], z = b.p[h + 2] - b.p[s + 2], l = hypot(x, y, z) || 1, least = b.arm * 0.27;
      if (l < least) b.limb(a, b.p[s] + (x / l) * least, b.p[s + 1] + (y / l) * least, b.p[s + 2] + (z / l) * least, 0, 0, 0, 0);
    }
    if (act === 'strike' && this.strikeFoot) return;
    const kl = J.calfL * 3, kr = J.calfR * 3, tl = J.thighL * 3, tr = J.thighR * 3;
    let deep = 0;
    for (let i = 1; i <= 3; i++) {
      const t = i / 3, d = hypot(lerp(b.p[tl], b.p[kl], t) - lerp(b.p[tr], b.p[kr], t), lerp(b.p[tl + 1], b.p[kl + 1], t) - lerp(b.p[tr + 1], b.p[kr + 1], t), lerp(b.p[tl + 2], b.p[kl + 2], t) - lerp(b.p[tr + 2], b.p[kr + 2], t));
      deep = Math.max(deep, (0.15 * b.scale - d) / t);
    }
    if (deep < 0.006) return;
    qrot(v1, 0, b.g, 0, 1, 0, 0);
    for (let e = 0; e < 2; e++) {
      const t = J.thighL + e * 4, m = e === 0 ? 1 : -1, f = (t + 2) * 3, x = b.p[(t + 1) * 3] - b.p[t * 3], y = b.p[(t + 1) * 3 + 1] - b.p[t * 3 + 1], z = b.p[(t + 1) * 3 + 2] - b.p[t * 3 + 2];
      const fx = b.p[f], fy = b.p[f + 1], fz = b.p[f + 2], push = Math.min(deep, 0.16) * 0.55 * m;
      qbetween(q1, 0, x, y, z, x + v1[0] * push, y + v1[1] * push, z + v1[2] * push);
      b.swing(t, t + 4, q1);
      b.limb(t, fx, fy, fz, 0, 0, 0, 0, 1.03);
      const k = t + 3, a = t + 2;
      for (const j of [a, k]) qdiv(b.g, j * 4, q1, 0, b.g, j * 4);
      qrot(v0, 0, b.g, a * 4, b.off[k * 3], b.off[k * 3 + 1], b.off[k * 3 + 2]);
      b.p[k * 3] = b.p[a * 3] + v0[0]; b.p[k * 3 + 1] = b.p[a * 3 + 1] + v0[1]; b.p[k * 3 + 2] = b.p[a * 3 + 2] + v0[2];
    }
  }

  /** Metres his head is to the left of the line through the other man's chest. */
  private beside(o: Body) {
    const h = J.head * 3, c = J.chest * 3;
    return (this.body.p[h] - o.p[c]) * Math.cos(this.theta) - (this.body.p[h + 2] - o.p[c + 2]) * Math.sin(this.theta);
  }

  private veers = 0;

  /** Going in on his feet he takes his head past the outside of the raider, not into his face. */
  private veer(raid: RaidView, p: PlayerView, others: readonly Actor[], dt: number) {
    const b = this.body, o = p.act === 'windup' || p.act === 'tackle' && this.clip.take !== FLAT_DIVE ? others[raid.players.findIndex((q) => q.raider)]?.body : undefined, sin = Math.sin(this.theta), cos = Math.cos(this.theta);
    let goal = 0;
    if (o) {
      const h = J.head * 3, c = J.chest * 3, ahead = (o.p[c] - b.p[h]) * sin + (o.p[c + 2] - b.p[h + 2]) * cos, aside = this.beside(o);
      goal = (aside < 0 ? -1 : 1) * Math.max(0, SIDLES * b.scale - Math.abs(aside)) * smooth(ahead, 0.9, 0.4) * smooth(ahead, -0.35, -0.1);
    }
    this.veers += (goal - this.veers) * damp(o ? 0.03 : 0.1, dt);
    if (Math.abs(this.veers) < 0.004) return;
    qaxis(q0, 0, -sin, 0, -cos, clamp(this.veers / (0.55 * b.scale), -0.5, 0.5));
    b.swing(J.spine1, J.thighL, q0);
  }

  /** A holder's head goes beside the other man, not into him. */
  private duckIn(o: Flesh) {
    const b = this.body, h = J.head * 3, r = 0.1 * b.scale;
    for (let n = 0; n < 2; n++) {
      const d = o.sink(b.p[h], b.p[h + 1] + 0.03, b.p[h + 2], r, v0);
      if (d < 0.005) return;
      const j = n === 0 ? J.spine2 : J.neck, c = j * 3, x = b.p[h] - b.p[c], y = b.p[h + 1] - b.p[c + 1], z = b.p[h + 2] - b.p[c + 2], k = Math.min(d, 0.2);
      qbetween(q1, 0, x, y, z, x + v0[0] * k, y + v0[1] * k, z + v0[2] * k);
      b.swing(j, n === 0 ? J.thighL : J.clavL, q1);
    }
  }

  /** Swings joint `j` so that the joint `end` it carries moves `d` along v0. */
  private nudge(j: number, end: number, d: number) {
    const b = this.body, x = b.p[end * 3] - b.p[j * 3], y = b.p[end * 3 + 1] - b.p[j * 3 + 1], z = b.p[end * 3 + 2] - b.p[j * 3 + 2], k = Math.min(d, 0.2) * 1.1;
    qbetween(q1, 0, x, y, z, x + v0[0] * k, y + v0[1] * k, z + v0[2] * k);
    const a = j - ((j - J.upperArmL) % 4);
    b.swing(j, a + 3, q1);
  }

  /** Finds out how far this holder must give way to the raider and to those who had hold of him first. */
  private crowd(raid: RaidView, others: readonly Actor[]) {
    const b = this.body;
    out2.fill(0);
    this.flesh.wrap(b);
    this.flesh.press(others[this.holds].flesh, out2, 0.03);
    const deep = hypot(out2[0], out2[1]), cx = Math.cos(this.ring), cz = Math.sin(this.ring), asideX = 0.9 * (cx * deep - out2[0]), asideZ = 0.9 * (cz * deep - out2[1]);
    const mine = raid.players[this.index].actTime;
    for (let i = 0; i < raid.players.length; i++) {
      const o = raid.players[i];
      if (i !== this.index && o.act === 'hold' && (o.actTime > mine || o.actTime === mine && i < this.index)) {
        const into = this.flesh.press(others[i].flesh, out2, 0.03) * (1 - smooth(this.low, 0.3, 0.8)), round = Math.sign(wrap(this.ring - others[i].ring)) || 1;
        out2[0] -= cz * round * into; out2[1] += cx * round * into;
      }
    }
    this.press[0] = this.press[0] * 0.985 + (out2[0] + asideX) * 0.48; this.press[1] = this.press[1] * 0.985 + (out2[1] + asideZ) * 0.48;
    const l = hypot(this.press[0], this.press[1]);
    if (l > YIELDS) { this.press[0] *= YIELDS / l; this.press[1] *= YIELDS / l; }
    const h = damp(0.04, this.tick > 0 ? Math.max(this.tick, this.real * CLAMPS) : 0);
    this.shove[0] += (out2[0] * 0.8 - this.shove[0]) * h; this.shove[1] += (out2[1] * 0.8 - this.shove[1]) * h;
    const [x, z] = this.shove;
    b.shift(0, JOINTS, x, 0, z);
    this.carryFeet(x, z);
  }

  private heaped = false;
  private parted = 0.6;
  /** Men on their feet who run into each other give way by the depth of the flesh, and always apart, however their limbs are crossed. */
  private jostle(raid: RaidView, p: PlayerView, others: readonly Actor[]) {
    out2.fill(0);
    let hails = false;
    if (p.act === 'down' && this.actBefore !== 'down') this.press.fill(0);
    this.actBefore = p.act;
    const thrown = p.act === 'blown' && p.actTime > 0.05;
    this.heaped = false;
    if (p.onMat && (thrown || YIELDING.has(p.act) || settling(p))) for (let i = 0; i < raid.players.length && i < others.length; i++) {
      const o = raid.players[i];
      if (i === this.index || !o.onMat || (thrown ? !o.raider && !LYING.has(o.act) : o.act === 'blown') || hypot(others[i].x - this.x, others[i].z - this.z) > (LYING.has(o.act) || o.act === 'hold' ? 2 : 1.4)) continue;
      if (raid.phase !== 'raid' && o.raider && o.side !== p.side && !LYING.has(o.act) && o.act !== 'struggle' && o.act !== 'dejected' && !(p.act === 'down' || p.act === 'celebrate')) {
        const ax = this.x - others[i].x, az = this.z - others[i].z, l = hypot(ax, az) || 1, backs = HAILED.backs * Math.max(0, HAILED.room - l) / l;
        hails = true; out2[0] += ax * backs; out2[1] += az * backs;
      }
      const x = out2[0], z = out2[1];
      const deep = this.flesh.press(others[i].flesh, out2, 0.03);
      if (deep <= 0 || (LYING.has(p.act) || LYING.has(o.act)) && !(p.act === 'rise' && (p.side === o.side || raid.phase !== 'raid' && o.act !== 'pinned'))) continue;
      if (p.raider && o.side !== p.side && o.act === 'whiff' && !this.brushedBy.has(o.id)) {
        const v = hypot(o.vx, o.vz) || 1;
        this.brushedBy.add(o.id); if (p.act !== 'dodge') this.nerve.hit(o.vx / v, o.vz / v, BRUSHED, false, 0.3 * Math.sign(o.vx * Math.cos(this.theta) - o.vz * Math.sin(this.theta)));
      }
      const mates = p.side === o.side, up = mates && p.act !== 'rise' && o.act !== 'rise', c = J.chest * 3, seen = mates && o.act === 'hold', ax = seen ? this.body.p[c] - others[i].body.p[c] : up ? p.x - o.x : this.x - others[i].x, az = seen ? this.body.p[c + 2] - others[i].body.p[c + 2] : up ? p.z - o.z : this.z - others[i].z, l = hypot(ax, az) || 1;
      if (seen) this.heaped = true;
      if (mates) { out2[0] = x + (ax / l) * deep; out2[1] = z + (az / l) * deep; continue; }
      const back = ((out2[0] - x) * ax + (out2[1] - z) * az) / (l * l);
      if (back < 0) { out2[0] -= 2 * back * ax; out2[1] -= 2 * back * az; }
    }
    const least = p.raider ? 0.6 : 0.9, gives = least + (1.2 - least) * smooth(hypot(out2[0], out2[1]), 0.08, 0.2), gave = raid.phase === 'raid' ? 0 : hypot(this.press[0], this.press[1]) * 0.985;
    this.press[0] = this.press[0] * 0.96 + out2[0] * gives; this.press[1] = this.press[1] * 0.96 + out2[1] * gives;
    this.squeeze = hypot(out2[0], out2[1]);
    if (this.squeeze > JOSTLES[0] && this.clock > this.jostledAt + JOSTLES[2] && !p.raider && (p.act === 'move' || p.act === 'watch')) {
      this.jostledAt = this.clock;
      const x = out2[0] / this.squeeze, z = out2[1] / this.squeeze;
      this.nerve.hit(x, z, JOSTLES[1] * clamp(0.5 + 0.2 * hypot(p.vx, p.vz), 0.5, 1.3), false, 0.4 * Math.sign(x * Math.cos(this.theta) - z * Math.sin(this.theta)));
    }
    const l = hypot(this.press[0], this.press[1]), goal = this.heaped && !p.human ? OFF_PILE : 0.6;
    this.parted += (goal - this.parted) * damp(goal > this.parted ? 0.06 : 0.5, this.tick);
    const most = hails ? HAILED.most : Math.max(gave, thrown ? 0.5 : p.act === 'rise' && !p.raider ? 0.95 : this.parted);
    if (l > most) { this.press[0] *= most / l; this.press[1] *= most / l; }
  }

  private pride = 0;

  /** The catch is made: a man who still lies on the raider props himself up and roars. */
  private exult(raid: RaidView, p: PlayerView, dt: number) {
    const b = this.body, up = p.act === 'hold' && raid.phase !== 'raid' && this.low > 0.6;
    this.caughtFor = up ? this.caughtFor + dt : 0;
    qrot(v0, 0, b.g, J.chest * 4, 0, 0, 1);
    const goal = smooth(this.caughtFor, EXULTS[0], EXULTS[1]) * smooth(v0[1], -0.2, -0.6) * (0.8 + 0.2 * Math.sin(this.clock * 7 + this.seed * 9));
    this.pride += (goal - this.pride) * damp(0.08, dt);
    if (this.pride < 0.01) return;
    qrot(v0, 0, b.g, 0, 1, 0, 0);
    [J.spine1, J.spine2, J.neck].forEach((j, i) => { qaxis(q0, 0, v0[0], v0[1], v0[2], -PROUD[i] * this.pride); b.swing(j, j === J.neck ? J.clavL : J.thighL, q0); });
  }
  private caughtFor = 0;

  private breathe(p: PlayerView, dt: number) {
    const b = this.body, tired = 1 - p.stamina;
    const beaten = p.act === 'dejected' ? 1 : 0;
    this.breathing += dt * (2.2 + tired * 4.5 + (p.raider ? 1.2 : 0) + beaten * PANTS[1]);
    const a = Math.sin(this.breathing) * (0.014 + tired * 0.03 + beaten * PANTS[0]);
    qrot(v0, 0, b.g, J.chest * 4, 1, 0, 0);
    qaxis(q0, 0, v0[0], v0[1], v0[2], -a);
    b.swing(J.spine2, J.thighL, q0);
    const shakes = (this.clip.stance?.hands.includes('crown') ? 0 : beaten) * smooth(p.actTime, 0.4, 0.8) * smooth(Math.sin(this.clock * 1.1 + this.seed * 9), 0.3, 0.7);
    if (shakes < 0.01) return;
    qaxis(q0, 0, 0, 1, 0, REGRETS * shakes * Math.sin(this.clock * 6 + this.seed * 5));
    b.swing(J.neck, J.clavL, q0);
  }

  /** Turns the trunk toward the way out and heaves, bent over and pulled down by whoever hangs on him. */
  private strain(raid: RaidView, p: PlayerView, dt: number) {
    const b = this.body, w = this.wrestleWeight, bends = w * (1 - smooth(this.low, 0, BOWS_OUT)), hung = this.hung, k = damp(0.11, dt);
    let hx = 0, hz = 0;
    for (const o of raid.players) if (o.act === 'hold') { const l = hypot(o.x - p.x, o.z - p.z) || 1; hx += (o.x - p.x) / l; hz += (o.z - p.z) / l; }
    const l = Math.max(1, hypot(hx, hz));
    hung[0] += (hx / l - hung[0]) * k; hung[1] += (hz / l - hung[1]) * k;
    const load = hypot(hung[0], hung[1]);
    b.shift(0, JOINTS, 0, -0.1 * load * w * b.scale, 0);
    const wayX = Math.sin(this.theta), wayZ = Math.cos(this.theta), tows = Math.max(0, -hung[0] * wayX - hung[1] * wayZ), px = hung[0] + wayX * tows, pz = hung[1] + wayZ * tows, pull = hypot(px, pz);
    if (pull > 0.01) { qaxis(q0, 0, pz / pull, 0, -px / pull, 0.34 * pull * bends); b.swing(J.spine1, J.thighL, q0); }
    this.tows = tows * w;
    const keels = KEELS * smooth(this.low, 0.1, 0.6) * smooth(this.low, 1, 0.65) * w, fx = Math.sin(this.theta), fz = Math.cos(this.theta);
    if (this.low < 0.02) this.tips = (b.p[J.chest * 3] - b.p[0]) * fz - (b.p[J.chest * 3 + 2] - b.p[2]) * fx < 0 ? -1 : 1;
    if (keels > 0.01) { qaxis(q0, 0, fx, 0, fz, -this.tips * keels); b.swing(J.spine1, J.thighL, q0); }
    const grip = Math.max(this.legged, SURGES) * bends, tug = Math.max(0, Math.sin(this.fight * TUGS)) ** 2 * grip;
    if (tug > 0.01) {
      b.shift(0, JOINTS, Math.sin(this.theta) * 0.09 * tug, -0.05 * tug, Math.cos(this.theta) * 0.09 * tug);
      qaxis(q0, 0, Math.cos(this.theta), 0, -Math.sin(this.theta), 0.22 * tug); b.swing(J.spine1, J.thighL, q0);
      qaxis(q0, 0, 0, 1, 0, (this.pushSide === 0 ? 1 : -1) * 0.4 * (grip - tug)); b.swing(J.spine2, J.thighL, q0);
    }
    qrot(v0, 0, b.g, J.chest * 4, 0, 0, 1);
    const heave = Math.sin(this.fight * 5.1 + this.seed * 6), upright = smooth(hypot(v0[0], v0[2]), 0.25, 0.7), off = clamp(wrap(this.theta - Math.atan2(v0[0], v0[2])), -1.2, 1.2) * upright;
    this.squaring = w < 0.1 ? off : this.squaring + (off - this.squaring) * damp(0.06, dt);
    qaxis(q0, 0, 0, 1, 0, (this.squaring * 0.7 + 0.24 * Math.sin(this.fight * 3.7 + this.seed * 9)) * w);
    b.swing(J.spine1, J.thighL, q0);
    qaxis(q0, 0, Math.cos(this.theta), 0, -Math.sin(this.theta), (0.16 + 0.13 * heave) * upright * bends);
    b.swing(J.spine1, J.thighL, q0);
  }
  /** On the mat he throws his hips about under the men who hold him, and they ride it. The nearer he is to beaten the less he can lift them. */
  private buck(raid: RaidView, p: PlayerView, dt: number) {
    const b = this.body, down = p.raider ? p.act : p.act === 'hold' ? raid.players[this.holds]?.act : undefined;
    this.bucking += ((down === 'struggle' ? smooth(this.low, 0.6, 1) : down === 'pinned' && p.raider ? BEATEN : 0) - this.bucking) * damp(0.08, dt);
    const men = p.raider && down ? this.pinners : 0;
    if (men > this.bore && this.low > 0.5) this.thump = 1;
    this.bore = men; this.thump *= 1 - damp(0.12, this.real);
    this.weighed += (smooth(men, 1, 4) * smooth(this.low, 0.6, 1) - this.weighed) * damp(0.08, dt);
    if (this.weighed > 0.02) {
      let give = PRESSES[0] * this.weighed + PRESSES[1] * this.thump;
      for (const j of [J.chest, J.head]) give = Math.min(give, Math.max(0, b.p[j * 3 + 1] - 0.12 * b.scale) / (hypot(b.p[j * 3] - b.p[0], b.p[j * 3 + 2] - b.p[2]) + 0.05));
      qaxis(q0, 0, Math.cos(this.theta), 0, -Math.sin(this.theta), give); b.swing(J.spine1, J.thighL, q0);
    }
    if (this.bucking < 0.02) return;
    const tires = lerp(SPENDS[0], 1, smooth(raid.struggle, 0, SPENDS[1]));
    const eases = (1 - 0.15 * this.weighed) * tires, w = this.bucking * (p.raider ? eases : 0.85 * tires), late = p.raider ? 0 : 0.35, roll = Math.sin(this.fight * 7 - late), heave = Math.sin(this.fight * 11 - late);
    b.shift(0, JOINTS, Math.cos(this.theta) * 0.07 * roll * w, Math.max(0, heave) * (p.raider ? 0.18 : 0.11) * w * b.scale, -Math.sin(this.theta) * 0.07 * roll * w);
    qaxis(q0, 0, 0, 1, 0, (p.raider ? 0.52 : 0.4) * roll * w);
    b.swing(J.spine1, J.thighL, q0);
    qaxis(q0, 0, Math.sin(this.theta), 0, Math.cos(this.theta), 0.16 * roll * w);
    b.swing(J.spine2, J.thighL, q0);
    if (!p.raider) return;
    const t = this.fight * CLAW, side = Math.floor(t) % 2 === 0 ? 1 : -1, haul = Math.sin(Math.PI * (t % 1)) ** 2 * this.bucking * eases, sx = Math.cos(this.theta), sz = -Math.sin(this.theta);
    qaxis(q0, 0, sx, 0, sz, -0.3 * haul);
    b.swing(J.spine1, J.thighL, q0);
    qaxis(q0, 0, 0, 1, 0, -side * 0.34 * haul);
    b.swing(J.spine2, J.thighL, q0);
    const free = this.pinners > 1 ? UNDER : 1;
    const e = side > 0 ? 1 : 0, l = J.thighL + e * 4, h = (l + 2) * 3, out = e === 0 ? 1 : -1, r = b.leg * 0.62;
    b.limb(l, lerp(b.p[h], b.p[l * 3] + (sx * out * 0.75 + sz * -0.2) * r, haul * free), lerp(b.p[h + 1], 0.1 * b.scale, haul * free), lerp(b.p[h + 2], b.p[l * 3 + 2] + (sz * out * 0.75 + sx * -0.2) * r, haul * free), sx * out - sz, 0.2, sz * out + sx, 0.6 * haul * free, 0.985);
  }
  private bucking = 0;
  /** How much weight lies on a floored raider, how many men make it, and the jolt as another lands. */
  private weighed = 0;
  private bore = 0;
  private thump = 0;

  /** A man lying on a hold shoves into it off one knee, then the other. */
  private drive(hard: number) {
    const b = this.body, t = this.fight * SHOVES + this.seed, e = Math.floor(t) % 2, w = Math.sin(Math.PI * (t % 1)) ** 2 * hard * smooth(b.pitch(this.theta), 0.9, 1.3);
    if (w < 0.02) return;
    const fx = Math.sin(this.theta), fz = Math.cos(this.theta), m = e === 0 ? 1 : -1, l = J.thighL + e * 4, h = (l + 2) * 3, back = b.leg * 0.6, aside = b.leg * 0.42 * m;
    qdiv(q1, 0, b.g, (l + 1) * 4, b.g, (l + 2) * 4);
    b.limb(l, lerp(b.p[h], b.p[l * 3] - fx * back + fz * aside, w), lerp(b.p[h + 1], 0.08 * b.scale, w) + 0.24 * b.scale * hard * w * (1 - w), lerp(b.p[h + 2], b.p[l * 3 + 2] - fz * back - fx * aside, w), fz * m + fx * 0.6, 0.5, -fx * m + fz * 0.6, 0.6 * w, 0.985);
    qmul(b.g, (l + 2) * 4, b.g, (l + 1) * 4, q1, 0);
    qmul(b.g, (l + 3) * 4, b.g, (l + 1) * 4, q1, 0);
    qrot(v0, 0, b.g, (l + 2) * 4, b.off[(l + 3) * 3], b.off[(l + 3) * 3 + 1], b.off[(l + 3) * 3 + 2]);
    b.p[h + 3] = b.p[h] + v0[0]; b.p[h + 4] = b.p[h + 1] + v0[1]; b.p[h + 5] = b.p[h + 2] + v0[2];
  }
  /** How many men have hold of him. */
  private pinners = 0;
  private drape = 0;
  private slumped = 0;
  private dipped = 0;

  private leveled = 0;
  /** How hard he is setting off, and how hard he is stopping. */
  private launch = 0;
  private halt = 0;
  private falling = 1;
  /** On the way down after a miss, not on the mat yet. */
  private get toppling() { return this.act === 'whiff' && this.clip.style === 'flat' && this.time < this.clip.hit; }

  private dropped = 0;
  private dropAt = 0;
  private grounds = false;
  private dropFor = -1;
  /** Once the raider is over or past him, nothing holds a diver up. */
  private plummets(raid: RaidView, p: PlayerView, dt: number) {
    const b = this.body, flat = p.act === 'tackle' || p.act === 'whiff' && this.clip.style === 'flat';
    if (!flat || p.act === 'whiff' && this.splat >= SPLATS) this.dropFor = -1;
    else if (this.dropFor < 0 && !this.grounds && b.pitch(this.theta) > 1) {
      const r = raid.players.find((q) => q.raider), lost = p.act === 'whiff' || !!r && p.actTime > 0.08 && (r.act === 'leap' || (r.x - this.x) * Math.sin(this.theta) + (r.z - this.z) * Math.cos(this.theta) < -0.1);
      if (lost) { this.dropFor = 0; this.dropAt = b.p[1]; }
    } else if (this.dropFor >= 0) this.dropFor += dt;
    const at = Math.max(LIES_AT * b.scale, this.dropAt - PLUMMETS * this.dropFor - 0.5 * GRAVITY * this.dropFor ** 2), over = this.dropFor < 0 ? 0 : Math.max(0, b.p[1] - at);
    this.grounds = flat && (this.grounds || this.dropFor >= 0 && at <= LIES_AT * b.scale);
    if (this.grounds) this.falling = SETTLES_DOWN;
    this.dropped = over > this.dropped ? over : this.dropped + (over - this.dropped) * damp(0.05, dt);
    if (this.dropped > 0.004) b.shift(0, JOINTS, 0, -this.dropped, 0);
  }

  private onBelly = 0;
  /** A diver who has hit the mat, or hangs on an ankle, lies along it, trunk, knees and shins, until he gathers himself. */
  private bellyDown(dt: number) {
    const b = this.body, drags = this.act === 'hold' && this.role === 'ankle' && this.low < 0.5, on = this.act === 'whiff' && this.clip.style === 'flat' && (this.grounds || this.time >= this.clip.hit) && this.splat < BELLY.stays || drags;
    this.onBelly += ((on ? 1 : 0) - this.onBelly) * damp(drags ? BELLY.drags : on ? BELLY.lands : this.act === 'whiff' ? BELLY.leaves : BELLY.stands, dt);
    const w = this.onBelly;
    if (w < 0.02) return;
    qaxis(q0, 0, Math.cos(this.theta), 0, -Math.sin(this.theta), (BELLY.pitch - b.pitch(this.theta)) * w); b.swing(J.hips, JOINTS, q0);
    b.shift(0, JOINTS, 0, (LIES_AT * b.scale - b.p[1]) * w, 0);
    if (this.act === 'hold') this.trailsLegs(w); else this.layLegs(w);
  }

  /** His legs lie out behind the hips, each knee bent only as its hinge allows. */
  private trailsLegs(w: number) {
    const b = this.body, rest = BELLY.trails * b.scale;
    for (const [t] of LEGS) {
      const h = t * 3, f = h + 6, x = b.p[f] - b.p[h], z = b.p[f + 2] - b.p[h + 2], flat = hypot(x, z) || 1e-6, reach = BELLY.long * b.leg, on = lerp(1, Math.sqrt(Math.max(0, reach * reach - (b.p[h + 1] - rest) ** 2)) / flat, w);
      b.limb(t, b.p[h] + x * on, lerp(b.p[f + 1], rest, w), b.p[h + 2] + z * on, 0, -1, 0, BELLY.kneel * w * smooth(b.p[1] / b.scale, 0.32, 0.2), 0.985);
      b.human(t, t + 2);
    }
  }

  private layLegs(w: number) {
    const b = this.body;
    for (const [t, end] of LEGS) {
      let straight = -1;
      for (const [j, rest] of [[t, BELLY.knee], [t + 1, BELLY.ankle]] as const) {
        const h = j * 3, x = b.p[h + 3] - b.p[h], y = b.p[h + 4] - b.p[h + 1], z = b.p[h + 5] - b.p[h + 2];
        qbetween(q0, 0, x, y, z, x, lerp(y, Math.max(straight, rest * b.scale - b.p[h + 1]), w), z); b.swing(j, end, q0);
        straight = b.p[h + 4] - b.p[h + 1] + BELLY.bent * b.scale;
      }
      b.human(t, t + 2);
    }
  }

  /** A dive goes in level and at the waist: the captured dives fly at the height of a man's neck or tip into a roll. */
  private hurled = 0;
  /** A man who leaps over others throws his chest at the far side, and brings it up again to land. */
  private hurls(p: PlayerView, dt: number) {
    const b = this.body, falls = p.act === 'leap' && p.actSpan > 0 ? smooth(p.actTime / p.actSpan, 0.6, 1) : smooth(this.height, 0.6, 0.15), flies = this.clip.act === 'leap' && (p.act === 'leap' || this.height > 0.25);
    const want = flies ? Math.max(0, lerp(HURLS.up, HURLS.lands, falls) - b.pitch(this.theta)) : 0;
    this.hurled += (Math.min(HURLS.most, want) - this.hurled) * damp(flies ? 0.04 : 0.07, dt);
    if (this.hurled < 0.005) return;
    const lx = Math.cos(this.theta), lz = -Math.sin(this.theta);
    qaxis(q0, 0, lx, 0, lz, this.hurled * HURLS.legs); b.swing(J.hips, JOINTS, q0);
    qaxis(q0, 0, lx, 0, lz, this.hurled * (1 - HURLS.legs)); b.swing(J.spine1, J.thighL, q0);
  }

  private flyLow(raid: RaidView, p: PlayerView, dt: number) {
    const b = this.body, dives = this.act === 'tackle' || this.act === 'whiff', pitch = b.pitch(this.theta), tips = this.act === 'tackle' ? lerp(TIPS_FROM, TIPS_TO, clamp(p.actTime / Math.max(0.1, p.actSpan), 0, 1)) : lerp(TIPS_TO, LEVEL, smooth(this.splat, 0, 0.1)), over = dives ? Math.max(0, pitch - tips) : 0;
    this.leveled = over > this.leveled ? over : this.leveled + (over - this.leveled) * damp(0.05, dt);
    if (this.leveled > 0.004) { qaxis(q0, 0, Math.cos(this.theta), 0, -Math.sin(this.theta), -this.leveled); b.swing(J.hips, JOINTS, q0); }
    const flying = this.act !== 'tackle' ? 0 : this.clip.take === FLAT_DIVE ? 1 : smooth(pitch, 1.1, LEVEL);
    this.dipped += (flying * Math.max(0, b.p[1] - 0.52 * b.scale) - this.dipped) * damp(0.05, dt);
    if (this.dipped > 0.005) b.shift(0, JOINTS, 0, -this.dipped, 0);
    this.plummets(raid, p, dt);
    const down = this.toppling && pitch > 1 ? smooth(b.p[1], 0.75 * b.scale, 0.45 * b.scale) : 0;
    this.nosing += (down - this.nosing) * damp(0.035, dt);
    if (this.nosing < 0.01) return;
    const lx = Math.cos(this.theta), lz = -Math.sin(this.theta), late = this.seed > 0.5 ? 1 : 0;
    qaxis(q0, 0, lx, 0, lz, NOSES * this.nosing); b.swing(J.spine1, J.thighL, q0);
    for (let e = 0; e < 2; e++) { const c = J.calfL + e * 4; qaxis(q0, 0, lx, 0, lz, (e === late ? 0.45 : 1) * HEELS * this.nosing); b.swing(c, c + 3, q0); }
  }
  /** A raider pulls his hips away from a man who dives at him, folding over them to keep his balance. */
  private shies(raid: RaidView, p: PlayerView, dt: number, jumped: boolean) {
    let x = 0, z = 0;
    if (p.raider && SHY.has(p.act)) for (const o of raid.players) {
      if (o.side === p.side || !o.onMat || !(o.act === 'tackle' || o.act === 'whiff' && o.actTime < 0.25)) continue;
      const dx = p.x - o.x, dz = p.z - o.z, d = hypot(dx, dz) || 1, w = smooth(d, 2.6, 1.1);
      if (w <= 0) continue;
      x += (dx / d) * w; z += (dz / d) * w;
      if (o.act === 'tackle' && !this.marking) { this.lookAt = o.id; this.lookFor = MARKS; this.marking = true; }
    }
    const most = Math.max(1, hypot(x, z)), soon = jumped ? 1 : damp(0.05, dt);
    this.shied[0] += (x / most - this.shied[0]) * soon; this.shied[1] += (z / most - this.shied[1]) * soon;
    const w = hypot(this.shied[0], this.shied[1]), b = this.body;
    if (w < 0.02) return;
    b.shift(0, JOINTS, this.shied[0] * SHIES * b.scale, -Math.min(0.06 * w * b.scale, this.act === 'strike' ? Math.max(0, b.p[1] - HIPS_BOW * b.scale) : 1), this.shied[1] * SHIES * b.scale);
    qaxis(q0, 0, -this.shied[1] / w, 0, this.shied[0] / w, FOLDS_OVER * w);
    b.swing(J.spine1, J.thighL, q0);
  }
  private readonly shied: [number, number] = [0, 0];

  /** A dive drives off one leg and opens the hips into a long line, the other leg trailing. */
  private lengthen(dt: number, jumped: boolean) {
    const b = this.body, on = (this.act === 'tackle' && this.actTime > 0.06 || this.toppling) ? Math.max(smooth(b.pitch(this.theta), LAUNCHES[0], LAUNCHES[1]), this.launched > COMMITS ? this.stretched : 0) : 0;
    this.stretched += (on - this.stretched) * (jumped ? 1 : damp(on > this.stretched ? 0.03 : 0.015, dt));
    this.launched = on > 0.3 ? this.launched + dt : on > 0 || this.stretched > 0.05 ? this.launched : 0;
    if (this.act !== 'tackle' && this.act !== 'whiff' && this.act !== 'hold') this.stretched = 0;
    const w = this.stretched, push = this.seed > 0.5 ? 1 : 0;
    if (w < 0.01) return;
    const bx = -Math.sin(this.theta), bz = -Math.cos(this.theta), left = smooth(this.launched, SHOVES_OFF[0], SHOVES_OFF[1]);
    for (const e of [0, 1]) {
      const t = J.thighL + e * 4, h = t * 3, k = h + 3, f = h + 6, side = (e ? 1 : -1) * 0.13;
      const tx = b.p[k] - b.p[h], ty = b.p[k + 1] - b.p[h + 1], tz = b.p[k + 2] - b.p[h + 2], thigh = hypot(tx, ty, tz);
      const sx = b.p[f] - b.p[k], sy = b.p[f + 1] - b.p[k + 1], sz = b.p[f + 2] - b.p[k + 2], shin = hypot(sx, sy, sz);
      const stands = clamp((b.p[h + 1] - 0.1 * b.scale) / (thigh + shin), 0.05, 0.85), drops = e === push ? lerp(stands, 0.12, left) : lerp(0.34, 0.05, left), along = Math.sqrt(1 - drops * drops);
      const x = bx * along + bz * side, z = bz * along - bx * side;
      qbetween(q0, 0, tx, ty, tz, lerp(tx / thigh, x, w), lerp(ty / thigh, -drops, w), lerp(tz / thigh, z, w));
      b.swing(t, t + 4, q0);
      const vx = b.p[f] - b.p[k], vy = b.p[f + 1] - b.p[k + 1], vz = b.p[f + 2] - b.p[k + 2], lifts = e === push ? lerp(SOFT, 0.3, left) : lerp(0.6, 0.4, left);
      const nx = b.p[k] - b.p[h], ny = b.p[k + 1] - b.p[h + 1], nz = b.p[k + 2] - b.p[h + 2];
      qbetween(q0, 0, vx, vy, vz, lerp(vx / shin, nx / thigh, w), lerp(vy / shin, ny / thigh + lifts, w), lerp(vz / shin, nz / thigh, w));
      b.swing(t + 1, t + 4, q0);
    }
  }
  private stretched = 0;
  private launched = 0;

  private legsSlap(dt: number) {
    const b = this.body, flat = this.act === 'whiff' && this.clip.style === 'flat' && !this.toppling, late = this.seed > 0.5 ? 1 : 0;
    for (const e of [0, 1] as const) {
      const lag = SLAPS[e === late ? 1 : 0]!, to = flat ? smooth(this.splat, 0, lag) * (1 - smooth(this.splat, SPLATS, SPLATS + GATHERS)) : 0;
      this.slapped[e] += clamp(to - this.slapped[e], -dt / 0.12, 1);
      if (this.slapped[e] < 0.01) continue;
      const t = J.thighL + e * 4, h = t * 3, k = h + 3, f = h + 6, w = this.slapped[e]! * (1 - BELLY.slaps * this.onBelly);
      const x = b.p[k] - b.p[h], y = b.p[k + 1] - b.p[h + 1], z = b.p[k + 2] - b.p[h + 2], sink = Math.max(0, b.p[k + 1] - 0.085 * b.scale) * w;
      if (sink > 0.004) { qbetween(q0, 0, x, y, z, x, y - sink, z); b.swing(t, t + 4, q0); }
      const sx = b.p[f] - b.p[k], sy = b.p[f + 1] - b.p[k + 1], sz = b.p[f + 2] - b.p[k + 2], m = hypot(sx, sy, sz) / hypot(x, y, z);
      qbetween(q0, 0, sx, sy, sz, lerp(sx, (b.p[k] - b.p[h]) * m, w), lerp(sy, (b.p[k + 1] - b.p[h + 1]) * m + SOFT * hypot(sx, sy, sz), w), lerp(sz, (b.p[k + 2] - b.p[h + 2]) * m, w));
      b.swing(t + 1, t + 4, q0);
    }
  }
  private splat = 0;
  private slapped: [number, number] = [0, 0];

  /** How far a man who missed has tipped over chest first, with his heels coming up behind him. */
  private nosing = 0;

  /** A man who comes down on a floored raider's back lies across it, chest up on him and hips on the mat. */
  private smother(dt: number) {
    const b = this.body, over = this.act === 'hold' && (this.role === 'waist' || this.role === 'high') ? smooth(this.low, 0.75, 1) : 0;
    this.drape += (over - this.drape) * damp(0.06, dt);
    if (this.drape < 0.02) return;
    b.shift(0, JOINTS, 0, 0.05 * this.drape * b.scale, 0);
    qaxis(q0, 0, Math.cos(this.theta), 0, -Math.sin(this.theta), -0.34 * this.drape);
    b.swing(J.spine1, J.thighL, q0);
  }

  /** As the raider goes down, each man on him pitches after him instead of sinking upright onto his knees. */
  private dragged(holding: boolean, dt: number) {
    const goal = holding ? DRAGS * smooth(this.low, 0.1, 0.6) * (1 - smooth(this.low, 0.75, 1) * smooth(this.actTime, FLOPS, 2.2 * FLOPS)) : 0;
    this.dragging += (goal - this.dragging) * damp(goal > this.dragging ? this.low > 0.75 ? 0.012 : 0.03 : 0.08, dt);
    const short = Math.min(1, this.dragging / DRAGS * 1.5) * (this.dragging - this.body.pitch(this.theta));
    if (this.dragging < 0.02 || short <= 0) return;
    qaxis(q0, 0, Math.cos(this.theta), 0, -Math.sin(this.theta), short);
    this.body.swing(J.spine1, J.thighL, q0);
  }
  private dragging = 0;

  /** A man who joins a pile throws his chest over the men in it first, and his hips come down after it. */
  private plunge(raid: RaidView, p: PlayerView, others: readonly Actor[], dt: number) {
    const b = this.body, i = raid.players.findIndex((q) => q.raider), o = others[i]?.body.p, up = b.p[1] / b.scale;
    const lands = p.act === 'hold', shapes = (p.act === 'windup' || p.act === 'tackle') && !p.raider;
    if (!lands) this.rode = shapes ? up : 0;
    const c = J.chest * 3, on = !!o && (lands ? this.rode > 0.38 : shapes) && hypot(o[c] - b.p[0], o[c + 2] - b.p[2]) < COMES + 0.6;
    const goal = on ? smooth(this.sinking, lands ? 0.35 : 0.1, lands ? 0.7 : 0.45) * (lands ? 1 - smooth(p.actTime, ...TRAILS_IN) : 1) : 0;
    this.plunged += (goal - this.plunged) * damp(lands ? 0.02 : 0.07, dt);
    if (this.plunged < 0.02) return;
    if (lands) b.shift(0, JOINTS, 0, Math.max(0, this.rode - up) * b.scale * this.plunged, 0);
    const short = this.plunged * (PLUNGES[p.act === 'windup' ? 0 : 1] - b.pitch(this.theta));
    if (short <= 0) return;
    qaxis(q0, 0, Math.cos(this.theta), 0, -Math.sin(this.theta), short);
    b.swing(J.spine1, J.thighL, q0);
  }
  /** How far he is thrown over the pile, and how high his hips were as he went. */
  private plunged = 0;
  private rode = 0;

  private readonly posted = new Float64Array(2);

  /** A held man on his way down shoots his hands out for the mat, one a little before the other. */
  private post(dt: number) {
    const b = this.body, fx = Math.sin(this.theta), fz = Math.cos(this.theta), first = this.seed < 0.5 ? 0 : 1;
    for (let e = 0; e < 2; e++) {
      const late = e === first ? 0 : 0.15, goal = this.act === 'struggle' ? smooth(this.low, 0.1 + late, 0.3 + late) * (1 - smooth(this.low, 0.88, 1)) : 0;
      const w = this.posted[e] += (goal - this.posted[e]) * damp(goal > this.posted[e] ? 0.035 : 0.09, dt);
      if (w < 0.02) continue;
      const a = J.upperArmL + e * 4, s = a * 3, h = s + 6, m = e === 0 ? 1 : -1, y = Math.max(0.05, b.p[s + 1] - b.arm * 0.92), flat = Math.min(0.62 * b.arm, Math.sqrt(Math.max(0.02, (b.arm * 0.94) ** 2 - (b.p[s + 1] - y) ** 2))), aside = 0.2 * b.arm * m;
      b.limb(a, lerp(b.p[h], b.p[s] + fx * flat + fz * aside, w), lerp(b.p[h + 1], y, w), lerp(b.p[h + 2], b.p[s + 2] + fz * flat - fx * aside, w), fz * m, 0.3, -fx * m, 0.4 * w, 0.97);
    }
  }

  /** The hand on which he catches himself, or -1, and how far he is down on it. */
  private savesOn = -1;
  private saving = 0;
  /** Torn off a hold, he goes down on one hand and pushes himself up from it. */
  private saves(p: PlayerView, dt: number) {
    const t = p.actTime / (p.actSpan || 1), goal = this.act === 'stagger' && this.savesOn >= 0 ? smooth(t, SAVES.down[0], SAVES.down[1]) * (1 - smooth(t, SAVES.up[0], SAVES.up[1])) : 0;
    const w = this.saving += (goal - this.saving) * damp(0.025, dt);
    if (w < 0.01) return;
    const b = this.body, fx = Math.sin(this.theta), fz = Math.cos(this.theta), e = this.savesOn > 0 ? 1 : 0, m = e === 0 ? 1 : -1, a = J.upperArmL + e * 4, s = a * 3, h = s + 6;
    this.crouches(SAVES.hips * b.scale, w);
    qaxis(q0, 0, fz, 0, -fx, SAVES.bend * w); b.swing(J.spine1, J.thighL, q0);
    qaxis(q0, 0, fx, 0, fz, -m * 0.25 * w); b.swing(J.spine1, J.thighL, q0);
    const ahead = 0.3 * b.arm, aside = 0.2 * b.arm * m;
    b.limb(a, lerp(b.p[h], b.p[s] + fx * ahead + fz * aside, w), lerp(b.p[h + 1], 0.05, w), lerp(b.p[h + 2], b.p[s + 2] + fz * ahead - fx * aside, w), fz * m, 0.2, -fx * m, 0.4 * w, 0.97);
  }

  /** The way from the man who burst out of the hold, how hard it threw this one back, and for how many seconds he has been flying. */
  private readonly whip = new Float64Array(3);
  /** The way the last man to take hold of him came, how far that bends him, and the seconds since. */
  private readonly crash = new Float64Array(3);
  private crashed = 9;
  /** A hit bends the raider at once, however slowly the game runs by then. */
  private crashes() {
    const t = this.crashed += this.real, on = this.crash[2] * smooth(t, 0, CRASHES.up) * (1 - smooth(t, CRASHES.stays, CRASHES.lasts));
    if (Math.abs(on) < 0.01) return;
    const b = this.body, { p } = b, c = J.chest * 3, x = this.crash[0], z = this.crash[1], leans = Math.atan2((p[c] - p[0]) * x + (p[c + 2] - p[2]) * z, p[c + 1] - p[1]) * Math.sign(on);
    const by = on * (1 - smooth(leans, CRASHES.bent[0], CRASHES.bent[1])), late = by * (1 - smooth(t, CRASHES.up, CRASHES.stays * 2));
    qaxis(q0, 0, z, 0, -x, by); b.swing(J.spine1, J.thighL, q0);
    qaxis(q0, 0, z, 0, -x, -0.5 * late); b.swing(J.neck, J.head + 1, q0);
    b.human(J.spine1, J.clavL);
  }

  private whipped = 9;
  /** A hold bursts open in his face: his chest is thrown back first, the chin and the arms stay behind and follow. */
  private whips(dt: number) {
    const t = this.whipped += dt, w = this.whip[2] * smooth(t, 0, LASHBACK.up) * (1 - smooth(t, LASHBACK.stays, LASHBACK.lasts));
    if (w < 0.01) return;
    const b = this.body, p = b.p, c = J.chest * 3, x = this.whip[0], z = this.whip[1];
    const leans = Math.atan2((p[c] - p[0]) * x + (p[c + 2] - p[2]) * z, p[c + 1] - p[1]), by = w * smooth(leans, LASHBACK.folded[0], LASHBACK.folded[1]) * clamp(LASHBACK.leans - leans, 0, LASHBACK.most), lags = by * (1 - smooth(t, LASHBACK.up, LASHBACK.stays * 1.5));
    qaxis(q0, 0, z, 0, -x, by); b.swing(J.spine1, J.thighL, q0);
    qaxis(q0, 0, z, 0, -x, -LASHBACK.chin * lags); b.swing(J.neck, J.head + 1, q0);
    for (let e = 0; e < 2; e++) { const a = J.upperArmL + e * 4; qaxis(q0, 0, z, 0, -x, LASHBACK.arms * (e === this.index % 2 ? 1 : 0.6) * by); b.swing(a, a + 3, q0); }
  }

  private squashed = 0;
  /** Flat behind the raider's foot, he tucks his face to the shin and heaves his shoulders back on it again and again. */
  private hauls() {
    const b = this.body, w = this.holdWeight[0], tug = Math.max(0, Math.sin(this.fight * TUGS)) ** 2, sx = Math.cos(this.theta), sz = -Math.sin(this.theta);
    qaxis(q0, 0, sx, 0, sz, -(0.08 + 0.2 * tug) * w);
    b.swing(J.spine1, J.thighL, q0);
    qaxis(q0, 0, sx, 0, sz, 0.38 * w);
    b.swing(J.neck, J.head + 1, q0);
  }
  private jolted = 0;
  private clawing = 0;
  /** Where on the mat each hand of a raider who fights on his chest has hold, how firmly, and how far through its turn it was. */
  private readonly grasp = new Float64Array(4);
  private readonly digging: [number, number] = [0, 0];
  private readonly swung: [number, number] = [0, 0];
  /** A weight that lands on him throws his heels and his face up off the mat, and he kicks on under it. */
  private jolt(others: readonly Actor[]) {
    const b = this.body, lies = smooth(this.low, 0.6, 0.9), held = this.act === 'struggle' || this.act === 'pinned';
    this.jolted += ((held ? this.thump * lies : 0) - this.jolted) * damp(0.03, this.real);
    const fights = this.act === 'struggle' ? lies : 0;
    if (this.jolted < 0.02 && fights < 0.02) return;
    const sx = Math.cos(this.theta), sz = -Math.sin(this.theta);
    const free = others.some((o) => o.act === 'hold' && o.holds === this.index && (o.role === 'ankle' || o.role === 'thigh')) ? 0.35 : 1;
    for (let e = 0; e < 2; e++) {
      const calf = J.calfL + e * 4, k = calf * 3, h = k - 3, f = k + 3;
      const ax = b.p[k] - b.p[h], ay = b.p[k + 1] - b.p[h + 1], az = b.p[k + 2] - b.p[h + 2], cx = b.p[f] - b.p[k], cy = b.p[f + 1] - b.p[k + 1], cz = b.p[f + 2] - b.p[k + 2];
      const nx = ay * cz - az * cy, ny = az * cx - ax * cz, nz = ax * cy - ay * cx, n = hypot(nx, ny, nz), bent = Math.atan2(n, ax * cx + ay * cy + az * cz);
      if (bent < 0.1) continue;
      const raise = ((KICKS[0] - (e ? 0.25 : 0)) * this.jolted + KICKS[1] * Math.max(0, Math.sin(this.fight * 6.1 + e * Math.PI)) * fights) * free;
      qaxis(q0, 0, nx / n, ny / n, nz / n, clamp(raise, 0, Math.max(0, FOLDED - bent)));
      b.swing(calf, calf + 3, q0);
    }
    qaxis(q0, 0, sx, 0, sz, -FACE_UP * this.jolted);
    b.swing(J.neck, J.head + 1, q0);
  }
  /** Every man on his back presses his chest nearer to the mat, his forearms flat on it. */
  private squash(others: readonly Actor[], dt: number) {
    let men = 0;
    for (const o of others) if (o.act === 'hold' && o.holds === this.index) men++;
    const goal = this.act === 'pinned' ? 1 : this.act === 'struggle' ? smooth(this.low, 0.55, 0.85) * Math.min(1, men / FLATTENS) : 0;
    this.digging.fill(0);
    this.squashed += (goal - this.squashed) * damp(goal > this.squashed ? 0.06 : 0.12, dt);
    const w = this.squashed;
    if (w < 0.02) { this.clawing = 0; return; }
    const b = this.body, l = J.upperArmL * 3, r = J.upperArmR * 3, x = (b.p[l] + b.p[r]) / 2 - b.p[0], y = (b.p[l + 1] + b.p[r + 1]) / 2, z = (b.p[l + 2] + b.p[r + 2]) / 2 - b.p[2];
    const drop = clamp(y - PRESSED_AT * b.scale, 0, 0.3) * w;
    qbetween(q0, 0, x, y - b.p[1], z, x, y - drop - b.p[1], z);
    b.swing(J.spine1, J.thighL, q0);
    const fx = Math.sin(this.theta), fz = Math.cos(this.theta), first = this.seed < 0.5 ? 0 : 1;
    this.clawing += ((this.act === 'struggle' ? 1 : 0) - this.clawing) * damp(0.1, dt);
    const fights = this.clawing, mat = -this.sunkBy(SOLID);
    for (let e = 0; e < 2; e++) {
      const a = J.upperArmL + e * 4, s = a * 3, h = s + 6, m = e === 0 ? 1 : -1, [rests, wide] = ARMS_OUT[e === first ? 0 : 1]!, u = (this.fight * GRABS.each + (e === first ? 0 : 0.5)) % 1, step = u - this.swung[e]!, swings = u < GRABS.swings;
      const { grasp } = this, spot = (n: number, ahead: number, aside: number) => b.p[s + n] + (n ? fz * ahead - fx * m * aside : fx * ahead + fz * m * aside) * b.arm;
      if (fights < 0.05) { grasp[e * 2] = b.p[h]!; grasp[e * 2 + 1] = b.p[h + 2]!; }
      else if (swings) for (const n of [0, 2]) grasp[e * 2 + n / 2] += (spot(n, GRABS.ahead, GRABS.aside) - grasp[e * 2 + n / 2]!) * clamp(step / (GRABS.swings - u + step), 0, 1);
      const gx = grasp[e * 2]! - b.p[s]!, gz = grasp[e * 2 + 1]! - b.p[s + 2]!, slips = Math.min(1, (GRABS.stretches * b.arm) / (hypot(gx, gz) || 1));
      const inward = Math.max(0, OWN_SIDE * b.arm - (gx * fz - gz * fx) * m * slips);
      grasp[e * 2] = b.p[s]! + gx * slips + fz * m * inward; grasp[e * 2 + 1] = b.p[s + 2]! + gz * slips - fx * m * inward;
      this.swung[e] = u; this.digging[e] = swings ? 0 : fights * w;
      const up = swings ? 0.13 * Math.sin((Math.PI * u) / GRABS.swings) * fights : 0, tx = lerp(spot(0, rests, wide), grasp[e * 2]!, fights), tz = lerp(spot(2, rests, wide), grasp[e * 2 + 1]!, fights);
      b.limb(a, lerp(b.p[h], tx, w), lerp(b.p[h + 1], mat + 0.045 + up + FLUNG * b.arm * this.jolted, w), lerp(b.p[h + 2], tz, w), fz * m, -0.15, -fx * m, 0.9 * w, 0.97);
      qrot(v0, 0, b.g, (a + 2) * 4, m, 0, 0);
      qbetween(q0, 0, v0[0], v0[1], v0[2], lerp(v0[0], fx + fz * m * 0.2, w), lerp(v0[1], 0, w), lerp(v0[2], fz - fx * m * 0.2, w));
      qmul(b.g, (a + 2) * 4, q0, 0, b.g, (a + 2) * 4);
    }
  }

  /** One arm after the other stretches along the mat for the line. */
  private claw() {
    const pull = Math.max(this.bucking, 0.9 * smooth(this.low, 0.7, 0.95)) * (1 - this.squashed);
    if (this.act !== 'struggle' || pull < 0.02) return;
    const b = this.body, fx = Math.sin(this.theta), fz = Math.cos(this.theta), t = this.fight * CLAW, e = Math.floor(t) % 2, w = Math.sin(Math.PI * (t % 1)) ** 2 * pull;
    const a = J.upperArmL + e * 4, h = (a + 2) * 3, m = e === 0 ? 1 : -1, out = b.arm * 0.93;
    const y = 0.05 * b.scale + 0.16 * (1 - w), flat = Math.sqrt(Math.max(0.01, out * out - (b.p[a * 3 + 1] - y) ** 2));
    const x = b.p[a * 3] + fx * flat + fz * m * 0.06, z = b.p[a * 3 + 2] + fz * flat - fx * m * 0.06;
    b.limb(a, lerp(b.p[h], x, w), lerp(b.p[h + 1], y, w), lerp(b.p[h + 2], z, w), fz * m, 0.3, -fx * m, 0.5 * w, 0.985);
  }
  private shy = 0;

  /** Until he is home his fingertips stay a hand's breadth short of the line, however far he stretches. */
  private stopShort(raid: RaidView, p: PlayerView, dt: number) {
    const b = this.body, side = raid.raidingSide === 0 ? 1 : -1, room = SHORT * b.scale;
    const caught = (p.act === 'struggle' || p.act === 'pinned') && b.p[0] * side > 0;
    this.shy += ((caught ? 1 : 0) - this.shy) * damp(caught ? 0.015 : 0.08, dt);
    if (this.shy < 0.02) return;
    for (const a of [J.upperArmL, J.upperArmR]) {
      const h = (a + 2) * 3, over = room - b.p[h] * side;
      if (over > 0) b.limb(a, b.p[h] + side * over * this.shy, b.p[h + 1], b.p[h + 2], 0, 0.4, b.p[a * 3 + 2] < b.p[2] ? -1 : 1, 0.4 * this.shy, 0.985);
    }
  }

  /** Fades from 1 after either side has heaved at the hold. */
  private surge = 0;
  /** Seconds since that heave, and how big it was. */
  private swell = 9;
  private swells = 0;
  /** How hard he works on the mat now: all he has at each heave, then next to nothing until the following one. */
  private burst = 0;
  private pulled = 0;
  /** Each heave throws the man who makes it the way he pulls, and jerks those who hang on the other end. */
  private heaves(raid: RaidView, p: PlayerView, others: readonly Actor[], dt: number) {
    const gained = raid.struggle - this.pulled, fresh = this.pulled > 0 && Math.abs(gained) >= HEAVES;
    this.pulled = raid.struggle;
    this.surge *= 1 - damp(0.16, dt); this.burst *= 1 - damp(BURSTS.dies, dt);
    const was = this.swell, lands = HEFTS.takes * HEFTS.rises; this.swell += dt;
    if (p.raider && was < lands && this.swell >= lands) this.thump = Math.max(this.thump, this.swells);
    if (p.act !== 'struggle' && p.act !== 'hold') { this.surge = 0; return; }
    if (!fresh) return;
    this.surge = this.burst = 1; if (this.swell >= HEFTS.takes && Math.abs(gained) > HEFTS.full * 0.3) { this.swell = 0; this.swells = Math.min(1, Math.abs(gained) / HEFTS.full); }
    const home = (raid.raidingSide === 0 ? -1 : 1) * (gained > 0 ? 1 : -1), r = p.act === 'hold' && this.holds >= 0 ? others[this.holds] : undefined, side = (this.seed + this.fight * 0.37) % 1 - 0.5, k = p.act === 'struggle' ? (gained > 0 ? 1.7 : 1.3) : gained > 0 ? 1.3 : 2;
    if (r && gained < 0) { const dx = this.x - r.x, dz = this.z - r.z, l = hypot(dx, dz) || 1; this.nerve.hit(dx / l, dz / l, k, false); } else this.nerve.hit(home, side, k, false);
  }

  private wrestleWeight = 0;
  /** Where the weight on him hangs, seen from above. */
  private readonly hung = new Float64Array(2);
  /** How far he is turning his chest back to face the way he pulls. A man bent double has no such direction. */
  private squaring = 0;
  private crouch = 0;
  private tore = 9;
  private stooping = 0;
  /** How far he is down on one knee by the pile. */
  private get kneeling() { return this.manner.kneels * smooth(this.piling, 0.3, 0.8) * smooth(this.stooping, 0.05, 0.4); }
  /** How far he is laid out behind a reaching hand, and which way. */
  private stretch = 0;
  private bow = 0;
  private reachYaw = 0;
  private dodged = false;
  private sit = 0;
  private sway = 0;
  private pushSide = 0;
  /** How far he fights a man who has only his leg, still on his feet. */
  private legged = 0;
  /** How far he bears down with both hands on a man who has his thigh. */
  private bearsOn = 0;
  private pushTurn = 0;
  private readonly pushWeight = new Float64Array(2);
  /** Where his two hands are shoving, from the hips. */
  private readonly shoving = new Float64Array(6);

  /** How far round he has his shoulders against those who hold him, -1 to 1. */
  wrung = 0;

  private opened = 0;
  /** How far the men he drags are behind him, 0 to 1. */
  private tows = 0;
  /** He drives up off both legs, then lets them take his weight again. */
  private bucks() {
    const b = this.body, turn = Math.sin(this.fight * TUGS), w = this.wrestleWeight * (1 - smooth(this.low, 0.02, 0.2)) * (1 - smooth(this.pinners, 1, 4)) * (1 + 0.4 * this.surge);
    if (w < 0.02) { this.opened = 0; return; }
    qrot(v0, 0, b.g, 0, 1, 0, 0);
    const hipX = v0[0], hipY = v0[1], hipZ = v0[2], square = Math.max(0, hipX * Math.cos(this.theta) - hipZ * Math.sin(this.theta));
    qaxis(q0, 0, hipX, hipY, hipZ, TOWS * this.tows * square * Math.min(1, w)); b.tip(q0);
    const up = Math.max(0, turn) ** 2 * w;
    const low = this.legged * Math.min(1, w) * (1 - 0.6 * Math.min(1, up)) * Math.max(0, b.p[1] - BUCKS.legged * b.leg), rises = (1 - this.legged) * up;
    if (low > 0.005) this.sinks(low, 0);
    if (rises > 0.02) this.sinks(-Math.min(BUCKS.lifts * rises * b.scale, 0.6 * this.headroom()), 0);
    this.opened = BUCKS.opens * rises;
    qaxis(q0, 0, Math.cos(this.theta), 0, -Math.sin(this.theta), -this.opened * smooth(b.pitch(this.theta), 0.3, 0.8)); b.swing(J.spine1, J.thighL, q0);
  }

  /** One hand shoves the nearest holder off, the other claws for the line. */
  private wrestle(raid: RaidView, others: readonly Actor[], dt: number) {
    const b = this.body, fx = Math.sin(this.theta), fz = Math.cos(this.theta), lx = fz, lz = -fx;
    let near = Infinity, grabber = -1;
    for (let i = 0; i < raid.players.length && i < others.length; i++) {
      const o = raid.players[i];
      if (o.act !== 'hold') continue;
      const d = Math.abs(others[i].body.p[J.chest * 3 + 1] - b.p[J.chest * 3 + 1]) + (others[i].role === 'ankle' ? 2 : 0) + ((i * 0.37 + Math.floor(this.fight * 0.9) * 0.61) % 1) * 0.5;
      if (d < near) { near = d; grabber = i; }
    }
    this.pushTurn -= dt;
    const o = grabber >= 0 ? others[grabber].body.p : b.p;
    if (this.pushTurn <= 0 && grabber >= 0) {
      this.pushSide = (o[J.chest * 3] - b.p[J.chest * 3]) * lx + (o[J.chest * 3 + 2] - b.p[J.chest * 3 + 2]) * lz > 0 ? 0 : 1;
      this.pushTurn = 0.7;
    }
    const low = grabber >= 0 && (others[grabber].role === 'ankle' || raid.players.every((q, i) => q.act !== 'hold' || others[i]?.byLeg));
    this.legged += ((low ? 1 - smooth(this.low, 0.2, 0.6) : 0) - this.legged) * damp(0.08, dt);
    this.bearsOn += ((low && others[grabber]!.role === 'thigh' ? this.legged : 0) - this.bearsOn) * damp(0.08, dt);
    const home = raid.raidingSide === 0 ? 1 : -1, bends = 0.45 * this.legged + BEARS_ON.bends * this.bearsOn;
    const bowed = b.pitch(this.theta), strain = clamp(BENT - this.opened + bends - bowed, 0, STRAINS + bends) * this.wrestleWeight * (0.75 + 0.25 * Math.sin(this.fight * TUGS) + 0.3 * this.surge);
    if (strain > 0.01) { qaxis(q0, 0, lx, 0, lz, strain); b.swing(J.spine1, J.thighL, q0); }
    const wrench = this.wrestleWeight * (1 - smooth(this.low, 0.2, 0.6)) * (1 + 0.5 * this.surge), beat = Math.sin(this.fight * TUGS * 0.6 + this.seed * 6);
    this.wrung = wrench * beat;
    if (wrench > 0.01) {
      qaxis(q0, 0, 0, 1, 0, WRENCHES[0] * wrench * beat); b.swing(J.spine1, J.thighL, q0);
      qaxis(q0, 0, fx, 0, fz, WRENCHES[1] * wrench * (beat + (this.pushSide === 0 ? 0.6 : -0.6))); b.swing(J.spine1, J.thighL, q0);
    }
    for (let e = 0; e < 2; e++) {
      const a = J.upperArmL + e * 4, h = (a + 2) * 3, m = e === 0 ? 1 : -1, push = this.pushWeight;
      push[e] += ((grabber < 0 || low ? 0 : e === this.pushSide ? 1 : 0.6) - push[e]) * damp(0.09, dt);
      const beat = 0.6 * Math.sin(this.fight * 7.3 + e * 2.4 + this.seed * 5) + 0.4 * Math.sin(this.fight * 4.1 + e * 1.3 + this.seed * 9), out = b.arm * (0.72 + 0.2 * beat);
      const legged = this.legged, shoves = e === this.pushSide ? 1 : 0, dn = [o[J.neck * 3] - b.p[a * 3], o[J.neck * 3 + 1] - b.p[a * 3 + 1], o[J.neck * 3 + 2] - b.p[a * 3 + 2]], far1 = (b.arm * (0.8 + 0.16 * beat)) / (hypot(dn[0], dn[1], dn[2]) || 1);
      const swing = Math.sin(this.fight * TUGS), sx1 = shoves ? dn[0] * far1 : (fx * 0.45 * swing + lx * m * 0.62) * b.arm, sy1 = shoves ? dn[1] * far1 : (-0.18 - 0.22 * swing) * b.arm, sz1 = shoves ? dn[2] * far1 : (fz * 0.45 * swing + lz * m * 0.62) * b.arm;
      const on = (shoves ? J.neck : J.spine2) * 3, ox = o[on] - b.p[a * 3], oy = o[on + 1] + BEARS_ON.over * b.scale - b.p[a * 3 + 1], oz = o[on + 2] - b.p[a * 3 + 2], lands = Math.min(1, (BEARS_ON.reach * b.arm) / (hypot(ox, oy, oz) || 1)), { bearsOn } = this;
      const cx = b.p[a * 3] + lerp(fx * out + lx * m * 0.08, lerp(sx1, ox * lands, bearsOn), legged), cy = b.p[a * 3 + 1] + lerp(b.arm * (0.02 - 0.2 * beat), lerp(sy1, oy * lands, bearsOn), legged), cz = b.p[a * 3 + 2] + lerp(fz * out + lz * m * 0.08, lerp(sz1, oz * lands, bearsOn), legged);
      const s = J.neck * 3, gx = b.p[0] - o[s], gz = b.p[2] - o[s + 2], gl = hypot(gx, gz) || 1;
      const k = push[e], w = this.wrestleWeight * lerp(0.72, 0.92, Math.max(k, bearsOn));
      let x = lerp(cx, o[s] + (gx / gl) * 0.1, k) - b.p[a * 3], y = lerp(cy, o[s + 1] + 0.1 + 0.03 * beat, k) - b.p[a * 3 + 1], z = lerp(cz, o[s + 2] + (gz / gl) * 0.1, k) - b.p[a * 3 + 2];
      const cramped = Math.max(0, b.arm * 0.62 - hypot(x, y, z));
      x += (fx * 0.8 + lx * m * 0.5) * cramped * 1.5; y -= 0.35 * cramped * 1.5; z += (fz * 0.8 + lz * m * 0.5) * cramped * 1.5;
      x += b.p[a * 3]; y += b.p[a * 3 + 1]; z += b.p[a * 3 + 2];
      const at = this.shoving, i = e * 3, ease = this.wrestleWeight < 0.1 ? 1 : damp(0.08 + 0.04 * bearsOn, dt);
      at[i] += (x - b.p[0] - at[i]) * ease; at[i + 1] += (y - b.p[1] - at[i + 1]) * ease; at[i + 2] += (z - b.p[2] - at[i + 2]) * ease;
      x = lerp(b.p[h], b.p[0] + at[i], w); y = lerp(b.p[h + 1], b.p[1] + at[i + 1], w); z = lerp(b.p[h + 2], b.p[2] + at[i + 2], w);
      const tight = this.wrestleWeight * Math.max(0, b.arm * 0.55 - hypot(x - b.p[a * 3], y - b.p[a * 3 + 1], z - b.p[a * 3 + 2]));
      x += (fx * 0.8 + lx * m * 0.5) * tight * 1.5; y -= 0.35 * tight * 1.5; z += (fz * 0.8 + lz * m * 0.5) * tight * 1.5;
      const claws = (e === this.pushSide ? 0 : 1) * this.wrestleWeight * smooth(b.p[a * 3] * home, CLAWS, CLAWS - 0.4) * smooth(-home * fx, -0.2, 0.4) * smooth(Math.sin(this.fight * 3.1 + this.seed * 6), -0.5, 0.5), far = b.arm * (0.88 + 0.1 * beat);
      x = lerp(x, b.p[a * 3] - home * far, claws); y = lerp(y, b.p[a * 3 + 1] - (0.45 - 0.2 * beat) * b.arm, claws); z = lerp(z, b.p[a * 3 + 2], claws);
      x += home * Math.max(0, SHORT * b.scale - x * home) * this.shy;
      b.limb(a, x, y, z, lx * m, lerp(-0.6, 0, k * (1 - claws)), lz * m, 0.8 * w, 0.985);
    }
  }

  private stamping = 0;
  /** How far he hops, and on which foot. */
  private skips = 0;
  private hopsOn: 0 | 1 = 0;
  /** Whether his grip is on a leg, not on the trunk. */
  private get byLeg() { return this.role === 'ankle' || this.role === 'thigh'; }
  private drivesOut = 0;
  private joining = 0;
  private joinsAt = 1;

  /** Keeps his feet where they are and his hips no higher than this. */
  private crouches(high: number, w: number) {
    const drop = Math.max(0, this.body.p[1] - high) * w;
    if (drop >= 0.005) this.sinks(drop);
  }

  /** How high his hips were when last seen in a leap, or NaN while he is in none. */
  private hipsAt = NaN;
  /** He goes up from where his hips were, as fast as legs can throw him. */
  private pushesOff(p: PlayerView, dt: number, jumped: boolean) {
    if (p.act !== 'leap') { this.hipsAt = NaN; return; }
    if (!jumped) this.crouches((this.hipsAt || this.leftAt[1]!) + lerp(PUSHES_OFF[0], PUSHES_OFF[1], smooth(p.actTime, 0, PUSHES_OFF[2])) * dt, 1);
    this.hipsAt = this.body.p[1];
  }

  /** Moves the hips down, or up for less than nothing, over feet that stay. */
  private sinks(drop: number, bends = 0.7) {
    const b = this.body, fx = Math.sin(this.theta), fz = Math.cos(this.theta), at = Float64Array.from(b.p);
    b.shift(0, JOINTS, 0, -drop, 0);
    for (const t of [J.thighL, J.thighR]) {
      const f = (t + 2) * 3, h = t * 3, down = Math.max(0.05, b.p[h + 1] - at[f + 1]), on = (at[f] - b.p[h]) * fx + (at[f + 2] - b.p[h + 2]) * fz;
      b.limb(t, at[f], at[f + 1], at[f + 2], fx * down, on, fz * down, bends);
      b.p[f + 3] = b.p[f] + at[f + 3] - at[f]; b.p[f + 4] = b.p[f + 1] + at[f + 4] - at[f + 1]; b.p[f + 5] = b.p[f + 2] + at[f + 5] - at[f + 2];
    }
  }

  /** The legs of a man who lands bear him before a knee can reach the mat. */
  private props() {
    const up = (BEARS_AT[0] * this.body.scale - this.body.p[1]) * smooth(this.landed / ABSORBS, 0, BEARS_AT[1]);
    if (up > 0.004) this.sinks(-up);
  }

  /** Held by one leg he hops and stamps on the other, dragging the man along. */
  private stamp(p: PlayerView, others: readonly Actor[], dt: number) {
    this.stamping += Math.max(this.real * STAMPS, hypot(p.vx, p.vz) * dt * 2 * Math.PI / HOPS_EVERY);
    const held = others.filter((o) => o.act === 'hold' && o.byLeg), free = held[0]?.leg === 0 ? 1 : 0, b = this.body;
    const hops = this.act === 'struggle' && held.length > 0 && held.every((o) => o.leg === held[0]!.leg);
    if (hops && this.skips < 0.05) this.hopsOn = free;
    this.skips += ((hops && free === this.hopsOn ? held.some((o) => o.role === 'ankle') ? 1 : smooth(hypot(p.vx, p.vz), HOPS_AT[0], HOPS_AT[1]) : 0) - this.skips) * damp(0.05, dt);
    const w = this.legged * this.wrestleWeight * this.skips, e = this.hopsOn;
    if (this.act !== 'struggle' || w < 0.05) return;
    const t = J.thighL + e * 4, f = (t + 2) * 3, k = f + 3, beat = Math.max(0, Math.sin(this.stamping)), up = beat ** 1.5 * w * (1 + 0.4 * this.surge) * b.scale, fx = Math.sin(this.theta), fz = Math.cos(this.theta);
    const x = b.p[k] - b.p[f], y = b.p[k + 1] - b.p[f + 1], z = b.p[k + 2] - b.p[f + 2];
    if (up < 1e-4) return;
    this.springs(e, HOPS_HIGH * up);
    b.limb(t, b.p[f] + fx * 0.14 * up * up, b.p[f + 1] + 0.3 * up, b.p[f + 2] + fz * 0.14 * up * up, fx, 0.3, fz, Math.min(0.3 * w, 3 * up));
    b.human(t, t + 1);
    b.p[k] = b.p[f] + x; b.p[k + 1] = b.p[f + 1] + y; b.p[k + 2] = b.p[f + 2] + z;
  }

  /** Lifts him by one leg; the other keeps its foot where it is held. */
  private springs(free: number, up: number) {
    const b = this.body, t = free ? J.thighL : J.thighR, f = (t + 2) * 3, fx = Math.sin(this.theta), fz = Math.cos(this.theta), was = [b.p[f], b.p[f + 1], b.p[f + 2]];
    b.shift(0, JOINTS, 0, up, 0);
    b.limb(t, was[0], was[1], was[2], fx, 0.3, fz, 0.3);
    b.p[f + 4] -= up;
  }

  private switched = false;
  private readonly localLast = new Float64Array(ECHO.length * 4);
  private readonly residue = new Float64Array(ECHO.length * 3);

  /** What the grip made of his arms is what he lets go from. */
  private keeps() {
    for (let i = 0; i < ECHO.length; i++) if (ECHO[i]! >= J.clavL) qdiv(this.localLast, i * 4, this.body.g, PARENT[ECHO[i]!]! * 4, this.body.g, ECHO[i]! * 4);
  }

  /** Hands and head let go of whatever they were solved onto over a few frames instead of one. */
  private echo(dt: number, jumped: boolean) {
    const b = this.body, { residue, localLast } = this, start = this.switched && !jumped, fade = 1 - damp(0.038, this.act === 'hold' && dt > 0 ? Math.max(dt, this.real * CLAMPS) : dt);
    this.switched = false;
    if (jumped) residue.fill(0);
    for (let i = 0; i < ECHO.length; i++) {
      const j = ECHO[i], o = i * 4, r = i * 3, a = PARENT[j] * 4;
      const free = this.act === 'strike' && !this.strikeFoot && j >= J.upperArmL + this.strikeSide * 4 && j <= J.handL + this.strikeSide * 4;
      qdiv(q0, 0, b.g, a, b.g, j * 4);
      if (start && !free) {
        qset(q1, 0, -q0[0], -q0[1], -q0[2], q0[3]);
        qmul(q1, 0, localLast, o, q1, 0);
        qlog(residue, r, q1, 0);
      } else { const k = free ? 0 : fade; residue[r] *= k; residue[r + 1] *= k; residue[r + 2] *= k; }
      if (Math.abs(residue[r]) + Math.abs(residue[r + 1]) + Math.abs(residue[r + 2]) > 0.004) {
        qexp(q1, 0, residue[r], residue[r + 1], residue[r + 2]);
        qmul(q0, 0, q1, 0, q0, 0);
        qmul(q1, 0, b.g, a, q0, 0);
        qset(q2, 0, -b.g[j * 4], -b.g[j * 4 + 1], -b.g[j * 4 + 2], b.g[j * 4 + 3]);
        qmul(q1, 0, q1, 0, q2, 0);
        b.swing(j, j < J.clavL ? J.clavL : j < J.clavR ? J.clavR : J.thighL, q1);
      }
      localLast[o] = q0[0]; localLast[o + 1] = q0[1]; localLast[o + 2] = q0[2]; localLast[o + 3] = q0[3];
    }
  }

  private fist = 0;
  private flare = 0;
  /** Fades from 1 after a tackler has just gone past him. */
  private alarm = 0;
  /** His eyes, not his chest, are on that tackler. */
  private marking = false;

  /** Metres his hips could rise before the straighter of his legs is as straight as a man stands. */
  private headroom(): number {
    const b = this.body, most = UPSTANDS * b.leg;
    let room = Infinity;
    for (const t of [J.thighL, J.thighR]) {
      const h = t * 3, f = h + 6, flat = hypot(b.p[f] - b.p[h], b.p[f + 2] - b.p[h + 2]);
      room = Math.min(room, Math.sqrt(Math.max(0, most * most - flat * flat)) - (b.p[h + 1] - b.p[f + 1]));
    }
    return clamp(room, 0, 0.2 * b.scale);
  }

  private glee = 0;
  private springing = 0;
  /** A man who has won cannot stand still: raised arms beat the air, the chest heaves and turns with them. */
  private pump(p: PlayerView, dt: number) {
    const on = p.act === 'celebrate' && this.clip.act === 'celebrate' && this.clip.style !== 'jump' && this.clip.style !== 'clap';
    this.glee += ((on ? 1 : 0) - this.glee) * damp(0.09, dt);
    this.springing += ((p.act === 'celebrate' && this.clip.act === 'celebrate' && !this.afoot ? 1 : 0) - this.springing) * damp(0.09, dt);
    const b = this.body, t = this.clock * lerp(11, 15, this.seed) + this.seed * 40;
    if (this.springing > 0.02) this.sinks(this.clip.style === 'jump' ? -LEAPERS * this.headroom() * this.springing * smooth(Math.min(b.p[J.toeL * 3 + 1], b.p[J.toeR * 3 + 1]) - b.toe, 0.06, 0.01) : (JOYS * (0.5 - 0.5 * Math.cos(t * 0.8)) * b.scale - this.headroom()) * this.springing);
    if (this.glee < 0.02) return;
    const sx = Math.cos(this.theta), sz = -Math.sin(this.theta), slow = Math.sin(t * 0.31);
    qaxis(q0, 0, sx, 0, sz, (0.05 * Math.sin(t) + 0.07 * slow) * this.glee);
    b.swing(J.spine1, J.thighL, q0);
    qaxis(q0, 0, 0, 1, 0, 0.16 * Math.sin(t * 0.5) * this.glee);
    b.swing(J.spine2, J.thighL, q0);
    for (let e = 0; e < 2; e++) {
      const a = J.upperArmL + e * 4, beat = Math.max(0, Math.sin(t + e * 0.6)) * (0.6 + 0.4 * slow * (e ? 1 : -1));
      qaxis(q0, 0, sx, 0, sz, (this.clip.style === 'aloft' ? 0.85 : 0.5) * beat * this.glee);
      b.swing(a, a + 3, q0);
    }
  }

  private sprinting = 0;
  /** Flat out he leans into the run and drives his bent arms against his legs. */
  private sprints(p: PlayerView, dt: number) {
    const b = this.body, fx = Math.sin(this.theta), fz = Math.cos(this.theta), on = this.striding && p.act === 'move' ? smooth(p.vx * fx + p.vz * fz, SPRINTS[0], SPRINTS[1]) : 0;
    this.sprinting += (on - this.sprinting) * damp(0.08, dt);
    const w = this.sprinting;
    if (w < 0.02) return;
    qaxis(q0, 0, fz, 0, -fx, LEANS_IN * w);
    b.swing(J.spine1, J.thighL, q0);
    for (let e = 0; e < 2; e++) {
      const a = J.upperArmL + e * 4, swing = Math.cos((this.gait.phase + (e ? 0 : 0.5)) * TAU);
      qaxis(q0, 0, fz, 0, -fx, -DRIVES_ARMS * swing * w);
      b.swing(a, a + 3, q0);
      qaxis(q0, 0, fz, 0, -fx, -FOLDS_ARMS * w);
      b.swing(a + 1, a + 3, q0);
    }
  }

  private warding = 0;
  /** How far his hips have come up as his feet close under him in a dodge. */
  private rising = 0;
  private wardSide = 0;
  /** With a tackler coming he bends over his knees with his hands up, and as he slips him one arm folds across and the other flies out for balance. */
  private wards(raid: RaidView, p: PlayerView, dt: number) {
    const b = this.body, spins = p.act === 'dodge' && this.clip.style === 'spin', slips = p.act === 'dodge';
    const near = p.act === 'move' && raid.players.some((q) => q.side !== p.side && (q.act === 'windup' || q.act === 'tackle') && hypot(q.x - p.x, q.z - p.z) < WARDS_AT);
    const goal = slips ? 1 - smooth(p.actTime / (p.actSpan || 1), 0.7, 1) : near ? 0.6 : 0;
    this.warding += (goal - this.warding) * damp(goal > this.warding ? 0.05 : 0.12, dt);
    const w = this.warding;
    if (w < 0.02) return;
    const l = J.upperArmL * 3, r = J.upperArmR * 3, faces = spins ? Math.atan2(b.p[r + 2]! - b.p[l + 2]!, b.p[l]! - b.p[r]!) : this.theta;
    const fx = Math.sin(faces), fz = Math.cos(faces), aside = slips && !spins ? Math.sign(p.dirX * fz - p.dirZ * fx) : 0;
    this.wardSide += (aside - this.wardSide) * damp(0.06, dt);
    qaxis(q0, 0, fz, 0, -fx, Math.max(0, WARDS_BENT - b.pitch(faces)) * w);
    b.swing(J.spine1, J.thighL, q0);
    for (let e = 0; e < 2; e++) {
      const a = J.upperArmL + e * 4, s = a * 3, h = s + 6, m = e === 0 ? 1 : -1, open = smooth(-m * this.wardSide, -0.2, 0.9), k = w * 0.85;
      const ahead = lerp(0.62, 0.12, open), out = lerp(0.12 - 0.3 * Math.max(0, m * this.wardSide), 0.86, open), up = lerp(-0.12, 0.02, open);
      b.limb(a, lerp(b.p[h], b.p[s] + (fx * ahead + fz * m * out) * b.arm, k), lerp(b.p[h + 1], b.p[s + 1] + up * b.arm, k), lerp(b.p[h + 2], b.p[s + 2] + (fz * ahead - fx * m * out) * b.arm, k), fz * m * 0.6, -0.8, -fx * m * 0.6, 0.5 * k, 0.97);
    }
  }

  /** Seconds since he began to burst out from under a pile. */
  private ripped = 9;

  /** Fists drawn to the hips while power gathers, arms thrown open when it goes off. */
  private accents(p: PlayerView, dt: number) {
    const b = this.body, blast = (p.act === 'burst' && p.actTime > 0.03) || (p.act === 'awaken' && p.actTime > p.actHit - 0.02 && p.actTime < p.actHit + 0.22);
    this.fist += ((p.act === 'awaken' && !blast && p.actTime < p.actHit ? 0.8 : 0) - this.fist) * damp(0.07, dt);
    const wide = blast || p.act === 'move' && this.ripped < RIPS.to ? 0.92 : p.act === 'move' ? this.alarm * 0.6 : 0;
    this.flare += (wide - this.flare) * damp(wide > this.flare ? 0.022 : 0.1, dt);
    this.alarm = Math.max(0, this.alarm - dt / STARTLES);
    this.pump(p, dt);
    this.sprints(p, dt);
    const throws = smooth(this.ripped, RIPS.lets[0], RIPS.throws) * (1 - smooth(this.ripped, RIPS.to, RIPS.to + 0.25)), lifts = lerp(-0.32, 0.42, throws), back = lerp(0.32, 0.05, throws);
    if (this.fist < 0.02 && this.flare < 0.02) return;
    qrot(v0, 0, b.g, J.chest * 4, 0, 0, 1);
    const l = hypot(v0[0], v0[2]) || 1, fx = v0[0] / l, fz = v0[2] / l;
    if (this.flare > 0.02) {
      qaxis(q0, 0, fz, 0, -fx, -0.34 * this.flare);
      b.swing(J.spine1, J.thighL, q0);
      qaxis(q0, 0, fz, 0, -fx, -0.3 * this.flare);
      b.swing(J.neck, J.clavL, q0);
    }
    for (let e = 0; e < 2; e++) {
      const a = J.upperArmL + e * 4, h = (a + 2) * 3, m = e === 0 ? 1 : -1, lx = fz * m, lz = -fx * m, uneven = 0.05 * Math.sin(this.seed * 40 + e * 2);
      if (this.fist > 0.02) {
        const x = b.p[0] + lx * 0.27 * b.scale + fx * (0.16 + uneven), y = b.p[1] + (0.2 + uneven) * b.scale, z = b.p[2] + lz * 0.27 * b.scale + fz * (0.16 + uneven), w = this.fist;
        b.limb(a, lerp(b.p[h], x, w), lerp(b.p[h + 1], y, w), lerp(b.p[h + 2], z, w), lx * 0.6 - fx, 0.1, lz * 0.6 - fz, 0.7 * w);
      }
      if (this.flare > 0.02) {
        const r = b.arm * 0.95, w = this.flare, x = b.p[a * 3] + (lx * 0.88 - fx * back) * r, y = b.p[a * 3 + 1] + (lifts - uneven) * r, z = b.p[a * 3 + 2] + (lz * 0.88 - fz * back) * r;
        b.limb(a, lerp(b.p[h], x, w), lerp(b.p[h + 1], y, w), lerp(b.p[h + 2], z, w), -fx, -0.3, -fz, 0.6 * w, 0.97);
      }
    }
  }

  /** Limbs lag behind a body that has just been hit. */
  private trail(p: PlayerView) {
    const b = this.body, t = p.actTime / Math.max(0.1, p.actSpan), f = smooth(p.actTime, 0, 0.07) * (1 - smooth(t, 0.35, 0.95));
    if (f < 0.01) return;
    for (let i = 0; i < 4; i++) {
      const arm = i < 2, j = (arm ? J.upperArmL : J.thighL) + (i & 1) * 4, w = f * (arm ? 0.5 : 0.24) * (0.8 + 0.4 * ((this.seed * 7 + i * 0.37) % 1));
      const m = i & 1 ? -1 : 1;
      if (arm) qrot(v0, 0, b.g, j * 4, m, 0, 0); else qrot(v0, 0, b.g, j * 4, 0, -1, 0);
      qbetween(q0, 0, v0[0], v0[1], v0[2], -p.dirX, 0.25, -p.dirZ);
      qlog(v0, 0, q0, 0);
      qexp(q0, 0, v0[0] * w, v0[1] * w, v0[2] * w);
      b.swing(j, j + (arm ? 3 : 4), q0);
    }
    qbetween(q0, 0, 0, 1, 0, -p.dirX * 0.42 * f, 1, -p.dirZ * 0.42 * f);
    b.swing(J.spine1, J.thighL, q0);
  }

  /** Places the feet: stride-warped, floored, pinned while planted. */
  /** The foot he throws out to the side he dodges to. */
  private leads = -1;

  /** Metres a man who holds on has been pulled along, which pace his driving steps. */
  private strode = 0;

  private feet(p: PlayerView, dt: number, jumped: boolean, grounded: boolean) {
    const b = this.body, { foot, footBefore, locked, barred, lock, slip, slipVel, carry } = this;
    this.footOlder.set(footBefore);
    footBefore.set(foot);
    const dirX = p.vx, dirZ = p.vz, speed = hypot(dirX, dirZ), ux = speed > 0.05 ? dirX / speed : 0, uz = speed > 0.05 ? dirZ / speed : 0;
    const s = Math.sin(this.skew), c = Math.cos(this.skew);
    const follows = p.act === 'dodge' && p.raider && speed > 1 ? smooth(p.actTime, 0.13, 0.24) : 0;
    const towed = p.act === 'hold' && (this.role === 'waist' || this.role === 'high') ? smooth(speed, 0.2, 0.6) * (1 - smooth(this.low, 0, 0.2)) : 0;
    const stands = p.act === 'hold' && (this.role === 'waist' || this.role === 'high') ? 1 - smooth(this.low, 0, 0.3) : 0, behind = (e: number) => (foot[e * 3] - b.p[0]) * Math.sin(this.theta) + (foot[e * 3 + 2] - b.p[2]) * Math.cos(this.theta);
    if (stands === 0) { this.digsIn = -1; this.dugAt.fill(0); this.replants.fill(0); } else if (this.digsIn < 0) this.digsIn = behind(0) < behind(1) ? 0 : 1;
    this.strode = towed > 0 ? this.strode + speed * dt : 0;
    const warp = (x: number, z: number, e: number) => {
      const rx = x * c + z * s, rz = z * c - x * s, along = p.act === 'strike' ? 0 : (rx * ux + rz * uz) * (this.stride - 1) * smooth(speed, 0.03, 0.25);
      warped[0] = rx + ux * along; warped[1] = rz + uz * along;
      const wide = this.coil * 0.16 * (this.afoot ? 1 : 0);
      warped[0] += this.brace[0]; warped[1] += this.brace[1];
      if (towed > 0) {
        const on = towed * DROVE.by * b.scale * Math.sin((this.strode / DROVE.every + e * 0.5) * 2 * Math.PI);
        warped[0] += ux * on; warped[1] += uz * on;
      }
      if (this.digsIn >= 0) {
        const fx = Math.sin(this.theta), fz = Math.cos(this.theta), on = (warped[0] + this.x - b.p[0]) * fx + (warped[1] + this.z - b.p[2]) * fz;
        const h = (J.thighL + e * 4) * 3, tall = b.p[h + 1] - b.ankle, room = Math.sqrt(Math.max(0.01, (SPANS[0] * b.leg) ** 2 - tall * tall)) - (b.p[0] - b.p[h]) * fx - (b.p[2] - b.p[h + 2]) * fz;
        const more = (e === this.digsIn ? Math.min(0, -Math.min(BUTTRESS[0] * b.leg, room) - on) : Math.max(0, -BUTTRESS[1] * b.leg - on)) * stands;
        this.replants[e] = locked[e] && Math.abs(more - this.dugAt[e]) > REPLANTS ? 1 : 0;
        if (!locked[e] || this.replants[e]) this.dugAt[e] = more;
        warped[0] += fx * this.dugAt[e]; warped[1] += fz * this.dugAt[e];
      }
      if (this.striding) {
        const lx = Math.cos(this.theta), lz = -Math.sin(this.theta), out = lerp(BASE, TRACK, smooth(speed, 1.2, 4)) * b.scale, across = (warped[0] * lx + warped[1] * lz) * (e === 0 ? 1 : -1), more = Math.max(0, out - across) * (e === 0 ? 1 : -1);
        warped[0] += lx * more; warped[1] += lz * more;
      }
      if (wide > 0.001) { const lx = Math.cos(this.theta), lz = -Math.sin(this.theta), w = (warped[0] * lx + warped[1] * lz) * wide; warped[0] += lx * w; warped[1] += lz * w; }
      const spread = p.act === 'struggle' ? STRADDLES * smooth(b.p[1], 0.45, 0.7) : 0.15 * follows;
      if (spread > 0) {
        const hx = b.p[J.thighL * 3] - b.p[J.thighR * 3], hz = b.p[J.thighL * 3 + 2] - b.p[J.thighR * 3 + 2], h = hypot(hx, hz) || 1, m = e === 0 ? 1 : -1;
        const out = ((warped[0] + this.x - b.p[0]) * hx + (warped[1] + this.z - b.p[2]) * hz) / h * m, more = Math.max(0, spread * b.scale - out) * m;
        warped[0] += hx / h * more; warped[1] += hz / h * more;
      }
      if (p.act === 'feint' && e === this.nerve.hand) {
        const lx = Math.cos(this.theta), lz = -Math.sin(this.theta), m = (e === 0 ? JABS : -JABS) * b.scale, on = 0.35 * JABS * b.scale;
        warped[0] += lx * m - lz * on; warped[1] += lz * m + lx * on;
      }
    };
    let clear = Infinity;
    for (let e = 0; e < 2; e++) {
      const t = J.toeL + e * 4;
      clear = Math.min(clear, b.p[t * 3 + 1] - b.toe, b.p[(t - 1) * 3 + 1] - b.ankle);
    }
    const s0 = p.actSpan > 0 ? clamp(p.actTime / p.actSpan, 0, 1) : 1;
    const u = Math.max(0, (s0 - CROUCHES) / (1 - CROUCHES));
    const under = Math.max(0, clear), high = this.height;
    if (p.act === 'leap') { this.height = Math.max(under, LEAPS * (4 * u * (1 - u)) ** 0.7); if (dt > 1e-4) this.climb = clamp((this.height - high) / dt, -3, u > 0.5 ? 0 : 3); }
    else if (high > 0) { this.climb = Math.min(this.climb, Math.sqrt(2 * GRAVITY * Math.max(0, LEAPS - high))) - GRAVITY * dt; const next = high + this.climb * dt; this.height = jumped || LYING.has(p.act) || next < ALIGHTS ? 0 : next; }
    if (p.act === 'struggle') { const pulled = Math.min(this.height, this.dangling); this.height -= pulled; this.dangling -= pulled; }
    this.aloft = Math.max(0, this.height - under);
    if (p.act === 'leap') this.aloft = lerp(this.aloft, Math.max(0, HIPS_UP * b.scale + LEAPS * 4 * u * (1 - u) - b.p[1]), smooth(this.height, 0, 0.2));
    this.lift = p.act === 'blown' ? (this.clip.style === 'stumble' ? 0 : flight(s0, p.actSpan)) : LYING.has(p.act) ? p.y : this.aloft;
    if (grounded && this.height < 0.02 && this.lift < 0.02 && (STEPS.has(p.act) || p.act === 'strike' && !this.strikeFoot && p.actTime > p.actHit + WALKS_OUT)) { this.walk(p, speed, dt, jumped, warp); return; }
    const walked = this.stepping && !jumped;
    this.stepping = false;
    const reaches = p.act === 'strike' && !this.strikeFoot;
    if (!reaches) this.dashed = -1; else if (this.dashed >= 0) this.dashed += dt; else if (speed > DASHES) this.dashed = 0;
    const flung = reaches ? this.dashed : p.act === 'dodge' && p.raider ? p.actTime : -1, lands = flung >= 0 ? smooth(flung, 0, reaches ? 0.07 : 0.05) * (1 - smooth(flung, 0.16, 0.3)) : 0, ahead = (e: number) => (b.p[(J.toeL + e * 4) * 3] - b.p[0]) * ux + (b.p[(J.toeL + e * 4) * 3 + 2] - b.p[2]) * uz;
    if (flung <= 0 || speed > DASHES) { this.way[0] = ux; this.way[1] = uz; }
    const [wx, wz] = this.way, most = WHIPS * (reaches ? this.real : dt), hx = b.p[0] - this.hipped[0], hz = b.p[2] - this.hipped[1];
    this.hipped[0] = b.p[0]; this.hipped[1] = b.p[2];
    const sx = Math.sin(this.facing), sz = Math.cos(this.facing), fore = (e: number) => (b.p[(J.toeL + e * 4) * 3] - b.p[0]) * sx + (b.p[(J.toeL + e * 4) * 3 + 2] - b.p[2]) * sz;
    if (!reaches || flung >= 0 && flung < STEPS_UP) this.rests = -1; else if (this.rests < 0) this.rests = fore(0) > fore(1) ? 0 : 1;
    if (flung < 0) this.leads = -1; else if (this.leads < 0 && speed > 1) { const left = ux * Math.cos(this.theta) - uz * Math.sin(this.theta); this.leads = reaches && locked[0] !== locked[1] ? locked[0] ? 1 : 0 : reaches && Math.abs(footBefore[1]! - footBefore[4]!) > 0.05 ? footBefore[1]! > footBefore[4]! ? 0 : 1 : Math.abs(left) > 0.3 ? left > 0 ? 0 : 1 : ahead(0) > ahead(1) ? 0 : 1; }
    if (!reaches || !grounded || jumped || this.lift > 0.02) this.bearer = -2;
    else if (this.bearer < 0) {
      const a = this.spansTo(0), c = this.spansTo(1);
      this.bearer = a > PROPS_TO && c > PROPS_TO ? -1 : a <= PROPS_TO && c <= PROPS_TO && this.leads >= 0 ? 1 - this.leads : a < c ? 0 : 1;
    }
    else if (this.bearer >= 0 && locked[1 - this.bearer]) this.bearer = 1 - this.bearer;
    const wrestles = p.act === 'struggle' ? this.wrestleWeight * (1 - smooth(this.low, 0.02, 0.2)) * (1 - smooth(this.pinners, 1, 4)) : 0;
    for (let e = 0; e < 2; e++) {
      const t = J.toeL + e * 4, o = e * 3;
      let x = b.p[t * 3] - this.x, z = b.p[t * 3 + 2] - this.z;
      const y = Math.max(b.toe, b.p[t * 3 + 1]);
      warp(x, z, e);
      x = warped[0] + this.x; z = warped[1] + this.z;
      const short = e === this.leads ? lands * Math.max(0, STRIDES * b.scale - (x - b.p[0]) * wx - (z - b.p[2]) * wz) : follows * Math.max(0, CATCHES_UP * b.scale - (x - b.p[0]) * wx - (z - b.p[2]) * wz);
      const under = e === this.rests ? Math.max(0, RESTS * b.scale - (x - b.p[0]) * sx - (z - b.p[2]) * sz) : this.rests >= 0 ? Math.min(0, -0.2 * b.scale - (x - b.p[0]) * sx - (z - b.p[2]) * sz) : 0;
      const trails = reaches && this.leads >= 0 && e !== this.leads ? this.based * Math.min(0, -BASES.behind * b.leg - (x - b.p[0]) * wx - (z - b.p[2]) * wz) : 0;
      x += wx * (short + trails) + sx * under; z += wz * (short + trails) + sz * under;
      if (walked) { slip[o] = clamp(footBefore[o] - x, -BEHINDS, BEHINDS); slip[o + 2] = clamp(footBefore[o + 2] - z, -BEHINDS, BEHINDS); slipVel[o] = slipVel[o + 2] = 0; }
      if (e === this.bearer && !locked[e]) { locked[e] = 1; barred[e] = 0; lock[e * 2] = footBefore[o]! + carry[0]; lock[e * 2 + 1] = footBefore[o + 2]! + carry[1]; }
      const low = e === this.bearer || this.prop >= 0 && b.p[t * 3 + 1] < b.toe + 0.02 && hypot(p.vx, p.vz) < 0.8;
      if (!locked[e] && !jumped && (reaches || p.act === 'dodge')) {
        const ox = x + slip[o] - footBefore[o] - hx, oz = z + slip[o + 2] - footBefore[o + 2] - hz, whip = hypot(ox, oz);
        if (whip > most) { slip[o] -= ox * (1 - most / whip); slip[o + 2] -= oz * (1 - most / whip); }
      }
      const catches = grounded && this.lift < 0.02 && this.leads >= 0 && (e === this.leads ? flung >= FLINGS && flung < PASSES[1] : !reaches && flung >= PASSES[0]);
      const down = (grounded && this.lift < 0.02 && this.planted(e) === 1 && !(e === this.leads && flung < FLINGS)) || low || catches;
      if (!down) barred[e] = 0;
      const drift = dt > 1e-4 && !this.reseat ? hypot(x - this.bare[e * 2], z - this.bare[e * 2 + 1]) / dt : 0;
      if (jumped) locked[e] = 0;
      if (this.reseat && !jumped && !locked[e] && footBefore[o + 1] > 0) {
        slip[o] = clamp(2 * footBefore[o] - this.footOlder[o] - x, -BEHINDS, BEHINDS); slip[o + 2] = clamp(2 * footBefore[o + 2] - this.footOlder[o + 2] - z, -BEHINDS, BEHINDS);
        slipVel[o] = slipVel[o + 2] = 0;
      }
      if (catches && !locked[e] || down && !locked[e] && !barred[e] && (drift < 2.2 || low || !STEPPING.has(p.act)) && b.p[t * 3 + 1] < b.toe + 0.06) {
        locked[e] = 1;
        lock[e * 2] = x + slip[o] + carry[0]; lock[e * 2 + 1] = z + slip[o + 2] + carry[1];
      }
      if (locked[e]) {
        const dx = lock[e * 2] - x, dz = lock[e * 2 + 1] - z, far = hypot(dx - carry[0], dz - carry[1]);
        const hipFar = hypot(lock[e * 2] - carry[0] - b.p[(t - 3) * 3], lock[e * 2 + 1] - carry[1] - b.p[(t - 3) * 3 + 2], b.p[(t - 3) * 3 + 1] - b.ankle);
        const limit = catches ? 0.6 : this.strikeWeight > 0.1 || p.act === 'hold' || p.act === 'struggle' ? lerp(0.34, SHIFTS, wrestles) : this.squeeze > 0.02 && (p.act === 'celebrate' || p.act === 'dejected') ? 0.05 : 0.17 + speed * 0.02;
        const bears = e === this.bearer;
        if (bears ? hipFar > b.leg * PROPS_TO : !down || far > limit || under > LEAVES || hipFar > b.leg * (this.digsIn >= 0 ? SPANS[1] : 1.06) || this.strained[e] || this.replants[e]) {
          locked[e] = 0;
          if (bears) this.bearer = -1;
          if (this.strained[e]) this.tired[e] = 0.3;
          if (down) { barred[e] = 1; this.step[e] = Math.min(1, far * 3); }
          slip[o] = dx - carry[0]; slip[o + 2] = dz - carry[1];
          const sharp = this.reseat || dt < 1e-3;
          slipVel[o] = down ? 0 : -clamp(sharp ? p.vx : (x - this.bare[e * 2]) / dt, -9, 9); slipVel[o + 2] = down ? 0 : -clamp(sharp ? p.vz : (z - this.bare[e * 2 + 1]) / dt, -9, 9);
        } else { slip[o] = dx; slip[o + 2] = dz; }
      }
      if (!locked[e]) {
        const hl = barred[e] ? 0.06 : 0.055, runs = e === this.rests ? this.real : dt;
        spring(slip, slipVel, o, hl, runs); spring(slip, slipVel, o + 2, hl, runs);
        this.tired[e] -= dt;
        if (barred[e] && this.tired[e] <= 0 && hypot(slip[o], slip[o + 2]) < 0.025) { barred[e] = 0; }
      }
      this.bare[e * 2] = x; this.bare[e * 2 + 1] = z;
      const hop = barred[e] && !(reaches && !locked[1 - e] && footBefore[o + 1]! <= footBefore[4 - o]!) ? Math.min(0.07 + 0.05 * towed, hypot(slip[o], slip[o + 2]) * (0.5 + 0.5 * towed)) * this.step[e] : 0;
      const vx = x + slip[o] - footBefore[o], vz = z + slip[o + 2] - footBefore[o + 2], pace = dt > 1e-4 && !jumped ? hypot(vx, vz) / dt : 0;
      const flies = reaches && pace > DASHES, drags = flies && this.leads >= 0 && e !== this.leads, bears = !flies && p.act !== 'hold' && p.act !== 'windup' && !locked[1 - e] && b.p[t * 3 + 1] <= b.p[(J.toeL + (1 - e) * 4) * 3 + 1];
      const skim = (grounded || this.prop >= 0 || p.act === 'tackle' || p.act === 'whiff' || p.act === 'hold') && !locked[e] ? clamp((pace - 0.03) * (p.act === 'hold' || p.act === 'tackle' ? 0.4 : 0.05), 0, lerp(0.02, clamp(pace * 0.02, 0.045, 0.1), drags ? 0 : !bears ? 1 : p.act === 'tackle' || p.act === 'struggle' && this.planted(e) === 0 ? smooth(pace, 1.5, 3) : 0)) : 0;
      this.skim[e] += (skim - this.skim[e]) * damp(flies ? 0.001 : skim > this.skim[e] ? (p.act === 'move' || p.act === 'tackle' || p.act === 'windup' ? 0.005 : 0.012) : 0.03, dt);
      const wanted = (locked[e] ? lerp(y, b.toe, 0.8) : y) + hop + Math.max(0, this.skim[e] - Math.max(0, y - b.toe) * 0.5) - y;
      this.raise[e] = jumped ? wanted : this.raise[e] + (wanted - this.raise[e]) * damp(flies ? 0.001 : STEPPING.has(p.act) ? 0.02 : wanted > this.raise[e] ? 0.001 : 0.012, dt);
      const high = Math.max(b.toe, y + this.raise[e]) + this.lift, stuck = footBefore[o] - x, stick = footBefore[o + 2] - z;
      if (!locked[e] && !jumped && grounded && !LYING.has(p.act) && high < b.toe + PEEL && footBefore[o + 1] < b.toe + PEEL && hypot(stuck, stick) < 0.3) { slip[o] = stuck; slip[o + 2] = stick; }
      foot[o] = x + slip[o]; foot[o + 1] = Math.max(b.toe, y + this.raise[e]) + this.lift * (p.act === 'leap' ? 1.32 : 1); foot[o + 2] = z + slip[o + 2];
      if (p.act === 'struggle' && !jumped && p.actTime > dt) foot[o + 1] = Math.min(foot[o + 1], footBefore[o + 1] + LIFTS_AT * dt);
    }
    this.reseat = false;
    carry.fill(0);
    if (this.lift > 0) b.shift(0, JOINTS, 0, this.lift, 0);
  }
  /** Radians each heel comes up while the toes still bear him. */
  private readonly push = new Float64Array(2);
  /** Share of his leg from his hip to foot `e` where it stands, or 9 when it is up. */
  private spansTo(e: number): number {
    const { body: b, footBefore: f } = this, h = (J.thighL + e * 4) * 3, o = e * 3;
    return f[o + 1]! > b.toe + PROPS_AT ? 9 : hypot(f[o]! - b.p[h]!, f[o + 2]! - b.p[h + 2]!, b.p[h + 1]! - b.ankle) / b.leg;
  }
  /** The foot that bears him in a touch: -1 once it has let go, -2 before one. */
  private bearer = -2;
  private readonly steps = new Steps();
  private stepping = false;
  private pace = 0;
  private readonly goings = [{ x: 0, z: 0, ux: 0, uz: 0 }];
  private readonly asks: [Ask, Ask] = [{ x: 0, z: 0, lift: 0, air: false, down: 0, taut: 0, trod: false }, { x: 0, z: 0, lift: 0, air: false, down: 0, taut: 0, trod: false }];

  /** The limbs and trunks on the mat round him, each as two ends and a width, and how many there are. */
  private readonly hurdles = new Float64Array(5 * HURDLED[0]);
  private hurdling = 0;
  private readonly sole = { x: 0, z: 0 };
  private fallen(p: PlayerView, others: readonly Actor[]) {
    this.hurdling = 0;
    if (!p.onMat || p.raider || p.act !== 'move' && p.act !== 'windup' && p.act !== 'celebrate') return;
    for (const o of others) {
      const q = o.body.p;
      if (o === this || q[1] > HURDLED[1] || hypot(q[0] - this.x, q[2] - this.z) > HURDLED[2]) continue;
      for (const [from, to, wide] of HURDLE) {
        const n = this.hurdling * 5;
        if (n >= this.hurdles.length || Math.min(q[from * 3 + 1], q[to * 3 + 1]) > HURDLED[1]) continue;
        this.hurdles[n] = q[from * 3]; this.hurdles[n + 1] = q[from * 3 + 2]; this.hurdles[n + 2] = q[to * 3]; this.hurdles[n + 3] = q[to * 3 + 2]; this.hurdles[n + 4] = wide;
        this.hurdling++;
      }
    }
  }
  /** Moves a spot on the mat off the men who lie on it, and says how far it was on them. */
  private beyond(at: { x: number; z: number }) {
    const { x, z } = at, h = this.hurdles;
    for (let n = 0; n < 2; n++) for (let i = 0; i < this.hurdling * 5; i += 5) {
      const lx = h[i + 2] - h[i], lz = h[i + 3] - h[i + 1], t = clamp(((at.x - h[i]) * lx + (at.z - h[i + 1]) * lz) / (lx * lx + lz * lz || 1), 0, 1), dx = at.x - h[i] - lx * t, dz = at.z - h[i + 1] - lz * t, d = hypot(dx, dz), out = h[i + 4] - d;
      if (out > 0 && d > 1e-4) { at.x += (dx / d) * out; at.z += (dz / d) * out; }
    }
    return hypot(at.x - x, at.z - z);
  }

  /** Metres foot `e` stands behind its place for a man on one knee. */
  private kneels(e: number) { return this.kneeling * this.body.scale * (e === this.index % 2 ? GENUFLECTS[0] : -GENUFLECTS[1]); }

  /** Feet of a man on the move: each stands where it is until the clip or his own weight calls for a step. */
  private walk(p: PlayerView, speed: number, dt: number, jumped: boolean, warp: (x: number, z: number, e: number) => void) {
    const { body: b, foot, steps, asks, clip, db } = this, k = b.legScale, sin = Math.sin(this.facing), cos = Math.cos(this.facing), pace = FPS * this.rate;
    if (!this.stepping || jumped) {
      if (jumped) for (let e = 0; e < 2; e++) { const t = (J.toeL + e * 4) * 3; foot[e * 3] = b.p[t]; foot[e * 3 + 1] = b.toe; foot[e * 3 + 2] = b.p[t + 2]; }
      steps.adopt(foot, b.toe, p.act !== 'dodge' && b.p[1]! > BEARS_UP * b.scale);
    } else for (let e = 0; e < 2; e++) if (steps.done[e] < 1) { steps.at[e * 3] = foot[e * 3]; steps.at[e * 3 + 2] = foot[e * 3 + 2]; }
    this.stepping = true; this.pace = speed;
    const now = Math.min(clip.n - 1, Math.round(this.time));
    for (let e = 0; e < 2; e++) {
      const t = J.toeL + e * 4, a = asks[e], bit = this.mirror ? 1 - e : e;
      warp(b.p[t * 3] - this.x, b.p[t * 3 + 2] - this.z, e);
      const back = this.kneels(e);
      a.x = warped[0] + this.x - sin * back; a.z = warped[1] + this.z - cos * back; this.sole.x = steps.at[e * 3]; this.sole.z = steps.at[e * 3 + 2]; a.trod = this.hurdling > 0 && this.beyond(this.sole) > 0.05; if (this.hurdling) this.beyond(a); a.lift = clamp(b.p[t * 3 + 1] - b.toe, 0, KICK * b.leg);
      if (this.striding) { a.down = this.gait.lands(e); a.air = a.down > 0 && speed > PULLS_UP; } else {
      let f = now;
      while (f < clip.n - 1 && f - now < 16 && !((db.contact[clip.at + f] >> bit) & 1)) f++;
      a.air = f > now; a.down = (f - now) / pace;
      }
      if (p.act === 'strike' && this.based > 0.5) { a.x = steps.at[e * 3]; a.z = steps.at[e * 3 + 2]; a.air = false; }
      a.taut = hypot(steps.at[e * 3] - b.p[(t - 3) * 3], steps.at[e * 3 + 2] - b.p[(t - 3) * 3 + 2], b.p[(t - 3) * 3 + 1] - b.ankle) / b.leg + (this.strained[e] ? 0.1 : 0);
    }
    const brakes = Math.min(0, this.ax * p.vx + this.az * p.vz) / Math.max(0.25, speed * speed);
    steps.haste = p.act === 'dodge' && p.raider ? HASTE : 1;
    steps.calm = Math.min(1, 1.6 * this.piling) * (1 - this.kneeling * smooth(Math.max(hypot(asks[0].x - steps.at[0], asks[0].z - steps.at[2]), hypot(asks[1].x - steps.at[3], asks[1].z - steps.at[5])), 0.2, 0.3));
    const [going] = this.goings;
    going.x = b.p[0]; going.z = b.p[2]; going.ux = speed > 0.05 ? p.vx / speed : 0; going.uz = speed > 0.05 ? p.vz / speed : 0;
    steps.update(asks, going, speed, speed > 0.05 ? -(this.ax * p.vx + this.az * p.vz) / speed : 0, dt, (e, seconds, out) => {
      let x: number, z: number;
      if (this.striding) { this.gait.foot(e, this.gait.after(seconds), stood3); x = stood3[0] * k; z = stood3[2] * k; } else {
        const f = clip.loop ? (this.time + seconds * pace) % (clip.n - 1) : Math.min(clip.n - 1, this.time + seconds * pace), i = (clip.at + Math.round(f)) * 6 + (this.mirror ? 1 - e : e) * 3;
        x = db.toes[i] * (this.mirror ? -k : k); z = db.toes[i + 2] * k;
      }
      warp(x * cos + z * sin, z * cos - x * sin, e);
      const back = this.kneels(e);
      warped[0] -= sin * back; warped[1] -= cos * back;
      const push = hypot(this.ax, this.az), gains = push > 1 ? Math.min(0.5 * seconds * seconds, OUTRUN / push) : 0;
      const h = (J.thighL + e * 4) * 3, gx = (p.vx + this.strayX) * seconds + gains * (this.ax - brakes * p.vx), gz = (p.vz + this.strayZ) * seconds + gains * (this.az - brakes * p.vz), tall = b.p[h + 1] - b.ankle, most = Math.sqrt(Math.max(0.01, b.leg * b.leg * 0.98 - tall * tall));
      const wx = this.x + warped[0] - b.p[h], wz = this.z + warped[1] - b.p[h + 2], near = Math.min(1, most / (hypot(wx, wz) || 1));
      const stays = (1 - e) * 3, left = speed > 0.05 ? ((b.p[0] + gx - steps.at[stays]) * p.vx + (b.p[2] + gz - steps.at[stays + 2]) * p.vz) / speed : 0;
      const ahead = steps.brake === e ? PLANTS * b.scale : !OVERTAKERS.has(p.act) ? 0 : OVERTAKES * speed * smooth(speed, 1.5, 2.5) * smooth(0.1, 0.3, left);
      const short = speed > 0.05 && ahead > 0 ? Math.max(0, Math.min(ahead, most) - (wx * p.vx + wz * p.vz) * near / speed) / speed : 0;
      out.x = b.p[h] + wx * near + gx + p.vx * short; out.z = b.p[h + 2] + wz * near + gz + p.vz * short;
      if (p.touched && !p.raider) {
        const n = J.neck * 3, q = (1 - e) * 3, cx = b.p[0] * 0.45 + b.p[n] * 0.55 - steps.at[q], cz = b.p[2] * 0.45 + b.p[n + 2] * 0.55 - steps.at[q + 2], l = hypot(cx, cz) || 1;
        const past = Math.min(CATCHES[2], Math.max(0, l - CATCHES[0] * b.scale) * CATCHES[1]) * (1 - smooth(this.felt, REELS[1], 2 * REELS[1])) / l;
        out.x += cx * past; out.z += cz * past;
        const rx = out.x - b.p[h] - gx, rz = out.z - b.p[h + 2] - gz, within = Math.min(1, most / (hypot(rx, rz) || 1));
        out.x = b.p[h] + gx + rx * within; out.z = b.p[h + 2] + gz + rz * within;
      }
      const o = (1 - e) * 3, still = steps.done[1 - e] >= ON ? 1 - smooth(speed, 2, 3.6) : 0, base = lerp(SQUARE * b.scale, BASES.apart * b.leg, this.based) * still;
      let ox = out.x - steps.at[o], oz = out.z - steps.at[o + 2], apart = hypot(ox, oz);
      if (apart < base) {
        if (apart < 0.05) { ox = e === 0 ? cos : -cos; oz = e === 0 ? -sin : sin; apart = 1; }
        const more = (base - Math.min(apart, base)) / apart;
        out.x += ox * more; out.z += oz * more;
      }
      if (!p.raider && p.act === 'move' && speed > 0.05) {
        const m = e === 0 ? 1 : -1, across = Math.abs(p.vx * cos - p.vz * sin) / speed, wide = ((out.x - steps.at[o]) * cos - (out.z - steps.at[o + 2]) * sin) * m;
        const more = Math.max(0, SIDESTEPS[0] * b.scale - wide) * smooth(across, 0.35, 0.7) * (1 - smooth(speed, SIDESTEPS[1], SIDESTEPS[2])) * m;
        out.x += cos * more; out.z -= sin * more;
      }
      if (p.act === 'strike' && this.leads >= 0 && e !== this.leads) {
        const behind = this.based * Math.max(0, BASES.behind * b.leg + (out.x - b.p[0]) * this.way[0] + (out.z - b.p[2]) * this.way[1]);
        out.x -= this.way[0] * behind; out.z -= this.way[1] * behind;
      }
      if (this.hurdling) this.beyond(out);
    });
    const apart = (steps.at[0] - steps.at[3]) * cos - (steps.at[2] - steps.at[5]) * sin, ahead = (steps.at[0] - steps.at[3]) * sin + (steps.at[2] - steps.at[5]) * cos;
    const sideways = Math.abs(p.vx * cos - p.vz * sin) / Math.max(1, speed);
    const clash = Math.max(0, lerp(PASSING, SHUFFLES, sideways) * b.scale - apart) * smooth(Math.abs(ahead), 0.45, 0.2) * damp(0.02, dt), parts = Math.min(clash, PARTS * dt);
    for (let e = 0; e < 2; e++) {
      const o = e * 3, stands = steps.done[e] >= ON, aside = stands ? 0 : (e === 0 ? parts : -parts) * smooth(steps.done[e], 0, 0.25);
      steps.at[o] += cos * aside; steps.at[o + 2] -= sin * aside;
      if (p.act === 'dodge' && p.raider && steps.done[e] < 1) {
        const h = (J.thighL + e * 4) * 3, ox = steps.at[o] - b.p[h], oz = steps.at[o + 2] - b.p[h + 2], tall = b.p[h + 1] - b.ankle, over = hypot(ox, oz) / Math.sqrt(Math.max(0.01, (FULL * b.leg) ** 2 - tall * tall));
        if (over > 1) { const k = Math.min(1 - 1 / over, SNAPS * dt / (hypot(ox, oz) || 1)); steps.at[o] -= ox * k; steps.at[o + 2] -= oz * k; }
      }
      foot[o] = steps.at[o]; foot[o + 1] = b.toe + steps.at[o + 1]; foot[o + 2] = steps.at[o + 2];
      this.locked[e] = stands ? 1 : 0; this.barred[e] = 0; this.lock[e * 2] = foot[o]; this.lock[e * 2 + 1] = foot[o + 2];
      this.slip[o] = foot[o] - asks[e].x; this.slip[o + 2] = foot[o + 2] - asks[e].z; this.slipVel[o] = this.slipVel[o + 2] = 0;
      this.bare[e * 2] = asks[e].x; this.bare[e * 2 + 1] = asks[e].z;
      this.raise[e] = foot[o + 1] - b.toe - asks[e].lift; this.skim[e] = 0;
    }
    this.reseat = false;
    this.carry.fill(0);
    if (this.lift > 0) b.shift(0, JOINTS, 0, this.lift, 0);
  }
  private lift = 0;
  /** How high a leap still has him, and how fast he rises. */
  /** Metres his lower foot is off the mat in a leap, and how much of that the clip does not show by itself. */
  private height = 0;
  private aloft = 0;
  private climb = 0;
  /** Metres the feet go out against a change of speed. */
  private readonly brace = new Float64Array(2);
  private twist = 0;
  private dip = 0;
  private seenTick = 0;
  /** Seconds that really passed this frame, however slowly the game runs. */
  private real = 0;
  private readonly lunged: [number, number] = [0, 0];
  private stoop = 0;
  private readonly closing: [number, number] = [0, 0];
  private readonly shove: [number, number] = [0, 0];
  private readonly raise = new Float64Array(2);
  private reseat = false;
  private readonly skim = new Float64Array(2);

  /** Puts a planted foot back on its spot after the catch has moved the body. */
  private dig(w: number) {
    const b = this.body;
    for (let e = 0; e < 2; e++) {
      const t = J.thighL + e * 4, k = J.toeL + e * 4, f = J.footL + e * 4, dx = (this.foot[e * 3] - b.p[k * 3]) * w, dz = (this.foot[e * 3 + 2] - b.p[k * 3 + 2]) * w;
      if (!this.locked[e] || this.stood[e] || this.strained[e] || hypot(dx, dz) > 0.04) continue;
      const x = b.p[k * 3] - b.p[f * 3], y = b.p[k * 3 + 1] - b.p[f * 3 + 1], z = b.p[k * 3 + 2] - b.p[f * 3 + 2];
      b.limb(t, b.p[f * 3] + dx, b.p[f * 3 + 1], b.p[f * 3 + 2] + dz, Math.sin(this.facing), 0.15, Math.cos(this.facing), 0);
      b.p[k * 3] = b.p[f * 3] + x; b.p[k * 3 + 1] = b.p[f * 3 + 1] + y; b.p[k * 3 + 2] = b.p[f * 3 + 2] + z;
    }
  }

  private readonly toed = new Float64Array(2);

  /** Turns each foot of a man who stands or strolls about its toes until they point where his knee does. */
  private toeing(on: boolean, dt: number) {
    const b = this.body, soon = damp(0.05, dt);
    for (let e = 0; e < 2; e++) {
      const shin = J.calfL + e * 4, a = shin + 1, k = a + 1;
      qrot(v0, 0, b.g, shin * 4, 1, 0, 0); qrot(v1, 0, b.g, a * 4, 0, 0, 1);
      const off = on ? wrap(Math.atan2(-v0[2], v0[0]) - Math.atan2(v1[0], v1[2])) : 0;
      this.toed[e] += (clamp(off - clamp(off, -TOES, TOES), -0.8, 0.8) - this.toed[e]) * soon;
      if (Math.abs(this.toed[e]) < 1e-3) continue;
      qaxis(q0, 0, 0, 1, 0, this.toed[e]);
      for (const j of [a, k]) qmul(b.g, j * 4, q0, 0, b.g, j * 4);
    }
  }

  private legs(grounded: boolean, dt: number) {
    const b = this.body, fx = Math.sin(this.facing), fz = Math.cos(this.facing);
    if (!grounded) this.dip = 0;
    this.toeing(grounded && TOED.has(this.act), dt);
    if (grounded) {
      let need = 0;
      const gives = this.act === 'celebrate' || this.act === 'dejected' || this.act === 'watch' ? GIVES_IN * b.scale : 0;
      for (let e = 0; e < 2; e++) {
        const t = J.thighL + e * 4, a = t + 2, k = t + 3;
        qrot(v0, 0, b.g, a * 4, b.off[k * 3], b.off[k * 3 + 1], b.off[k * 3 + 2]);
        const max = b.leg * lerp(0.965, 0.998, this.upright), h = t * 3, o = e * 3, l = hypot(v0[0], v0[2]) || 1, wx = v0[2] / l, wz = -v0[0] / l;
        let roll = 0, short = 0;
        if (this.locked[e]) for (; roll <= TIPTOE; roll += 0.1) {
          qaxis(q0, 0, wx, 0, wz, roll);
          qrot(v1, 0, q0, 0, v0[0], v0[1], v0[2]);
          const flat = hypot(this.foot[o] - v1[0] - b.p[h], this.foot[o + 2] - v1[2] - b.p[h + 2]);
          short = b.p[h + 1] - this.foot[o + 1] + v1[1] - Math.sqrt(Math.max(0.02, max * max - flat * flat));
          if (short <= gives) break;
        }
        need = Math.max(need, short);
        this.push[e] += Math.min((Math.min(roll, TIPTOE) - this.push[e]) * damp(0.02, dt), PEELS * dt);
      }
      const runs = this.stepping ? smooth(this.pace, 1.5, 3.5) : 0;
      this.dip += (Math.min(need, lerp(this.act === 'move' ? 0.14 : 0.3, 0.05, runs)) - this.dip) * damp(need > this.dip ? lerp(0.01, 0.05, runs) : 0.08, dt);
      if (this.dip > 1e-4) b.shift(0, JOINTS, 0, -this.dip, 0);
    }
    for (let e = 0; e < 2; e++) {
      const t = J.thighL + e * 4, a = t + 2, k = t + 3;
      qrot(v0, 0, b.g, a * 4, b.off[k * 3], b.off[k * 3 + 1], b.off[k * 3 + 2]);
      let ax = this.foot[e * 3] - v0[0], ay = this.foot[e * 3 + 1] - v0[1], az = this.foot[e * 3 + 2] - v0[2];
      if (!this.locked[e]) {
        const px = ax - b.p[t * 3], pz = az - b.p[t * 3 + 2], dy = ay - b.p[t * 3 + 1], flat = hypot(px, pz), most = Math.sqrt(Math.max(0.01, b.leg * b.leg * 0.98 - dy * dy));
        const near = hypot(px, dy, pz), least = FOLDS * b.leg;
        if (near < least && dy < 0) ay = b.p[t * 3 + 1] - Math.sqrt(Math.max(dy * dy, least * least - flat * flat));
        const sole = b.toe + 0.02 + this.lift + Math.min(0.06, this.skim[e]) - v0[1];
        if (near < least && ay < sole && flat > 1e-3) {
          const out = Math.sqrt(Math.max(flat * flat, least * least - (sole - b.p[t * 3 + 1]) ** 2)) / flat;
          ay = sole; ax = b.p[t * 3] + px * out; az = b.p[t * 3 + 2] + pz * out;
        }
        if (flat > most) { this.foot[e * 3] -= px * (1 - most / flat); this.foot[e * 3 + 2] -= pz * (1 - most / flat); ax = b.p[t * 3] + (px * most) / flat; az = b.p[t * 3 + 2] + (pz * most) / flat; }
      }
      const raise = Math.max(this.nerve.heel[e], this.push[e]) * (1 - smooth(this.foot[e * 3 + 1] - b.toe, 0.02, PEELED));
      if (raise > 0.01) {
        const l = hypot(v0[0], v0[2]) || 1;
        qaxis(q0, 0, v0[2] / l, 0, -v0[0] / l, raise);
        qmul(b.g, a * 4, q0, 0, b.g, a * 4);
        qrot(v0, 0, b.g, a * 4, b.off[k * 3], b.off[k * 3 + 1], b.off[k * 3 + 2]);
        ax = this.foot[e * 3] - v0[0]; ay = this.foot[e * 3 + 1] - v0[1]; az = this.foot[e * 3 + 2] - v0[2];
      }
      const floor = b.ankle - 0.014 + this.lift;
      if (ay < floor) {
        qbetween(q0, 0, v0[0], v0[1], v0[2], v0[0], v0[1] - (floor - ay), v0[2]);
        qmul(b.g, a * 4, q0, 0, b.g, a * 4);
        qrot(v0, 0, b.g, a * 4, b.off[k * 3], b.off[k * 3 + 1], b.off[k * 3 + 2]);
        ax = this.foot[e * 3] - v0[0]; ay = this.foot[e * 3 + 1] - v0[1]; az = this.foot[e * 3 + 2] - v0[2];
      }
      if (this.strikeFoot && this.strikeWeight > 0.01 && this.strikeSide === e) {
        const w = this.strikeWeight;
        ax = lerp(ax, this.strikePoint[0], w); ay = lerp(ay, this.strikePoint[1], w); az = lerp(az, this.strikePoint[2], w);
      }
      b.limb(t, ax, ay, az, fx, 0.15, fz, 0);
      const kick = this.strikeFoot && this.strikeWeight > 0.01 && this.strikeSide === e;
      if (kick) b.human(t, t + 1);
      if (b.ankleHold(a) && !kick) {
        qrot(v0, 0, b.g, a * 4, b.off[k * 3], b.off[k * 3 + 1], b.off[k * 3 + 2]);
        ax = this.foot[e * 3] - v0[0]; ay = Math.max(b.ankle - 0.014 + this.lift, this.foot[e * 3 + 1] - v0[1]); az = this.foot[e * 3 + 2] - v0[2];
        b.limb(t, ax, ay, az, fx, 0.15, fz, 0);
      }
      if (this.locked[e] && !HELD.has(this.act) && hypot(ax - b.p[a * 3], az - b.p[a * 3 + 2]) > 0.0015) b.limb(t, ax, ay + PEEL, az, fx, 0.15, fz, 0);
      this.strained[e] = this.locked[e] && hypot(ax - b.p[a * 3], az - b.p[a * 3 + 2]) > 0.004 ? 1 : 0;
      qmul(b.g, k * 4, b.g, a * 4, this.now, k * 4);
      if (raise > 0.01) { qrot(v0, 0, b.g, a * 4, 1, 0, 0); qaxis(q0, 0, v0[0], v0[1], v0[2], -raise * 0.85); qmul(b.g, k * 4, q0, 0, b.g, k * 4); }
      qrot(v0, 0, b.g, a * 4, b.off[k * 3], b.off[k * 3 + 1], b.off[k * 3 + 2]);
      const heel = Math.max(0, Math.atan2(-v0[1], hypot(v0[0], v0[2])) - Math.atan2(-b.off[k * 3 + 1], hypot(b.off[k * 3], b.off[k * 3 + 2])));
      qdiv(q1, 0, b.g, a * 4, b.g, k * 4);
      const curl = -2 * Math.atan2(q1[0], q1[3]) - heel - CURLS;
      if (curl > 0) { qaxis(q1, 0, 1, 0, 0, curl); qmul(b.g, k * 4, b.g, k * 4, q1, 0); }
      b.p[k * 3] = b.p[a * 3] + v0[0]; b.p[k * 3 + 1] = b.p[a * 3 + 1] + v0[1]; b.p[k * 3 + 2] = b.p[a * 3 + 2] + v0[2];
    }
  }

  /** Feet that are not planted go along when the trunk is moved. */
  private carryFeet(x: number, z: number) {
    this.carry[0] += x; this.carry[1] += z;
    for (let e = 0; e < 2; e++) if (!this.locked[e]) { this.foot[e * 3] += x; this.foot[e * 3 + 2] += z; }
  }
  private readonly carry = new Float64Array(2);

  private brushing = 0;

  /** A man touched in passing, with no strike begun: the nearer hand goes to him. */
  private brush(raid: RaidView, p: PlayerView) {
    const h = this.body.p, l = J.handL * 3, r = J.handR * 3;
    for (let i = 0; i < raid.players.length; i++) {
      const o = raid.players[i], x = o.x - p.x, z = o.z - p.z;
      if (o.side === p.side || !o.touched || this.wereTouched.has(i) || o.act === 'hold' || hypot(x, z) > BRUSHES) continue;
      this.strikeOn = i; this.strikeFrozen = 0; this.strikeJoint = -1; this.strikeFoot = false;
      this.strikeSide = hypot(o.x - h[l], o.z - h[l + 2]) < hypot(o.x - h[r], o.z - h[r + 2]) ? 0 : 1;
      this.brushing = LINGERS + 0.05;
      return;
    }
  }

  /** The part of him that the hand is nearest to, seen from the wrist. */
  private nearest(o: Body): number {
    const { p } = this.body, h = (J.handL + this.strikeSide * 4) * 3;
    let best = Infinity, pick = 0;
    TOUCHED.forEach(([j, out], i) => { const d = hypot(o.p[j * 3] - p[h], o.p[j * 3 + 1] - p[h + 1], o.p[j * 3 + 2] - p[h + 2]) - out + (i < 2 ? 0.08 : 0); if (d < best) { best = d; pick = i; } });
    return pick;
  }

  /** Finds the point on the target to touch and brings the shoulders toward it. */
  private reach(raid: RaidView, p: PlayerView, others: readonly Actor[], dt: number) {
    const b = this.body, strikes = p.act === 'strike' && this.strikePart >= 0, { real } = this;
    this.brushing = strikes ? 0 : Math.max(0, this.brushing - dt);
    if ((!strikes || p.actTime < dt) && this.brushing <= 0 && this.strikeFrozen > 0 && raid.players[this.strikeOn]?.touched) this.wereTouched.add(this.strikeOn);
    if (p.raider && !strikes && this.brushing <= 0 && BRUSHING.has(p.act)) this.brush(raid, p);
    const on = strikes || this.brushing > 0;
    b.pose.limb = on ? this.limb : undefined;
    let goal = 0, quick = this.strikeFoot ? 0.022 : 0.012;
    if (!on) for (let i = 0; i < raid.players.length; i++) { if (raid.players[i].touched) this.wereTouched.add(i); else this.wereTouched.delete(i); }
    else {
      for (let i = 0; i < raid.players.length && i < others.length; i++) {
        const o = raid.players[i];
        if (i === this.strikeOn || o.side === p.side || !o.touched || this.wereTouched.has(i) || hypot(o.x - p.x, o.z - p.z) > 1.45) continue;
        if (this.strikeOn >= 0 && raid.players[this.strikeOn]?.touched) this.wereTouched.add(this.strikeOn);
        this.strikeOn = i; this.strikeFrozen = 0; this.strikeJoint = -1;
      }
    }
    const at = this.strikeOn;
    if (on && !this.strikeFoot && at >= 0 && at < others.length && (this.strikeWeight < 0.3 || this.strikeFrozen <= 0 && raid.players[at].touched)) {
      qrot(v0, 0, b.g, J.chest * 4, 0, 0, 1);
      const o = others[at].body.p, n = J.neck * 3, c = J.chest * 3;
      if ((this.strikeSide === 0 ? 1 : -1) * wrap(Math.atan2(v0[0], v0[2]) - Math.atan2(o[c] - b.p[n], o[c + 2] - b.p[n + 2])) > SWAPS) { this.strikeSide = 1 - this.strikeSide; b.pose.limb = this.limb; }
    }
    if (on && at >= 0 && at < others.length) {
      const victim = raid.players[at], o = others[at].body, a = this.strikeFoot ? J.thighL + this.strikeSide * 4 : J.upperArmL + this.strikeSide * 4;
      const tagged = victim.touched && !this.wereTouched.has(at), speed = hypot(p.vx - victim.vx, p.vz - victim.vz);
      const flat = hypot(p.x - victim.x, p.z - victim.z) || 1, nx = (p.x - victim.x) / flat, nz = (p.z - victim.z) / flat;
      if (tagged && this.strikeFrozen <= 0 && !this.strikeFoot && this.strikeJoint >= 0) this.strikeJoint = this.nearest(o);
      if (!tagged || this.strikeJoint < 0 || !this.strikeFoot && this.strikeFrozen < LINGERS) {
        const apart = smooth(flat, 0.6, 1), list = this.strikeFoot ? KICKED : TOUCHED, settled = (tagged || this.strikeWeight > 0.3) && this.strikeJoint >= 0;
        let best = Infinity, pick = settled ? this.strikeJoint : 0;
        for (let i = 0; i < list.length && !settled; i++) {
          const j = list[i][0] * 3;
          const s = hypot(o.p[j] - p.x, o.p[j + 2] - p.z) + Math.abs(o.p[j + 1] - (this.strikeFoot ? this.clip.reach[1] : lerp(1.4, 1.05, apart))) * lerp(1.6, 0.6, this.strikeFoot ? 1 : apart) - (i === this.strikeJoint ? 0.45 : 0);
          if (s < best) { best = s; pick = i; }
        }
        const j = list[pick][0] * 3, out = list[pick][1] + (this.strikeFoot ? 0.04 : 0.1) + (tagged || this.strikeFoot || !strikes ? 0 : CLEARS_BY * smooth(p.actTime, p.actHit, p.actHit + 0.06)), k = this.strikeWeight < 0.05 ? 1 : damp(tagged ? 0.02 : 0.005, real);
        this.strikeJoint = pick;
        this.strikePoint[0] += (o.p[j] + nx * out - this.strikePoint[0]) * k;
        this.strikePoint[1] += (o.p[j + 1] - this.strikePoint[1]) * k;
        this.strikePoint[2] += (o.p[j + 2] + nz * out - this.strikePoint[2]) * k;
      }
      if (tagged && this.strikeFoot && this.strikeFrozen < 0.04) { this.strikePoint[0] += victim.vx * dt; this.strikePoint[2] += victim.vz * dt; }
      const d = hypot(this.strikePoint[0] - b.p[a * 3], this.strikePoint[1] - b.p[a * 3 + 1], this.strikePoint[2] - b.p[a * 3 + 2]);
      const len = this.strikeFoot ? b.leg : b.arm;
      const front = smooth(((this.strikePoint[0] - this.x) * Math.sin(this.facing) + (this.strikePoint[2] - this.z) * Math.cos(this.facing)) / flat, -0.6, -0.05);
      if (tagged) {
        const held = this.strikeFrozen;
        this.strikeFrozen += dt; quick = 0;
        if (held < LINGERS && this.strikeFrozen >= LINGERS) { this.knockVel[0] += nx * SPRINGS_OFF; this.knockVel[1] += nz * SPRINGS_OFF; }
        goal = held >= LINGERS ? 0 : 1;
      }
      else goal = smooth(d, len + 0.75 + speed * 0.05, len + 0.3 + speed * 0.02) * smooth(p.actTime, Math.max(0, p.actHit - 0.06), p.actHit + 0.01);
      goal *= front;
    }
    if (on && this.strikeFoot && goal < 0.05 && this.strikeFrozen <= 0) {
      const h = (J.thighL + this.strikeSide * 4) * 3, far = b.leg * 0.86;
      this.strikePoint[0] = b.p[h] + Math.sin(this.reachYaw) * far; this.strikePoint[1] = b.p[h + 1] - b.leg * 0.45; this.strikePoint[2] = b.p[h + 2] + Math.cos(this.reachYaw) * far;
      goal = smooth(p.actTime, Math.max(0, p.actHit - 0.05), p.actHit + 0.01) * (1 - smooth(p.actTime, p.actHit + 0.06, p.actHit + 0.2));
    }
    this.strikeWeight += (goal - this.strikeWeight) * (goal > this.strikeWeight ? damp(quick || 0.004, quick ? dt : real) : damp(0.05, dt));
    if (this.strikeWeight < 0.01) { this.lunge(b, 0, 0, real, others[at]); return; }
    const w = this.strikeWeight, a = this.strikeFoot ? J.thighL + this.strikeSide * 4 : J.upperArmL + this.strikeSide * 4, len = (this.strikeFoot ? b.leg : b.arm) * 0.985;
    const px = this.strikePoint[0], py = this.strikePoint[1], pz = this.strikePoint[2];
    let dx = px - b.p[a * 3], dy = py - b.p[a * 3 + 1], dz = pz - b.p[a * 3 + 2], d = hypot(dx, dy, dz), gap = d - len;
    if (!this.strikeFoot && gap > 0) {
      const s = J.spine1 * 3, lx = b.p[a * 3] - b.p[s], ly = b.p[a * 3 + 1] - b.p[s + 1], lz = b.p[a * 3 + 2] - b.p[s + 2], f = (Math.min(gap, 0.28) * w) / d;
      qbetween(q0, 0, lx, ly, lz, lx + dx * f, ly + dy * f, lz + dz * f);
      b.swing(J.spine1, J.thighL, q0);
      dx = px - b.p[a * 3]; dy = py - b.p[a * 3 + 1]; dz = pz - b.p[a * 3 + 2]; d = hypot(dx, dy, dz); gap = d - len;
    }
    const flat = hypot(dx, dz) || 1, near = Math.sqrt(Math.max(0.05, len * len - dy * dy));
    const f = (clamp(flat - near, this.strikeFoot ? -0.42 : -HOLDS_BACK, 0.4) / flat) * w;
    this.lunge(b, dx * f, dz * f, real, others[at]);
  }

  private rear = 0;

  /** Holds the chest an arm's length off the man he touches, so that the hand does the reaching. */
  /** The way he leans off from. */
  private readonly wary = new Float64Array([0, 1]);

  private readonly tilted = new Float64Array(2);

  /** Nobody hangs in the air beside his own feet: what is left of a reach or a pull comes back over them. */
  private poise(p: PlayerView, dt: number, jumped: boolean, grounded: boolean) {
    const b = this.body, { foot, tilted } = this, n = J.neck * 3;
    let gx = 0, gz = 0;
    const on = !grounded || this.height > 0.02 ? 0 : p.act === 'struggle' ? HAULS_UP * smooth(b.p[1], STANDS_UP[0] * b.scale, STANDS_UP[1] * b.scale) : !(p.raider ? POISED : BIDES).has(p.act) ? 0 : p.act === 'strike' && this.strikeFoot ? 0 : 1;
    if (on > 0) {
      const ux = foot[3] - foot[0], uz = foot[5] - foot[2], cx = b.p[0] * 0.45 + b.p[n] * 0.55, cz = b.p[2] * 0.45 + b.p[n + 2] * 0.55;
      const k = clamp(((cx - foot[0]) * ux + (cz - foot[2]) * uz) / (ux * ux + uz * uz || 1), 0, 1), a = hypot(this.ax, this.az), most = Math.min(1, HANGS[2] / (a * HANGS[1] || 1)) * HANGS[1];
      const ox = cx - foot[0] - ux * k - this.ax * most, oz = cz - foot[2] - uz * k - this.az * most, l = hypot(ox, oz) || 1, over = (Math.max(0, l - HANGS[0] * b.scale) / l) * on;
      const leans = p.raider ? (p.act === 'strike' ? smooth(p.actTime, p.actHit, p.actHit + 0.08) : p.act === 'dodge' ? 0 : 1) : 0, sits = p.raider ? 1 : p.act === 'windup' ? 1 : p.act === 'dodge' ? 0.7 : this.piling;
      const back = Math.max(leans, sits * smooth(-(ox * Math.sin(this.theta) + oz * Math.cos(this.theta)) / l, 0.2, 0.7));
      gx = -ox * over * back; gz = -oz * over * back;
    }
    const h = jumped ? 1 : damp(0.03, dt);
    tilted[0] += (gx - tilted[0]) * h; tilted[1] += (gz - tilted[1]) * h;
    const far = hypot(tilted[0], tilted[1]);
    if (far < 0.004) return;
    const bent = b.bow();
    qaxis(q0, 0, tilted[1] / far, 0, -tilted[0] / far, Math.min(tilted[0] * Math.sin(this.theta) + tilted[1] * Math.cos(this.theta) > 0 ? clamp(TILTS_IN - b.pitch(this.theta), 0.04, 0.5) : 0.35, far * 1.6));
    b.swing(J.spine1, J.thighL, q0);
    b.uncurl(Math.max(CURLS_IN, bent));
    b.shift(0, JOINTS, tilted[0] * 0.8, 0, tilted[1] * 0.8);
  }

  private standOff(o: Actor | undefined, dt: number) {
    const b = this.body, c = J.chest * 3;
    let goal = 0, [x, z] = this.wary;
    if (o) {
      x = Math.sin(this.reachYaw); z = Math.cos(this.reachYaw);
      const dx = o.body.p[c] - b.p[c], dz = o.body.p[c + 2] - b.p[c + 2], d = hypot(dx, dz) || 1;
      if (dx * x + dz * z > 0) { x = dx / d; z = dz / d; }
      goal = Math.max(0, OFFISH * b.scale - Math.max(0, dx * x + dz * z));
      const turns = this.rear < 0.005 ? 1 : damp(FACES_OFF, dt) * smooth(d, 0.05, 0.25);
      x = this.wary[0] += (x - this.wary[0]) * turns; z = this.wary[1] += (z - this.wary[1]) * turns;
    }
    this.rear += (goal - this.rear) * damp(goal > this.rear ? 0.02 : 0.08, dt);
    const straight = hypot(x, z), rear = this.rear * straight;
    if (rear < 0.005) return;
    x /= straight; z /= straight;
    const s = J.spine1 * 3, tall = Math.max(0.2, b.p[c + 1] - b.p[s + 1]), turn = Math.min(rear / tall, Math.max(0, b.pitch(Math.atan2(x, z)) - UPRIGHT), REARS);
    qaxis(q0, 0, -z, 0, x, turn);
    b.swing(J.spine1, J.thighL, q0);
    const more = Math.max(0, rear - turn * tall), share = this.pay(0, this.tether(b, -x * more, -z * more), dt);
    b.shift(0, JOINTS, -x * more * share, 0, -z * more * share);
  }

  /** Moves the whole body so that the hand or foot meets the man it is meant for and the rest stays out of him. */
  private lunge(b: Body, x: number, z: number, real: number, mark: Actor | undefined) {
    const k = damp(0.03, real);
    this.lunged[0] += (x - this.lunged[0]) * k; this.lunged[1] += (z - this.lunged[1]) * k;
    const { arrear } = this, far = this.pay(1, this.act === 'strike' ? this.tether(b, this.lunged[0] + arrear[0], this.lunged[1] + arrear[1]) : 1, real), x0 = (this.lunged[0] + arrear[0]) * far, z0 = (this.lunged[1] + arrear[1]) * far;
    if (hypot(x0, z0) > 1e-4) {
      b.shift(0, JOINTS, x0, 0, z0);
      if (this.act === 'strike') for (let e = 0; e < 2; e++) if (!this.locked[e]) { this.foot[e * 3] += x0; this.foot[e * 3 + 2] += z0; }
    }
    out2.fill(0);
    if (mark && this.act === 'strike') { this.flesh.wrap(b); this.flesh.press(mark.flesh, out2, 0.03); b.shift(0, JOINTS, out2[0], 0, out2[1]); }
    const keep = 1 - damp(0.08, real);
    arrear[0] = (arrear[0] + out2[0]) * keep; arrear[1] = (arrear[1] + out2[1]) * keep;
    const l = hypot(arrear[0], arrear[1]);
    if (l > 0.35) { arrear[0] *= 0.35 / l; arrear[1] *= 0.35 / l; }
  }
  /** The share of a move by which the legs under him still reach the feet he stands on. */
  private readonly leash = new Float64Array([1, 1]);

  /** A leash tightens within a few pictures, and a foot that lets go gives its slack back over a step. */
  private pay(k: number, share: number, dt: number): number {
    return (this.leash[k] += (share - this.leash[k]) * damp(share < this.leash[k] ? PULLS_IN : PAYS_OUT, dt));
  }

  private tether(b: Body, x: number, z: number): number {
    let share = 1;
    const step = hypot(x, z);
    if (step < 1e-4) return 1;
    for (let e = 0; e < 2; e++) {
      if (!this.locked[e]) continue;
      const h = (J.thighL + e * 4) * 3, dx = b.p[h] - this.foot[e * 3], dz = b.p[h + 2] - this.foot[e * 3 + 2], tall = b.p[h + 1] - b.ankle, most = b.leg * b.leg * 0.97 - tall * tall;
      const along = (dx * x + dz * z) / step, room = most - (dx * dx + dz * dz - along * along);
      share = Math.min(share, clamp((Math.sqrt(Math.max(0, room)) - along) / step, 0, 1));
    }
    return share;
  }

  /** How far a touch has had to hold his body back from the man he touches. */
  private readonly arrear: [number, number] = [0, 0];
  private strikeJoint = -1;
  /** Seconds since his reach became a lunge, or -1. */
  private dashed = -1;
  /** The way he went as his lunge began, whatever the touch does to him, and where his hips were in the last picture. */
  private readonly way = [0, 0];
  private readonly hipped = new Float64Array(2);
  /** The foot that stays under him in a reach from where he stands, or -1. */
  private rests = -1;
  private strikeOn = -1;
  private readonly wereTouched = new Set<number>();

  private strikeArm() {
    if (this.strikeFoot) return;
    const b = this.body, w = this.strikeWeight, a = J.upperArmL + this.strikeSide * 4, h = a + 2, air = this.stretch * (1 - w);
    if (air > 0.02) {
      const far = b.arm * 0.93;
      b.limb(a, lerp(b.p[h * 3], b.p[a * 3] + Math.sin(this.reachYaw) * far, air), lerp(b.p[h * 3 + 1], b.p[a * 3 + 1] - 0.3 * far, air), lerp(b.p[h * 3 + 2], b.p[a * 3 + 2] + Math.cos(this.reachYaw) * far, air), 0, -1, 0, 0.15 * air, 0.99);
    }
    if (w < 0.01) return;
    const to = Math.atan2(this.strikePoint[0] - b.p[0], this.strikePoint[2] - b.p[2]), leans = clamp(TIPS_IN - b.pitch(to), 0, 0.5) * w * smooth(Math.cos(to - this.theta), 0, 0.7);
    if (leans > 0.004) { qaxis(q0, 0, Math.cos(to), 0, -Math.sin(to), leans); b.swing(J.spine1, J.thighL, q0); }
    this.opens(a, w);
    const x = lerp(b.p[h * 3], this.strikePoint[0], w), y = lerp(b.p[h * 3 + 1], this.strikePoint[1], w), z = lerp(b.p[h * 3 + 2], this.strikePoint[2], w);
    const m = this.strikeSide === 0 ? 1 : -1, close = 1 - smooth(hypot(x - b.p[a * 3], y - b.p[a * 3 + 1], z - b.p[a * 3 + 2]) / b.arm, 0.55, 0.85);
    b.limb(a, x, y, z, Math.cos(this.theta) * m * close, -lerp(1, 0.25, close), -Math.sin(this.theta) * m * close, lerp(0.15, 0.85, close) * w, 0.995);
    qrot(v0, 0, b.g, h * 4, m, 0, 0);
    qrot(upHips, 0, b.g, (a + 1) * 4, m, 0, 0);
    qbetween(q0, 0, v0[0], v0[1], v0[2], lerp(v0[0], upHips[0], w * 0.7), lerp(v0[1], upHips[1] + 0.25, w * 0.7), lerp(v0[2], upHips[2], w * 0.7));
    qmul(b.g, h * 4, q0, 0, b.g, h * 4);
  }

  /** An arm goes only so far across the chest, so the ribs turn to bring its shoulder round to the man he touches. */
  private opens(a: number, w: number) {
    const b = this.body, m = this.strikeSide === 0 ? 1 : -1, s = a * 3;
    for (let n = 0, left = OPENS; n < 3 && left > 0.003; n++) {
      qrot(v0, 0, b.g, J.chest * 4, 0, 0, 1);
      const across = m * wrap(Math.atan2(v0[0], v0[2]) - Math.atan2(this.strikePoint[0] - b.p[s], this.strikePoint[2] - b.p[s + 2])), turn = clamp(across - ACROSS, 0, left) * smooth(across, Math.PI, 2.4) * w / 3;
      if (turn < 0.003) return;
      left -= turn * 3;
      qaxis(q0, 0, 0, 1, 0, -m * turn);
      for (const j of [J.spine1, J.spine2, J.chest]) b.swing(j, J.thighL, q0);
      b.human(J.spine1, J.clavL);
    }
  }

  /** Where this holder's two hands belong on the raider, and the shift that brings his chest to them. */
  private gripPoints(o: Body) {
    const g = o.p, wx = g[0] - this.x, wz = g[2] - this.z, l = hypot(wx, wz) || 1, dx = wx / l, dz = wz / l, sx = dz, sz = -dx;
    const nearer = hypot(g[J.calfR * 3] - this.x, g[J.calfR * 3 + 2] - this.z) - hypot(g[J.calfL * 3] - this.x, g[J.calfL * 3 + 2] - this.z);
    if (Math.abs(nearer) > (this.holdWeight[0] < 0.1 ? 0 : REGRIP)) this.leg = nearer > 0 ? 0 : 4;
    const near = this.leg;
    if (this.role === 'ankle') {
      const a = (J.footL + near) * 3, k = (J.calfL + near) * 3;
      put(0, g[a] + sx * 0.055 + dx * 0.02, lerp(g[a + 1], g[k + 1], 0.12) + 0.03, g[a + 2] + sz * 0.055 + dz * 0.02);
      put(1, lerp(g[a], g[k], 0.3) - sx * 0.06 + dx * 0.02, lerp(g[a + 1], g[k + 1], 0.3), lerp(g[a + 2], g[k + 2], 0.3) - sz * 0.06 + dz * 0.02);
    } else if (this.role === 'thigh') {
      const a = (J.thighL + near) * 3, k = (J.calfL + near) * 3;
      put(0, lerp(g[a], g[k], 0.55) + sx * LOCKS[0] + dx * LOCKS[1], lerp(g[a + 1], g[k + 1], 0.55), lerp(g[a + 2], g[k + 2], 0.55) + sz * LOCKS[0] + dz * LOCKS[1]);
      put(1, lerp(g[a], g[k], 0.66) - sx * LOCKS[0] + dx * LOCKS[1], lerp(g[a + 1], g[k + 1], 0.66), lerp(g[a + 2], g[k + 2], 0.66) - sz * LOCKS[0] + dz * LOCKS[1]);
    } else {
      const j = (this.role === 'waist' ? J.spine1 : J.spine2) * 3, off = this.holdSide * -0.04, belt = this.role === 'waist' ? BELT * (1 - smooth(this.low, 0, 0.3)) * o.scale : 0;
      put(0, g[j] + sx * (LOCKED.off + off) + dx * 0.17, g[j + 1] - 0.03 - belt, g[j + 2] + sz * (LOCKED.off + off) + dz * 0.17);
      put(1, g[j] - sx * (LOCKED.off - off) + dx * 0.17, g[j + 1] + 0.04 - belt, g[j + 2] - sz * (LOCKED.off - off) + dz * 0.17);
    }
  }

  /** How far his arms are out for the man he tackles. */
  private seize = 0;

  private grope = 0;
  /** A tackler on his feet who has just missed twists his trunk after the man who slips past. */
  private gropes(raid: RaidView, p: PlayerView, others: readonly Actor[], dt: number) {
    const b = this.body, i = raid.players.findIndex((q) => q.raider), o = i < 0 ? undefined : others[i];
    let on = 0;
    if (o && (p.act === 'tackle' && p.actTime > GROPES[4] || p.act === 'whiff' && p.actTime < GROPES[3]) && this.clip.style !== 'flat') {
      const dx = o.x - b.p[0], dz = o.z - b.p[2], way = wrap(Math.atan2(dx, dz) - this.theta);
      on = clamp(way, -GROPES[0], GROPES[0]) * smooth(hypot(dx, dz), GROPES[2], GROPES[1]) * smooth(Math.abs(way), Math.PI, 2.4);
    }
    this.grope += (on - this.grope) * damp(on ? 0.05 : 0.14, dt);
    if (Math.abs(this.grope) < 0.01) return;
    qaxis(q0, 0, 0, 1, 0, this.grope * 0.5);
    b.swing(J.spine1, J.thighL, q0); b.swing(J.spine2, J.thighL, q0);
  }

  /** Both arms go out for the raider, wide apart, and close as he comes within them. */
  private snatch(raid: RaidView, p: PlayerView, others: readonly Actor[]) {
    const b = this.body, i = raid.players.findIndex((q) => q.raider), o = i < 0 ? undefined : others[i], sin = Math.sin(this.theta + this.grope), cos = Math.cos(this.theta + this.grope), falls = p.act === 'whiff' && this.clip.style === 'flat' ? smooth(p.actTime, 0.04, 0.2) : 0, y = lerp(SEIZES[p.tackle], 0.07, falls) * b.scale;
    let dx = o ? o.x - b.p[0] : sin, dz = o ? o.z - b.p[2] : cos;
    const gap = hypot(dx, dz) || 1, past = 1 - smooth((dx * sin + dz * cos) / gap, 0, 0.6);
    dx = lerp(dx, sin * gap, past); dz = lerp(dz, cos * gap, past);
    const far = hypot(dx, dz) || 1, w = this.seize, near = p.act === 'whiff' ? smooth(p.actTime, 0, SNATCHES) : smooth(far, 1.1, 0.5), shut = p.act === 'whiff' && this.clip.style !== 'flat' ? smooth(p.actTime, 0.08, CLUTCHES) : 0, wide = lerp(lerp(JAWS, 0.2, near), -0.1, shut) * 0.5 * b.scale;
    if (w < 0.02) return;
    for (let e = 0; e < 2; e++) {
      const a = J.upperArmL + e * 4, h = (a + 2) * 3, m = e === 0 ? 1 : -1, out = b.arm * lerp(0.94, lerp(0.8, OUTSTRETCHED.out, Math.max(this.stretched, falls)), near) * (1 - HUGS * shut);
      let x = (dx / far) * out + (dz / far) * m * wide, v = Math.max(y + (e === this.strikeSide ? 0.05 : -0.05) - b.p[a * 3 + 1], -lerp(1, 0.42, this.stretched) * out), z = (dz / far) * out - (dx / far) * m * wide;
      const l = hypot(x, v, z), k = Math.min(1, out / l);
      x *= k; v *= k; z *= k;
      b.limb(a, lerp(b.p[h], b.p[a * 3] + x, w), lerp(b.p[h + 1], Math.max(0.06, b.p[a * 3 + 1] + v), w), lerp(b.p[h + 2], b.p[a * 3 + 2] + z, w), (dz / far) * m, -0.6, (-dx / far) * m, 0.4 * w, 0.985);
    }
  }

  private link() {
    const b = this.body, { clasp } = this, back = 0.05 * b.scale;
    for (let e = 0; e < 2; e++) {
      const o = e * 4, w = clasp[o + 3], a = J.upperArmL + e * 4, h = (a + 2) * 3;
      if (w < 0.02) continue;
      const x = clasp[o] - b.p[a * 3], y = clasp[o + 1] - b.p[a * 3 + 1], z = clasp[o + 2] - b.p[a * 3 + 2], k = 1 - back / (hypot(x, y, z) || 1);
      b.limb(a, lerp(b.p[h], b.p[a * 3] + x * k, w), lerp(b.p[h + 1], b.p[a * 3 + 1] + y * k, w), lerp(b.p[h + 2], b.p[a * 3 + 2] + z * k, w), 0, -1, 0, 0.8 * w, 0.99);
    }
  }

  /** How far a holder should be stretched out on the mat: with the raider, or at once if he dived at an ankle. */
  private laid(from: number, to: number) {
    return Math.max(smooth(this.low, from, to), this.role === 'ankle' ? this.holdWeight[0] : 0);
  }

  /** Once they are down his hips and legs lie on the mat, whatever height his arms hold on at. */
  private slump(dt: number) {
    const b = this.body, over = Math.max(0, b.p[1] - (this.grapples === 'kneel' ? KNEELS_OVER : LAID) * b.scale) * this.laid(0.35, 0.85) * (1 - this.plunged);
    this.slumped += (over - this.slumped) * damp(0.05, dt);
    if (this.slumped < 0.005) return;
    const fx = (b.p[J.upperArmL * 3] + b.p[J.upperArmR * 3]) / 2 - b.p[0], fy = (b.p[J.upperArmL * 3 + 1] + b.p[J.upperArmR * 3 + 1]) / 2 - b.p[1], fz = (b.p[J.upperArmL * 3 + 2] + b.p[J.upperArmR * 3 + 2]) / 2 - b.p[2];
    b.shift(0, JOINTS, 0, -this.slumped, 0);
    qbetween(q0, 0, fx, fy, fz, fx, fy + this.slumped, fz);
    b.swing(J.spine1, J.thighL, q0);
    this.thighsLie();
  }

  /** Thighs turn up at the hip rather than prop a lying man on his knees. */
  private drawnUp = 0;
  /** Men on a pile do not lie out straight: each draws one knee up beside him to press from, further or less far than the next man. */
  private drawsUp(dt: number) {
    const b = this.body, w = smooth(this.low, 0.5, 0.9) * smooth(b.p[1], 0.45 * b.scale, 0.3 * b.scale), e = (this.index + (this.index >> 1)) % 2, t = J.thighL + e * 4, h = t * 3, f = (t + 2) * 3;
    const x = b.p[0] - b.p[J.chest * 3], z = b.p[2] - b.p[J.chest * 3 + 2], l = hypot(x, z);
    if (l < 0.1) return;
    const ux = x / l, uz = z / l, k = Math.sign((b.p[h] - b.p[0]) * -uz + (b.p[h + 2] - b.p[2]) * ux) || 1, sx = -uz * k, sz = ux * k;
    this.drawnUp += (w * smooth(hypot(b.p[f] - b.p[h], b.p[f + 1] - b.p[h + 1], b.p[f + 2] - b.p[h + 2]), 0.7 * b.leg, 0.9 * b.leg) - this.drawnUp) * damp(0.15, dt);
    const on = this.drawnUp;
    const back = b.leg * lerp(DRAWS[0], DRAWS[1], (this.index * 0.382) % 1), out = b.leg * DRAWS[2];
    b.limb(t, lerp(b.p[f], b.p[h] + ux * back + sx * out, on), lerp(b.p[f + 1], 0.08, on), lerp(b.p[f + 2], b.p[h + 2] + uz * back + sz * out, on), sx - ux * 0.2, 0.15, sz - uz * 0.2, DRAWS[3] * on, 0.985);
    b.human(t, t + 3);
  }

  /** The thighs of a man face down open no further than hips do. */
  private kneesClose(w: number) {
    const b = this.body, L = J.thighL * 3, R = J.thighR * 3;
    const ax = b.p[L + 3]! - b.p[L]!, az = b.p[L + 5]! - b.p[L + 2]!, cx = b.p[R + 3]! - b.p[R]!, cz = b.p[R + 5]! - b.p[R + 2]!;
    const apart = Math.atan2(az * cx - ax * cz, ax * cx + az * cz), over = (Math.abs(apart) - KNEES_APART) * w * 0.5 * smooth(Math.min(hypot(ax, az), hypot(cx, cz)), 0.08, 0.2);
    if (over < 0.005) return;
    for (const [t, end] of LEGS) {
      qaxis(q0, 0, 0, 1, 0, Math.sign(apart) * (t === J.thighL ? over : -over));
      b.swing(t, end, q0);
    }
  }

  private kneesLie(w: number, rest = KNEE_DOWN) {
    const b = this.body;
    for (const [t, end] of LEGS) {
      const h = t * 3, k = h + 3, over = (b.p[k + 1] - rest * b.scale) * w;
      if (over <= 0.005) continue;
      const x = b.p[k] - b.p[h], y = b.p[k + 1] - b.p[h + 1], z = b.p[k + 2] - b.p[h + 2];
      qbetween(q0, 0, x, y, z, x, y - over, z);
      b.swing(t, end, q0);
    }
  }

  /** The knee that is nearer to the mat goes down on it, and his hips follow as far as the thigh needs. */
  private plantsKnee(w: number, dt: number) {
    const b = this.body, y = (t: number) => b.p[(t + 1) * 3 + 1];
    if (this.kneelsOn < 0 || y(this.kneelsOn === J.thighL ? J.thighR : J.thighL) < y(this.kneelsOn) - 0.12 * b.scale) { this.kneelsOn = y(J.thighL) < y(J.thighR) ? J.thighL : J.thighR; this.plants = 0; }
    this.plants += (w - this.plants) * damp(0.08, dt);
    const t = this.kneelsOn, h = t * 3, k = h + 3, to = lerp(b.p[k + 1], Math.min(b.p[k + 1], KNEELS * b.scale), this.plants), long = hypot(b.p[k] - b.p[h], b.p[k + 1] - b.p[h + 1], b.p[k + 2] - b.p[h + 2]);
    const short = b.p[h + 1] - to - 0.97 * long;
    if (short > 0.004) this.sinks(short);
    const x = b.p[k] - b.p[h], y0 = b.p[k + 1] - b.p[h + 1], z = b.p[k + 2] - b.p[h + 2], down = to - b.p[h + 1], flat = Math.sqrt(Math.max(1e-6, long * long - down * down)) / (hypot(x, z) || 1);
    qbetween(q0, 0, x, y0, z, x * flat, down, z * flat); b.swing(t, t + 4, q0);
  }
  private kneelsOn = -1;
  private plants = 0;

  private thighsLie() {
    const b = this.body;
    for (const [t, end] of LEGS) {
      const h = t * 3, k = h + 3, sunk = KNEELS * b.scale - b.p[k + 1];
      if (sunk <= 0) continue;
      const x = b.p[k] - b.p[h], y = b.p[k + 1] - b.p[h + 1], z = b.p[k + 2] - b.p[h + 2];
      qbetween(q0, 0, x, y, z, x, y + sunk, z);
      b.swing(t, end, q0);
    }
  }

  /** The shin of a man lying down falls back to the mat instead of standing up from his knee. */
  private shinsLie(w = this.laid(0.5, 0.8), rise = SHIN_UP) {
    const b = this.body, most = rise * b.scale;
    for (const [t, end] of LEGS) {
      const h = t * 3, k = h + 3, f = h + 6, x = b.p[f] - b.p[k], y = b.p[f + 1] - b.p[k + 1], z = b.p[f + 2] - b.p[k + 2], up = y - most;
      if (up * w < 0.005) continue;
      const s = hypot(x, y, z) / hypot(b.p[k] - b.p[h], b.p[k + 1] - b.p[h + 1], b.p[k + 2] - b.p[h + 2]), tx = (b.p[k] - b.p[h]) * s, ty = (b.p[k + 1] - b.p[h + 1]) * s, tz = (b.p[k + 2] - b.p[h + 2]) * s, to = (y - up * w) / hypot(x, y, z);
      let from = 0, till = 1;
      for (let n = 0; n < 6; n++) { const u = (from + till) / 2, my = lerp(y, ty, u); if (my / hypot(lerp(x, tx, u), my, lerp(z, tz, u)) > to) from = u; else till = u; }
      qbetween(q0, 0, x, y, z, lerp(x, tx, from), lerp(y, ty, from), lerp(z, tz, from));
      b.swing(t + 1, end, q0);
    }
  }

  private legsLie() {
    const b = this.body, w = this.laid(0.5, 1), rest = lerp(HEELS_UP, 0.09, smooth(this.low, 0.2, 0.6)) * b.scale;
    for (const [t, end] of LEGS) {
      const h = t * 3, f = (t + 2) * 3, off = b.p[f + 1] - rest, drop = (this.role === 'ankle' ? off : Math.max(0, off)) * w;
      if (Math.abs(drop) < 0.005) continue;
      const x = b.p[f] - b.p[h], y = b.p[f + 1] - b.p[h + 1], z = b.p[f + 2] - b.p[h + 2];
      qbetween(q0, 0, x, y, z, x, y - drop, z);
      b.swing(t, end, q0);
    }
  }

  private letGo(dt: number) {
    this.slumped = this.plants = 0; this.kneelsOn = -1;
    const f = 1 - damp(0.05, dt), x = this.closing[0] + this.shove[0], z = this.closing[1] + this.shove[1];
    this.stoop *= f; this.closing[0] *= f; this.closing[1] *= f; this.shove[0] *= f; this.shove[1] *= f;
    if (hypot(x, z) > 1e-3) this.body.shift(0, JOINTS, x * f, 0, z * f);
  }

  private ram = 0;
  private driven = 0;

  private tossed = 0;
  /** Where the grip was in the picture before, and on whom. */
  private readonly gripAt = [0, 0, -1] as [number, number, number];
  private clinch(raid: RaidView, others: readonly Actor[], dt: number) {
    const b = this.body, target = others[this.holds];
    if (!target) return;
    const o = target.body;
    this.gripPoints(o);
    const hand = dt > 0 ? Math.max(dt, this.real * CLAMPS) : 0, k = damp(0.022, hand);
    this.holdWeight[0] += (1 - this.holdWeight[0]) * k; this.holdWeight[1] += (1 - this.holdWeight[1]) * k;
    const w = this.holdWeight[0];
    const cx = (grip[0] + grip[3]) / 2, cy = (grip[1] + grip[4]) / 2, cz = (grip[2] + grip[5]) / 2;
    const dx = Math.sin(this.theta), dz = Math.cos(this.theta), sx = dz, sz = -dx;
    const prone = this.role === 'ankle' || this.role === 'thigh' && this.low > 0.5;
    this.sit += ((!prone && raid.players[this.holds].act === 'pinned' ? 1 : prone ? 0 : 0.5 * (1 - this.low)) - this.sit) * damp(0.11, dt);
    if (this.sit > 0.01) b.shift(0, JOINTS, 0, -Math.min(0.36 * this.sit * b.scale, Math.max(0, b.p[1] - 0.34)), 0);
    const shX = (b.p[J.upperArmL * 3] + b.p[J.upperArmR * 3]) / 2, shY = (b.p[J.upperArmL * 3 + 1] + b.p[J.upperArmR * 3 + 1]) / 2, shZ = (b.p[J.upperArmL * 3 + 2] + b.p[J.upperArmR * 3 + 2]) / 2;
    const gapY = prone ? Math.min(0, cy + STOOPS_TO * b.arm - shY) * (1 - this.plunged) : clamp(cy + (0.12 - (this.role === 'thigh' ? 0 : 0.3 * this.dragging / DRAGS)) * b.scale - shY, -0.6, 0.45 * (1 - smooth(this.low, 0.2, 0.7))) * (1 - this.plunged);
    this.stoop += (gapY - this.stoop) * damp(0.04, hand);
    if (Math.abs(this.stoop) > 0.01) {
      const fx = shX - b.p[0], fy = shY - b.p[1], fz = shZ - b.p[2];
      qbetween(q0, 0, fx, fy, fz, fx, fy + this.stoop, fz);
      const f = 0.75 * w;
      qlog(v0, 0, q0, 0);
      qexp(q0, 0, v0[0] * f, v0[1] * f, v0[2] * f);
      b.swing(J.spine1, J.thighL, q0);
    }
    const rams = smooth(raid.players[this.index].actTime, RAMS[1], RAMS[0]), more = clamp(lerp(RAMS[2], RAMS[3], this.low) - b.pitch(this.theta), 0, 0.8);
    this.ram += (rams * more - this.ram) * damp(0.025, hand);
    qaxis(q0, 0, dz, 0, -dx, this.ram);
    b.swing(J.spine1, J.thighL, q0);
    const reach = b.arm * (prone ? 0.6 : 0.38);
    const mx = (b.p[J.upperArmL * 3] + b.p[J.upperArmR * 3]) / 2, mz = (b.p[J.upperArmL * 3 + 2] + b.p[J.upperArmR * 3 + 2]) / 2;
    const gx = cx - dx * reach + sx * this.holdSide * (prone ? 0 : this.role === 'high' ? 0.22 : 0.17), gz = cz - dz * reach + sz * this.holdSide * (prone ? 0 : this.role === 'high' ? 0.22 : 0.17);
    const lim = prone ? 0.75 : 0.75;
    let ox = gx - mx, oz = gz - mz;
    const far = hypot(ox, oz);
    if (far > lim) { ox *= lim / far; oz *= lim / far; }
    const h = damp(0.025, hand), hauled = raid.players[this.index].actTime > 0 && this.gripAt[2] === this.holds ? Math.min(HAULED_BY, hypot(cx - this.gripAt[0], cz - this.gripAt[1])) : 0;
    this.gripAt[0] = cx; this.gripAt[1] = cz; this.gripAt[2] = this.holds;
    const nearX = (ox * w - this.closing[0]) * h, nearZ = (oz * w - this.closing[1]) * h, slow = raid.players[this.index].actTime < ENTERS[2] ? Math.min(1, (ENTERS[3] * this.real * 60 + hauled) / (hypot(nearX, nearZ) || 1)) : 1;
    this.closing[0] += nearX * slow; this.closing[1] += nearZ * slow;
    b.shift(0, JOINTS, this.closing[0], 0, this.closing[1]);
    if (!prone) {
      const t = J.chest * 3, e = J.head * 3, ax = o.p[t] - b.p[0], az = o.p[t + 2] - b.p[2], l = hypot(ax, az) || 1;
      const past = Math.max(0, ((b.p[e] - o.p[t]) * ax + (b.p[e + 2] - o.p[t + 2]) * az) / l + BESIDE * b.scale) * (1 - this.low);
      const offX = (b.p[J.upperArmL * 3] + b.p[J.upperArmR * 3]) / 2 - cx, offZ = (b.p[J.upperArmL * 3 + 2] + b.p[J.upperArmR * 3 + 2]) / 2 - cz, along = (-ax * offX - az * offZ) / l, aside = offX * offX + offZ * offZ - along * along;
      const gives = !this.byLeg ? past : Math.min(past, Math.max(0, Math.sqrt(Math.max(0, (HELD_BY * b.arm) ** 2 - aside)) - along)), bx = (-ax / l) * gives, bz = (-az / l) * gives;
      this.closing[0] += bx; this.closing[1] += bz;
      b.shift(0, JOINTS, bx, 0, bz);
    }
    this.carryFeet(this.closing[0], this.closing[1]);
    const thrown = target.wrung * (1 - smooth(this.low, 0.2, 0.6));
    this.tossed += (thrown - this.tossed) * damp(0.07, dt);
    if (!prone && Math.abs(this.tossed) > 0.01) {
      qaxis(q0, 0, 0, 1, 0, TOSSES[0] * this.tossed); b.swing(J.spine1, J.thighL, q0);
      qaxis(q0, 0, dx, 0, dz, TOSSES[1] * this.tossed); b.swing(J.spine1, J.thighL, q0);
    }
  }

  private faced = 0;
  /** Bent over a leg, he turns his chest to it, so that both arms can reach. */
  private facesGrip(o: Actor | undefined, dt: number) {
    const b = this.body, c = J.chest * 3, n = J.neck * 3;
    let turn = 0;
    if (o && this.role === 'thigh') {
      this.gripPoints(o.body);
      const ax = b.p[n] - b.p[c], ay = b.p[n + 1] - b.p[c + 1], az = b.p[n + 2] - b.p[c + 2], flat = hypot(ax, az), gx = (grip[0] + grip[3]) / 2 - b.p[c], gz = (grip[2] + grip[5]) / 2 - b.p[c + 2];
      const off = Math.atan2(gx * az - gz * ax, gx * ax + gz * az);
      if (Math.abs(off) < 2) turn = clamp(off * 0.8, -FACES, FACES) * smooth(flat / (hypot(ax, ay, az) || 1), 0.4, 0.8) * this.holdWeight[0] * (1 - smooth(this.low, 0.3, 0.7));
    }
    this.faced += (turn - this.faced) * damp(o ? 0.035 : 0.5, dt);
    if (Math.abs(this.faced) < 0.01) return;
    qaxis(q0, 0, 0, 1, 0, this.faced);
    b.swing(J.spine1, J.thighL, q0);
  }

  private grips(others: readonly Actor[]) {
    const b = this.body, target = others[this.holds];
    if (!target || this.act !== 'hold') return;
    this.gripPoints(target.body);
    const dx = Math.sin(this.theta), dz = Math.cos(this.theta);
    const lx = dz, lz = -dx;
    const apart = (grip[0] - grip[3]) * lx + (grip[2] - grip[5]) * lz;
    if (Math.abs(apart) > (this.holdWeight[0] < 0.1 ? 0 : REGRIP)) this.crossed = apart < 0;
    const cross = this.crossed;
    const over = this.role === 'waist' || this.role === 'high' ? smooth(this.low, 0.3, 0.7) : 0;
    const trunk = this.role === 'waist' || this.role === 'high', tucks = trunk ? lerp(0.45, 1, over) : 1, { aims, strays } = this;
    for (let e = 0; e < 2; e++) {
      const a = J.upperArmL + e * 4, i = (cross ? 1 - e : e) * 3;
      let x = grip[i], y = grip[i + 1], z = grip[i + 2];
      const back = 0.07 * b.scale;
      x -= dx * back; z -= dz * back;
      qrot(v0, 0, b.g, J.chest * 4, 0, 0, 1);
      const s = a * 3, behind = Math.max(0, FRONT * b.arm - (x - b.p[s]) * v0[0] - (y - b.p[s + 1]) * v0[1] - (z - b.p[s + 2]) * v0[2]);
      x += v0[0] * behind; y += v0[1] * behind; z += v0[2] * behind;
      let short = smooth(hypot(x - b.p[s], y - b.p[s + 1], z - b.p[s + 2]) - b.arm, -0.03, 0.17);
      if (trunk) {
        let deep = 0;
        target.flesh.wrap(target.body);
        for (const t of ALONG) if (t < 1) deep = Math.max(deep, target.flesh.sink(lerp(b.p[s], x, t), lerp(b.p[s + 1], y, t), lerp(b.p[s + 2], z, t), 0, v0));
        short = Math.max(short, smooth(deep / b.scale, BARS[0], BARS[1]) * (1 - over));
      }
      aims[e * 3] = x; aims[e * 3 + 1] = y; aims[e * 3 + 2] = z; strays[e] = short;
    }
    for (let e = 0; e < 2; e++) {
      const a = J.upperArmL + e * 4, h = a + 2, w = this.holdWeight[e], m = e === 0 ? 1 : -1, short = Math.max(strays[e]!, strays[1 - e]! * LOCKED.follows);
      let x = aims[e * 3]!, y = aims[e * 3 + 1]!, z = aims[e * 3 + 2]!;
      if (trunk && short > 0) {
        const t = target.body.p, j = (this.role === 'waist' ? J.spine1 : J.spine2) * 3, c = J.chest * 3, ox = b.p[c] - t[j], oz = b.p[c + 2] - t[j + 2], out = NEAR_SIDE * target.body.scale / (hypot(ox, oz) || 1), side = (cross ? -m : m) * LOCKED.off;
        x = lerp(x, t[j] + ox * out + lx * side, short); y = lerp(y, t[j + 1] + m * LOCKED.over - (this.role === 'waist' ? BELT * (1 - over) * target.body.scale : 0), short); z = lerp(z, t[j + 2] + oz * out + lz * side, short);
      }
      if (over > 0) {
        const t = target.body.p, n = J.neck * 3, ux = t[n] - t[0], uy = t[n + 1] - t[1], uz = t[n + 2] - t[2], along = clamp(((x - t[0]) * ux + (y - t[1]) * uy + (z - t[2]) * uz) / (ux * ux + uy * uy + uz * uz || 1), 0, 1);
        const ox = x - t[0] - ux * along, oy = y - t[1] - uy * along, oz = z - t[2] - uz * along;
        y += Math.max(0, Math.sqrt(Math.max(0, (GIRTH * target.body.scale) ** 2 - ox * ox - oz * oz)) - oy) * over;
      }
      this.goals[e * 3] = lerp(b.p[h * 3], x, w); this.goals[e * 3 + 1] = lerp(b.p[h * 3 + 1], y, w); this.goals[e * 3 + 2] = lerp(b.p[h * 3 + 2], z, w);
      b.limb(a, this.goals[e * 3], this.goals[e * 3 + 1], this.goals[e * 3 + 2], lx * m * tucks, lerp(trunk ? -1 : -0.5, 1.2, over), lz * m * tucks, lerp(0.45, 0.8, over), 0.99);
      qrot(v0, 0, b.g, h * 4, m, 0, 0);
      qbetween(q0, 0, v0[0], v0[1], v0[2], dx - lx * m * 0.7, this.role === 'ankle' ? -0.1 : 0, dz - lz * m * 0.7);
      qlog(v0, 0, q0, 0);
      qexp(q0, 0, v0[0] * w * 0.8, v0[1] * w * 0.8, v0[2] * w * 0.8);
      qmul(b.g, h * 4, q0, 0, b.g, h * 4);
      if (this.role !== 'ankle') this.wrapRound(target, a);
    }
  }

  private readonly goals = new Float64Array(6);
  /** Where each hand would go on its own, and how far short of it he is (0 to 1). */
  private readonly aims = new Float64Array(6);
  private readonly strays = new Float64Array(2);
  private readonly elbow = new Int8Array(2);
  /** Seconds until he may take the grip with his elbow elsewhere again. */
  private readonly elbowRests = new Float64Array(2);

  /** A grip that his shoulder cannot reach with the elbow where it is, he takes with the elbow somewhere else. */
  private reachRound(o: Actor, dt: number) {
    const b = this.body, dx = Math.sin(this.theta), dz = Math.cos(this.theta), { goals } = this;
    for (let e = 0; e < 2; e++) {
      const a = J.upperArmL + e * 4, h = (a + 2) * 3, m = e === 0 ? 1 : -1, off = () => hypot(b.p[h] - goals[e * 3], b.p[h + 1] - goals[e * 3 + 1], b.p[h + 2] - goals[e * 3 + 2]);
      const was = this.elbow[e]!, stays = (this.elbowRests[e] = Math.max(0, this.elbowRests[e]! - dt)) > 0 ? ELBOW_HOLDS : ELBOW_STAYS;
      let best = off() - (was === 0 ? stays : 0), kept = 0;
      if (best < MISSES && (was === 0 || stays === ELBOW_STAYS)) { if (was !== 0) this.elbowRests[e] = ELBOW_RESTS; this.elbow[e] = 0; continue; }
      armP.set(b.p.subarray(a * 3, h + 3)); armG.set(b.g.subarray(a * 4, a * 4 + 12));
      for (let n = 0; n < POLES.length * 2; n++) {
        if (n === POLES.length) {
          if (best < 2 * MISSES || this.role === 'ankle' || this.role === 'thigh') break;
          const t = o.body.p, s = a * 3, ox = b.p[s] - t[0], oz = b.p[s + 2] - t[2], out = NEAR_SIDE * o.body.scale / (hypot(ox, oz) || 1);
          goals[e * 3] = t[0] + ox * out; goals[e * 3 + 1] = t[1] + 0.04; goals[e * 3 + 2] = t[2] + oz * out;
        }
        const [side, up, ahead] = POLES[n % POLES.length]!;
        b.limb(a, goals[e * 3], goals[e * 3 + 1], goals[e * 3 + 2], dz * m * side + dx * ahead, up, -dx * m * side + dz * ahead, 1, 0.99);
        b.human(a, a + 3);
        const d = off() - (was === n + 1 ? stays : 0);
        if (d < best) { best = d; kept = n + 1; armP.set(b.p.subarray(a * 3, h + 3)); armG.set(b.g.subarray(a * 4, a * 4 + 12)); }
      }
      b.p.set(armP, a * 3); b.g.set(armG, a * 4);
      if (kept !== was) this.elbowRests[e] = ELBOW_RESTS;
      this.elbow[e] = kept;
      if (kept && this.role !== 'ankle') this.wrapRound(o, a);
    }
  }

  private readonly graspOff = new Float64Array(6);

  /** A hand that could not get to its grip takes hold of what is nearest. */
  private closesOn(o: Actor, dt: number) {
    const b = this.body;
    o.flesh.wrap(o.body);
    for (let e = 0; e < 2; e++) {
      const a = J.upperArmL + e * 4, el = (a + 1) * 3, h = (a + 2) * 3, to = this.graspOff, k = damp(CLOSES_ON.takes, dt);
      const palm = (n: number) => b.p[h + n] + (b.p[h + n] - b.p[el + n]) * CLOSES_ON.palm;
      const off = o.flesh.nearestTo(palm(0), palm(1), palm(2), v0) - CLOSES_ON.skin * b.scale, part = off > 0 ? off / (off + CLOSES_ON.skin * b.scale) * (1 - smooth(off, CLOSES_ON.far[0], CLOSES_ON.far[1])) : 0;
      for (let n = 0; n < 3; n++) to[e * 3 + n] += (v0[n] * part - to[e * 3 + n]) * k;
      const w = this.holdWeight[e], x = to[e * 3] * w, y = to[e * 3 + 1] * w, z = to[e * 3 + 2] * w;
      if (hypot(x, y, z) < 0.004) continue;
      b.limb(a, b.p[h] + x, b.p[h + 1] + y, b.p[h + 2] + z, 0, 1, 0, 0);
      b.human(a, a + 3);
    }
  }

  /** The arm that holds goes round the other man's flesh, not through it. */
  private wrapRound(o: Actor, a: number) {
    const b = this.body, el = (a + 1) * 3, h = (a + 2) * 3;
    o.flesh.wrap(o.body);
    for (let n = 0; n < ROUNDS; n++) {
      let deep = 0, x = 0, y = 0, z = 0;
      for (const t of ALONG) {
        const d = o.flesh.sink(lerp(b.p[el], b.p[h], t), lerp(b.p[el + 1], b.p[h + 1], t), lerp(b.p[el + 2], b.p[h + 2], t), 0.03 * b.scale, v0);
        if (d > deep) { deep = d; x = v0[0]; y = v0[1]; z = v0[2]; }
      }
      if (deep < 0.006) return;
      deep = Math.min(deep, 0.12);
      b.limb(a, b.p[h] + x * deep, b.p[h + 1] + y * deep, b.p[h + 2] + z * deep, x, y, z, ELBOWS_OUT);
    }
  }

  private look(raid: RaidView, p: PlayerView, others: readonly Actor[], dt: number) {
    const b = this.body, head = J.head * 3;
    this.lookFor -= dt;
    const busy = p.act === 'dodge' && this.clip.style === 'spin' || p.act === 'awaken' || p.act === 'celebrate' || p.act === 'dejected' || (p.act === 'whiff' && this.clip.style === 'flat');
    let tx = 0, ty = 0, tz = 0, some = false;
    if (p.raider) {
      if (p.act === 'strike' && p.target >= 0) { this.lookAt = p.target; this.lookFor = 0.25; }
      if (this.marking && p.act !== 'move') this.lookFor = 0;
      const cur = this.lookAt >= 0 ? raid.players[this.lookAt] : undefined;
      if (this.lookFor <= 0 || !cur || !cur.onMat || cur.act === 'blown') {
        let best = Infinity, at = -1;
        const seen = hypot(raid.threatX, raid.threatZ) > 0.1;
        for (const o of raid.players) {
          if (o.side === p.side || !o.onMat || o.act === 'blown' || o.act === 'down' || o.act === 'bench' || o.act === 'dejected') continue;
          const dx = o.x - p.x, dz = o.z - p.z, d = hypot(dx, dz) || 1;
          let s = d + (o.id === this.lookAt ? 3.2 : 0) + this.rng.next() * 1.8 - o.intent * 1.8;
          if (seen) s -= Math.max(0, (dx * raid.threatX + dz * raid.threatZ) / d) * 1.6;
          if (s < best) { best = s; at = o.id; }
        }
        this.lookAt = at >= 0 && at < others.length ? at : -1; this.marking = false;
        this.lookFor = this.rng.range(0.28, 0.75);
      }
      if (this.lookAt >= 0) { const o = others[this.lookAt].body.p; tx = o[head]; ty = o[head + 1] - 0.15; tz = o[head + 2]; some = true; }
    } else {
      for (const o of raid.players) if (o.raider && o.id < others.length) { const q = others[o.id].body.p; tx = q[J.chest * 3]; ty = q[J.chest * 3 + 1] + 0.1; tz = q[J.chest * 3 + 2]; some = true; }
    }
    this.gazing = some && !busy;
    if (some) { this.gaze[0] = tx; this.gaze[1] = ty; this.gaze[2] = tz; }
    this.lookWeight += ((some && !busy ? 1 : 0) - this.lookWeight) * damp(0.09, dt);
    let dx = tx - b.p[head], dy = ty - b.p[head + 1], dz = tz - b.p[head + 2];
    qrot(v0, 0, b.g, J.chest * 4, 0, 0, 1);
    const steep = Math.abs(v0[1]) * 1.6, chest = Math.atan2(v0[0] + Math.sin(this.facing) * steep, v0[2] + Math.cos(this.facing) * steep);
    if (!some || hypot(dx, dz) < 0.05) { dx = Math.sin(chest); dy = 0; dz = Math.cos(chest); }
    const flat = hypot(dx, dz), pitch = clamp(Math.atan2(dy, flat), -0.7, 0.35);
    let off = wrap(Math.atan2(dx, dz) - chest);
    if (Math.abs(off) > 2.2 && off * this.lookYaw < 0) off = -off;
    off = clamp(off, -1.45, 1.45);
    const k = damp(0.05, dt), most = 9 * dt;
    this.lookYaw += clamp((off - this.lookYaw) * k, -most, most);
    this.lookPitch += (pitch - this.lookPitch) * k;
    const yaw = chest + this.lookYaw, lx = Math.sin(yaw) * Math.cos(this.lookPitch), ly = Math.sin(this.lookPitch), lz = Math.cos(yaw) * Math.cos(this.lookPitch);
    this.lookPower += ((p.act === 'hold' ? 0.4 : 0.92) - this.lookPower) * damp(0.05, dt);
    if (this.lookWeight < 0.02) return;
    for (let i = 0; i < 3; i++) {
      const j = i === 0 ? J.chest : i === 1 ? J.neck : J.head, f = (i === 0 ? 0.18 : i === 1 ? 0.45 : 1) * this.lookWeight * this.lookPower;
      if (i === 0 && (p.act === 'strike' || p.act === 'hold' || this.marking)) continue;
      qrot(v0, 0, b.g, J.head * 4, 0, 0, 1);
      qbetween(q0, 0, v0[0], v0[1], v0[2], lx, ly, lz);
      qlog(v0, 0, q0, 0);
      qexp(q0, 0, v0[0] * f, v0[1] * f, v0[2] * f);
      if (i === 0) b.swing(J.chest, J.thighL, q0); else b.swing(j, J.clavL, q0);
    }
    qrot(v0, 0, b.g, J.head * 4, 1, 0, 0);
    const roll = Math.asin(clamp(v0[1], -1, 1));
    if (Math.abs(roll) > 0.12) {
      qrot(v0, 0, b.g, J.head * 4, 0, 0, 1);
      qaxis(q0, 0, v0[0], v0[1], v0[2], -(roll - Math.sign(roll) * 0.12) * 0.7 * this.lookWeight);
      b.swing(J.head, J.clavL, q0);
    }
  }

  private sunkBy(rests: readonly (readonly [number, number])[]) {
    const b = this.body;
    let up = 0;
    for (const [j, r] of rests) up = Math.max(up, r * b.scale - b.p[j * 3 + 1]);
    return up;
  }

  private surface(rests: readonly (readonly [number, number])[]) {
    const b = this.body;
    const up = this.sunkBy(rests);
    if (up > 0) b.shift(0, JOINTS, 0, up, 0);
  }

  /** Nothing sinks into the mat when a body is on it. */
  private floor() {
    const b = this.body;
    this.surface(SOLID);
    this.palms();
    for (let e = 0; e < 2; e++) {
      const t = J.thighL + e * 4, f = (t + 2) * 3;
      if (b.p[f + 1] < 0.05) {
        b.limb(t, b.p[f], 0.05, b.p[f + 2], 0, 1, 0, 0.1);
        const k = t + 3;
        qrot(v0, 0, b.g, (t + 2) * 4, b.off[k * 3], b.off[k * 3 + 1], b.off[k * 3 + 2]);
        b.p[k * 3] = b.p[f] + v0[0]; b.p[k * 3 + 1] = b.p[f + 1] + v0[1]; b.p[k * 3 + 2] = b.p[f + 2] + v0[2];
      }
    }
  }

  /** Hands go out to the mat before the chest gets there. */
  private breakFall(p: PlayerView, dt: number) {
    const b = this.body, going = p.act === 'down' || this.toppling || this.dropFor >= 0 && this.act === 'tackle' ? smooth(b.p[1] / b.scale, 0.28, 0.45) * smooth(b.pitch(this.theta), 0.4, 0.9) : 0;
    this.falls += (going - this.falls) * damp(going > this.falls ? 0.06 : 0.09, dt);
    if (this.falls < 0.02) return;
    const fx = Math.sin(this.theta), fz = Math.cos(this.theta), dives = this.act !== 'down';
    for (let e = 0; e < 2; e++) {
      const a = J.upperArmL + e * 4, s = a * 3, h = s + 6, m = e === 0 ? 1 : -1, w = this.falls, ahead = b.arm * (dives ? 0.8 : 0.5), aside = b.arm * 0.16 * m;
      const y = Math.max(0.05, b.p[s + 1] - b.arm * (dives ? 0.42 : 0.85));
      b.limb(a, lerp(b.p[h], b.p[s] + fx * ahead + fz * aside, w), lerp(b.p[h + 1], y, w), lerp(b.p[h + 2], b.p[s + 2] + fz * ahead - fx * aside, w), fz * m, 0.2, -fx * m, 0.4 * w, 0.96);
    }
  }

  private falls = 0;

  private readonly swiped: [number, number] = [0, 0];
  private readonly swipeAt = new Float64Array(3);
  /** A man whose dive missed throws the nearer hand after the ankle that gets away. */
  private swipes(raid: RaidView, p: PlayerView, others: readonly Actor[], dt: number) {
    const b = this.body, i = raid.players.findIndex((q) => q.raider), o = others[i]?.body.p, to = this.swipeAt, fx = Math.sin(this.theta), fz = Math.cos(this.theta);
    let arm = -1, best: number = SWIPES.far * b.scale;
    if (o && p.act === 'whiff' && this.clip.style === 'flat' && p.actTime < SWIPES.lasts && raid.players[i]!.act !== 'leap') for (let e = 0; e < 2; e++) for (const f of [J.footL * 3, J.footR * 3]) {
      const s = (J.upperArmL + e * 4) * 3, x = o[f]! - b.p[s], z = o[f + 2]! - b.p[s + 2], d = hypot(x, z) + (this.swiped[1 - e]! > 0.05 ? 0.3 : 0);
      if (d >= best || x * fx + z * fz < -0.1 * d) continue;
      best = d; arm = e; to[0] = o[f]!; to[1] = o[f + 1]!; to[2] = o[f + 2]!;
    }
    for (let e = 0; e < 2; e++) {
      const goal = e === arm ? smooth(best, SWIPES.far * b.scale, SWIPES.near * b.scale) : 0;
      this.swiped[e] += (goal - this.swiped[e]!) * damp(goal > this.swiped[e]! ? SWIPES.takes : SWIPES.drops, dt);
      const w = this.swiped[e]!;
      if (w < 0.02) continue;
      const a = J.upperArmL + e * 4, s = a * 3, h = s + 6, m = e === 0 ? 1 : -1, x = to[0]! - b.p[s], y = Math.max(0.07, to[1]!) - b.p[s + 1], z = to[2]! - b.p[s + 2], l = hypot(x, y, z) || 1, k = Math.min(b.arm * 0.97, Math.max(l - SWIPES.short, b.arm * 0.45)) / l;
      b.limb(a, lerp(b.p[h], b.p[s] + x * k, w), lerp(b.p[h + 1], Math.max(0.06, b.p[s + 1] + y * k), w), lerp(b.p[h + 2], b.p[s + 2] + z * k, w), fz * m, 0.3, -fx * m, 0.4 * w, 0.985);
      b.human(a, a + 2);
    }
  }

  /** An elbow that sinks into the mat comes up by itself, so that it does not lift the whole man. */
  private elbowsUp() {
    const b = this.body;
    for (const [j, r] of SETTLED) {
      const e = j * 3, s = e - 3, x = b.p[e] - b.p[s], y = b.p[e + 1] - b.p[s + 1], z = b.p[e + 2] - b.p[s + 2], l = hypot(x, y, z), up = clamp((r * b.scale - b.p[s + 1]) / l, -1, 0.3);
      if (y / l >= up) continue;
      const flat = hypot(x, z) || 1e-6, k = Math.sqrt(1 - up * up) / flat;
      qbetween(q0, 0, x / l, y / l, z / l, x * k, up, z * k); b.swing(j - 1, j + 2, q0);
      b.human(j - 1, j + 1); b.untwist(j - 1);
    }
  }
  private liftsHands() {
    const b = this.body, least = HAND_LIES * b.scale;
    for (let e = 0; e < 2; e++) {
      const a = J.upperArmL + e * 4, s = a * 3, n = s + 3, h = n + 3;
      if (b.p[h + 1] >= least) continue;
      const drop = b.p[s + 1] - least, props = smooth(drop / (hypot(b.p[h] - b.p[s], drop, b.p[h + 2] - b.p[s + 2]) || 1), 0.6, 0.9), low = smooth(b.p[n + 1], 0.2 * b.scale, 0.05 * b.scale) * smooth(b.p[h + 1], least, 0), k = e * 3;
      b.limb(a, b.p[h], least, b.p[h + 2], b.past[k] * props, lerp(1, b.past[k + 1], props), b.past[k + 2] * props, lerp(low, 1, props), 0.985);
      b.untwist(a);
    }
  }
  private palms() {
    const b = this.body;
    for (let e = 0; e < 2; e++) {
      const a = J.upperArmL + e * 4, h = (a + 2) * 3, sunk = Math.max(0, 0.035 - b.p[h + 1]), turns = Math.max(clamp((0.055 - b.p[(a + 1) * 3 + 1]) * 14, 0, 0.9), Math.min(0.3, 10 * sunk));
      if (turns > 0) b.limb(a, b.p[h], b.p[h + 1] + sunk, b.p[h + 2], 0, 1, 0, turns);
    }
  }

  private readonly laidFlat: [number, number] = [0, 0];

  private readonly propped = [0, 0];
  /** A man who gets up off his belly has his hands on the mat until his shoulders are out of reach of it. */
  private pushesUp(dt: number) {
    const b = this.body, { p } = b, up = this.act === 'rise' && this.clip.act === 'rise' && this.clip.lie === 'prone' && !this.supine();
    for (const e of [0, 1] as const) {
      const a = J.upperArmL + e * 4, s = a * 3, h = s + 6, rests = PROPS_UP.palm * b.scale;
      const goal = up ? smooth(p[s + 1] / b.arm, PROPS_UP.reach[1], PROPS_UP.reach[0]) * smooth(p[h + 1] / b.scale, PROPS_UP.hand[1], PROPS_UP.hand[0]) : 0;
      const w = this.propped[e] += (goal - this.propped[e]) * damp(0.05, dt);
      if (w < 0.01 || p[h + 1] <= rests) continue;
      b.limb(a, p[h], lerp(p[h + 1], rests, w), p[h + 2], 0, 1, 0, 0);
      b.human(a, a + 2);
    }
  }

  /** A hand that reaches the mat bends back at the wrist and lies on it, fingers out. */
  private handsFlat() {
    const b = this.body, long = PALM_LONG * b.scale;
    for (const e of [0, 1] as const) {
      const w = J.handL + e * 4, m = e === 0 ? 1 : -1, y = b.p[w * 3 + 1];
      qrot(v0, 0, b.g, w * 4, m, 0, 0);
      const least = clamp((PALM_THICK - y) / long, -1, 0.3), low = least - v0[1];
      this.laidFlat[e] = smooth(low, 0, 0.15);
      if (low <= 0) continue;
      let x = v0[0], z = v0[2], l = hypot(x, z);
      if (l < 0.25) { const k = 1 - l / 0.25; x += Math.sin(this.theta) * k; z += Math.cos(this.theta) * k; l = hypot(x, z) || 1; }
      const flat = Math.sqrt(1 - least * least) / l;
      qbetween(q0, 0, v0[0], v0[1], v0[2], x * flat, least, z * flat);
      b.swing(w, w + 1, q0);
      b.human(w, w + 1);
      qrot(v0, 0, b.g, w * 4, m, 0, 0);
      const sunk = PALM_THICK - y - v0[1] * long;
      if (sunk > 0.004 && y < 0.3) { b.limb(w - 2, b.p[w * 3], y + sunk, b.p[w * 3 + 2], 0, 1, 0, 0); b.human(w - 2, w - 1); }
    }
  }

  private fingers(p: PlayerView, dt: number) {
    const k = damp(0.05, dt), run = smooth(hypot(p.vx, p.vz), 3, 6);
    for (let e = 0; e < 2; e++) {
      const h = this.hands[e];
      let curl = 0.38 + 0.12 * Math.sin(this.clock * 1.3 + e * 2 + this.seed * 7), spread = 0.08, thumb = 0.3, point = 0;
      if (p.act === 'move' || p.act === 'feint' || p.act === 'windup' || p.act === 'ready') { const idle = IDLE_HANDS[Math.floor(this.clock / (2.3 + 1.9 * this.seed + 0.7 * e) + this.seed * 37 + e * 2) % IDLE_HANDS.length]; curl = lerp(idle.curl, 0.8, run) + 0.05 * Math.sin(this.clock * 1.7 + e + this.seed * 11); spread = lerp(idle.spread, 0.05, run); thumb = lerp(idle.thumb, 0.4, run); point = idle.point * (1 - run); }
      const calm = this.carriage.weight;
      curl = lerp(curl, 1.25 * Math.max(this.clip.stance ? this.clip.stance.fist * 0.5 : this.carriage.manner.fist, this.rest.grip[e]) + 0.1, 0.85 * calm); thumb = lerp(thumb, 0.75 * this.carriage.manner.fist, calm); point *= 1 - calm; spread = Math.max(spread, this.rest.spread[e]); thumb = lerp(thumb, -0.3, this.rest.spread[e]);
      if (p.act === 'strike') { curl = !this.strikeFoot && e === this.strikeSide ? 0.05 : 0.9; spread = 0.7; thumb = 0.1; }
      if (p.act === 'celebrate') { const open = this.clip.style === 'clap' ? 1 : 0; curl = lerp(1.55, 0.25, open); spread = 0.25 * open; thumb = lerp(0.8, 0.35, open); }
      if (e === 1 && this.greeting > 0.1) { curl = lerp(curl, 0.12, this.greeting); spread = 0.4; thumb = 0.2; }
      if (p.act === 'awaken' || p.act === 'burst') { curl = p.actTime < p.actHit ? 1.3 : 0.15; spread = 1; thumb = 0; }
      if (p.act === 'hold' || this.clasp[e * 4 + 3] > 0.5) { curl = 1.2; spread = 0.1; thumb = 0.6; }
      if (p.act === 'tackle') { curl = 0.25; spread = 1; thumb = 0; }
      curl = lerp(curl, 0.04 + 0.5 * this.digging[e]!, this.laidFlat[e]); spread = lerp(spread, 0.6, this.laidFlat[e]);
      h.curl += (curl - h.curl) * k; h.spread += (spread - h.spread) * k; h.thumb += (thumb - h.thumb) * k; h.point += (point - h.point) * k;
    }
  }
}

/** The height of the hips of a man flat on his chest, and how fast the rest of his landing then plays. */
const BELLY = { lands: 0.018, drags: 0.09, stays: 0.13, leaves: 0.045, stands: 0.012, pitch: 1.5, knee: 0.07, ankle: 0.1, trails: 0.14, slaps: 0.3, bent: 0.05, long: 0.96, kneel: 0.5 } as const;
const LIES_AT = 0.13, SETTLES_DOWN = 4;
/** Where hands lock behind a thigh: metres from its middle to the side, and past it. */
const LOCKS = [0.045, 0.12] as const;
/** Men it takes to press a raider flat, how high his shoulders then are, and how far ahead and aside each hand lies, in arm lengths. */
/** Metres from the wrist to the fingertips, and how high the back of a hand on the mat lies. */
const PALM_LONG = 0.18, PALM_THICK = 0.02;
/** Leg lengths from the hip at which a dragged man's foot comes off its spot. */
const STRAINED = 1.02;
/** Tries at bringing a holding arm out of the man, where along the forearm it is felt for, and how far the elbow bows out. */
const ROUNDS = 3, ALONG = [0, 0.35, 0.7, 1] as const, ELBOWS_OUT = 0.25;
/** Metres of air a reach that found nobody leaves, and how far a man draws his chest back to touch one who is close. */
const CLEARS_BY = 0.14, HOLDS_BACK = 0.12;
/** Radians his trunk tips at least toward the man he reaches for. */
const TIPS_IN = 0.4;
/** How far outside his own shoulder a floored man's hand stays, in arm lengths. */
const OWN_SIDE = 0.12;
/** Turns a second of each hand of a raider who drags himself along, the share of one it is off the mat, where it lands and how far it stretches before it slips, in arm lengths. */
const GRABS = { each: 1.0, swings: 0.32, ahead: 0.42, aside: 0.3, stretches: 0.94 } as const;
/** What is left of his thrashing when he is beaten, and how much of the struggle he must still hold to thrash with all of it. */
const SPENDS = [0.6, 0.35] as const;
const FLATTENS = 3, PRESSED_AT = 0.17, ARMS_OUT = [[0.78, 0.22], [0.42, 0.52]] as const;
/** How far a thigh can trail behind the hips, as the sine of the angle. */
const HANGS_BACK = -0.47;
/** Metres a second at which a run turns into a sprint, how far he leans into it, how much further his arms swing, and how much more they bend, in radians. */
const SPRINTS = [3.2, 4.8] as const, LEANS_IN = 0.17, DRIVES_ARMS = 0.45, FOLDS_ARMS = 0.35;
/** What a body on the mat can rest its weight on, best first by height. */
const PROPS: readonly (readonly [number, number])[] = [[J.toeL, 0.025], [J.toeR, 0.025], [J.calfL, 0.055], [J.calfR, 0.055], [J.hips, 0.13], [J.chest, 0.13], [J.handL, 0.035], [J.handR, 0.035]];
const ECHO: readonly number[] = [J.neck, J.head, J.upperArmL, J.foreArmL, J.handL, J.upperArmR, J.foreArmR, J.handR];
const TOUCHED: readonly (readonly [number, number])[] = [[J.handL, 0.03], [J.handR, 0.03], [J.chest, 0.13], [J.spine2, 0.12], [J.upperArmL, 0.07], [J.upperArmR, 0.07], [J.foreArmL, 0.05], [J.foreArmR, 0.05], [J.hips, 0.13]];
const KICKED: readonly (readonly [number, number])[] = [[J.calfL, 0.07], [J.calfR, 0.07]];
const SETTLED: readonly (readonly [number, number])[] = [[J.foreArmL, 0.02], [J.foreArmR, 0.02]];
/** The arm a man rolls over is flattened under him. */
const ROLLED_ON: typeof SETTLED = [[J.foreArmL, -0.06], [J.foreArmR, -0.06]];
const SOLID: readonly (readonly [number, number])[] = [[J.hips, 0.115], [J.spine2, 0.105], [J.chest, 0.115], [J.head, 0.1], [J.upperArmL, 0.06], [J.upperArmR, 0.06], [J.calfL, 0.055], [J.calfR, 0.055]];

