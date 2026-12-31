// People: the team at each building, walkers on the paths, and their procedural animation.
import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { BUILDINGS, SCENES, type BuildingKey, type Outfit } from "../flow";
import { KEYS, PI, mat } from "./shared";

// ---------- people: realistic proportions, procedural animation ----------
type Mode = "idle" | "walk" | "talk" | "nod" | "work" | "sit";
const OUTFIT: Record<Outfit, { top: string; legs: string; hat?: string; vest?: boolean }> = {
  suit: { top: "#1f2a44", legs: "#1d2436" },
  "suit-grey": { top: "#4b5563", legs: "#363d48" },
  shirt: { top: "#e6e8eb", legs: "#252b36" },
  "shirt-blue": { top: "#7fa3cc", legs: "#2b2f38" },
  vest: { top: "#3d4654", legs: "#2c3440", hat: "#f3c613", vest: true },
  guard: { top: "#161c26", legs: "#141a22", hat: "#161c26", vest: true }, // hi-vis so security stands out
};
const SKIN = ["#e3bb98", "#c58c66", "#8a5738", "#f0cdb0", "#a7704c", "#6e4630"];
const HAIR = ["#17110d", "#3a281c", "#5b3c22", "#0e0e10", "#806040", "#2a1d14"];
const G = {
  leg: new THREE.CapsuleGeometry(0.075, 0.74, 4, 10),
  torso: new THREE.CapsuleGeometry(0.16, 0.4, 4, 14),
  arm: new THREE.CapsuleGeometry(0.05, 0.5, 4, 8),
  head: new THREE.SphereGeometry(0.105, 18, 14),
  hair: new THREE.SphereGeometry(0.112, 18, 10, 0, PI * 2, 0, PI * 0.52),
  hat: new THREE.SphereGeometry(0.128, 18, 8, 0, PI * 2, 0, PI / 2),
  brim: new THREE.CylinderGeometry(0.15, 0.15, 0.015, 18),
  neck: new THREE.CylinderGeometry(0.045, 0.05, 0.08, 10),
  shoe: new THREE.BoxGeometry(0.1, 0.07, 0.25),
  stripe: new THREE.CylinderGeometry(0.172, 0.172, 0.03, 16, 1, true),
};

export function Person({
  outfit,
  mode,
  seed = 1,
  position,
  yaw = 0,
}: {
  outfit: Outfit;
  mode: Mode;
  seed?: number;
  position?: [number, number, number];
  yaw?: number;
}) {
  const o = OUTFIT[outfit];
  const skin = mat(SKIN[seed % SKIN.length]!, 0.65);
  const hair = mat(HAIR[(seed * 3) % HAIR.length]!, 0.7);
  const top = mat(o.top, 0.85);
  const legs = mat(o.legs, 0.85);
  const r = useRef<Record<string, THREE.Object3D | null>>({});
  const set = (k: string) => (el: THREE.Object3D | null) => void (r.current[k] = el);
  const phase = seed * 1.7;
  useFrame(({ clock }, dt) => {
    const t = clock.elapsedTime + phase;
    const k = 1 - Math.exp(-10 * dt);
    let lL = 0;
    let lR = 0;
    let aL = Math.sin(t * 1.1) * 0.03;
    let aR = -Math.sin(t * 1.1) * 0.03;
    let head = 0;
    let bob = 0;
    let hips = 0.93;
    if (mode === "walk") {
      const s = Math.sin(t * 6.2);
      lL = s * 0.45;
      lR = -s * 0.45;
      aL = -s * 0.38;
      aR = s * 0.38;
      bob = Math.abs(Math.cos(t * 6.2)) * 0.035;
    } else if (mode === "talk") {
      aR = -1.0 + Math.sin(t * 3.2) * 0.25;
      aL = -0.25 + Math.sin(t * 2.1) * 0.1;
      head = Math.sin(t * 2.4) * 0.07;
    } else if (mode === "nod") {
      head = 0.12 + Math.sin(t * 6) * 0.14;
      aR = -0.15;
    } else if (mode === "work") {
      aL = -1.1 + Math.sin(t * 4) * 0.2;
      aR = -1.1 - Math.sin(t * 4) * 0.2;
      head = 0.25;
    } else if (mode === "sit") {
      lL = lR = -1.45;
      aL = aR = -0.9;
      hips = 0.5;
    }
    const c = r.current;
    if (c.legL) c.legL.rotation.x += (lL - c.legL.rotation.x) * k;
    if (c.legR) c.legR.rotation.x += (lR - c.legR.rotation.x) * k;
    if (c.armL) c.armL.rotation.x += (aL - c.armL.rotation.x) * k;
    if (c.armR) c.armR.rotation.x += (aR - c.armR.rotation.x) * k;
    if (c.head) c.head.rotation.x += (head - c.head.rotation.x) * k;
    if (c.body) c.body.position.y = hips + bob;
  });
  return (
    <group position={position} rotation-y={yaw}>
      <group ref={set("body")} position-y={0.93}>
        {(["legL", "legR"] as const).map((k, i) => (
          <group key={k} ref={set(k)} position={[i ? -0.095 : 0.095, 0, 0]}>
            <mesh geometry={G.leg} material={legs} position-y={-0.44} castShadow />
            <mesh geometry={G.shoe} material={mat("#15171b", 0.5)} position={[0, -0.88, 0.05]} />
          </group>
        ))}
        <mesh
          geometry={G.torso}
          material={top}
          position-y={0.36}
          scale={[1.15, 1, 0.72]}
          castShadow
        />
        {o.vest && (
          <>
            <mesh
              geometry={G.torso}
              material={mat("#c8e400", 0.6)}
              position-y={0.34}
              scale={[1.2, 0.82, 0.76]}
            />
            {[0.22, 0.42].map((y) => (
              <mesh
                key={y}
                geometry={G.stripe}
                material={mat("#e5e7eb", 0.3, 0.6)}
                position-y={y}
                scale={[1.18, 1, 0.78]}
              />
            ))}
          </>
        )}
        {(["armL", "armR"] as const).map((k, i) => (
          <group key={k} ref={set(k)} position={[i ? -0.235 : 0.235, 0.58, 0]}>
            <mesh geometry={G.arm} material={top} position-y={-0.29} castShadow />
            <mesh geometry={G.head} material={skin} position-y={-0.6} scale={0.42} />
          </group>
        ))}
        <mesh geometry={G.neck} material={skin} position-y={0.66} />
        <group ref={set("head")} position-y={0.76}>
          <mesh geometry={G.head} material={skin} scale={[0.95, 1.12, 1]} castShadow />
          {o.hat ? (
            <>
              <mesh geometry={G.hat} material={mat(o.hat, 0.45)} position-y={0.03} />
              <mesh geometry={G.brim} material={mat(o.hat, 0.45)} position={[0, 0.03, 0.02]} />
            </>
          ) : (
            <mesh
              geometry={G.hair}
              material={hair}
              position={[0, 0.012, -0.01]}
              rotation-x={-0.25}
            />
          )}
        </group>
      </group>
    </group>
  );
}

export const headPos = (k: BuildingKey) => {
  const [x, z] = BUILDINGS[k].stand;
  return new THREE.Vector3(x, 0, z);
};
function headMode(k: BuildingKey, scene: number, beat: number): Mode {
  const s = SCENES[scene]!;
  if (scene === 0) return "idle";
  if (s.doc && s.from === k && s.to !== k) return beat === 1 || beat === 2 ? "talk" : "idle";
  if (s.doc && s.to === k && s.from !== k) return beat === 3 ? "nod" : "idle";
  if (s.notify === k) return beat === 3 ? "talk" : beat === 2 ? "nod" : "idle";
  if (s.doc && s.also?.[0] === k) return beat >= 1 ? "talk" : "idle";
  if (s.doc && s.also?.[1] === k) return beat >= 2 ? "nod" : "idle";
  if (s.from === k && beat >= 1) return "talk";
  return "idle";
}
function crewMode(k: BuildingKey, scene: number): Mode {
  if (k === "supplier" && (scene === 8 || scene === 9)) return "work";
  if (k === "supplier2" && scene === 6) return "work";
  if (k === "assembly" && (scene === 15 || scene === 16)) return "work";
  if (k === "warehouse" && (scene === 12 || scene === 17)) return "work";
  return "idle";
}
export function Teams({ scene, beat }: { scene: number; beat: number }) {
  return (
    <>
      {KEYS.map((k, bi) => {
        const b = BUILDINGS[k];
        const [x, z, yaw] = b.stand;
        const side = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
        const back = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
        return (
          // the finance block steps aside for the street view of step 1, and its team with it
          <group key={k} visible={!(k === "finance" && scene === 1)}>
            <Person
              outfit={b.head}
              mode={headMode(k, scene, beat)}
              seed={bi * 7 + 1}
              position={[x, 0, z]}
              yaw={yaw}
            />
            {b.crew.map((o, i) => {
              const off = side
                .clone()
                .multiplyScalar((i % 2 ? 1 : -1) * (1.0 + Math.floor(i / 2) * 0.9))
                .addScaledVector(back, 0.7 + (i % 2) * 0.4);
              return (
                <Person
                  key={i}
                  outfit={o}
                  mode={crewMode(k, scene)}
                  seed={bi * 7 + i + 2}
                  position={[x + off.x, 0, z + off.z]}
                  yaw={yaw + (i % 2 ? -0.4 : 0.4)}
                />
              );
            })}
          </group>
        );
      })}
    </>
  );
}

export const WALKS: { outfit: Outfit; path: [number, number][]; speed: number; offset: number }[] =
  [
    {
      outfit: "shirt",
      path: [
        [-142, 3.5],
        [26, 3.5],
        [26, 14.5],
        [-142, 14.5],
      ],
      speed: 1.4,
      offset: 0,
    },
    {
      outfit: "suit",
      path: [
        [-142, 3.5],
        [26, 3.5],
        [26, 14.5],
        [-142, 14.5],
      ],
      speed: 1.5,
      offset: 120,
    },
    {
      outfit: "shirt-blue",
      path: [
        [-50, 3.5],
        [-10, 3.5],
        [-10, 14.5],
        [-50, 14.5],
      ],
      speed: 1.3,
      offset: 30,
    },
    {
      outfit: "suit-grey",
      path: [
        [-142, 14.5],
        [-30, 14.5],
        [-30, 3.5],
        [-142, 3.5],
      ],
      speed: 1.35,
      offset: 60,
    },
    {
      outfit: "vest",
      path: [
        [-3, -3],
        [-3, -30],
        [-8, -30],
        [-8, -3],
      ],
      speed: 1.2,
      offset: 10,
    },
  ];
export function Walker({
  outfit,
  path,
  speed,
  offset,
  seed,
}: (typeof WALKS)[number] & { seed: number }) {
  const ref = useRef<THREE.Group>(null);
  const segs = useMemo(() => {
    const pts = path.map(([x, z]) => new THREE.Vector3(x, 0, z));
    const out = pts.map((a, i) => ({
      a,
      b: pts[(i + 1) % pts.length]!,
      len: a.distanceTo(pts[(i + 1) % pts.length]!),
    }));
    return { out, total: out.reduce((s, x) => s + x.len, 0) };
  }, [path]);
  useFrame(({ clock }) => {
    let d = (clock.elapsedTime * speed + offset) % segs.total;
    for (const s of segs.out) {
      if (d <= s.len) {
        ref.current?.position.lerpVectors(s.a, s.b, d / s.len);
        if (ref.current) ref.current.rotation.y = Math.atan2(s.b.x - s.a.x, s.b.z - s.a.z);
        return;
      }
      d -= s.len;
    }
  });
  return (
    <group ref={ref}>
      <Person outfit={outfit} mode="walk" seed={seed} />
    </group>
  );
}
