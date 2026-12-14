export const GROUPS = [
  { id: 'chars', name: 'Characters', dot: 'g' },
  { id: 'base', name: 'Stances and footwork', dot: '' },
  { id: 'raid', name: 'Raiding moves', dot: '' },
  { id: 'def', name: 'Defending moves', dot: 'd' },
  { id: 'fall', name: 'Falls and reactions', dot: 'x' },
  { id: 'cel', name: 'Celebrations', dot: 'c' },
  { id: 'game', name: 'As the game plays it today', dot: 'x' },
  { id: 'mocap', name: 'Real mocap (motion capture)', dot: 'g' },
  { id: 'lab', name: 'Blend lab', dot: 'g' },
];
export const KITS = [
  { name: 'Coastal Cobras (orange)', c: '#ff7a1a', alt: '#1b1b2a' },
  { name: 'Highland Hawks (blue)', c: '#2f7bff', alt: '#f2f2f2' },
  { name: 'Desert Rhinos (yellow)', c: '#f5c542', alt: '#1f6b3a' },
  { name: 'Monsoon Mantas (pink)', c: '#ff5fa2', alt: '#7fd3ff' },
  { name: 'Iron Bulls (red)', c: '#d8263a', alt: '#1a2a6c' },
];
// [height, width] scale
export const BUILDS = {
  tall: { role: 'R', name: 'Tall reacher (long limbs, upright)', s: [1.05, 0.95] },
  dodger: { role: 'R', name: 'Low dodger (compact, quick)', s: [0.95, 1.0] },
  power: { role: 'R', name: 'Power raider (thick chest, thighs)', s: [1.0, 1.1] },
  corner: { role: 'D', name: 'Corner (strongest grip)', s: [1.0, 1.1] },
  cover: { role: 'D', name: 'Cover (quick, dives)', s: [1.0, 1.0] },
};
export const LOOKS = {
  prime: { name: 'Broadcast', mat: 'prime', outline: false, bg: '#12151c', floor: '#2a4c9e', hemi: 1.1, sun: 2.2, grid: 0.06, tone: true },
  spike: { name: 'Anime gym', mat: 'spike', outline: true, bg: '#f3eadb', floor: '#d9a066', hemi: 1.6, sun: 1.6, grid: 0.05, tone: false },
  neon: { name: 'Neon', mat: 'neon', outline: false, bg: '#06040f', floor: '#0d0a24', floorE: '#05030f', hemi: 0.9, sun: 1.0, grid: 0.25, tone: false },
};
export function rawMove(clip, dur) {
  return { id: 'clip-' + clip.toLowerCase().replace(/_/g, '-'), name: clip.replace(/_/g, ' '), group: 'clip', dur: Math.max(0.6, dur), cam: 'tq', src: 'mocap clip, as shipped',
    real: 'The raw clip on its own, in place, with no kabaddi changes.', actors: [{ name: 'Player', team: 0, seq: [[0, clip]] }] };
}
