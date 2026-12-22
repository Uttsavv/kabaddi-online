// The 3D side of a match: venue, athletes, cameras and effects, drawn from whatever the session says is happening.
import { Frustum, Matrix4, Scene } from 'three';
import { createPipeline } from '../../raid/src/render.js';
import S from './engine/engine.js';
import { Actors, lerpAngle } from './body/actors.js';
import { Camera } from './world/camera.js';
import { Fx } from './world/fx.js';
import { Venue } from './world/venue.js';

const REPLAY = 210;
const frustum = new Frustum(), pv = new Matrix4();
const blank = () => Array.from({ length: 14 }, () => ({ x: 0, z: 0, vx: 0, vz: 0, yaw: 0 }));

export class Stage {
  constructor(canvas, touch) {
    this.pipe = createPipeline(canvas, { touch });
    this.scene = new Scene();
    this.cam = new Camera();
    this.view = blank();
    this.canvas = canvas;
    addEventListener('resize', () => this.resize());
    this.resize();
  }
  resize() {
    this.pipe.resize();
    this.cam.aspect = (this.canvas.clientWidth || innerWidth) / (this.canvas.clientHeight || innerHeight);
    if (this.fx) this.fx.bits.view.value = this.canvas.height;
  }
  setVenue(key) {
    if (this.venue?.key === key) return;
    this.venue?.dispose(); this.fx?.dispose();
    this.venue = new Venue(this.scene, key, this.pipe);
    this.fx = new Fx(this.scene, this.venue);
    this.resize();
  }
  dress(roster, looks) {
    this.actors?.dispose();
    this.actors = new Actors(this.scene, roster, looks);
    this.pipe.castShadows(this.scene);
    this.cam.cut = true;
    this.tape = []; this.replay = null; this.back = null;
  }
  /** Where everybody is drawn: between the last two ticks. `off` hides corrections from the server until they fade. */
  blend(prev, next, k, off) {
    const nh = S.head.length, np = S.player.length;
    this.at ??= Object.fromEntries(['x', 'z', 'vx', 'vz', 'yaw'].map((n) => [n, S.player.indexOf(n)]));
    const c = this.at;
    for (let i = 0; i < 14; i++) {
      const o = nh + i * np, v = this.view[i], far = Math.hypot(next[o + c.x] - prev[o + c.x], next[o + c.z] - prev[o + c.z]) > 1;
      const u = far ? 1 : k;
      for (const n of ['x', 'z', 'vx', 'vz']) v[n] = prev[o + c[n]] + (next[o + c[n]] - prev[o + c[n]]) * u;
      v.yaw = lerpAngle(prev[o + c.yaw], next[o + c.yaw], u);
      if (off) { v.x += off[i].x; v.z += off[i].z; v.yaw += off[i].yaw; }
    }
  }
  record(raw) {
    this.tape.push(raw);
    if (this.tape.length > REPLAY) this.tape.shift();
  }
  startReplay() {
    if (this.tape.length < 60) return false;
    this.replay = { rows: this.tape.slice(), at: 0, side: Math.random() < 0.5 ? 1 : -1 };
    this.fresh();
    return true;
  }
  stopReplay() { if (this.replay) { this.replay = null; this.fresh(); } }
  fresh() { this.cam.cut = true; for (const a of this.actors.list) a.body.fresh = true; }

  shot(match, me, t) {
    const { h, players } = match, cam = this.cam, r = players[h.raider], view = this.view;
    if (this.replay) return cam.replay(r ? view[r.id] : { x: 0, z: 0 }, this.replay.side, t);
    if (h.phase === 'intro') return cam.intro(h.pt);
    if (h.phase === 'over' || h.phase === 'half') { const star = players.find((p) => p.team === h.winner && p.st === 'cheer'); return h.phase === 'over' && star ? cam.hero(star, h.pt, 1) : cam.wide({ x: 0, z: 0 }, t); }
    if (h.phase === 'result' && h.pt > 0.7) {
      const star = players[h.star >= 0 ? h.star : h.loser];
      return star ? cam.hero(star, h.pt, star.id % 2 ? 1 : -1) : cam.wide(r ? view[r.id] : { x: 0, z: 0 }, t);
    }
    if (!r) return cam.wide({ x: 0, z: 0 }, t);
    if (me && me.team !== h.att && !me.out) return cam.defend(view, h, me, r);
    if (me && me.team === h.att) return cam.raid(view, h, players, r, me.id === r.id ? 0 : 0.9);
    return cam.wide(view[r.id], t);
  }

  draw(match, me, target, dt, frameMs, guides = true) {
    const { cam, actors } = this;
    let shown = dt;
    if (this.replay) {
      const R = this.replay, rows = R.rows;
      R.at += dt * 60 * (R.at > rows.length - 75 ? 0.4 : 0.8);
      const i = Math.floor(R.at);
      if (i >= rows.length - 1) this.stopReplay(); else {
        match = this.film ??= Object.create(Object.getPrototypeOf(match), { h: { value: {} }, players: { value: match.players.map((p) => ({ id: p.id, team: p.team, slot: p.slot })) } });
        match.show(rows[i]);
        this.blend(rows[i], rows[i + 1], R.at - i);
        shown = dt * (R.at > rows.length - 75 ? 0.4 : 0.8);
        me = null; guides = false;
      }
    }
    cam.dt = dt;
    actors.update(match, this.view, shown);
    const lens = this.shot(match, me, cam.time);
    cam.settle(lens, dt, this.replay ? 9 : match.h.phase === 'raid' ? 7 : 3.4);
    this.scene.updateMatrixWorld();
    frustum.setFromProjectionMatrix(pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    for (const a of actors.list) a.show(frustum, Math.hypot(a.body.x - cam.position.x, a.body.z - cam.position.z));
    actors.faces(match, dt, cam);
    this.fx.update(dt, match, this.view, actors, me, target, guides);
    this.venue.update(cam.time, this.noise ?? 0.3);
    this.pipe.render(this.scene, cam, frameMs);
  }
}
