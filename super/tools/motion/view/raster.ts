import { deflateSync } from 'node:zlib';

export interface Camera { eye: readonly number[]; at: readonly number[]; fov: number }

type V3 = readonly number[];
const sub = (a: V3, b: V3) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

const LIGHT = norm([-0.45, 1, -0.35]);
const CELL = 0.02;
const GRID = 1000;

export interface Ball { x: number; y: number; z: number; r: number; color: number }


export class Image {
  readonly rgb: Uint8Array;
  readonly width: number;
  readonly height: number;
  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.rgb = new Uint8Array(width * height * 3).fill(24);
  }
  png(): Buffer {
    const raw = Buffer.alloc((this.width * 3 + 1) * this.height);
    for (let y = 0; y < this.height; y++) {
      raw.set(this.rgb.subarray(y * this.width * 3, (y + 1) * this.width * 3), y * (this.width * 3 + 1) + 1);
    }
    const table = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
    const chunk = (type: string, data: Buffer) => {
      const body = Buffer.concat([Buffer.from(type), data]);
      let c = 0xffffffff;
      for (const b of body) c = table[(c ^ b) & 255] ^ (c >>> 8);
      const out = Buffer.alloc(body.length + 8);
      out.writeUInt32BE(data.length, 0);
      body.copy(out, 4);
      out.writeUInt32BE((c ^ 0xffffffff) >>> 0, body.length + 4);
      return out;
    };
    const head = Buffer.alloc(13);
    head.writeUInt32BE(this.width, 0);
    head.writeUInt32BE(this.height, 4);
    head[8] = 8;
    head[9] = 2;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  }
  text(s: string, x: number, y: number, scale = 2) {
    for (const ch of s) {
      const g = FONT[ch.toUpperCase()] ?? FONT['?'];
      for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) if ((g[r] >> (2 - c)) & 1) {
        for (let i = 0; i < scale; i++) for (let j = 0; j < scale; j++) {
          const px = x + c * scale + i, py = y + r * scale + j;
          if (px < this.width && py < this.height) this.rgb.fill(255, (py * this.width + px) * 3, (py * this.width + px) * 3 + 3);
        }
      }
      x += 4 * scale;
    }
  }
}

const FONT: Record<string, number[]> = {};
const rows = 'A25755 B65656 C34443 D65556 E74647 F74644 G34553 H55755 I72227 J11152 K55655 L44447 M57755 N65555 O25552 P65644 Q25573 R65655 S34216 T72222 U55557 V55552 W55775 X55255 Y55222 Z71247 025552 126227 261247 361216 455711 574616 634652 771222 825252 925316 .00002 -00700 _00007 /11244 +02720 :02020 ?71202 =07070'.split(' ');
for (const r of rows) FONT[r[0]] = [...r.slice(1)].map(Number);
FONT[' '] = [0, 0, 0, 0, 0];

export function render(img: Image, ox: number, oy: number, w: number, h: number, cam: Camera, balls: readonly Ball[]) {
  const f = norm(sub(cam.at, cam.eye));
  const r = norm(cross(f, [0, 1, 0]));
  const u = cross(r, f);
  const k = h / 2 / Math.tan((cam.fov * Math.PI) / 360);
  const depth = new Float32Array(w * h).fill(1e9);
  const put = (i: number, cr: number, cg: number, cb: number) => {
    const p = ((oy + Math.floor(i / w)) * img.width + ox + (i % w)) * 3;
    img.rgb[p] = Math.min(255, cr);
    img.rgb[p + 1] = Math.min(255, cg);
    img.rgb[p + 2] = Math.min(255, cb);
  };
  const shade = new Float32Array(GRID * GRID);
  const gx = cam.at[0] - (GRID * CELL) / 2, gz = cam.at[2] - (GRID * CELL) / 2;
  const splat = (x: number, z: number, rad: number, a: number) => {
    const x0 = Math.max(0, Math.floor((x - rad - gx) / CELL)), x1 = Math.min(GRID - 1, Math.ceil((x + rad - gx) / CELL));
    const z0 = Math.max(0, Math.floor((z - rad - gz) / CELL)), z1 = Math.min(GRID - 1, Math.ceil((z + rad - gz) / CELL));
    for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) {
      const d = Math.hypot(gx + i * CELL - x, gz + j * CELL - z) / rad;
      if (d < 1) shade[j * GRID + i] = Math.max(shade[j * GRID + i], a * Math.min(1, (1 - d) * 3));
    }
  };
  for (const b of balls) {
    splat(b.x - (LIGHT[0] / LIGHT[1]) * b.y, b.z - (LIGHT[2] / LIGHT[1]) * b.y, b.r * 1.1, 0.5);
    const lift = b.y - b.r;
    if (lift < 0.12) splat(b.x, b.z, b.r * 1.5, 0.75 * (1 - Math.max(0, lift) / 0.12));
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const a = (x - w / 2) / k, c = (h / 2 - y) / k;
    const dx = f[0] + r[0] * a + u[0] * c, dy = f[1] + r[1] * a + u[1] * c, dz = f[2] + r[2] * a + u[2] * c;
    const i = y * w + x;
    if (dy > -0.01) { put(i, 34, 36, 46); continue; }
    const t = -cam.eye[1] / dy;
    const X = cam.eye[0] + dx * t, Z = cam.eye[2] + dz * t;
    depth[i] = t;
    const lw = Math.max(0.012, t * 0.0022);
    const line = Math.abs(X - Math.round(X)) < lw || Math.abs(Z - Math.round(Z)) < lw;
    const mid = Math.abs(X) < lw * 2.5;
    const cx = Math.floor((X - gx) / CELL), cz = Math.floor((Z - gz) / CELL);
    const s = cx >= 0 && cz >= 0 && cx < GRID && cz < GRID ? 1 - shade[cz * GRID + cx] : 1;
    const base = mid ? 235 : line ? 122 : 96;
    put(i, base * 0.95 * s, base * s, base * 1.2 * s);
  }
  for (const b of balls) {
    const d = sub([b.x, b.y, b.z], cam.eye);
    const cz = dot(d, f);
    if (cz < 0.15) continue;
    const sx = w / 2 + (dot(d, r) / cz) * k, sy = h / 2 - (dot(d, u) / cz) * k, sr = (b.r / cz) * k;
    const cr = (b.color >> 16) & 255, cg = (b.color >> 8) & 255, cb = b.color & 255;
    const y1 = Math.min(h - 1, Math.ceil(sy + sr)), x1 = Math.min(w - 1, Math.ceil(sx + sr));
    for (let y = Math.max(0, Math.floor(sy - sr)); y <= y1; y++) for (let x = Math.max(0, Math.floor(sx - sr)); x <= x1; x++) {
      const nx = (x - sx) / sr, ny = (sy - y) / sr, q = 1 - nx * nx - ny * ny;
      if (q < 0) continue;
      const nz = Math.sqrt(q), z = cz - nz * b.r, i = y * w + x;
      if (z >= depth[i]) continue;
      depth[i] = z;
      const n = [r[0] * nx + u[0] * ny - f[0] * nz, r[1] * nx + u[1] * ny - f[1] * nz, r[2] * nx + u[2] * ny - f[2] * nz];
      const l = 0.32 + 0.16 * n[1] + 0.68 * Math.max(0, dot(n, LIGHT)) + 0.2 * Math.pow(1 - nz, 3);
      put(i, cr * l, cg * l, cb * l);
    }
  }
}
