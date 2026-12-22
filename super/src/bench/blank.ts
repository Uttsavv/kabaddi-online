import { ROLES } from '../contract.ts';
import type { PlayerView, RaidView } from '../contract.ts';
import { Stage as Stand } from '../../tools/motion/view/stage.ts';

const { view } = new Stand(), one = new Stand().add(0, 0, 0);

/** A man and a raid with every field of the contract at rest, for pictures that no simulation made. */
export const blankMan = (id: number, over: Partial<PlayerView> = {}): PlayerView => ({ ...one, id, side: id < 7 ? 0 : 1, slot: id % 7, role: ROLES[id % 7], human: false, ...over });
export const blankRaid = (players: readonly PlayerView[], over: Partial<RaidView> = {}): RaidView => ({ ...view, bonusOn: false, ...over, players });
