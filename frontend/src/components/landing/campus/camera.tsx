// Camera director: per-scene framing, collision checks and label anchor points.
import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { BUILDINGS, SCENES, type BuildingKey } from "../flow";
import { KEYS, type SceneProps, ramp, sceneT, smooth } from "./shared";
import { headPos } from "./people";
import { AS, FG_OUT, LINE } from "./traceability";
import { arcHeight } from "./handoff";

// ---------- camera director ----------
const dirOf = (az: number, pitch: number) =>
  new THREE.Vector3(
    Math.sin(az) * Math.cos(pitch),
    Math.sin(pitch),
    Math.cos(az) * Math.cos(pitch),
  );
export const FOV = 38;

/** Screen frame, as a fraction of the picture, a framed point should land in: it keeps clear of the
 * header, the step panel, the subtitle and the timeline. */
function safeBox(wide: boolean) {
  return wide
    ? { x0: -0.08, x1: 0.9, y0: -0.38, y1: 0.78 } // panel on the left
    : { x0: -0.88, x1: 0.88, y0: -0.44, y1: 0.08 }; // panel across the top
}

/** Does the segment a→b pass through any building? (Buildings are boxes turned 0 or 180°.) */
function blocked(a: THREE.Vector3, b: THREE.Vector3) {
  for (const k of KEYS) {
    const bd = BUILDINGS[k];
    if (bd.kind === "gate") continue;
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
type Framing = { az: number; pitch: number; dist: number; ty: number };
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
    A.clone()
      .lerp(B, 0.5)
      .setY(arcHeight(len) + 1.5),
    ...(s.notify ? [headPos(s.notify).setY(1.7), LABEL_AT[s.notify].clone()] : []),
  ];
  // Aim at the middle of what has to fit, so a tall building does not push the camera far back.
  const ty = Math.max(...pts.map((p) => p.y)) * 0.4;
  const mid = A.clone().lerp(B, 0.5).setY(ty);
  const box = safeBox(off > 0);
  probe.aspect = aspect;
  // A view offset of `off` (fraction of width) moves the picture right by 2·off in NDC.
  const fits = (az: number, pitch: number, dist: number) => {
    probe.position.copy(mid).addScaledVector(dirOf(az, pitch), dist);
    probe.lookAt(mid);
    probe.updateMatrixWorld();
    probe.updateProjectionMatrix();
    return pts.every((p) => {
      pv.copy(p).project(probe);
      const x = pv.x + 2 * off;
      return pv.z < 1 && x > box.x0 && x < box.x1 && pv.y > box.y0 && pv.y < box.y1;
    });
  };
  const perpAz = Math.atan2(-ab.z, ab.x); // azimuth of a normal to the hand-off line
  let best: (Framing & { cost: number }) | null = null;
  for (const pitch of [0.56, 0.72, 0.9]) {
    for (const side of [0, Math.PI]) {
      for (let dAz = -0.9; dAz <= 0.9001; dAz += 0.15) {
        const az = perpAz + side + dAz;
        let dist = 40;
        while (dist < 420 && !fits(az, pitch, dist)) dist += 3;
        const cam = mid.clone().addScaledVector(dirOf(az, pitch), dist);
        const hidden = pts.slice(0, 2).filter((p) => blocked(cam, p)).length;
        const north = Math.cos(az) < 0 ? 12 : 0; // sun is in the south: prefer lit faces
        const cost = hidden * 1000 + dist * 0.5 + Math.abs(dAz) * 25 + (pitch - 0.56) * 60 + north;
        if (!best || cost < best.cost) best = { az, pitch, dist, ty, cost };
      }
    }
  }
  const out = { az: best!.az, pitch: best!.pitch, dist: best!.dist * 1.03, ty };
  framings.set(key, out);
  return out;
}

const CLOSE = { pos: new THREE.Vector3(), target: new THREE.Vector3() };
/** Per-scene view overrides. Dispatch looks down the rack aisles from the east, so the FG store
 * aisle at the back is in sight, then pans from the FG store to the outbound dock. */
const VIEW: Record<number, { az: number; pitch: number; pan?: [number, number, number] }> = {
  17: { az: 1.2, pitch: 0.72, pan: [-2, 0, 15] },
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
    target.lerpVectors(A, B, 0.46 + 0.08 * u);
    target.y = f.ty;
    pos
      .copy(target)
      .addScaledVector(dirOf(f.az + (u - 0.5) * 0.12, f.pitch), f.dist * (1.03 - 0.05 * u));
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
  const az = scene === 0 ? -0.75 + t * 0.9 : (view?.az ?? 0.3) + (t - 0.5) * 0.4;
  const pitch = scene === 0 ? 0.45 : (view?.pitch ?? 0.42);
  // Narrow screens see less width: back off so the subject still fits.
  const narrow = scene === 0 ? 1 : Math.max(1, 1.4 / aspect);
  pos.copy(target).addScaledVector(dirOf(az, pitch), d * narrow * (1.06 - t * 0.12));
}

export function Director({ progress, pointer }: Pick<SceneProps, "progress" | "pointer">) {
  const want = useMemo(() => ({ pos: new THREE.Vector3(), target: new THREE.Vector3() }), []);
  const cur = useMemo(
    () => ({ pos: new THREE.Vector3(-80, 90, 180), target: new THREE.Vector3() }),
    [],
  );
  const swing = useRef({ x: 0, y: 0 });
  const offset = useRef(-1);
  useFrame(({ camera, size }, dt) => {
    // Shift the picture right on wide screens so the text panel on the left never covers the action.
    const off = size.width >= 1024 ? Math.round(size.width * 0.14) : 0;
    const cam = camera as THREE.PerspectiveCamera;
    if (
      off !== offset.current ||
      (off && (cam.view?.fullWidth !== size.width || cam.view?.fullHeight !== size.height))
    ) {
      offset.current = off;
      if (off) cam.setViewOffset(size.width, size.height, -off, 0, size.width, size.height);
      else cam.clearViewOffset();
    }
    const p = progress.current ?? 0;
    const i = Math.min(SCENES.length - 1, Math.floor(p));
    shot(i, sceneT(p, i), want.pos, want.target, size.width / size.height, off / size.width);
    const k = 1 - Math.exp(-3 * dt);
    cur.pos.lerp(want.pos, k);
    cur.target.lerp(want.target, k);
    swing.current.x += ((pointer.current?.x ?? 0) - swing.current.x) * Math.min(1, dt * 3);
    swing.current.y += ((pointer.current?.y ?? 0) - swing.current.y) * Math.min(1, dt * 3);
    camera.position
      .copy(cur.pos)
      .sub(cur.target)
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), -swing.current.x * 0.25)
      .add(cur.target);
    camera.position.y = Math.max(3, camera.position.y - swing.current.y * 4);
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
