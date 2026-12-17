import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Quaternion, Scene, Vector3 } from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { parse } from './lib/glb.mjs';
import { measure, restFrames, violations } from '../raid/src/anatomy.js';
import { movementClips, movementRig, movements } from '../raid/src/movement.js';
import { dressPlayer } from '../raid/src/courtKit.js';
import { correctiveRig, driveCorrectives } from '../raid/src/correctives.js';
import { outOfRange, posture, restPosture, soleHeight, STANCE_RANGES } from '../raid/src/posture.js';

const point = (b) => b.getWorldPosition(new Vector3());
const rotation = (b) => b.getWorldQuaternion(new Quaternion());
const sides = [
  ['l', 1],
  ['r', -1],
];
function setup(scene) {
  const root = clone(scene),
    bones = {};
  root.traverse((o) => {
    if (o.isBone) bones[o.name] = o;
  });
  const player = dressPlayer(root, '', 3); // largest leg contour
  const rig = movementRig(root, bones);
  return { root, bones, player, rig, rest: restFrames(root, bones), bind: restPosture(root, bones) };
}

for (const file of ['roster', 'roster-detail']) {
  const { scene } = await parse('studio/athlete/' + file + '.glb');
  for (const lead of ['l', 'r']) {
    test(file + ' ' + lead + ' lead · bend planes, palms, weight and contact across every cycle', () => {
      const { root, bones, player, rig, rest, bind } = setup(scene);
      for (const [name, motion] of Object.entries(movements)) {
        const { duration, gait, bout, ready, role } = motion;
        const n = Math.ceil(duration * 60),
          poles = {},
          anchors = {},
          contacts = { l: 0, r: 0 };
        let air = 0,
          minX = Infinity,
          maxX = -Infinity,
          first,
          previousTravel = 0;
        const pose = () => Object.values(bones).flatMap((b) => [...b.position, ...b.quaternion]);
        for (let i = 0; i <= n; i++) {
          const time = (duration * i) / n,
            msg = name + ' ' + time.toFixed(3);
          const travel = rig.sample(name, time, lead);
          const angles = measure(root, bones, rest);
          assert.deepEqual(violations(angles, 0.01), [], msg);
          const low = soleHeight(player.shoes);
          assert.ok(low > -0.002 && (gait?.running || low < 0.002), msg + ' sole ' + low);
          if (low > 0.01) air++;
          if (ready) assert.deepEqual(outOfRange(posture(root, bones, bind), STANCE_RANGES[role]), [], msg);
          if (i === 0) first = pose();
          if (i === n)
            assert.ok(
              pose().every((x, j) => Math.abs(first[j] - x) < 1e-5),
              msg + ' loop seam',
            );
          if (bout && (i === 1 || i === n)) assert.ok(travel - previousTravel < 0.0001, msg + ' still at rest');
          assert.ok(travel >= previousTravel - 1e-6, msg + ' travel');
          previousTravel = travel;
          const x = point(bones.pelvis).x;
          minX = Math.min(x, minX);
          maxX = Math.max(x, maxX);
          for (const [s, sign] of sides) {
            const p = (n) => point(bones[n + '_' + s]);
            const elbow = p('lowerarm'),
              wrist = p('hand');
            const u = elbow.clone().sub(p('upperarm')),
              f = wrist.clone().sub(elbow);
            const pole = u.cross(f).normalize().multiplyScalar(-sign);
            const hinge = new Vector3(0, 1, 0)
              .applyQuaternion(rest['upperarm_' + s].clone().invert())
              .applyQuaternion(rotation(bones['upperarm_' + s]));
            assert.ok(pole.dot(hinge) > 0.96, msg + ' wrong hinge ' + s);
            if (i) assert.ok(poles[s].dot(pole) > 0.97, msg + ' pole pop ' + s);
            poles[s] = pole;
            const palmAxis = p('middle_01').sub(wrist);
            const palm = palmAxis
              .clone()
              .cross(p('index_01').sub(p('pinky_01')))
              .normalize()
              .multiplyScalar(sign);
            assert.ok(f.angleTo(palmAxis) < 0.39, msg + ' wrist kink ' + s);
            if (name === 'idle') {
              assert.ok(palm.x * sign < -0.9, msg + ' palm out');
              assert.ok(p('middle_04_leaf').sub(p('middle_01')).dot(palm) > 0.02, msg + ' stiff fingers');
            }
            if (name === 'wave' && s === lead && time >= 1.05 && time <= 2.2) {
              assert.ok(palm.z > 0.8 && wrist.y > p('lowerarm').y + 0.2, msg + ' greeting');
            }
            if (gait) {
              const c = time / gait.period - (bout ? 0.5 : 0);
              const phase = (1 + c + (s === lead ? 0.5 : 0)) % 1;
              if (phase >= 0.11 && phase <= gait.support) {
                // Entire forefoot stays in court space through heel release.
                const ball = p('ball');
                ball.z += travel;
                anchors[s] ??= ball;
                assert.ok(anchors[s].distanceTo(ball) < 0.001, msg + ' sliding ' + s);
                contacts[s]++;
              } else anchors[s] = null;
              if (!bout && phase < 0.035) {
                // A runner can carry both wrists ahead of the landing foot.
                // Check the actual opposing swing of the elbows and wrists.
                const other = s === 'l' ? 'r' : 'l';
                assert.ok(point(bones['lowerarm_'+other]).z - elbow.z > .14, msg + ' elbow drive');
                assert.ok(point(bones['hand_'+other]).z - wrist.z > .16, msg + ' same-side arm swing');
                if (!gait.running) assert.ok(wrist.z < p('foot').z - .25, msg + ' walking reach');
              }
            }
          }
        }
        if (gait) assert.ok(contacts.l > 5 && contacts.r > 5 && air > 0 === !!gait.running, name + ' support');
        if (name === 'idle') assert.ok(maxX - minX > 0.075 && maxX - minX < 0.11);
        const again = () => {
          rig.sample(name, duration * 0.37, lead);
          return pose();
        };
        const saved = again();
        rig.sample('wave', 1.45, lead);
        assert.deepEqual(again(), saved, name + ' backwards seek');
      }
    });
  }

  test(file + ' · fingertips clear the posed shorts and thigh surface', () => {
    const { root, bones, player, rig } = setup(scene);
    const correct = correctiveRig(root, bones),
      mesh = player.face.body;
    const { position, skinIndex } = mesh.geometry.attributes;
    const hand = [],
      body = [];
    for (let i = 0; i < position.count; i++) {
      const n = mesh.skeleton.bones[skinIndex.getX(i)].name;
      if (/^(hand|thumb|index|middle|ring|pinky)_/.test(n)) hand.push(i);
      if (/^(pelvis|thigh|spine)/.test(n) && position.getY(i) > 0.56) body.push(i);
    }
    assert.ok(hand.length > 100 && body.length > 100);
    // Broad-phase proximity alarm. Check the weighted surfaces, including
    // correctives. A shared 8 mm cell catches clusters hidden from the front.
    const v = new Vector3();
    const cell = (i) => {
      mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).multiplyScalar(120).round();
      return v.x * 1e6 + v.y * 1e3 + v.z;
    };
    for (const [name, { duration }] of Object.entries(movements)) {
      for (let i = 0; i < 30; i++) {
        rig.sample(name, (duration * i) / 30, i % 2 ? 'l' : 'r');
        driveCorrectives(correct);
        const occupied = new Set(body.map(cell));
        assert.ok(hand.filter((id) => occupied.has(cell(id))).length < 4, name + ' sample ' + i);
      }
    }
  });

  test(file + ' · game mixer preserves the planted side, reach and gait cadence', async () => {
    const basics = movementClips(scene);
    const { rig, bones } = setup(scene);
    for (const path of ['raid', 'raidlab']) {
      const { Athletes } = await import('../' + path + '/src/athletes.js');
      const ath = new Athletes(new Scene(), 'pro', [{ teamColor: 0xffffff, teamAlt: 0xffffff }], {
        scene,
        clips: {},
        basics,
      });
      const r = ath.list[0],
        height = r.root.scale.y;
      const placement = { x: 0, z: 0, bodyYaw: Math.PI / 2 };
      for (const clip of ['idle', 'raidReady', 'coverReady', 'walk', 'run', 'walk', 'idle']) {
        const { gait, duration } = movements[clip];
        const stride = r.cur && movements[r.cur.getClip().name].gait;
        const phase = r.cur && r.cur.time / r.cur.getClip().duration;
        const speed = gait ? 2 : null;
        ath.play(0, { clip, metresPerSecond: speed });
        if (gait && stride) assert.ok(Math.abs(r.cur.time / duration - phase) < 1e-6);
        if (gait) assert.ok(Math.abs((r.cur.timeScale * gait.stride * height) / duration - speed) < 1e-5);
        for (let i = 0; i < 60; i++) {
          ath.update(0, 1 / 60, placement);
          const msg = path + ' ' + clip + ' ' + i;
          assert.deepEqual(violations(measure(r.root, r.bones, r.rest), 0.1), [], msg);
          if (i < 12) continue;
          rig.sample(clip, r.cur.time);
          for (const n of ['foot_l', 'foot_r', 'hand_l', 'hand_r']) {
            const drift = point(r.bones[n]).divideScalar(height).distanceTo(point(bones[n]));
            assert.ok(drift < 0.009, msg + ' ' + n + ' drift ' + drift);
          }
        }
      }
      ath.dispose();
    }
  });
}

test('walk extends through support and folds the knee in recovery on both sides', async () => {
  const { rig, bones } = setup((await parse('studio/athlete/roster.glb')).scene);
  for (const [side] of sides) {
    const knee = (phase) => {
      rig.sample('walk', ((phase + (side === 'r' ? 0.5 : 0)) % 1) * movements.walk.duration);
      const p = (n) => point(bones[n + '_' + side]);
      return p('calf').sub(p('thigh')).angleTo(p('foot').sub(p('calf'))) * 180 / Math.PI;
    };
    const strike = knee(0), load = knee(.1), support = knee(.27), recovery = knee(.75);
    assert.ok(strike < 17 && load > strike && load < 22, side + ' landing');
    assert.ok(support > 5 && support < load, side + ' support');
    assert.ok(recovery > 50 && recovery < 65, side + ' recovery');
  }
});

test('the ribs yield on landing and the shoulders bank through each stride', async () => {
  const { rig, bones } = setup((await parse('studio/athlete/roster.glb')).scene);
  const range = (values) => Math.max(...values) - Math.min(...values);
  for (const gait of ['walk', 'run']) {
    const bank = [],
      pitch = [],
      elbow = [];
    for (let i = 0; i < 48; i++) {
      rig.sample(gait, (movements[gait].duration * i) / 48);
      const l = point(bones.upperarm_l),
        r = point(bones.upperarm_r),
        e = point(bones.lowerarm_l);
      const torso = l
        .clone()
        .lerp(r, 0.5)
        .sub(point(bones.thigh_l).lerp(point(bones.thigh_r), 0.5));
      bank.push((Math.atan2(l.y - r.y, l.x - r.x) * 180) / Math.PI);
      pitch.push((Math.atan2(torso.z, torso.y) * 180) / Math.PI);
      elbow.push((e.clone().sub(l).angleTo(point(bones.hand_l).sub(e)) * 180) / Math.PI);
    }
    const run = gait === 'run';
    assert.ok(range(bank) > (run ? 8 : 5) && range(bank) < 13, gait + ' shoulder roll');
    assert.ok(range(elbow) > (run ? 22 : 8), gait + ' elbow follow-through');
    for (const foot of [0, 24])
      assert.ok(pitch[foot + 6] > pitch[foot + 20] + (run ? 3 : 1), gait + ' pitch at loading');
  }
});
