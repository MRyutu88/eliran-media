// Easing curves shared by the editor's timeline math (edit.js, effects.js). Input and output 0..1.
export const clamp01 = (x) => Math.min(1, Math.max(0, x));
export const smooth = (x) => x * x * (3 - 2 * x);
export const inOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
export const outCubic = (x) => 1 - Math.pow(1 - x, 3);
export const inCubic = (x) => x * x * x;
export const outBack = (x) => { const c = 1.6; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };
