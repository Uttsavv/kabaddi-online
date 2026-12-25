/** Stands in for `fetch` inside every version, whose files travel as one: a byte count, an index of [offset, size] by name, then the files. */
type Pack = { bytes: ArrayBuffer; files: Record<string, readonly [number, number]> };
const packs = new Map<string, Promise<Pack>>();

async function open(dir: string): Promise<Pack> {
  const r = await globalThis.fetch(`${dir}/all.bin`);
  if (!r.ok) throw new Error(`${dir}: ${r.status}`);
  const whole = await r.arrayBuffer(), start = 4 + new DataView(whole).getUint32(0, true);
  return { bytes: whole.slice(start), files: JSON.parse(new TextDecoder().decode(new Uint8Array(whole, 4, start - 4))) as Pack['files'] };
}

export async function fetch(url: string): Promise<Response> {
  const cut = url.lastIndexOf('/'), dir = url.slice(0, cut), pack = packs.get(dir) ?? open(dir);
  packs.set(dir, pack);
  const { bytes, files } = await pack, at = files[url.slice(cut + 1)];
  return at ? new Response(bytes.slice(at[0], at[0] + at[1])) : new Response(null, { status: 404 });
}
