// Ground: grass, roads (campus and city grid), lamps, fences and trees.
import { Instance, Instances } from "@react-three/drei";
import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { BUILDINGS } from "../flow";
import { KEYS, PI, SurfaceMat, rand, std } from "./shared";
import { leafTexture } from "./textures";

// ---------- ground: grass, roads, kerbs, paving, lamps, fence, trees ----------
export type Seg = [number, number, number, number, number]; // x1, z1, x2, z2, width
/** The commercial district's street grid (the campus fills one block). */
export const GX = [-382, -266, -186, 58, 186, 300];
export const GZ = [-222, -128, 116, 218];
export const STREET = 12; // city street width
/** z of the main road's two footpaths (the road itself is 9 wide, centred on z = 9). */
const SIDEWALK = { n: 3.5, s: 14.5 };
/** x of the campus feeder roads off the main road (kept clear of trees and lamps). */
const FEEDERS = [-156, -92, -100, -12];
const ROADS: Seg[] = [
  [-382, 9, 300, 9, 9],
  [92, 9, 92, -12, 7],
  [-100, 9, -100, -8, 6],
  [-156, 9, -156, -34, 6],
  [-92, 9, -92, 42, 6],
  [-12, 9, -12, -60, 7], // service road: warehouse ↔ assembly
  [-40, -58, -12, -58, 6], // to the assembly loading door
  [58, -58, 186, -58, 7], // service road between Supplier A and Supplier B
];
function Road({ seg: [x1, z1, x2, z2, w], y }: { seg: Seg; y: number }) {
  const len = Math.hypot(x2 - x1, z2 - z1);
  const yaw = Math.atan2(-(z2 - z1), x2 - x1);
  const n = Math.floor(len / 6);
  return (
    <group position={[(x1 + x2) / 2, 0, (z1 + z2) / 2]} rotation-y={yaw}>
      <mesh rotation-x={-PI / 2} position-y={y} receiveShadow>
        <planeGeometry args={[len + w, w]} />
        <SurfaceMat name="asphalt" rx={(len + w) / 5} ry={w / 5} color="#8a8f96" roughness={0.95} />
      </mesh>
      {w >= 6 && (
        <Instances frustumCulled={false} limit={n + 1}>
          <planeGeometry args={[3, 0.15]} />
          <meshStandardMaterial color="#f1f1ee" roughness={0.6} />
          {Array.from({ length: n }, (_, i) => (
            <Instance key={i} position={[-len / 2 + 3 + i * 6, y + 0.01, 0]} rotation-x={-PI / 2} />
          ))}
        </Instances>
      )}
      {[w / 2 - 0.25, -w / 2 + 0.25].map((z) => (
        <mesh key={z} rotation-x={-PI / 2} position={[0, y + 0.01, z]}>
          <planeGeometry args={[len + w - 1, 0.12]} />
          <meshStandardMaterial color="#e8e6df" roughness={0.6} />
        </mesh>
      ))}
    </group>
  );
}

const LAMPS = (
  [
    ...Array.from({ length: 13 }, (_, i) => [-140 + i * 14, 2.8] as [number, number]),
    ...Array.from({ length: 13 }, (_, i) => [-133 + i * 14, 15.2] as [number, number]),
    ...Array.from({ length: 13 }, (_, i) => [40 + i * 20, i % 2 ? 15.2 : 2.8] as [number, number]),
    ...Array.from({ length: 9 }, (_, i) => [-196 - i * 22, i % 2 ? 15.2 : 2.8] as [number, number]),
  ] as [number, number][]
).filter(
  ([x, z]) =>
    Math.abs(x - 31) > 6 &&
    GX.every((g) => Math.abs(x - g) > 8) &&
    !FEEDERS.some((f) => Math.abs(x - f) < 4 && z < 9) &&
    !(z < 9 && x > 4 && x < 30), // keep the dock apron clear for trucks reversing in
);
export function Lamps() {
  return (
    <>
      <Instances frustumCulled={false} limit={60} castShadow>
        <cylinderGeometry args={[0.07, 0.11, 7, 10]} />
        {std("#5b6168", 0.4, 0.8)}
        {LAMPS.map(([x, z], i) => (
          <Instance key={i} position={[x, 3.5, z]} />
        ))}
      </Instances>
      <Instances frustumCulled={false} limit={60}>
        <boxGeometry args={[0.08, 0.08, 1.4]} />
        {std("#5b6168", 0.4, 0.8)}
        {LAMPS.map(([x, z], i) => (
          <Instance key={i} position={[x, 6.95, z + (z < 9 ? 0.7 : -0.7)]} />
        ))}
      </Instances>
      <Instances frustumCulled={false} limit={60}>
        <boxGeometry args={[0.35, 0.1, 0.7]} />
        <meshStandardMaterial color="#d6d9dc" roughness={0.3} metalness={0.5} />
        {LAMPS.map(([x, z], i) => (
          <Instance key={i} position={[x, 6.9, z + (z < 9 ? 1.35 : -1.35)]} />
        ))}
      </Instances>
    </>
  );
}

const FENCE: Seg[] = [
  [-168, -110, 34, -110, 0],
  [-168, 98, 34, 98, 0],
  [-168, -110, -168, 98, 0],
  [34, -110, 34, 3, 0],
  [34, 15, 34, 98, 0],
];
export function Fence({ segs = FENCE }: { segs?: Seg[] }) {
  return (
    <>
      {segs.map(([x1, z1, x2, z2], i) => {
        const len = Math.hypot(x2 - x1, z2 - z1);
        const posts = Math.floor(len / 3);
        return (
          <group
            key={i}
            position={[(x1 + x2) / 2, 0, (z1 + z2) / 2]}
            rotation-y={Math.atan2(-(z2 - z1), x2 - x1)}
          >
            <mesh position-y={1.1}>
              <boxGeometry args={[len, 2.2, 0.02]} />
              <meshStandardMaterial
                color="#8a949e"
                metalness={0.8}
                roughness={0.4}
                transparent
                opacity={0.25}
                depthWrite={false}
              />
            </mesh>
            <Instances frustumCulled={false} limit={posts + 2}>
              <cylinderGeometry args={[0.04, 0.04, 2.3, 6]} />
              {std("#6b7280", 0.4, 0.8)}
              {Array.from({ length: posts + 1 }, (_, p) => (
                <Instance key={p} position={[-len / 2 + p * 3, 1.15, 0]} />
              ))}
            </Instances>
          </group>
        );
      })}
    </>
  );
}

export type Tree = { x: number; z: number; s: number; shrub?: boolean };
const TREES: Tree[] = (() => {
  const out: Tree[] = [];
  const R = rand(21);
  const add = (x: number, z: number, s = 1, shrub = false) =>
    out.push({
      x: x + (R() - 0.5) * 1.5,
      z: z + (R() - 0.5) * 1.5,
      s: s * (0.85 + R() * 0.35),
      shrub,
    });
  for (let x = -162; x <= 28; x += 7) {
    add(x, -106);
    add(x, 94);
  }
  for (let z = -100; z <= 90; z += 7) if (Math.abs(z - 9) > 10) add(-164, z);
  const clear = (x: number) => FEEDERS.every((f) => Math.abs(x - f) > 5);
  for (let x = -162; x <= 26; x += 11) {
    if (x + 4 < -4 && clear(x + 4)) add(x + 4, 1.0, 0.8);
    if (x < 20 && Math.abs(x + 92) > 5) add(x, 17.0, 0.8);
  }
  const offGrid = (x: number) => GX.every((g) => Math.abs(x - g) > 9);
  for (let x = 44; x <= 292; x += 14) {
    if (Math.abs(x - 92) > 6 && offGrid(x)) add(x, 0.8, 0.9);
    if (offGrid(x + 7)) add(x + 7, 17.2, 0.9);
  }
  for (let x = -160; x >= -376; x -= 14) {
    if (offGrid(x)) add(x, 0.8, 0.9);
    if (offGrid(x - 7)) add(x - 7, 17.2, 0.9);
  }
  // supplier plots: just a few small groves in the corners
  for (const [cx, cz, n] of [
    [73, -44, 3],
    [176, -24, 2],
    [72, -112, 3],
    [175, -72, 2],
  ] as const)
    for (let i = 0; i < n; i++) {
      const a = (i / n) * PI * 2 + R();
      add(cx + Math.cos(a) * (1.5 + R() * 2), cz + Math.sin(a) * (1.5 + R() * 2), 0.8 + R() * 0.35);
    }
  for (const k of ["procurement", "finance", "manager"] as const) {
    const b = BUILDINGS[k];
    const front = b.pos[1] + (b.rot ? -1 : 1) * (b.size[2] / 2 + 1.2);
    for (let i = -3; i <= 3; i++) if (Math.abs(i) > 1) add(b.pos[0] + i * 2.2, front, 0.45, true);
  }
  return out;
})();
export function Trees({ list = TREES }: { list?: Tree[] }) {
  const leaf = useMemo(() => leafTexture(), []);
  const { trunks, cards } = useMemo(() => {
    const R = rand(5);
    const trunks: { p: THREE.Vector3; s: number; tilt: number; yaw: number }[] = [];
    const cards: { p: THREE.Vector3; r: THREE.Euler; s: number; c: THREE.Color }[] = [];
    for (const t of list) {
      const h = t.shrub ? 0 : 3.2 * t.s;
      const crown = t.shrub ? 1 : 2.6 * t.s;
      if (!t.shrub) {
        trunks.push({ p: new THREE.Vector3(t.x, h / 2, t.z), s: t.s, tilt: 0, yaw: 0 });
        for (let b = 0; b < 3; b++) {
          const yaw = (b / 3) * PI * 2 + R();
          trunks.push({
            p: new THREE.Vector3(
              t.x + Math.cos(yaw) * 0.5 * t.s,
              h * 0.85 + 0.35,
              t.z - Math.sin(yaw) * 0.5 * t.s,
            ),
            s: t.s * 0.5,
            tilt: 0.7,
            yaw,
          });
        }
      }
      const n = t.shrub ? 10 : 34;
      const hue = 0.24 + R() * 0.06;
      for (let i = 0; i < n; i++) {
        const a = R() * PI * 2;
        const v = R() * 2 - 1;
        const rr = Math.cbrt(R()) * crown;
        const ring = Math.sqrt(1 - v * v) * rr;
        const p = new THREE.Vector3(
          t.x + Math.cos(a) * ring,
          h + crown * 0.85 + v * rr * 0.8,
          t.z + Math.sin(a) * ring,
        );
        const shade = 0.75 + (p.y - h) / (crown * 4) + R() * 0.15;
        cards.push({
          p,
          r: new THREE.Euler(R() * PI, R() * PI, R() * PI),
          s: (t.shrub ? 1.3 : 2.2) * (0.8 + R() * 0.5) * Math.max(0.6, t.s),
          c: new THREE.Color().setHSL(hue, 0.35, 0.5 * shade),
        });
      }
    }
    return { trunks, cards };
  }, [list]);
  const leafRef = useRef<THREE.InstancedMesh>(null);
  const trunkRef = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = new THREE.Object3D();
    cards.forEach((c, i) => {
      m.position.copy(c.p);
      m.rotation.copy(c.r);
      m.scale.setScalar(c.s);
      m.updateMatrix();
      leafRef.current?.setMatrixAt(i, m.matrix);
      leafRef.current?.setColorAt(i, c.c);
    });
    trunks.forEach((t, i) => {
      m.position.copy(t.p);
      m.rotation.set(0, t.yaw, t.tilt);
      m.scale.set(t.s, t.s * (t.tilt ? 0.55 : 1), t.s);
      m.updateMatrix();
      trunkRef.current?.setMatrixAt(i, m.matrix);
    });
    for (const r of [leafRef.current, trunkRef.current]) if (r) r.instanceMatrix.needsUpdate = true;
    if (leafRef.current?.instanceColor) leafRef.current.instanceColor.needsUpdate = true;
  }, [cards, trunks]);
  const depth = useMemo(
    () =>
      new THREE.MeshDepthMaterial({
        depthPacking: THREE.RGBADepthPacking,
        map: leaf,
        alphaTest: 0.45,
      }),
    [leaf],
  );
  return (
    <>
      <instancedMesh
        frustumCulled={false}
        ref={trunkRef}
        args={[undefined, undefined, trunks.length]}
        castShadow
      >
        <cylinderGeometry args={[0.13, 0.22, 3.2, 8]} />
        {std("#4a3a2c", 0.95)}
      </instancedMesh>
      <instancedMesh
        frustumCulled={false}
        ref={leafRef}
        args={[undefined, undefined, cards.length]}
        castShadow
        receiveShadow
        customDepthMaterial={depth}
      >
        <planeGeometry args={[1, 1]} />
        <meshStandardMaterial
          map={leaf}
          alphaTest={0.45}
          side={THREE.DoubleSide}
          roughness={0.85}
        />
      </instancedMesh>
    </>
  );
}

export function Ground() {
  return (
    <group>
      {/* the country round the district: open fields, with a landscaped lawn inside the campus fence */}
      {/* set a little below the lawns so distant layers never flicker through each other */}
      <mesh rotation={[-PI / 2, 0, 0]} position-y={-0.25} receiveShadow>
        <planeGeometry args={[4000, 4000]} />
        <SurfaceMat name="grass" rx={700} ry={700} color="#3f5a30" roughness={1} />
      </mesh>
      {/* green belts: the campus block and the supplier's half-block, kept apart from the city */}
      <mesh rotation={[-PI / 2, 0, 0]} position={[-64, 0.006, -6]} receiveShadow>
        <planeGeometry args={[232, 232]} />
        <SurfaceMat name="grass" rx={54} ry={54} color="#7aa758" roughness={1} />
      </mesh>
      <mesh rotation={[-PI / 2, 0, 0]} position={[122, 0.006, -60]} receiveShadow>
        <planeGeometry args={[116, 124]} />
        <SurfaceMat name="grass" rx={28} ry={30} color="#7aa758" roughness={1} />
      </mesh>
      <mesh rotation={[-PI / 2, 0, 0]} position={[-67, 0.018, -6]} receiveShadow>
        <planeGeometry args={[202, 208]} />
        <SurfaceMat name="grass" rx={44} ry={42} color="#86b866" roughness={1} />
      </mesh>
      {[SIDEWALK.n, SIDEWALK.s].flatMap((z) =>
        [
          [-178, 408],
          [168, 264],
        ].map(([x, len]) => (
          <mesh key={`${z}${x}`} position={[x!, 0.08, z]} receiveShadow>
            <boxGeometry args={[len!, 0.16, 1.8]} />
            <SurfaceMat name="paving" rx={len! / 2} ry={1} color="#d4d2cc" />
          </mesh>
        )),
      )}
      {[...ROADS, ...CITY_ROADS].map((r, i) => (
        <Road key={i} seg={r} y={0.03 + (i % 12) * 0.003} />
      ))}
      <mesh rotation={[-PI / 2, 0, 0]} position={[15, 0.06, -0.9]} receiveShadow>
        <planeGeometry args={[33, 7]} />
        <SurfaceMat name="slab" rx={7} ry={2.5} color="#b8bcc2" />
      </mesh>
      {KEYS.filter((k) => k !== "gate").map((k) => {
        const [x, z] = BUILDINGS[k].stand;
        return (
          <mesh key={k} rotation={[-PI / 2, 0, 0]} position={[x, 0.065, z]} receiveShadow>
            <circleGeometry args={[5, 48]} />
            <SurfaceMat name="paving" rx={3} ry={3} color="#d6d3cc" />
          </mesh>
        );
      })}
      <mesh rotation={[-PI / 2, 0, 0]} position={[-52, 0.05, -3]} receiveShadow>
        <planeGeometry args={[18, 9]} />
        <SurfaceMat name="asphalt" rx={4} ry={2} color="#8a8f96" />
      </mesh>
      <Instances frustumCulled={false} limit={10}>
        <planeGeometry args={[0.12, 4.8]} />
        <meshStandardMaterial color="#f1f1ee" roughness={0.6} />
        {Array.from({ length: 7 }, (_, i) => (
          <Instance key={i} position={[-61 + i * 3, 0.06, -4.5]} rotation-x={-PI / 2} />
        ))}
      </Instances>
    </group>
  );
}

export const CITY_ROADS: Seg[] = [
  ...GX.map((x) => [x, GZ[0]!, x, GZ[GZ.length - 1]!, STREET] as Seg),
  ...GZ.map((z) => [GX[0]!, z, GX[GX.length - 1]!, z, STREET] as Seg),
];
