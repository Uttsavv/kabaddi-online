import { DefaultLoadingManager } from 'three';

type Index = Record<string, readonly [start: number, length: number]>;
const TYPES: Record<string, string> = { webp: 'image/webp', mp3: 'audio/mpeg', json: 'application/json', wasm: 'application/wasm' };

/** All assets travel as one file. Afterwards every `assets/...` request is answered from it. */
export async function openPack(url: string, size: number, progress: (share: number) => void): Promise<void> {
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`${url}: ${response.status}`);
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let got = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    progress(Math.min(1, got / size));
  }
  const data = await new Blob(parts).arrayBuffer();
  const head = new DataView(data).getUint32(0, true);
  const index = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, head))) as Index;
  const find = (path: string): Blob | null => {
    const at = index[path.replace(/^.*?assets\//, '')];
    return at ? new Blob([new Uint8Array(data, 4 + head + at[0], at[1])], { type: TYPES[path.split('.').pop() ?? ''] ?? 'application/octet-stream' }) : null;
  };
  const net = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const blob = typeof input === 'string' && input.includes('assets/') ? find(input) : null;
    return blob ? new Response(blob) : net(input, init);
  };
  const urls = new Map<string, string>();
  DefaultLoadingManager.setURLModifier((path) => {
    if (!path.includes('assets/')) return path;
    const known = urls.get(path) ?? (() => { const b = find(path); return b ? URL.createObjectURL(b) : path; })();
    urls.set(path, known);
    return known;
  });
}
