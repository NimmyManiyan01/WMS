// The two suppliers' sites: Supplier A on the main road, Supplier B on the plot behind it.
import { Instance, Instances } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import { BUILDINGS } from "../flow";
import { PI, SurfaceMat, rand, std } from "./shared";
import { Sign } from "./textures";
import { Car } from "./vehicles";
import { Fence, type Seg } from "./ground";

type Plot = { x0: number; x1: number; z0: number; z1: number };
/** Each supplier fills its whole plot, from street to street. A service road (z = -58) parts them. */
export const PLOT_A: Plot = { x0: 65, x1: 179, z0: -54, z1: 3 };
export const PLOT_B: Plot = { x0: 65, x1: 179, z0: -121, z1: -62 };

/** A plot's fence, with a gap for the driveway between gx0 and gx1 on the road side. */
const fenceOf = (p: Plot, gx0: number, gx1: number): Seg[] => [
  [p.x0, p.z0, p.x1, p.z0, 0],
  [p.x0, p.z0, p.x0, p.z1, 0],
  [p.x1, p.z0, p.x1, p.z1, 0],
  [p.x0, p.z1, gx0, p.z1, 0],
  [gx1, p.z1, p.x1, p.z1, 0],
];

/** Flat ground pieces: [x, z, w, d, surface, colour]. */
type Pave = [number, number, number, number, "slab" | "paving", string];
function Paving({ list }: { list: Pave[] }) {
  return (
    <>
      {list.map(([x, z, w, d, name, color], i) => (
        <mesh key={i} rotation-x={-PI / 2} position={[x, 0.02 + i * 0.001, z]} receiveShadow>
          <planeGeometry args={[w, d]} />
          <SurfaceMat name={name} rx={w / 5} ry={d / 5} color={color} />
        </mesh>
      ))}
    </>
  );
}
/** A row of parking stalls along x at z, with some cars parked ("" leaves a stall empty). */
function Parking({ x, z, n, cars }: { x: number; z: number; n: number; cars: string[] }) {
  return (
    <>
      <Instances frustumCulled={false} limit={n + 2}>
        <planeGeometry args={[0.12, 4.6]} />
        <meshStandardMaterial color="#f1f1ee" roughness={0.6} />
        {Array.from({ length: n + 1 }, (_, i) => (
          <Instance key={i} position={[x + i * 2.6, 0.04, z]} rotation-x={-PI / 2} />
        ))}
      </Instances>
      {cars.map((c, i) =>
        c ? <Car key={i} color={c} x={x + 1.3 + i * 2.6} z={z} yaw={PI / 2} /> : null,
      )}
    </>
  );
}
/** A plain stores shed: box, roof, coloured band and roller doors on the front (+z) face. */
function Shed(props: {
  x: number;
  z: number;
  w: number;
  h: number;
  d: number;
  band: string;
  label: string;
}) {
  const { x, z, w, h, d, band, label } = props;
  return (
    <group position={[x, 0, z]}>
      <mesh position-y={h / 2} castShadow receiveShadow>
        <boxGeometry args={[w, h, d]} />
        <SurfaceMat
          name="cladding"
          rx={w / 2.5}
          ry={1}
          rotate={PI / 2}
          color="#d9dfe5"
          roughness={0.5}
          metalness={0.5}
        />
      </mesh>
      <mesh position-y={h + 0.15} castShadow>
        <boxGeometry args={[w + 0.5, 0.3, d + 0.5]} />
        {std("#9aa3ad", 0.5, 0.6)}
      </mesh>
      <mesh position={[0, h - 0.8, d / 2 + 0.04]}>
        <boxGeometry args={[w, 0.8, 0.06]} />
        {std(band, 0.5, 0.3)}
      </mesh>
      {[-w / 4, w / 4].map((dx) => (
        <mesh key={dx} position={[dx, 2, d / 2 + 0.05]}>
          <boxGeometry args={[3.6, 4, 0.08]} />
          {std("#475569", 0.5, 0.6)}
        </mesh>
      ))}
      <Sign text={label} width={Math.min(w * 0.5, 8)} position={[0, h - 0.8, d / 2 + 0.09]} />
    </group>
  );
}
/** Pallets of crates in a yard row, every other one stacked two high. */
function Crates({ x, z, n }: { x: number; z: number; n: number }) {
  return (
    <Instances frustumCulled={false} limit={n * 2} castShadow receiveShadow>
      <boxGeometry />
      {std("#b48a5c", 0.9)}
      {Array.from({ length: n }, (_, i) => (
        <Instance key={i} position={[x + i * 2.6, 0.65, z]} scale={[2.2, 1.3, 1.6]} />
      ))}
      {Array.from({ length: Math.ceil(n / 2) }, (_, i) => (
        <Instance key={`t${i}`} position={[x + i * 5.2, 1.95, z]} scale={[2.2, 1.3, 1.6]} />
      ))}
    </Instances>
  );
}
/** Hedges: [x, z, length, along x?]. */
function Hedges({ list }: { list: [number, number, number, boolean][] }) {
  return (
    <Instances frustumCulled={false} limit={list.length + 1} castShadow receiveShadow>
      <boxGeometry />
      {std("#3f7d3a", 0.95)}
      {list.map(([x, z, len, alongX], i) => (
        <Instance
          key={i}
          position={[x, 0.55, z]}
          scale={alongX ? [len, 1.1, 1.1] : [1.1, 1.1, len]}
        />
      ))}
    </Instances>
  );
}
function EntranceSign(props: { x: number; z: number; text: string; color: string }) {
  return (
    <group position={[props.x, 0, props.z]}>
      <mesh position-y={0.9} castShadow>
        <boxGeometry args={[6.2, 1.4, 0.5]} />
        {std("#334155", 0.6, 0.3)}
      </mesh>
      <Sign text={props.text} width={5.6} position={[0, 0.95, 0.27]} color={props.color} />
    </group>
  );
}
function Lawn({ p }: { p: Plot }) {
  return (
    <mesh
      rotation-x={-PI / 2}
      position={[(p.x0 + p.x1) / 2, 0.014, (p.z0 + p.z1) / 2]}
      receiveShadow
    >
      <planeGeometry args={[p.x1 - p.x0, p.z1 - p.z0]} />
      <SurfaceMat
        name="grass"
        rx={(p.x1 - p.x0) / 4}
        ry={(p.z1 - p.z0) / 4}
        color="#86b866"
        roughness={1}
      />
    </mesh>
  );
}

// ---------- Supplier A: the plant on the main road, with its stores, yard and pond ----------
const POND = { x: 168, z: -44, r: 4.6 };
const FLOWERS = ["#f472b6", "#facc15", "#fb7185", "#c084fc", "#fde68a"];
export function SupplierSite() {
  const b = BUILDINGS.supplier;
  const front = b.pos[1] + b.size[2] / 2;
  const beds = useMemo(
    () =>
      [
        [b.pos[0] - 12, front + 1.4, 6.4, 1.2],
        [b.pos[0] + 12, front + 1.4, 6.4, 1.2],
        [76, -0.4, 6.6, 1.6],
      ] as [number, number, number, number][],
    [b.pos, front],
  );
  const flowers = useMemo(() => {
    const R = rand(64);
    const out: { p: [number, number, number]; c: string }[] = [];
    for (const [bx, bz, w, d] of beds)
      for (let i = 0; i < 24; i++)
        out.push({
          p: [bx + (R() - 0.5) * (w - 0.4), 0.32 + R() * 0.12, bz + (R() - 0.5) * (d - 0.3)],
          c: FLOWERS[Math.floor(R() * 5)]!,
        });
    for (let i = 0; i < 26; i++) {
      const a = R() * PI * 2;
      const r = POND.r + 0.9 + R() * 0.9;
      out.push({
        p: [POND.x + Math.cos(a) * r, 0.36, POND.z + Math.sin(a) * r],
        c: FLOWERS[Math.floor(R() * 5)]!,
      });
    }
    return out;
  }, [beds]);
  return (
    <group>
      <Lawn p={PLOT_A} />
      <Paving
        list={[
          [109, -5.5, 48, 14, "slab", "#c3c6ca"], // forecourt and truck yard, out to the main road
          [150, -15, 34, 10, "slab", "#c3c6ca"], // stores yard
          [168, -31, 1.8, 18, "paving", "#d9d5cc"], // footpath to the pond
          [108, -46, 40, 10, "slab", "#c3c6ca"], // back yard
        ]}
      />
      <Parking
        x={135}
        z={-4.6}
        n={8}
        cars={["#e5e7eb", "#1e3a5f", "", "#b91c1c", "#9ca3af", "", "#f3f4f6"]}
      />
      <Shed x={150} z={-30} w={28} h={9} d={16} band="#9d174d" label="SUPPLIER A · STORES" />
      <Crates x={94} z={-46} n={7} />
      <Hedges
        list={[
          [75.5, 1.6, 21, true],
          [128, 1.6, 40, true],
          [165.5, 1.6, 26, true],
        ]}
      />
      {beds.map(([x, z, w, d], i) => (
        <mesh key={i} position={[x, 0.12, z]} receiveShadow>
          <boxGeometry args={[w, 0.24, d]} />
          {std("#5b4636", 1)}
        </mesh>
      ))}
      <Instances frustumCulled={false} limit={110}>
        <sphereGeometry args={[0.17, 8, 6]} />
        <meshStandardMaterial roughness={0.7} />
        {flowers.map((f, i) => (
          <Instance key={i} position={f.p} color={f.c} />
        ))}
      </Instances>
      <mesh rotation-x={-PI / 2} position={[POND.x, 0.05, POND.z]}>
        <ringGeometry args={[POND.r, POND.r + 0.6, 48]} />
        {std("#a8a29e", 0.9)}
      </mesh>
      <mesh rotation-x={-PI / 2} position={[POND.x, 0.04, POND.z]}>
        <circleGeometry args={[POND.r, 48]} />
        <meshStandardMaterial color="#2f7fb0" roughness={0.08} metalness={0.3} />
      </mesh>
      <EntranceSign x={76} z={-0.4} text="SUPPLIER A · PUMP PARTS" color="#f9a8d4" />
      <Fence segs={fenceOf(PLOT_A, 87, 97)} />
    </group>
  );
}

// ---------- Supplier B: its own plot behind Supplier A, reached from the service road ----------
export function SupplierBSite() {
  const bx = BUILDINGS.supplier2.pos[0];
  return (
    <group>
      <Lawn p={PLOT_B} />
      <Paving
        list={[
          [bx, -71.5, 48, 15, "slab", "#c3c6ca"], // forecourt in front of the plant
          [bx, -62, 10, 4, "slab", "#bfc2c6"], // driveway onto the service road
          [158, -81, 30, 10, "slab", "#c3c6ca"], // stores yard
          [bx, -114, 40, 10, "slab", "#c3c6ca"], // back yard
        ]}
      />
      <Parking x={70} z={-71} n={7} cars={["#f3f4f6", "#374151", "", "#7f1d1d", "#9ca3af"]} />
      <Shed x={158} z={-96} w={28} h={9} d={16} band="#c2410c" label="SUPPLIER B · STORES" />
      <Crates x={bx - 14} z={-114} n={8} />
      <Hedges
        list={[
          [84, -63.6, 30, true],
          [155, -63.6, 44, true],
        ]}
      />
      <EntranceSign x={102} z={-64.2} text="SUPPLIER B · MOTOR PARTS" color="#fdba74" />
      <Fence segs={fenceOf(PLOT_B, bx - 5, bx + 5)} />
    </group>
  );
}

/** Once Supplier A is selected (bid comparison, PO and ASN), its whole plot glows. */
export function SelectedSupplier({ progress }: { progress: RefObject<number> }) {
  const g = useRef<THREE.Group>(null);
  const mats = useRef<THREE.MeshBasicMaterial[]>([]);
  const p = PLOT_A;
  const w = p.x1 - p.x0;
  const d = p.z1 - p.z0;
  const cx = (p.x0 + p.x1) / 2;
  const cz = (p.z0 + p.z1) / 2;
  useFrame(({ clock }) => {
    const t = progress.current ?? 0;
    const on = t > 7.3 && t < 10;
    if (g.current) g.current.visible = on;
    if (!on) return;
    const k = 0.6 + 0.3 * Math.sin(clock.elapsedTime * 3);
    mats.current.forEach((m, i) => (m.opacity = i === 0 ? 0.22 + 0.12 * k : k));
  });
  const keep = (i: number) => (m: THREE.MeshBasicMaterial | null) =>
    void (m && (mats.current[i] = m));
  const edges: [number, number, number, number][] = [
    [cx, p.z0, w + 2, 2],
    [cx, p.z1, w + 2, 2],
    [p.x0, cz, 2, d],
    [p.x1, cz, 2, d],
  ];
  return (
    <group ref={g} visible={false}>
      <mesh rotation-x={-PI / 2} position={[cx, 0.25, cz]} renderOrder={5}>
        <planeGeometry args={[w, d]} />
        <meshBasicMaterial
          ref={keep(0)}
          color="#f472b6"
          transparent
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      {edges.map(([x, z, ew, ed], i) => (
        <mesh key={i} position={[x, 0.7, z]}>
          <boxGeometry args={[ew, 1.4, ed]} />
          <meshBasicMaterial ref={keep(i + 1)} color="#f9a8d4" transparent toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}
