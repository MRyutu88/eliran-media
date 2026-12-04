// Editor strip "תמונות" (docs/rec/media.md, "Images"): pictures that pop up for a while, in front of or behind Eliran.
import { STRIP, BRAND } from "./tokens.js";
import { newId } from "./edit.js";
import { ANIMS, SLIDE_DIRS, SPOTS, shownAt } from "./layers.js";

export default {
  key: "media", name: "תמונות", add: { id: "ed-add-img", text: "+ תמונה" },
  list: (edit) => edit.media,
  canvas: true, // drawn on the preview: tap / drag / pinch there too
  showAt: shownAt, // selecting it moves the playhead to where it is fully shown
  blocks(E) {
    const S = E.S;
    return S.edit.media.map((m) => ({ id: m.id, t: m.t, w: m.dur, bg: STRIP.media, fg: BRAND.ink, thumb: m.img,
      label: !S.bmp.get(m.img) ? "⚠ חסרה" : m.layer === "back" ? "🖼 מאחור" : "🖼" }));
  },
  async onAdd(E) {
    const S = E.S;
    E.pause();
    const t = Math.round(Math.min(S.tv, Math.max(0, S.dur - 500)));
    const got = await E.media.pickImage();
    if (!got || E.S !== S) return;
    const bmp = S.bmp.get(got.id), before = E.snap();
    // as wide as 60% of the frame, but no taller than half of it
    const w = Math.min(0.6, 0.5 * (16 / 9) * bmp.width / bmp.height);
    // PNG/WebP/GIF are often cut-outs with a transparent background: no sticker frame around them by default
    const style = /png|gif|webp/i.test(got.type) ? "plain" : "sticker";
    const m = { id: newId(), t, dur: Math.max(500, Math.min(2000, S.dur - t)), img: got.id, x: 0.5, y: 0.45,
                w: Math.round(w * 100) / 100, rot: 0, anim: "pop", style, layer: "front" };
    S.edit.media.push(m); E.changed(before); E.select(m.id);
  },
  panel(E, it) {
    const { chips, slider } = E;
    const spot = Object.keys(SPOTS).find((k) => Math.abs(SPOTS[k].x - it.x) < 0.01 && Math.abs(SPOTS[k].y - it.y) < 0.01) ?? null;
    const fields = [
      E.media.imageField(it, false),
      chips("משך", [[1000, "1 ש׳"], [2000, "2 ש׳"], [3000, "3 ש׳"], [5000, "5 ש׳"], [8000, "8 ש׳"]], it.dur, (v) => { it.dur = v; }),
      chips("כניסה", Object.entries(ANIMS), it.anim, (v) => { it.anim = v; if (v === "slide" && !it.dir) it.dir = "right"; }),
    ];
    if (it.anim === "slide") fields.push(chips("כיוון", Object.entries(SLIDE_DIRS), it.dir, (v) => { it.dir = v; }));
    fields.push(
      chips("מיקום", Object.entries(SPOTS).map(([k, v]) => [k, v.name]), spot, (v) => { it.x = SPOTS[v].x; it.y = SPOTS[v].y; }),
      slider("גודל", 0.1, 1.2, 0.01, it.w, (v) => { it.w = v; }, ["קטן", "גדול"]),
      slider("סיבוב", -30, 30, 1, it.rot || 0, (v) => { it.rot = v; }, ["↺", "↻"]),
      chips("סגנון", [["plain", "רגיל"], ["sticker", "סטיקר"]], it.style, (v) => { it.style = v; }),
      chips("שכבה", [["front", "לפני אלירן"], ["back", "מאחורי אלירן"]], it.layer === "back" ? "back" : "front", (v) => { it.layer = v; }),
      E.el("p", "ed-tip", "אפשר גם לגרור את התמונה על המסך, ולצבוט בשתי אצבעות כדי לשנות את הגודל."),
    );
    return { title: "תמונה", fields };
  },
};
