/** Small deterministic PRNG so every island looks the same on every visit. */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export type Rng = () => number;
export const range = (r: Rng, a: number, b: number) => a + (b - a) * r();
export const pick = <T>(r: Rng, arr: readonly T[]): T => arr[Math.floor(r() * arr.length)]!;

/** Smooth periodic outline: radius multiplier around a circle. */
export function outlineFn(r: Rng, wobble = 0.16) {
  const terms = [2, 3, 5].map((k) => ({
    k,
    a: (range(r, 0.3, 1) * wobble) / k ** 0.6,
    p: r() * Math.PI * 2,
  }));
  return (theta: number) => 1 + terms.reduce((s, t) => s + t.a * Math.sin(t.k * theta + t.p), 0);
}
