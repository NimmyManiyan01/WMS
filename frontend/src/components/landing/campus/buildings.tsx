// Campus buildings: offices, the assembly factory, the warehouse, the gate and its security guard.
import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import { BUILDINGS, type Building, type BuildingKey } from "../flow";
import { GLASS, PI, PUT_SLOT, SurfaceMat, bayX, mat, palletY, pulse, rand, std } from "./shared";
import { LABELS, LabelCard, Sign, facadeCached } from "./textures";
import { Person } from "./people";
import { FgStore, ProductionLine, RackLabels, Racking } from "./traceability";

// ---------- buildings ----------

/** Box with a window-wall texture on its four sides, repeated to real-world scale. */
export function FacadeBox({
  kind,
  w,
  h,
  d,
  seed,
  floors,
  register,
}: {
  kind: "office" | "tower" | "factory";
  w: number;
  h: number;
  d: number;
  seed: number;
  floors: number;
  register?: (mats: THREE.Material[]) => void; // lets a building fade these walls
}) {
  const mats = useMemo(() => {
    const { map, rm } = facadeCached(kind, seed);
    const side = (faceW: number) => {
      const m = map.clone();
      const r = rm.clone();
      for (const t of [m, r]) {
        t.repeat.set(faceW / 6.4, kind === "factory" ? 1 : floors / 2);
        t.needsUpdate = true;
      }
      if (kind === "factory")
        return new THREE.MeshStandardMaterial({
          map: m,
          roughnessMap: r,
          metalnessMap: r,
          alphaTest: 0.5,
          transparent: true,
        });
      return new THREE.MeshStandardMaterial({ map: m, roughnessMap: r, metalnessMap: r });
    };
    const roof =
      kind === "factory" ? new THREE.MeshBasicMaterial({ visible: false }) : mat("#6b6f75", 0.95);
    return [side(d), side(d), roof, roof, side(w), side(w)];
  }, [kind, w, d, seed, floors]);
  useLayoutEffect(() => register?.(mats), [mats, register]);
  return (
    <mesh position-y={h / 2} material={mats} castShadow={kind !== "factory"} receiveShadow>
      <boxGeometry args={[w, h, d]} />
    </mesh>
  );
}

export function RoofUnits({ w, d, h, seed }: { w: number; d: number; h: number; seed: number }) {
  const units = useMemo(() => {
    const R = rand(seed);
    return Array.from(
      { length: 3 },
      () => [(R() - 0.5) * (w - 5), (R() - 0.5) * (d - 4), 1.2 + R() * 1.4, 1 + R()] as const,
    );
  }, [w, d, seed]);
  return (
    <group position-y={h}>
      {(
        [
          [0, d / 2, w, 0.25],
          [0, -d / 2, w, 0.25],
          [w / 2, 0, 0.25, d],
          [-w / 2, 0, 0.25, d],
        ] as const
      ).map(([x, z, sx, sz], i) => (
        <mesh key={i} position={[x, 0.4, z]} castShadow>
          <boxGeometry args={[sx, 0.8, sz]} />
          {std("#cfcac1", 0.9)}
        </mesh>
      ))}
      {units.map(([x, z, s, hh], i) => (
        <mesh key={i} position={[x, hh / 2, z]} castShadow>
          <boxGeometry args={[s * 1.6, hh, s]} />
          {std("#9ca3ab", 0.5, 0.6)}
        </mesh>
      ))}
    </group>
  );
}

export function Office({ b, k }: { b: Building; k: BuildingKey }) {
  const [w, h, d] = b.size;
  const tower = b.kind === "tower";
  const seed = k.length * 31;
  return (
    <group position={[b.pos[0], 0, b.pos[1]]} rotation-y={b.rot ?? 0}>
      <FacadeBox
        kind={tower ? "tower" : "office"}
        w={w}
        h={h}
        d={d}
        seed={seed}
        floors={Math.round(h / 3.5)}
      />
      <RoofUnits w={w} d={d} h={h} seed={seed} />
      <mesh position={[0, 1.8, d / 2 + 0.7]} material={GLASS} castShadow>
        <boxGeometry args={[Math.min(7, w * 0.45), 3.6, 1.4]} />
      </mesh>
      <mesh position={[0, 3.75, d / 2 + 1.6]} castShadow>
        <boxGeometry args={[Math.min(9, w * 0.55), 0.25, 3.2]} />
        {std("#e5e2dc", 0.6)}
      </mesh>
      <mesh position={[0, 0.08, d / 2 + 2.6]} receiveShadow>
        <boxGeometry args={[Math.min(9, w * 0.55), 0.16, 1.6]} />
        {std("#bdb8b0", 0.9)}
      </mesh>
      <Sign
        text={b.name}
        width={Math.min(w * 0.7, 9)}
        position={[0, tower ? 5 : h - 1.2, d / 2 + 0.03]}
      />
      {tower && (
        <mesh position={[0, h + 1.5, 0]} castShadow>
          <boxGeometry args={[w * 0.6, 3, d * 0.6]} />
          {std("#3b4654", 0.3, 0.8)}
        </mesh>
      )}
    </group>
  );
}

/** The assembly building opens up while production runs (scenes 15 and 16). */
const assemblyOpen = (p: number) => p > 14.85 && p < 16.75;
export function Factory({
  b,
  k,
  progress,
}: {
  b: Building;
  k: BuildingKey;
  progress?: RefObject<number>;
}) {
  const [w, h, d] = b.size;
  const tint = k === "supplier" ? "#d9dfe5" : "#e8e1d3";
  const bays = Math.round(w / 4);
  const opens = k === "assembly" && !!progress;
  const fade = useRef<Record<string, THREE.Material>>({});
  const own = (key: string) =>
    opens ? (m: THREE.Material | null) => void (m && (fade.current[key] = m)) : undefined;
  const register = useMemo(
    () =>
      opens
        ? (ms: THREE.Material[]) => ms.forEach((m, i) => (fade.current[`facade${i}`] = m))
        : undefined,
    [opens],
  );
  const op = useRef(1);
  const wall = useRef<THREE.Mesh>(null);
  const roof = useRef<THREE.Group>(null);
  const sign = useRef<THREE.Group>(null);
  const line = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    if (!opens) return;
    const p = progress!.current ?? 0;
    op.current += ((assemblyOpen(p) ? 0.08 : 1) - op.current) * Math.min(1, dt * 3);
    const see = op.current < 0.98;
    for (const m of Object.values(fade.current)) {
      if (m.transparent !== see) m.needsUpdate = true; // switching blending needs a shader recompile
      m.transparent = see;
      m.opacity = op.current;
      m.depthWrite = !see;
    }
    if (wall.current) wall.current.castShadow = !see; // keep the sun on the shop floor
    if (roof.current) roof.current.visible = op.current > 0.5;
    if (sign.current) sign.current.visible = op.current > 0.5;
    if (line.current) line.current.visible = see;
  });
  return (
    <group position={[b.pos[0], 0, b.pos[1]]} rotation-y={b.rot ?? 0}>
      <mesh position-y={0.6} receiveShadow castShadow>
        <boxGeometry args={[w + 0.1, 1.2, d + 0.1]} />
        {std("#8f8a83", 0.95)}
      </mesh>
      <mesh ref={wall} position-y={h / 2 + 0.6} castShadow receiveShadow>
        <boxGeometry args={[w, h - 1.2, d]} />
        <SurfaceMat
          name="cladding"
          rx={w / 2.5}
          ry={1}
          rotate={PI / 2}
          color={tint}
          roughness={0.55}
          metalness={0.5}
          own={own("wall")}
        />
      </mesh>
      <FacadeBox
        kind="factory"
        w={w + 0.06}
        h={h - 0.4}
        d={d + 0.06}
        seed={k.length}
        floors={1}
        register={register}
      />
      {opens && (
        <group ref={line} visible={false}>
          {progress && <ProductionLine progress={progress} />}
        </group>
      )}
      <group ref={roof}>
        {Array.from({ length: bays }, (_, i) => (
          <group key={i} position={[-w / 2 + (i + 0.5) * (w / bays), h, 0]}>
            <mesh rotation-z={0.5} position={[0, 0.9, 0]} castShadow>
              <boxGeometry args={[w / bays / Math.cos(0.5), 0.2, d]} />
              <SurfaceMat
                name="cladding"
                rx={d / 3}
                ry={1}
                color="#b9c0c7"
                roughness={0.5}
                metalness={0.6}
              />
            </mesh>
            <mesh position={[w / bays / 2 - 0.05, 0.9, 0]} material={GLASS}>
              <boxGeometry args={[0.08, 1.8, d]} />
            </mesh>
          </group>
        ))}
      </group>
      <mesh position={[w * 0.22, 2.3, d / 2 + 0.06]}>
        <boxGeometry args={[4.5, 4.6, 0.12]} />
        <SurfaceMat
          name="cladding"
          rx={2}
          ry={1}
          color="#7c8792"
          roughness={0.5}
          metalness={0.6}
          own={own("door")}
        />
      </mesh>
      <mesh position={[-w * 0.25, 1.1, d / 2 + 0.05]}>
        <boxGeometry args={[1.1, 2.2, 0.1]} />
        <meshStandardMaterial ref={own("door2")} color="#334155" roughness={0.5} metalness={0.4} />
      </mesh>
      <mesh position={[0, h - 1.1, d / 2 + 0.04]}>
        <boxGeometry args={[w, 0.9, 0.06]} />
        <meshStandardMaterial
          ref={own("band")}
          color={k === "supplier" ? "#9d174d" : "#1e3a8a"}
          roughness={0.5}
          metalness={0.3}
        />
      </mesh>
      <group ref={sign}>
        <Sign text={b.name} width={Math.min(w * 0.55, 8)} position={[0, h - 1.1, d / 2 + 0.09]} />
      </group>
      <mesh position={[-w / 2 + 2, (h + 8) / 2, -d / 2 + 2]} castShadow>
        <cylinderGeometry args={[0.6, 0.75, h + 8, 16]} />
        {std("#a8a29e", 0.7, 0.3)}
      </mesh>
      {[0, 1].map((i) => (
        <group key={i} position={[w / 2 + 3, 0, -d / 2 + 3 + i * 5.5]}>
          <mesh position-y={5} castShadow>
            <cylinderGeometry args={[2.2, 2.2, 10, 24]} />
            {std("#cfd5db", 0.35, 0.8)}
          </mesh>
          <mesh position-y={10.8} castShadow>
            <coneGeometry args={[2.2, 1.6, 24]} />
            {std("#cfd5db", 0.35, 0.8)}
          </mesh>
        </group>
      ))}
    </group>
  );
}

const inside = (p: number) => p > 11.85 && p < 18.25;
export function Warehouse({ progress }: { progress: RefObject<number> }) {
  const b = BUILDINGS.warehouse;
  const [w, h, d] = b.size;
  const [x0, z0] = b.pos;
  const fade = useRef<Record<string, THREE.MeshStandardMaterial>>({});
  const own = (key: string) => (m: THREE.MeshStandardMaterial | null) => {
    if (m) fade.current[key] = m;
  };
  const op = useRef(1);
  const extra = useRef<THREE.Group>(null);
  const sign = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    const p = progress.current ?? 0;
    op.current += ((inside(p) ? 0.12 : 1) - op.current) * Math.min(1, dt * 3);
    for (const m of Object.values(fade.current)) {
      const see = op.current < 0.98;
      if (m.transparent !== see) m.needsUpdate = true; // switching blending needs a shader recompile
      m.transparent = see;
      m.opacity = op.current;
      m.depthWrite = op.current > 0.98;
    }
    if (sign.current) sign.current.visible = op.current > 0.5;
    if (extra.current) extra.current.visible = p >= 14.75;
  });
  return (
    <group>
      <group position={[x0, 0, z0]}>
        <mesh position-y={h / 2} castShadow receiveShadow>
          <boxGeometry args={[w, h, d]} />
          <SurfaceMat
            name="cladding"
            rx={w / 2.5}
            ry={1}
            rotate={PI / 2}
            color="#cfd6de"
            roughness={0.5}
            metalness={0.55}
            own={own("wall")}
          />
        </mesh>
        <mesh position-y={h + 0.15} castShadow>
          <boxGeometry args={[w + 0.6, 0.3, d + 0.6]} />
          <SurfaceMat
            name="cladding"
            rx={d / 3}
            ry={w / 3}
            color="#aab4be"
            roughness={0.45}
            metalness={0.6}
            own={own("roof")}
          />
        </mesh>
        <mesh position={[0, h - 0.5, d / 2 + 0.04]}>
          <boxGeometry args={[w, 1, 0.06]} />
          <meshStandardMaterial ref={own("band")} color="#0e7490" roughness={0.4} metalness={0.4} />
        </mesh>
        <mesh position={[0, 0.5, d / 2 + 0.05]}>
          <boxGeometry args={[w, 1, 0.08]} />
          <meshStandardMaterial ref={own("plinth")} color="#7b7f85" roughness={0.95} />
        </mesh>
      </group>
      <group ref={sign}>
        <Sign text="WAREHOUSE" width={7} position={[x0 - 7, h - 0.5, z0 + d / 2 + 0.1]} />
      </group>
      <mesh position={[x0, 0.06, z0]} receiveShadow>
        <boxGeometry args={[w - 0.4, 0.1, d - 0.4]} />
        <SurfaceMat name="slab" rx={6} ry={3} color="#d1d5db" />
      </mesh>
      <Racking />
      <RackLabels />
      <FgStore progress={progress} />
      <group ref={extra} position={[bayX(PUT_SLOT.bay), palletY(PUT_SLOT.lvl), -10.6]}>
        <mesh position-y={-0.7} scale={[2.3, 0.14, 1.1]} castShadow>
          <boxGeometry />
          {std("#8b5a2b", 0.9)}
        </mesh>
        <mesh scale={[2.1, 1.25, 1.0]} castShadow>
          <boxGeometry />
          {std("#b48a5c", 0.9)}
        </mesh>
        {/* the stored pallet keeps both labels: GRN and its rack location */}
        <LabelCard label={LABELS.grn(1)} width={0.96} position={[-0.52, 0, 0.505]} />
        <LabelCard label={LABELS.loc} width={0.96} position={[0.52, 0, 0.505]} />
      </group>
      {[6, 12, 18, 24].map((x) => (
        <group key={x} position={[x, 0, z0 + d / 2]}>
          <mesh position={[0, 2.2, 0.07]}>
            <boxGeometry args={[3.4, 3.4, 0.1]} />
            <SurfaceMat
              name="cladding"
              rx={1.5}
              ry={1}
              color="#475569"
              roughness={0.5}
              metalness={0.6}
              own={own(`door${x}`)}
            />
          </mesh>
          {[-1.6, 1.6].map((bx) => (
            <mesh key={bx} position={[bx, 0.85, 0.2]}>
              <boxGeometry args={[0.25, 0.5, 0.3]} />
              {std("#111827", 0.9)}
            </mesh>
          ))}
          <mesh position={[0, 4.2, 0.12]}>
            <boxGeometry args={[0.4, 0.15, 0.1]} />
            <meshStandardMaterial color="#22c55e" emissive="#22c55e" emissiveIntensity={2} />
          </mesh>
        </group>
      ))}
      <mesh position={[15, 4.8, z0 + d / 2 + 1.3]} castShadow>
        <boxGeometry args={[26, 0.2, 2.6]} />
        <meshStandardMaterial ref={own("canopy")} color="#9aa3ad" roughness={0.5} metalness={0.6} />
      </mesh>
    </group>
  );
}

export function Gate({ progress }: { progress: RefObject<number> }) {
  const arm = useRef<THREE.Group>(null);
  useFrame(() => {
    const p = progress.current ?? 0;
    const open = Math.max(
      pulse(p, 10.75, 11.12),
      pulse(p, 13.58, 13.86),
      pulse(p, 17.02, 17.26),
      pulse(p, 18.62, 18.9),
    );
    if (arm.current)
      arm.current.rotation.x = THREE.MathUtils.lerp(arm.current.rotation.x, -open * 1.35, 0.15);
  });
  return (
    <group position={[31, 0, 0]}>
      <group position={[-2.5, 0, 17.2]}>
        <mesh position={[0, 1.4, 0]} castShadow receiveShadow>
          <boxGeometry args={[3, 2.8, 3]} />
          {std("#e7e5e0", 0.8)}
        </mesh>
        <mesh position={[0, 1.8, -1.52]} material={GLASS}>
          <boxGeometry args={[2.4, 1.2, 0.05]} />
        </mesh>
        <mesh position={[1.52, 1.8, 0]} material={GLASS}>
          <boxGeometry args={[0.05, 1.2, 2.2]} />
        </mesh>
        <mesh position={[0, 2.95, 0]} castShadow>
          <boxGeometry args={[3.6, 0.3, 3.6]} />
          {std("#374151", 0.6, 0.3)}
        </mesh>
      </group>
      {[3.9, 14.1].flatMap((z) =>
        [-3, 3].map((x) => (
          <mesh key={`${x}${z}`} position={[x, 2.9, z]} castShadow>
            <boxGeometry args={[0.3, 5.8, 0.3]} />
            {std("#9ca3af", 0.4, 0.8)}
          </mesh>
        )),
      )}
      <mesh position={[0, 5.9, 9]} castShadow>
        <boxGeometry args={[7, 0.45, 11.4]} />
        {std("#e5e7eb", 0.5, 0.3)}
      </mesh>
      <Sign
        text="SECURITY CHECKPOINT"
        width={6.5}
        position={[3.53, 5.9, 9]}
        rotation={PI / 2}
        color="#0f172a"
      />
      <mesh position={[0, 0.6, 4.1]} castShadow>
        <boxGeometry args={[0.5, 1.2, 0.5]} />
        {std("#f59e0b", 0.5, 0.2)}
      </mesh>
      <group ref={arm} position={[0, 1.1, 4.3]}>
        {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
          <mesh key={i} position={[0, 0, 0.45 + i * 0.95]}>
            <boxGeometry args={[0.1, 0.1, 0.95]} />
            {std(i % 2 ? "#f8fafc" : "#dc2626", 0.4)}
          </mesh>
        ))}
      </group>
    </group>
  );
}

/** A second security guard at the barrier who scans each truck's cab on entry and exit. */
const GUARD_AT = new THREE.Vector3(31.9, 0, 14.6); // on the kerb by the booth, clear of the road
const SCANNER = GUARD_AT.clone().add(new THREE.Vector3(-0.25, 1.25, -0.4));
const SCANS: [number, number, THREE.Vector3][] = [
  [10.6, 10.8, new THREE.Vector3(33.0, 2.3, 10.3)], // inbound truck stopped at the barrier
  [18.36, 18.6, new THREE.Vector3(29.0, 2.3, 10.3)], // outbound truck stopped at the barrier
];
export function GateGuard({ progress, scene }: { progress: RefObject<number>; scene: number }) {
  const beam = useRef<THREE.Mesh>(null);
  const screen = useRef<THREE.MeshBasicMaterial>(null);
  const up = useMemo(() => new THREE.Vector3(0, 1, 0), []);
  const dir = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ clock }) => {
    const p = progress.current ?? 0;
    const scan = SCANS.find(([a, b]) => p > a && p < b);
    if (beam.current) {
      beam.current.visible = !!scan;
      if (scan) {
        dir.copy(scan[2]).sub(SCANNER);
        beam.current.position.copy(SCANNER).addScaledVector(dir, 0.5);
        beam.current.scale.set(1, dir.length(), 1);
        beam.current.quaternion.setFromUnitVectors(up, dir.normalize());
      }
    }
    if (screen.current)
      screen.current.color.set(
        scan ? (Math.sin(clock.elapsedTime * 12) > 0 ? "#22d3ee" : "#67e8f9") : "#0e7490",
      );
  });
  const busy = scene === 10 || scene === 18;
  return (
    <>
      <Person
        outfit="guard"
        mode={busy ? "talk" : "idle"}
        seed={17}
        position={[GUARD_AT.x, 0, GUARD_AT.z]}
        yaw={PI + 0.35}
      />
      <mesh position={SCANNER} rotation-y={0.35}>
        <boxGeometry args={[0.16, 0.24, 0.06]} />
        {std("#111827", 0.4, 0.5)}
      </mesh>
      <mesh
        position={SCANNER.clone().add(new THREE.Vector3(0, 0.03, -0.035))}
        rotation-y={PI + 0.35}
      >
        <planeGeometry args={[0.12, 0.12]} />
        <meshBasicMaterial ref={screen} color="#0e7490" toneMapped={false} />
      </mesh>
      <mesh ref={beam} visible={false}>
        <cylinderGeometry args={[0.035, 0.035, 1, 8]} />
        <meshBasicMaterial color="#22d3ee" transparent opacity={0.8} toneMapped={false} />
      </mesh>
    </>
  );
}
