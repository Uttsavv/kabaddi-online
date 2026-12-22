"""Builds the surroundings of a ground from tiles of one picture, bakes the light on them and writes what super/src/stage/place.ts reads."""
import json, os, struct, numpy as np, bpy
from mathutils import Vector

SCALE = 400
LIT, LOOSE, GLOW, SKY = 255, 205, 128, 0
to = lambda v: np.stack([v[..., 0], -v[..., 2], v[..., 1]], -1)
unit = lambda v: np.asarray(v, float) / np.linalg.norm(v)


class Build:
    def __init__(self, cells, seed=1): self.cells, self.r, self.v, self.uv, self.f, self.kind, self.given, self.n, self.seats, self.cast = json.load(open(cells)), np.random.default_rng(seed), [], [], [], [], [], 0, [], []

    def grid(self, o, eu, ev, cell, nu=1, nv=1, crop=(0, 0, 1, 1), kind=LIT, light=None, flip=False):
        """A flat patch from corner `o` along two edges, one picture across it."""
        o, eu, ev = (np.array(q, float) for q in (o, eu, ev)); a, b, c, d = self.cells[cell]; u0, v0, u1, v1 = crop
        U, V = np.meshgrid(np.linspace(0, 1, nu + 1), np.linspace(0, 1, nv + 1)); P = o + U[..., None] * eu + V[..., None] * ev; T = 1 - U if flip else U
        self.mesh(P.reshape(-1, 3), np.stack([a + (c - a) * (u0 + (u1 - u0) * T), b + (d - b) * (v0 + (v1 - v0) * V)], -1).reshape(-1, 2), self.lattice(nu + 1, nv + 1), kind, light)

    @staticmethod
    def lattice(nu, nv): i = (np.arange(nv - 1)[:, None] * nu + np.arange(nu - 1)).ravel(); return np.concatenate([np.stack([i, i + 1, i + nu + 1], 1), np.stack([i, i + nu + 1, i + nu], 1)])

    def mesh(self, P, UV, F, kind=LIT, light=None):
        P = np.asarray(P, float); self.v.append(P); self.uv.append(np.asarray(UV, float)); self.f.append(np.asarray(F) + self.n); self.kind.append(np.full(len(P), kind)); self.given.append(np.full((len(P), 3), np.nan) if light is None else np.broadcast_to(light, (len(P), 3))); self.n += len(P)

    def wall(self, o, eu, w, h, cell, tall=3., wide=3., fine=1.5, up=(0, 1, 0), v0=0.):
        """A surface covered with repeats of a tile that is `wide` by `tall` metres."""
        o, eu, up = np.array(o, float), unit(eu), np.array(up, float); x = 0; k = int(self.r.integers(0, 2))
        while x < w - 1e-6:
            dw = min(wide, w - x); y = 0
            while y < h - 1e-6:
                dh = min(tall * (1 - (v0 if y == 0 else 0)), h - y); s = v0 if y == 0 else 0; self.grid(o + eu * x + up * y, eu * dw, up * dh, cell, max(1, round(dw / fine)), max(1, round(dh / fine)), (0, s, dw / wide, s + dh / tall), flip=k % 2); y += dh
            x += dw; k += 1

    def box(self, c, s, cell, yaw=0., sides='xXzZy', metres=1.):
        """`c` is the middle of the bottom."""
        c, (w, h, d) = np.array(c, float), s; ex, ez = np.array([np.cos(yaw), 0, -np.sin(yaw)]), np.array([np.sin(yaw), 0, np.cos(yaw)]); crop = lambda a, b: (0, 0, min(1, a / metres), min(1, b / metres)); U = np.array([0, h, 0.])
        for k, o, e, l in (('Z', -ex * w + ez * d, ex * w, w), ('z', ex * w - ez * d, -ex * w, w), ('X', ex * w + ez * d, -ez * d, d), ('x', -ex * w - ez * d, ez * d, d)):
            if k in sides: self.grid(c + o / 2, e, U, cell, crop=crop(l, h))
        if 'y' in sides: self.grid(c + U + (-ex * w + ez * d) / 2, ex * w, -ez * d, cell, crop=crop(w, d))

    def tube(self, pts, radii, cell, n=6, metres=1., crop=(0, 0, 1, 1)):
        pts = np.array(pts, float); a, b, c, d = self.cells[cell]; rows, uv, L = [], [], 0; t = np.linspace(0, 2 * np.pi, n + 1); u0, v0, u1, v1 = crop
        for i, p in enumerate(pts):
            q = pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]; q /= np.linalg.norm(q); s = np.cross(q, [.31, .2, .93] if abs(q[1]) > .7 else [0, 1, 0]); s /= np.linalg.norm(s); w = np.cross(q, s)
            rows.append(p + radii[i] * (np.cos(t)[:, None] * s + np.sin(t)[:, None] * w)); L += np.linalg.norm(p - pts[i - 1]) if i else 0; k = (L / metres) % 2; k = 2 - k if k > 1 else k
            uv.append(np.stack([a + (c - a) * (u0 + (u1 - u0) * t / (2 * np.pi)), np.full(n + 1, b + (d - b) * (v0 + (v1 - v0) * k))], 1))
        self.mesh(np.concatenate(rows), np.concatenate(uv), self.lattice(n + 1, len(pts)))

    def disc(self, c, axis, r, cell, n=14, light=None):
        axis = unit(axis); s = unit(np.cross(axis, [0, 1, .01])); w = np.cross(axis, s); t = np.linspace(0, 2 * np.pi, n + 1)[:-1]; a, b, e, d = self.cells[cell]; k = np.concatenate([[[0, 0]], np.stack([np.cos(t), np.sin(t)], 1)])
        self.mesh(np.array(c, float) + r * (k[:, :1] * s + k[:, 1:] * w), np.stack([(a + e) / 2 + (e - a) / 2 * k[:, 0], (b + d) / 2 + (d - b) / 2 * k[:, 1]], 1), [[0, i + 1, (i + 1) % n + 1] for i in range(n)], light=light)

    def scene(self, picture):
        """The whole place as one mesh in an empty scene, coloured by its picture so that light bounces in the right colours."""
        bpy.ops.wm.read_factory_settings(use_empty=True); self.V, self.UV, self.F, self.K, self.G = (np.concatenate(q) for q in (self.v, self.uv, self.f, self.kind, self.given)); solid = self.F[self.K[self.F[:, 0]] >= LOOSE]
        me = bpy.data.meshes.new('place'); me.from_pydata(to(self.V), [], solid.tolist()); me.uv_layers.new(name='uv').data.foreach_set('uv', self.UV[solid].astype(np.float32).ravel()); me.color_attributes.new('bake', 'FLOAT_COLOR', 'CORNER')
        m = bpy.data.materials.new('m'); m.use_nodes = True; t = m.node_tree; t.nodes.clear(); N = t.nodes.new; i = N('ShaderNodeTexImage'); i.image = bpy.data.images.load(os.path.abspath(picture)); i.image.colorspace_settings.name = 'Non-Color'; i.image.alpha_mode = 'CHANNEL_PACKED'
        g = N('ShaderNodeGamma'); g.inputs[1].default_value = 2; d = N('ShaderNodeBsdfDiffuse'); h = N('ShaderNodeBsdfTransparent'); x = N('ShaderNodeMixShader'); o = N('ShaderNodeOutputMaterial'); k = N('ShaderNodeMath'); k.operation = 'GREATER_THAN'; k.inputs[1].default_value = .45
        for a, b in ((i.outputs[0], g.inputs[0]), (g.outputs[0], d.inputs[0]), (i.outputs[1], k.inputs[0]), (k.outputs[0], x.inputs[0]), (h.outputs[0], x.inputs[1]), (d.outputs[0], x.inputs[2]), (x.outputs[0], o.inputs[0])): t.links.new(a, b)
        me.materials.append(m); self.ob = bpy.data.objects.new('place', me); bpy.context.collection.objects.link(self.ob); self.solid = solid
        sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.max_bounces = 4; sc.cycles.transparent_max_bounces = 24; sc.world = bpy.data.worlds.new('w'); sc.world.use_nodes = True; return sc

    @staticmethod
    def sun(d, energy, colour, angle=.012):
        l = bpy.data.lights.new('sun', 'SUN'); l.energy, l.angle, l.color = energy, angle, colour; o = bpy.data.objects.new('sun', l); o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = Vector(to(np.array(d, float))).to_track_quat('Z', 'Y'); bpy.context.collection.objects.link(o); return o

    @staticmethod
    def panel(c, eu, ev, energy, colour):
        c, eu, ev = (np.array(q, float) for q in (c, eu, ev)); me = bpy.data.meshes.new('p'); me.from_pydata(to(np.array([c - eu - ev, c + eu - ev, c + eu + ev, c - eu + ev]) + 0.), [], [[0, 1, 2, 3]]); m = bpy.data.materials.new('p'); m.use_nodes = True; t = m.node_tree; t.nodes.clear(); e = t.nodes.new('ShaderNodeEmission'); o = t.nodes.new('ShaderNodeOutputMaterial'); e.inputs[0].default_value = (*colour, 1); e.inputs[1].default_value = energy; t.links.new(e.outputs[0], o.inputs[0]); me.materials.append(m); ob = bpy.data.objects.new('p', me); bpy.context.collection.objects.link(ob); return ob

    @staticmethod
    def world(colour, strength): b = bpy.context.scene.world.node_tree.nodes['Background']; b.inputs[0].default_value = (*colour, 1); b.inputs[1].default_value = strength

    def light(self, samples=160):
        """Light arriving at every vertex, over pi."""
        sc = bpy.context.scene; sc.cycles.samples = samples; bpy.ops.object.select_all(action='DESELECT'); bpy.context.view_layer.objects.active = self.ob; self.ob.select_set(True); me = self.ob.data; me.color_attributes.active_color = me.color_attributes['bake']
        bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, target='VERTEX_COLORS'); c = np.zeros(len(me.loops) * 4, np.float32); me.color_attributes['bake'].data.foreach_get('color', c); s, n = np.zeros((len(self.V), 3)), np.zeros(len(self.V)); i = self.solid.ravel(); np.add.at(s, i, c.reshape(-1, 4)[:, :3]); np.add.at(n, i, 1); return s / np.maximum(n, 1)[:, None]

    @staticmethod
    def floor(half, size, passes):
        """Pictures of the light on the ground, one per (settings, filter) pair."""
        x, z = half; me = bpy.data.meshes.new('g'); me.from_pydata(to(np.array([[-x, 0, z], [x, 0, z], [x, 0, -z], [-x, 0, -z]], float)), [], [[0, 1, 2, 3]]); me.uv_layers.new(name='u').data.foreach_set('uv', [0, 0, 1, 0, 1, 1, 0, 1]); ob = bpy.data.objects.new('g', me); bpy.context.collection.objects.link(ob); im = bpy.data.images.new('g', size, size, float_buffer=True)
        m = bpy.data.materials.new('g'); m.use_nodes = True; t = m.node_tree; t.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.22, .13, .08, 1); i = t.nodes.new('ShaderNodeTexImage'); i.image = im; t.nodes.active = i; me.materials.append(m); bpy.ops.object.select_all(action='DESELECT'); bpy.context.view_layer.objects.active = ob; ob.select_set(True); out = []
        for setup, kinds, spp in passes: setup(); bpy.context.scene.cycles.samples = spp; bpy.ops.object.bake(type='DIFFUSE', pass_filter=kinds, target='IMAGE_TEXTURES', margin=0); a = np.zeros(size * size * 4, np.float32); im.pixels.foreach_get(a); out.append(a.reshape(size, size, 4)[::-1, :, :3].copy())
        return ob, out

    def write(self, path, light, gain):
        """Sixteen bytes of counts, then positions, places in the picture, light, triangles and seats."""
        L = np.where(np.isnan(self.G), light, self.G); q = np.concatenate([np.clip(np.sqrt(np.clip(L / gain, 0, 1)) * 255 + .5, 0, 255), self.K[:, None]], 1).astype(np.uint8); P = np.round(self.V * SCALE).astype(np.int16); assert abs(self.V).max() * SCALE < 32767; T = np.round(np.clip(self.UV, 0, 1) * 65535).astype(np.uint16)
        _, first, back = np.unique(np.concatenate([P.astype(np.int64), T, q // 6], 1), axis=0, return_index=True, return_inverse=True); order = np.argsort(first); rank = np.empty_like(order); rank[order] = np.arange(len(order)); keep = first[order]; F = rank[back.ravel()][self.F]; n = len(keep); assert n < 65536, n
        S = np.round(np.array(self.seats) * [SCALE, SCALE, SCALE, 1]).astype(np.int16); pad = lambda b: b + b'\0' * (-len(b) % 4)
        with open(path, 'wb') as f: f.write(struct.pack('<4I', n, len(F) * 3, len(S), 0)); [f.write(pad(b)) for b in (P[keep].tobytes(), T[keep].tobytes(), q[keep].tobytes(), F.astype(np.uint16).tobytes(), S.tobytes())]
        print(os.path.basename(path), n, 'points', len(F), 'triangles', len(S), 'people', os.path.getsize(path), 'bytes')
