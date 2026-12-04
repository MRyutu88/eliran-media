// Brand tokens for the recording page (docs/rec/design.md): the one place in share_site/rec/ that holds the brand's
// colors. The source of truth is templates/brand.css (CLAUDE.md rule 6); tests/rec/node/tokens.test.mjs fails when a
// value here drifts from it. The page's CSS (rec.css) repeats the few it needs as custom properties, checked the same way.
// No imports: edit.js, layers.js and text.js read these without pulling in three.js (so they run under node tests).

// templates/brand.css :root
export const BRAND = {
  raspberry: "#E8456B", plum: "#5B2140", ink: "#16101C", peach: "#F6B48A", cream: "#FFF6EE", hot: "#FFD23F",
  // the category palette ("חוף בשקיעה"), used here as accent colors
  animation: "#3DD9C9", art: "#C77DFF", gaming: "#A6E35A", videos: "#FF8FCF",
};
// The page's own dark plum: the default clip background (darker than brand plum so Eliran stands out).
export const BG = "#3b1830";
// Green for keying in an editor (not a brand color; kept exact in the render).
export const KEY_GREEN = "#00B140";

// Background colors in the editor, by name (the order is the order of the chips).
export const BG_COLORS = [
  { name: "סגול כהה", color: BG }, { name: "שזיף", color: BRAND.plum }, { name: "דיו", color: BRAND.ink },
  { name: "פטל", color: BRAND.raspberry }, { name: "אפרסק", color: BRAND.peach }, { name: "קרם", color: BRAND.cream },
  { name: "צהוב", color: BRAND.hot }, { name: "טורקיז", color: BRAND.animation }, { name: "סגול", color: BRAND.art },
  { name: "ירוק ליים", color: BRAND.gaming }, { name: "ורוד", color: BRAND.videos }, { name: "ירוק מפתח", color: KEY_GREEN },
];
// Text colors in the editor.
export const TEXT_COLORS = [
  { name: "קרם", color: BRAND.cream }, { name: "צהוב", color: BRAND.hot }, { name: "פטל", color: BRAND.raspberry },
  { name: "ורוד", color: BRAND.videos }, { name: "טורקיז", color: BRAND.animation }, { name: "ירוק ליים", color: BRAND.gaming },
  { name: "סגול", color: BRAND.art }, { name: "אפרסק", color: BRAND.peach }, { name: "דיו", color: BRAND.ink },
  { name: "לבן", color: "#FFFFFF" },
];

// The editor's strip blocks (editor_*.js): one color per strip, from the palette. camStart = the opening camera block.
export const STRIP = { camStart: "#8f63c2", camera: BRAND.art, effects: BRAND.videos, media: BRAND.animation };

// Is a color light (dark text on it) or dark (light text on it)?
export const light = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); return r * 0.3 + g * 0.59 + b * 0.11 > 150; };
