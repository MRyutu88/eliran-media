// Editor strip "מצלמה" (docs/rec/editor.md, "Camera key"): the opening view, then keys the camera moves to.
// A strip module = {key, name, add, list, start?, find?, blocks, onAdd, panel} (the contract: editor.js, STRIPS).
import { STRIP } from "./tokens.js";
import { newId, cameraAt, SHOTS } from "./edit.js";

const isCustom = (k) => Math.abs((k.zoom ?? 1) - 1) > 0.01 || Math.abs(k.panX || 0) > 0.005 || Math.abs(k.panY || 0) > 0.005;
const camName = (k) => (isCustom(k) ? "מותאם" : SHOTS[k.shot] || "מלא");

export default {
  key: "camera", name: "מצלמה", add: { id: "ed-add-cam", text: "+ מצלמה" },
  list: (edit) => edit.camera,
  start: "cam0", find: (edit) => edit.cam0,
  blocks(E) {
    const { edit, dur } = E.S, keys = [...edit.camera].sort((a, b) => a.t - b.t);
    return [
      { id: "cam0", t: 0, w: Math.min(keys[0]?.t ?? dur, 1500), label: "פתיחה: " + camName(edit.cam0), bg: STRIP.camStart, fg: "#fff" },
      ...keys.map((k) => ({ id: k.id, t: k.t, w: k.move || 0, label: `${camName(k)}${k.move ? "" : " ✂"}`, bg: STRIP.camera })),
    ];
  },
  onAdd(E) {
    const S = E.S, stage = E.stage, before = E.snap(), now = cameraAt(S.edit, S.tv, stage.shots);
    // the new key starts as the other framing (the usual "now go close"), keeping nothing custom
    const cur = [...S.edit.camera].filter((x) => x.t <= S.tv).sort((a, b) => b.t - a.t)[0] || S.edit.cam0;
    const shot = cur.shot === "close" && !isCustom(cur) ? "body" : (now.dist > stage.shots.close.dist * 1.2 ? "close" : "body");
    const key = { id: newId(), t: Math.round(S.tv), shot, zoom: 1, panX: 0, panY: 0, move: 600, ease: "smooth" };
    S.edit.camera.push(key); E.changed(before); E.select(key.id);
  },
  panel(E, it, fixed) {
    const { chips, slider } = E, fields = [
      chips("מסגרת", [["body", "מלא"], ["close", "קרוב"]], isCustom(it) ? null : it.shot, (v) => { it.shot = v; it.zoom = 1; it.panX = 0; it.panY = 0; }),
      slider("זום", 0.5, 3, 0.05, it.zoom ?? 1, (v) => { it.zoom = v; }, ["רחוק", "קרוב"]),
      slider("הזזה לצדדים", -0.5, 0.5, 0.01, it.panX || 0, (v) => { it.panX = v; }, ["שמאלה", "ימינה"]),
      slider("גובה", -0.5, 0.5, 0.01, it.panY || 0, (v) => { it.panY = v; }, ["למטה", "למעלה"]),
    ];
    if (!fixed) fields.push(
      chips("מעבר", [[0, "חיתוך"], [300, "0.3 ש׳"], [600, "0.6 ש׳"], [1000, "1 ש׳"], [2000, "2 ש׳"], [4000, "4 ש׳"]], it.move, (v) => { it.move = v; }),
      chips("תנועה", [["smooth", "רכה"], ["linear", "קבועה"]], it.ease, (v) => { it.ease = v; }),
    );
    return { title: "מצלמה", fields };
  },
};
