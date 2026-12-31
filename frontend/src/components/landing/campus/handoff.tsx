// The document that travels between team heads in each scene, plus the notification arc.
import { useFrame } from "@react-three/fiber";
import { QuadraticBezierLine } from "@react-three/drei";
import { useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import { SCENES } from "../flow";
import { PI, ramp, sceneT } from "./shared";
import { headPos } from "./people";

// ---------- the document that travels between team heads ----------
export const PACKET = new THREE.Vector3();
export let packetVisible = false;
export const arcHeight = (len: number) => len * 0.18 + 5;
export function Handoff({ scene, progress }: { scene: number; progress: RefObject<number> }) {
  const s = SCENES[scene]!;
  const line = useRef<any>(null);
  const trail = useRef<any>(null);
  const paper = useRef<THREE.Group>(null);
  const notify = useRef<any>(null);
  const ping = useRef<THREE.Group>(null);
  const [a, b, mid] = useMemo(() => {
    const A = headPos(s.from).setY(2.6);
    const B = headPos(s.to).setY(2.6);
    const M = A.clone().lerp(B, 0.5);
    M.y = 2 * arcHeight(A.distanceTo(B));
    return [A, B, M];
  }, [s.from, s.to]);
  // the notified team: a lower arc, bowed toward the camera so it reads apart from the main one
  const cc = useMemo(() => {
    if (!s.notify) return null;
    const A = headPos(s.from).setY(2.6);
    const C = headPos(s.notify).setY(2.6);
    const M = A.clone().lerp(C, 0.5);
    M.y = 1.3 * arcHeight(A.distanceTo(C));
    M.z += A.distanceTo(C) * 0.1;
    return { c: C, mid: M };
  }, [s.from, s.notify]);
  useFrame(({ clock }, dt) => {
    const t = sceneT(progress.current ?? 0, scene);
    const f = ramp(t, 0.35, 0.85);
    const u = 1 - f;
    PACKET.set(
      u * u * a.x + 2 * u * f * mid.x + f * f * b.x,
      u * u * a.y + 2 * u * f * mid.y + f * f * b.y,
      u * u * a.z + 2 * u * f * mid.z + f * f * b.z,
    );
    PACKET.y += f === 0 ? Math.sin(clock.elapsedTime * 3) * 0.12 : 0;
    packetVisible = !!s.doc && t > 0.15 && t < 0.95;
    if (paper.current) {
      paper.current.position.copy(PACKET);
      paper.current.rotation.y += dt * 2;
      paper.current.visible = packetVisible;
    }
    const on = !!s.doc && t > 0.15 && t < 0.97;
    if (line.current) {
      line.current.material.dashOffset -= dt * 5;
      line.current.visible = on;
    }
    if (trail.current) trail.current.visible = on;
    if (cc) {
      const g = ramp(t, 0.5, 0.78);
      const w = 1 - g;
      const ccOn = t > 0.46 && t < 0.97;
      if (notify.current) {
        notify.current.material.dashOffset -= dt * 5;
        notify.current.visible = ccOn;
      }
      if (ping.current) {
        ping.current.visible = ccOn && g < 1;
        ping.current.position.set(
          w * w * a.x + 2 * w * g * cc.mid.x + g * g * cc.c.x,
          w * w * a.y + 2 * w * g * cc.mid.y + g * g * cc.c.y,
          w * w * a.z + 2 * w * g * cc.mid.z + g * g * cc.c.z,
        );
      }
    }
  });
  if (!s.doc) return null;
  return (
    <>
      <QuadraticBezierLine
        ref={trail}
        start={a}
        end={b}
        mid={mid}
        color="#0e7490"
        lineWidth={1.5}
        transparent
        opacity={0.5}
      />
      <QuadraticBezierLine
        ref={line}
        start={a}
        end={b}
        mid={mid}
        color="#22d3ee"
        lineWidth={4}
        dashed
        dashSize={1.6}
        gapSize={1}
      />
      {[a, b].map((p, i) => (
        <mesh key={i} position={[p.x, 0.08, p.z]} rotation-x={-PI / 2}>
          <ringGeometry args={[1.6, 1.9, 40]} />
          <meshBasicMaterial color="#22d3ee" transparent opacity={0.85} toneMapped={false} />
        </mesh>
      ))}
      {cc && (
        <>
          <QuadraticBezierLine
            ref={notify}
            start={a}
            end={cc.c}
            mid={cc.mid}
            color="#fbbf24"
            lineWidth={3}
            dashed
            dashSize={1.2}
            gapSize={0.8}
          />
          <mesh position={[cc.c.x, 0.08, cc.c.z]} rotation-x={-PI / 2}>
            <ringGeometry args={[1.6, 1.9, 40]} />
            <meshBasicMaterial color="#fbbf24" transparent opacity={0.85} toneMapped={false} />
          </mesh>
          <group ref={ping} visible={false}>
            <mesh>
              <sphereGeometry args={[0.8, 18, 14]} />
              <meshBasicMaterial color="#fde68a" toneMapped={false} />
            </mesh>
            <mesh>
              <sphereGeometry args={[1.5, 18, 14]} />
              <meshBasicMaterial color="#fbbf24" transparent opacity={0.3} toneMapped={false} />
            </mesh>
            <pointLight color="#fbbf24" intensity={10} distance={10} />
          </group>
        </>
      )}
      <group ref={paper}>
        <mesh rotation={[0.35, 0, 0.2]}>
          <boxGeometry args={[1.2, 0.05, 1.6]} />
          <meshStandardMaterial color="#ffffff" emissive="#a5f3fc" emissiveIntensity={0.8} />
        </mesh>
        <pointLight color="#22d3ee" intensity={12} distance={12} />
      </group>
    </>
  );
}
