// Camera director: per-scene framing, collision checks and label anchor points.
import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { BUILDINGS, SCENES, type BuildingKey } from "../flow";
import { KEYS, PI, type SceneProps, ramp, sceneT, smooth } from "./shared";
import { headPos } from "./people";
import { AS, FG_OUT, LINE } from "./traceability";
import { arcMid } from "./handoff";

// ---------- camera director ----------
const dirOf = (az: number, pitch: number) =>
  new THREE.Vector3(
    Math.sin(az) * Math.cos(pitch),
    Math.sin(pitch),
    Math.cos(az) * Math.cos(pitch),
  );
export const FOV = 38;
/** The whole picture is lifted by this fraction of the screen height, so the site sits higher. */
const LIFT = 0.12;
/** The camera aims a little in front of the subject (toward itself), so the site sits higher in the
 * picture and fills the top of the screen instead of the far distance. Fraction of the distance. */
const LEAD = 0.08;
const lead = (az: number, dist: number, k = LEAD) =>
  new THREE.Vector3(Math.sin(az), 0, Math.cos(az)).multiplyScalar(dist * k);

/** Screen frame, as a fraction of the picture, a framed point should land in: it keeps clear of the
 * header, the step panel, the subtitle and the timeline. */
function safeBox(wide: boolean) {
  return wide
    ? { x0: -0.08, x1: 0.94, y0: -0.4, y1: 0.86 } // panel on the left
    : { x0: -0.88, x1: 0.88, y0: -0.44, y1: 0.08 }; // panel across the top
}

/** Does the segment a→b pass through any building? (Buildings are boxes turned 0 or 180°.) */
function blocked(a: THREE.Vector3, b: THREE.Vector3, skip?: BuildingKey) {
  for (const k of KEYS) {
    const bd = BUILDINGS[k];
    if (bd.kind === "gate" || k === skip) continue;
    const [cx, cz] = bd.pos;
    const [w, h, d] = bd.size;
    const lo = [cx - w / 2, 0, cz - d / 2];
    const hi = [cx + w / 2, h, cz + d / 2];
    let t0 = 0.001;
    let t1 = 0.999;
    let hit = true;
    for (const [ax, i] of [
      ["x", 0],
      ["y", 1],
      ["z", 2],
    ] as const) {
      const o = a[ax];
      const dir = b[ax] - o;
      if (Math.abs(dir) < 1e-9) {
        if (o < lo[i]! || o > hi[i]!) hit = false;
        continue;
      }
      let ta = (lo[i]! - o) / dir;
      let tb = (hi[i]! - o) / dir;
      if (ta > tb) [ta, tb] = [tb, ta];
      t0 = Math.max(t0, ta);
      t1 = Math.min(t1, tb);
      if (t0 > t1) hit = false;
    }
    if (hit) return true;
  }
  return false;
}

/** For a hand-off: the azimuth, pitch and distance that keep both teams, their labels and the
 * document's arc on screen and in sight. Cached per scene and screen shape. */
type Framing = {
  az: number;
  pitch: number;
  dist: number;
  ty: number;
  sx: number;
  sz: number;
  lead: number;
};
/** A hand-off between our own teams before the truck arrives (steps 1-9 without a supplier): the
 * camera closes in on just the two buildings involved. Supplier scenes and everything from gate
 * entry onwards keep the wider framing. */
const closeUp = (scene: number) => {
  const s = SCENES[scene]!;
  const keys = [s.from, s.to, ...(s.also ?? []), ...(s.show ?? [])];
  return scene < 10 && !keys.some((k) => k === "supplier" || k === "supplier2");
};
/** Hand-offs that look better from a three-quarter side angle than square to the site plan: the
 * bid comparison runs north-south from procurement to finance, so a square view stacks the two. */
const SIDE_AZ: Record<number, number[]> = { 7: [PI / 2, 1.25] };
/** The first hand-off is seen from the front, almost at eye level, like a street view of the campus:
 * the lowest of these pitches that keeps both teams in sight (over the finance block) is used. */
const FRONT: Record<number, number[]> = { 1: [0.2, 0.24, 0.28, 0.32] };
/** ...looking straight north; the finance block in front fades out for it (see FadeAround). */
const FRONT_AZ = [0];
/** Supplier exchanges close in a little more, with a slow push-in while the documents travel. */
const PUSH: Record<number, number> = { 5: 0.8, 6: 0.8, 8: 0.93 };
/** A narrower lens for the long purchase-order hand-off: from further back the roads stay parallel
 * instead of fanning out, so the view reads straight. */
const SCENE_FOV: Record<number, number> = { 8: 26 };
const fovOf = (scene: number) => SCENE_FOV[scene] ?? FOV;
const framings = new Map<string, Framing>();
const probe = new THREE.PerspectiveCamera(FOV, 1, 0.5, 3000);
const pv = new THREE.Vector3();
function frameHandoff(scene: number, aspect: number, off: number): Framing {
  const key = `${scene}|${aspect.toFixed(2)}|${off.toFixed(3)}`;
  const hit = framings.get(key);
  if (hit) return hit;
  const s = SCENES[scene]!;
  const A = headPos(s.from);
  const B = headPos(s.to);
  const ab = B.clone().sub(A);
  const len = ab.length();
  const pts = [
    A.clone().setY(1.7),
    B.clone().setY(1.7),
    LABEL_AT[s.from].clone(),
    LABEL_AT[s.to].clone(),
    // the arc's peak (a close-up lets it run off the top: it is drawn over everything anyway)
    ...(closeUp(scene)
      ? []
      : [
          A.clone()
            .lerp(B, 0.5)
            .setY(arcMid(s.from, s.to).y * 0.5 + 2.8),
        ]),
    ...(s.notify ? [headPos(s.notify).setY(1.7), LABEL_AT[s.notify].clone()] : []),
    // Supplier A's label carries the SELECTED badge from the bid comparison on: room for it
    ...([s.from, s.to].includes("supplier") && scene >= 7 && scene <= 9
      ? [LABEL_AT.supplier.clone().add(new THREE.Vector3(26, 0, 0))]
      : []),
    // a shown team's label is wider than its anchor (the SELECTED badge): keep room either side
    ...(s.show ?? []).flatMap((k) => [
      headPos(k).setY(1.7),
      LABEL_AT[k].clone().add(new THREE.Vector3(26, 0, 0)),
      LABEL_AT[k].clone().add(new THREE.Vector3(-14, 0, 0)),
    ]),
    ...(s.also
      ? s.also
          .flatMap((k) => [headPos(k).setY(1.7), LABEL_AT[k].clone()])
          .concat(
            headPos(s.also[0])
              .lerp(headPos(s.also[1]), 0.5)
              .setY(arcMid(s.also[0], s.also[1]).y * 0.5 + 2.8),
          )
      : []),
  ];
  // Aim at the middle of what has to fit, so a tall building does not push the camera far back.
  const ty = Math.max(...pts.map((p) => p.y)) * 0.4;
  const mid = A.clone().lerp(B, 0.5).setY(ty);
  {
    // aim at the middle of everything that has to fit, so the site sits centred in the picture
    const xs = pts.map((p) => p.x);
    const zs = pts.map((p) => p.z);
    mid.x = (Math.min(...xs) + Math.max(...xs)) / 2;
    mid.z = (Math.min(...zs) + Math.max(...zs)) / 2;
  }
  const box = safeBox(off > 0);
  const k = closeUp(scene) ? 0 : LEAD;
  probe.aspect = aspect;
  probe.fov = fovOf(scene);
  // A view offset of `off` (fraction of width) moves the picture right by 2·off in NDC.
  const fits = (az: number, pitch: number, dist: number) => {
    const aim = mid.clone().add(lead(az, dist, k));
    probe.position.copy(aim).addScaledVector(dirOf(az, pitch), dist);
    probe.lookAt(aim);
    probe.updateMatrixWorld();
    probe.updateProjectionMatrix();
    return pts.every((p) => {
      pv.copy(p).project(probe);
      const x = pv.x + 2 * off;
      const y = pv.y + 2 * LIFT;
      return pv.z < 1 && x > box.x0 && x < box.x1 && y > box.y0 && y < box.y1;
    });
  };
  // Square to the site plan: look straight north (roads run level across the screen), or straight
  // south only if a building would hide a team head from the north-facing view.
  let best: (Framing & { cost: number }) | null = null;
  // close-ups between our own teams use a lower, straighter view of the facility
  const low = closeUp(scene) ? 0.4 : 0.56;
  for (const pitch of FRONT[scene] ?? [low, 0.56, 0.72, 0.9]) {
    for (const az of FRONT[scene] ? FRONT_AZ : (SIDE_AZ[scene] ?? [0, Math.PI])) {
      let dist = 40;
      while (dist < 420 && !fits(az, pitch, dist)) dist += 3;
      const cam = mid.clone().addScaledVector(dirOf(az, pitch), dist);
      const hidden = pts
        .slice(0, 2)
        .concat(FRONT[scene] ? [A.clone().setY(0.6), B.clone().setY(0.6)] : [])
        .filter((p) => blocked(cam, p, FRONT[scene] ? "finance" : undefined)).length;
      const north = az === Math.PI ? 200 : 0; // sun is in the south: strongly prefer the lit faces
      // strongly prefer the low, eye-level angle; steeper only if a building hides a team head
      const cost = hidden * 1000 + dist * 0.5 + (pitch - low) * 400 + north;
      if (!best || cost < best.cost) best = { az, pitch, dist, ty, sx: 0, sz: 0, lead: k, cost };
    }
  }
  // how far the aim point sits from the plain midpoint of the two teams (non-zero with `show`)
  const c = A.clone().lerp(B, 0.5);
  const out = {
    az: best!.az,
    pitch: best!.pitch,
    dist: best!.dist * (closeUp(scene) ? 0.94 : 0.9),
    ty,
    lead: k,
    sx: mid.x - c.x,
    sz: mid.z - c.z,
  };
  framings.set(key, out);
  return out;
}

const CLOSE = { pos: new THREE.Vector3(), target: new THREE.Vector3() };
/** Per-scene view overrides. Dispatch looks down the rack aisles from the east, so the FG store
 * aisle at the back is in sight, then pans from the FG store to the outbound dock. */
const VIEW: Record<number, { az: number; pitch: number; pan?: [number, number, number] }> = {
  17: { az: PI / 2, pitch: 0.72, pan: [-2, 0, 15] },
};
function shot(
  scene: number,
  t: number,
  pos: THREE.Vector3,
  target: THREE.Vector3,
  aspect: number,
  off: number,
) {
  const s = SCENES[scene]!;
  if (s.doc && s.from !== s.to) {
    // Frame the whole hand-off: both teams and the arc between them stay on screen and in sight.
    const A = headPos(s.from);
    const B = headPos(s.to);
    const f = frameHandoff(scene, aspect, off);
    const u = ramp(t, 0.1, 0.95);
    target.lerpVectors(A, B, 0.5);
    target.x += f.sx;
    target.z += f.sz;
    target.y = f.ty;
    const push = PUSH[scene];
    const d = push ? f.dist * push * (1.08 - 0.12 * smooth(u)) : f.dist * (1.02 - 0.04 * u);
    target.add(lead(f.az, d, f.lead));
    pos.copy(target).addScaledVector(dirOf(f.az, f.pitch), d);
    if (scene === 15) {
      // once the batch is built, close in on the FG label being pasted onto the output pallet
      const k = smooth(ramp(t, 0.5, 0.72));
      if (k > 0) {
        const narrow = Math.max(1, 1.4 / aspect);
        CLOSE.target.set(AS[0] + FG_OUT.x - 1.2, 2.2, AS[1] + LINE.z);
        CLOSE.pos.copy(CLOSE.target).addScaledVector(dirOf(0.35, 0.5), 15 * narrow);
        target.lerp(CLOSE.target, k);
        pos.lerp(CLOSE.pos, k);
      }
    }
    return;
  }
  const [x, y, z, d] = s.focus!;
  const view = VIEW[scene];
  const pan = view?.pan ? smooth(ramp(t, 0.22, 0.62)) : 0;
  target.set(x + (view?.pan?.[0] ?? 0) * pan, y, z + (view?.pan?.[2] ?? 0) * pan);
  const az = view?.az ?? 0; // square to the site plan, no sideways drift
  const pitch = scene === 0 ? 0.3 : (view?.pitch ?? 0.42);
  // Narrow screens see less width: back off so the subject still fits.
  const narrow = scene === 0 ? 1 : Math.max(1, 1.4 / aspect);
  pos.copy(target).addScaledVector(dirOf(az, pitch), d * narrow * (1.06 - t * 0.12));
}

export function Director({ progress }: Pick<SceneProps, "progress">) {
  const want = useMemo(() => ({ pos: new THREE.Vector3(), target: new THREE.Vector3() }), []);
  const cur = useMemo(
    () => ({ pos: new THREE.Vector3(-80, 90, 180), target: new THREE.Vector3() }),
    [],
  );
  const offset = useRef(-1);
  useFrame(({ camera, size }, dt) => {
    // Shift the picture right on wide screens so the text panel on the left never covers the action.
    const off = size.width >= 1024 ? Math.round(size.width * 0.14) : 0;
    const cam = camera as THREE.PerspectiveCamera;
    if (
      off !== offset.current ||
      cam.view?.fullWidth !== size.width ||
      cam.view?.fullHeight !== size.height
    ) {
      offset.current = off;
      const lift = Math.round(size.height * LIFT);
      cam.setViewOffset(size.width, size.height, -off, lift, size.width, size.height);
    }
    const p = progress.current ?? 0;
    const i = Math.min(SCENES.length - 1, Math.floor(p));
    // ease the lens between scenes that use a different field of view
    const fov = fovOf(i);
    if (Math.abs(cam.fov - fov) > 0.01) {
      cam.fov += (fov - cam.fov) * (1 - Math.exp(-3 * dt));
      cam.updateProjectionMatrix();
    }
    shot(i, sceneT(p, i), want.pos, want.target, size.width / size.height, off / size.width);
    const k = 1 - Math.exp(-3 * dt);
    cur.pos.lerp(want.pos, k);
    cur.target.lerp(want.target, k);
    // no pointer sway: the view stays square to the site plan wherever the mouse is
    camera.position.copy(cur.pos);
    camera.lookAt(cur.target);
  });
  return null;
}

export const LABEL_AT = Object.fromEntries(
  KEYS.map((k) => {
    const b = BUILDINGS[k];
    return [
      k,
      k === "gate" ? new THREE.Vector3(31, 8, 9) : new THREE.Vector3(b.pos[0], b.h + 3, b.pos[1]),
    ];
  }),
) as Record<BuildingKey, THREE.Vector3>;
