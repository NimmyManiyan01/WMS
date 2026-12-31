// The document that travels between team heads in each scene, plus the notification arc.
import { useFrame } from "@react-three/fiber";
import { QuadraticBezierLine } from "@react-three/drei";
import { useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import { BUILDINGS, SCENES, type BuildingKey } from "../flow";
import { KEYS, PI, ramp, sceneT } from "./shared";
import { headPos } from "./people";

// ---------- the document that travels between team heads ----------
export const PACKET = new THREE.Vector3();
export let packetVisible = false;
/** The second copy (RFQ to the other supplier, or the other supplier's quotation). */
export const PACKET2 = new THREE.Vector3();
export let packet2Visible = false;
export const arcHeight = (len: number) => len * 0.18 + 5;
/** Arcs render after everything else and ignore depth, so a building never hides them. */
const ON_TOP = { depthTest: false, depthWrite: false, renderOrder: 20 } as const;
const HEAD_Y = 2.6;
const SEGS = 64;
// drei types `segments` as never on these lines (a clash with Line's props), but it is honoured
const SEG_PROPS = { segments: SEGS } as object;

/** Tallest building under the straight line from a to b (plus a margin), so the arc clears it. */
function clearance(a: THREE.Vector3, b: THREE.Vector3) {
  let top = 0;
  for (const k of KEYS) {
    const bd = BUILDINGS[k];
    const [w, h, d] = bd.size;
    const [cx, cz] = bd.pos;
    for (let i = 1; i < 20; i++) {
      const f = i / 20;
      const x = a.x + (b.x - a.x) * f;
      const z = a.z + (b.z - a.z) * f;
      if (Math.abs(x - cx) < w / 2 + 2 && Math.abs(z - cz) < d / 2 + 2) {
        top = Math.max(top, h + (bd.kind === "tower" ? 6 : 4));
        break;
      }
    }
  }
  return top;
}
/** Control point of the arc from team a to team b: high enough that its peak clears any roof. */
export function arcMid(a: BuildingKey, b: BuildingKey, bow = 2, side = 0) {
  const A = headPos(a).setY(HEAD_Y);
  const B = headPos(b).setY(HEAD_Y);
  const M = A.clone().lerp(B, 0.5);
  const len = A.distanceTo(B);
  // the peak of a quadratic Bézier is halfway between the end height and the control height
  M.y = Math.max(bow * arcHeight(len), 2 * clearance(A, B) - HEAD_Y);
  M.z += len * side;
  return M;
}
const bez = (
  out: THREE.Vector3,
  a: THREE.Vector3,
  m: THREE.Vector3,
  b: THREE.Vector3,
  f: number,
) => {
  const u = 1 - f;
  return out.set(
    u * u * a.x + 2 * u * f * m.x + f * f * b.x,
    u * u * a.y + 2 * u * f * m.y + f * f * b.y,
    u * u * a.z + 2 * u * f * m.z + f * f * b.z,
  );
};

function Paper({ group }: { group: RefObject<THREE.Group | null> }) {
  return (
    <group ref={group} visible={false}>
      <mesh rotation={[0.35, 0, 0.2]} renderOrder={21}>
        <boxGeometry args={[1.2, 0.05, 1.6]} />
        <meshStandardMaterial
          color="#ffffff"
          emissive="#a5f3fc"
          emissiveIntensity={0.8}
          depthTest={false}
        />
      </mesh>
      <pointLight color="#22d3ee" intensity={12} distance={12} />
    </group>
  );
}
function Ring({ p, color }: { p: THREE.Vector3; color: string }) {
  return (
    <mesh position={[p.x, 0.08, p.z]} rotation-x={-PI / 2}>
      <ringGeometry args={[1.6, 1.9, 40]} />
      <meshBasicMaterial color={color} transparent opacity={0.85} toneMapped={false} />
    </mesh>
  );
}

export function Handoff({ scene, progress }: { scene: number; progress: RefObject<number> }) {
  const s = SCENES[scene]!;
  // every copy of the document: the main hand-off, plus a second one sent at the same time
  const arcs = useMemo(() => {
    const pairs: [BuildingKey, BuildingKey][] = [[s.from, s.to], ...(s.also ? [s.also] : [])];
    return pairs.map(([f, t]) => ({
      a: headPos(f).setY(HEAD_Y),
      b: headPos(t).setY(HEAD_Y),
      mid: arcMid(f, t),
    }));
  }, [s.from, s.to, s.also]);
  const lines = useRef<any[]>([]);
  const trails = useRef<any[]>([]);
  const papers = useRef<RefObject<THREE.Group | null>[]>([]);
  papers.current = arcs.map((_, i) => papers.current[i] ?? { current: null });
  const notify = useRef<any>(null);
  const ping = useRef<THREE.Group>(null);
  // the notified team: a lower arc, bowed toward the camera so it reads apart from the main one
  const cc = useMemo(() => {
    if (!s.notify) return null;
    return { c: headPos(s.notify).setY(HEAD_Y), mid: arcMid(s.from, s.notify, 1.3, 0.1) };
  }, [s.from, s.notify]);
  useFrame(({ clock }, dt) => {
    const t = sceneT(progress.current ?? 0, scene);
    const f = ramp(t, 0.35, 0.85);
    const on = !!s.doc && t > 0.15 && t < 0.97;
    packetVisible = !!s.doc && t > 0.15 && t < 0.95;
    packet2Visible = packetVisible && arcs.length > 1;
    arcs.forEach(({ a, b, mid }, i) => {
      const g = papers.current[i]!.current;
      if (g) {
        bez(g.position, a, mid, b, f);
        if (f === 0) g.position.y += Math.sin(clock.elapsedTime * 3) * 0.12;
        g.rotation.y += dt * 2;
        g.visible = packetVisible;
        if (i === 0) PACKET.copy(g.position);
        else PACKET2.copy(g.position);
      }
      const ln = lines.current[i];
      if (ln) {
        ln.material.dashOffset -= dt * 5;
        ln.visible = on;
      }
      if (trails.current[i]) trails.current[i].visible = on;
    });
    if (cc) {
      const g = ramp(t, 0.5, 0.78);
      const ccOn = t > 0.46 && t < 0.97;
      if (notify.current) {
        notify.current.material.dashOffset -= dt * 5;
        notify.current.visible = ccOn;
      }
      if (ping.current) {
        ping.current.visible = ccOn && g < 1;
        bez(ping.current.position, arcs[0]!.a, cc.mid, cc.c, g);
      }
    }
  });
  if (!s.doc) return null;
  return (
    <>
      {arcs.map(({ a, b, mid }, i) => (
        <group key={i}>
          <QuadraticBezierLine
            ref={(r: any) => void (trails.current[i] = r)}
            start={a}
            end={b}
            mid={mid}
            {...SEG_PROPS}
            color="#0e7490"
            lineWidth={1.5}
            transparent
            opacity={0.55}
            {...ON_TOP}
          />
          <QuadraticBezierLine
            ref={(r: any) => void (lines.current[i] = r)}
            start={a}
            end={b}
            mid={mid}
            {...SEG_PROPS}
            color="#22d3ee"
            lineWidth={4}
            dashed
            dashSize={1.6}
            gapSize={1}
            {...ON_TOP}
          />
          <Ring p={a} color="#22d3ee" />
          <Ring p={b} color="#22d3ee" />
          <Paper group={papers.current[i]!} />
        </group>
      ))}
      {cc && (
        <>
          <QuadraticBezierLine
            ref={notify}
            start={arcs[0]!.a}
            end={cc.c}
            mid={cc.mid}
            {...SEG_PROPS}
            color="#fbbf24"
            lineWidth={3}
            dashed
            dashSize={1.2}
            gapSize={0.8}
            {...ON_TOP}
          />
          <Ring p={cc.c} color="#fbbf24" />
          <group ref={ping} visible={false}>
            <mesh renderOrder={21}>
              <sphereGeometry args={[0.8, 18, 14]} />
              <meshBasicMaterial color="#fde68a" toneMapped={false} depthTest={false} />
            </mesh>
            <mesh renderOrder={21}>
              <sphereGeometry args={[1.5, 18, 14]} />
              <meshBasicMaterial
                color="#fbbf24"
                transparent
                opacity={0.3}
                toneMapped={false}
                depthTest={false}
              />
            </mesh>
            <pointLight color="#fbbf24" intensity={10} distance={10} />
          </group>
        </>
      )}
    </>
  );
}
