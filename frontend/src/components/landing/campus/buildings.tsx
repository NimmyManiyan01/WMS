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
  const lobby = Math.min(w * 0.7, 16); // glazed entrance hall across the middle of the front
  const front = d / 2;
  return (
    <group position={[b.pos[0], 0, b.pos[1]]} rotation-y={b.rot ?? 0}>
      {/* plinth the building stands on */}
      <mesh position-y={0.2} receiveShadow castShadow>
        <boxGeometry args={[w + 1.2, 0.4, d + 1.2]} />
        {std("#c9c4bb", 0.9)}
      </mesh>
      <FacadeBox
        kind={tower ? "tower" : "office"}
        w={w}
        h={h}
        d={d}
        seed={seed}
        floors={Math.round(h / 3.5)}
      />
      <RoofUnits w={w} d={d} h={h} seed={seed} />
      {/* double-height glass lobby with slim columns */}
      <mesh position={[0, 2.6, front + 0.9]} material={GLASS} castShadow>
        <boxGeometry args={[lobby, 5.2, 1.8]} />
      </mesh>
      {Array.from({ length: 5 }, (_, i) => (
        <mesh key={i} position={[-lobby / 2 + (i * lobby) / 4, 2.6, front + 1.85]} castShadow>
          <boxGeometry args={[0.22, 5.2, 0.22]} />
          {std("#e8e5df", 0.5, 0.2)}
        </mesh>
      ))}
      <mesh position={[0, 5.35, front + 1.7]} castShadow>
        <boxGeometry args={[lobby + 1.6, 0.35, 3.6]} />
        {std("#f1efea", 0.5)}
      </mesh>
      {/* entrance steps and forecourt paving */}
      <mesh position={[0, 0.08, front + 3.6]} receiveShadow>
        <boxGeometry args={[lobby + 2, 0.16, 3]} />
        {std("#bdb8b0", 0.9)}
      </mesh>
      {/* planters either side of the doors */}
      {[-1, 1].map((sx) => (
        <group key={sx} position={[sx * (lobby / 2 + 2.2), 0, front + 2.4]}>
          <mesh position-y={0.45} castShadow receiveShadow>
            <boxGeometry args={[2.6, 0.9, 1.6]} />
            {std("#8b8f94", 0.8)}
          </mesh>
          <mesh position-y={1.25} castShadow>
            <sphereGeometry args={[0.95, 14, 10]} />
            {std("#3f7d3a", 0.9)}
          </mesh>
        </group>
      ))}
      {/* three flagpoles in the team colour */}
      {[-1, 0, 1].map((i) => (
        <group key={i} position={[w / 2 + 1.6, 0, front + 1.2 + i * 1.6]}>
          <mesh position-y={4.5} castShadow>
            <cylinderGeometry args={[0.06, 0.08, 9, 8]} />
            {std("#d1d5db", 0.3, 0.8)}
          </mesh>
          <mesh position={[0.75, 8.1, 0]}>
            <boxGeometry args={[1.5, 0.95, 0.03]} />
            {std(i === 0 ? b.color : "#e2e8f0", 0.7)}
          </mesh>
        </group>
      ))}
      <Sign
        text={b.name}
        width={Math.min(w * 0.75, 14)}
        position={[0, tower ? 7 : h - 1.4, front + 0.03]}
      />
      {tower && (
        <>
          <mesh position={[0, h + 1.8, 0]} castShadow>
            <boxGeometry args={[w * 0.62, 3.6, d * 0.62]} />
            {std("#3b4654", 0.3, 0.8)}
          </mesh>
          <mesh position={[0, h + 3.8, 0]} castShadow>
            <boxGeometry args={[w * 0.4, 0.4, d * 0.4]} />
            {std("#cbd5e1", 0.4, 0.6)}
          </mesh>
          <mesh position={[0, h + 8.5, 0]} castShadow>
            <cylinderGeometry args={[0.1, 0.25, 9, 8]} />
            {std("#e5e7eb", 0.3, 0.8)}
          </mesh>
        </>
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
  const supplier = k === "supplier" || k === "supplier2";
  const tint = supplier ? "#d9dfe5" : "#e8e1d3";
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
          <ShopFloor w={w} d={d} />
        </group>
      )}
      {k === "assembly" && <AssemblyYard w={w} d={d} />}
      <group ref={roof}>
        {/* the canopy over the loading door goes with the roof when the hall opens up */}
        <mesh position={[w * 0.22, 5.1, d / 2 + 1.4]} castShadow>
          <boxGeometry args={[6.4, 0.22, 2.8]} />
          {std("#9aa3ab", 0.5, 0.6)}
        </mesh>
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
          color={k === "supplier" ? "#9d174d" : k === "supplier2" ? "#c2410c" : "#1e3a8a"}
          roughness={0.5}
          metalness={0.3}
        />
      </mesh>
      <group ref={sign}>
        <Sign text={b.name} width={Math.min(w * 0.55, 8)} position={[0, h - 1.1, d / 2 + 0.09]} />
      </group>
      {/* two-storey office annex on the west end, and a canopy over the loading door */}
      {k === "assembly" && (
        <group position={[-w / 2 - 4, 0, d / 2 - 6]}>
          <FacadeBox kind="office" w={8} h={7.5} d={11} seed={k.length + 7} floors={2} />
          <mesh position={[0, 7.7, 0]} castShadow>
            <boxGeometry args={[8.4, 0.4, 11.4]} />
            {std("#d6d3cc", 0.8)}
          </mesh>
          <mesh position={[0, 2.8, 6.2]} castShadow>
            <boxGeometry args={[5, 0.2, 2]} />
            {std("#e5e2dc", 0.6)}
          </mesh>
        </group>
      )}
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

/** The rest of the assembly shop floor round the main line: two more running lines, parts racks
 * along the back wall and painted walkways. Local to the building; the floor is at y = 1.2. */
function ShopFloor({ w, d }: { w: number; d: number }) {
  const boxes = useRef<(THREE.Mesh | null)[]>([]);
  const arms = useRef<(THREE.Group | null)[]>([]);
  const lines = [-9, 9]; // z of the two extra lines (the main line runs at z = 0.5)
  const n = 7;
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    boxes.current.forEach((m, i) => {
      if (!m) return;
      const li = Math.floor(i / n);
      const span = w * 0.5;
      const x = (((t * 1.2 + (i % n) * (span / n) + li * 3) % span) + span) % span;
      m.position.x = -span / 2 + x;
    });
    arms.current.forEach((g, i) => g && (g.rotation.y = Math.sin(t * 1.8 + i * 1.3) * 0.8));
  });
  return (
    <group position-y={1.2}>
      {/* painted floor: walkway lines either side of each line */}
      {[...lines, 0.5].flatMap((z) =>
        [-1.6, 1.6].map((s) => (
          <mesh key={`${z}${s}`} position={[0, 0.02, z + s]} rotation-x={-PI / 2}>
            <planeGeometry args={[w - 6, 0.18]} />
            <meshBasicMaterial color="#facc15" />
          </mesh>
        )),
      )}
      {lines.map((z, li) => (
        <group key={z} position-z={z}>
          <mesh position={[0, 0.8, 0]} castShadow receiveShadow>
            <boxGeometry args={[w * 0.5 + 0.6, 0.14, 1.1]} />
            {std("#1f2937", 0.6, 0.3)}
          </mesh>
          {[-1, 1].map((s) => (
            <mesh key={s} position={[0, 0.86, s * 0.6]}>
              <boxGeometry args={[w * 0.5 + 0.6, 0.12, 0.08]} />
              {std("#f59e0b", 0.5, 0.4)}
            </mesh>
          ))}
          {Array.from({ length: 6 }, (_, i) => (
            <mesh key={i} position={[-w * 0.25 + (i + 0.5) * (w / 12), 0.37, 0]}>
              <boxGeometry args={[0.12, 0.74, 1]} />
              {std("#475569", 0.5, 0.6)}
            </mesh>
          ))}
          {Array.from({ length: n }, (_, i) => (
            <mesh
              key={i}
              ref={(m) => void (boxes.current[li * n + i] = m)}
              position={[0, 1.18, 0]}
              castShadow
            >
              <boxGeometry args={[0.7, 0.6, 0.7]} />
              {std(li ? "#64748b" : "#3f6db5", 0.6, 0.3)}
            </mesh>
          ))}
          {/* machining cells along the line: an enclosure with a lit control panel and an arm */}
          {[-0.3, 0.15].map((f, ci) => (
            <group key={f} position={[w * f, 0, -1.9]}>
              <mesh position-y={1.1} castShadow>
                <boxGeometry args={[3, 2.2, 1.8]} />
                {std("#e2e8f0", 0.5, 0.4)}
              </mesh>
              <mesh position={[0.9, 1.4, 0.91]}>
                <planeGeometry args={[0.8, 0.5]} />
                <meshStandardMaterial color="#0e7490" emissive="#22d3ee" emissiveIntensity={1.2} />
              </mesh>
              <group ref={(g) => void (arms.current[li * 2 + ci] = g)} position={[-0.6, 2.2, 1.4]}>
                <mesh position={[0, 0.3, 0]} castShadow>
                  <boxGeometry args={[0.22, 0.6, 0.22]} />
                  {std("#f97316", 0.5, 0.4)}
                </mesh>
                <mesh position={[0, 0.55, 0.5]} castShadow>
                  <boxGeometry args={[0.18, 0.18, 1.1]} />
                  {std("#fb923c", 0.5, 0.4)}
                </mesh>
              </group>
            </group>
          ))}
          {[-0.12, 0.3].map((f, i) => (
            <Person
              key={f}
              outfit="vest"
              mode="work"
              seed={70 + li * 2 + i}
              position={[w * f, 0, 1.2]}
              yaw={PI}
            />
          ))}
        </group>
      ))}
      {/* parts racks along the back wall */}
      {Array.from({ length: 5 }, (_, i) => (
        <group key={i} position={[-w / 2 + 6 + i * ((w - 12) / 4), 0, -d / 2 + 2.2]}>
          {[-1.6, 1.6].map((x) => (
            <mesh key={x} position={[x, 2, 0]} castShadow>
              <boxGeometry args={[0.15, 4, 1.4]} />
              {std("#1d4ed8", 0.5, 0.5)}
            </mesh>
          ))}
          {[0.6, 2, 3.4].map((y) => (
            <group key={y}>
              <mesh position={[0, y, 0]}>
                <boxGeometry args={[3.4, 0.1, 1.4]} />
                {std("#ea580c", 0.6, 0.3)}
              </mesh>
              {[-0.9, 0.9].map((x) => (
                <mesh key={x} position={[x, y + 0.45, 0]} castShadow>
                  <boxGeometry args={[1.2, 0.8, 1.1]} />
                  {std("#b48a5c", 0.9)}
                </mesh>
              ))}
            </group>
          ))}
        </group>
      ))}
    </group>
  );
}

/** Outside the assembly hall: a paved apron at the loading door with stacked pallets and bins. */
function AssemblyYard({ w, d }: { w: number; d: number }) {
  return (
    <group>
      <mesh position={[w * 0.22, 0.03, d / 2 + 4]} rotation-x={-PI / 2} receiveShadow>
        <planeGeometry args={[16, 8]} />
        <SurfaceMat name="paving" rx={4} ry={2} color="#c9c6bf" />
      </mesh>
      {[0, 1, 2].map((i) => (
        <group key={i} position={[w * 0.22 + 10 + i * 0.1, 0, d / 2 + 1.6 + i * 1.7]}>
          {[0, 1].map((l) => (
            <group key={l} position-y={l * 0.95}>
              <mesh position-y={0.08}>
                <boxGeometry args={[1.4, 0.16, 1.2]} />
                {std("#a16207", 0.9)}
              </mesh>
              <mesh position-y={0.5} castShadow>
                <boxGeometry args={[1.3, 0.7, 1.1]} />
                {std("#b48a5c", 0.9)}
              </mesh>
            </group>
          ))}
        </group>
      ))}
      {[0, 1].map((i) => (
        <mesh key={i} position={[w * 0.22 - 7 - i * 2.2, 0.7, d / 2 + 1.5]} castShadow>
          <boxGeometry args={[1.8, 1.4, 1.3]} />
          {std(i ? "#15803d" : "#1d4ed8", 0.6, 0.2)}
        </mesh>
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
      pulse(p, 17.0, 17.34),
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
  [10.6, 10.8, new THREE.Vector3(33.0, 2.3, 7.9)], // inbound truck stopped at the barrier
  [18.4, 18.62, new THREE.Vector3(28.5, 2.3, 12.6)], // outbound truck stopped at the barrier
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
