// The editor (editor.js), adding an Eliran key, an effect, a reaction, a background change.
// Moved out of the one createEditor closure in version 28 (upgrade plan, session 4); E = the editor's shared
// context (editor.js): E.S the open editor, E.ui, E.ctx, and every module's functions.
import { newId, eliranStateAt, EFFECTS } from "../edit.js";
import { outView } from "../seq.js";
import { segAt, layoutOf, VOL, videoTime } from "../layers.js";
import { CATS, gradOf, gradColor } from "../look.js";

export function install(E) {
  const { stage, ui } = E;
  const changed = (...a) => E.changed(...a);
  const close = (...a) => E.close(...a);
  const find = (...a) => E.find(...a);
  const isCustom = (...a) => E.isCustom(...a);
  const select = (...a) => E.select(...a);
  const snap = (...a) => E.snap(...a);

  ui.addEliran.onclick = () => {
    const before = snap(), now = eliranStateAt(outView(E.S.edit, E.S.dur), E.S.o, stage.shots).view;
    // the new key starts as the other framing (the usual "now go close"), keeping nothing custom; the light and the
    // motion go on as they are
    const cur = [...E.S.edit.eliran].filter((x) => x.t <= E.S.tv).sort((a, b) => b.t - a.t)[0] || E.S.edit.eliran0;
    const shot = cur.shot === "close" && !isCustom(cur) ? "body" : (now.dist > stage.shots.close.dist * 1.2 ? "close" : "body");
    const key = { id: newId(), t: Math.round(E.S.tv), shot, x: 0, y: 0, size: 1, rot: 0, light: cur.light || "normal",
                  idle: cur.idle || "none", ...(cur.idleAmt ? { idleAmt: cur.idleAmt } : {}), move: 600, ease: "smooth" };
    E.S.edit.eliran.push(key); changed(before); select(key.id);
  };
  ui.addFx.onclick = () => {
    const before = snap(), fx = { id: newId(), t: Math.round(E.S.tv), type: "bounce", dur: EFFECTS.bounce.dur, strength: 1 };
    E.S.edit.effects.push(fx); changed(before); select(fx.id);
  };
  ui.addBg.onclick = () => {
    const before = snap(), t = Math.round(E.S.tv), seg = curSeg();
    let b;
    if (seg.vid) { // a change while a video plays: the same video goes on (to change the layout mid-video)
      b = { ...goOn(seg, t), layout: layoutOf(seg) === "full" ? "split" : "full" };
    } else {
      // the next category's gradient (version 20), in the same light or night as the one before
      const keys = Object.keys(CATS), o = gradOf(seg.grad) || { cat: keys[keys.length - 1], night: false };
      const grad = keys[(keys.indexOf(o.cat) + 1) % keys.length] + (o.night ? "/night" : "");
      b = { id: newId(), t, color: gradColor(grad), grad, fade: 0 };
    }
    E.S.edit.bg.push(b); changed(before); select(b.id);
  };

  // The background segment on screen at the playhead (version 21: on the output clock), as the edit's own object.
  function curSeg() {
    const c = segAt(outView(E.S.edit, E.S.dur), E.S.o).cur;
    return c.src || (c.id === "bg0" ? segAt(E.S.edit, -1).cur : c);
  }
  // A new background change at t that goes on with segment seg's video from where it is (same trim end, sound, window).
  function goOn(seg, t) {
    const v = outView(E.S.edit, E.S.dur), vs = v.bg.find((x) => x.id === seg.id) || segAt(v, -1).cur; // the video plays on the output clock (version 21)
    const b = { id: newId(), t, color: seg.color, fade: 0, vid: seg.vid, vfrom: Math.round(videoTime(vs, E.S.o)), vto: seg.vto,
                vend: seg.vend, layout: layoutOf(seg), fit: seg.fit, vol: seg.vol ?? VOL, vx: seg.vx, vy: seg.vy, vw: seg.vw,
                lib: seg.lib, approved: seg.approved }; // the same clip goes on (a suggested one stays pending)
    for (const k of Object.keys(b)) if (b[k] === undefined) delete b[k];
    return b;
  }

  Object.assign(E, { curSeg, goOn });
}
