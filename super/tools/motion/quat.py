"""Vectorised quaternions, xyzw, last axis."""
import numpy as np


def mul(a, b):
    ax, ay, az, aw = np.moveaxis(np.asarray(a), -1, 0)
    bx, by, bz, bw = np.moveaxis(np.asarray(b), -1, 0)
    return np.stack([
        aw * bx + ax * bw + ay * bz - az * by,
        aw * by - ax * bz + ay * bw + az * bx,
        aw * bz + ax * by - ay * bx + az * bw,
        aw * bw - ax * bx - ay * by - az * bz], -1)


def inv(q):
    return np.asarray(q) * np.array([-1.0, -1, -1, 1])


def rot(q, v):
    q, v = np.asarray(q), np.asarray(v)
    u = q[..., :3]
    t = 2 * np.cross(u, v)
    return v + q[..., 3:] * t + np.cross(u, t)


def norm(q):
    return q / np.linalg.norm(q, axis=-1, keepdims=True)


def axis(ax, angle):
    angle = np.asarray(angle, float)[..., None] / 2
    ax = np.broadcast_to(np.asarray(ax, float), angle.shape[:-1] + (3,))
    return np.concatenate([ax * np.sin(angle), np.cos(angle)], -1)


def between(a, b):
    a = a / np.linalg.norm(a, axis=-1, keepdims=True)
    b = b / np.linalg.norm(b, axis=-1, keepdims=True)
    q = np.concatenate([np.cross(a, b), 1 + np.sum(a * b, -1, keepdims=True)], -1)
    return norm(np.where(q[..., 3:] < 1e-6, np.array([0, 1.0, 0, 0]), q))


def twist(q, ax):
    d = np.sum(q[..., :3] * ax, -1, keepdims=True)
    return norm(np.concatenate([d * ax, q[..., 3:] + 1e-12], -1))


def slerp(a, b, t):
    d = np.sum(a * b, -1, keepdims=True)
    b = np.where(d < 0, -b, b)
    d = np.clip(np.abs(d), 0, 1)
    th = np.arccos(d)
    s = np.sin(th)
    t = np.asarray(t, float)
    t = t[..., None] if t.ndim else t
    near = s < 1e-4
    s = np.where(near, 1, s)
    return norm(np.where(near, a + (b - a) * t, (np.sin((1 - t) * th) * a + np.sin(t * th) * b) / s))


def unroll(q):
    q = q.copy()
    d = np.sum(q[1:] * q[:-1], -1)
    q[1:] *= np.cumprod(np.where(d < 0, -1.0, 1.0), axis=0)[..., None]
    return q


def log(q):
    q = np.where(q[..., 3:] < 0, -q, q)
    n = np.linalg.norm(q[..., :3], axis=-1, keepdims=True)
    a = 2 * np.arctan2(n, q[..., 3:])
    return q[..., :3] * np.where(n < 1e-8, 2.0, a / np.maximum(n, 1e-8))


def exp(v):
    a = np.linalg.norm(v, axis=-1, keepdims=True)
    s = np.where(a < 1e-8, 0.5, np.sin(a / 2) / np.maximum(a, 1e-8))
    return np.concatenate([v * s, np.cos(a / 2)], -1)
