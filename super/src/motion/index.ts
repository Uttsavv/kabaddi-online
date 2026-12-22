import type { Pose, RaidView, Skeleton } from '../contract.ts';
import { Actor, budget } from './actor.ts';
import type { MotionDb } from './db.ts';
import { Links } from './links.ts';
import { arrange } from './pile.ts';

export { loadMotion, MotionDb } from './db.ts';
export { defaultSkeleton } from './skeleton.ts';

export class Choreographer {
  readonly actors: readonly Actor[];
  private readonly poses: readonly Pose[];
  private readonly links = new Links();

  constructor(db: MotionDb, skeletons: readonly Skeleton[], seed = 0) {
    this.actors = skeletons.map((s, i) => new Actor(db, s, i, seed));
    this.poses = this.actors.map((a) => a.body.pose);
  }

  /** The raider goes first so that everyone holding him grips this frame's body. */
  update(raid: RaidView, dt: number): readonly Pose[] {
    const { actors, links } = this, n = Math.min(actors.length, raid.players.length);
    budget.searches = 2;
    let held = -1, leader = -1;
    for (let i = 0; i < n; i++) if (raid.players[i].raider) leader = i;
    for (let i = 0; i < n; i++) if (raid.players[i].act === 'struggle' || raid.players[i].act === 'pinned') held = i;
    if (held >= 0) arrange(raid, actors, held, dt); else for (let i = 0; i < n; i++) if (raid.players[i].act !== 'hold') { actors[i].role = null; actors[i].holds = -1; }
    links.update(raid, actors, n, leader, dt);
    if (leader >= 0) actors[leader].update(raid, raid.players[leader], actors, links, leader, dt);
    for (let i = 0; i < n; i++) if (i !== leader) actors[i].update(raid, raid.players[i], actors, links, leader, dt);
    return this.poses;
  }
}
