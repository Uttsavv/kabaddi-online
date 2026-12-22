export const files = {};
export async function unpack([index, text], progress) {
  const zip = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  progress(0.3);
  const all = await new Response(new Blob([zip]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  for (const k in index) files[k] = all.slice(index[k][0], index[k][0] + index[k][1]);
  progress(0.55);
}
