// The supplier's landscaped site.
import { Instance, Instances } from "@react-three/drei";
import { useMemo } from "react";
import { PI, SurfaceMat, rand, std } from "./shared";
import { Sign } from "./textures";
import { Car } from "./vehicles";
import { Fence, type Seg } from "./ground";

// ---------- the supplier's site: landscaped grounds around the plant ----------
const SUP = { x0: 66, x1: 134, z0: -54, z1: 3 }; // site boundary (the main road is at z = 9)
const SUP_FENCE: Seg[] = [
  [SUP.x0, SUP.z0, SUP.x1, SUP.z0, 0],
  [SUP.x0, SUP.z0, SUP.x0, SUP.z1, 0],
  [SUP.x1, SUP.z0, SUP.x1, SUP.z1, 0],
  [SUP.x0, SUP.z1, 88, SUP.z1, 0],
  [96, SUP.z1, SUP.x1, SUP.z1, 0],
];
/** Hedges: [x, z, length, along x?]. They line the frontage and frame the forecourt. */
const SUP_HEDGES: [number, number, number, boolean][] = [
  [77, 1.6, 20, true],
  [126, 1.6, 14, true],
  [84.6, -6, 12, false],
  [124.4, -8.5, 7, false],
  [100, -27.2, 14, true],
];
const SUP_POND = { x: 120, z: -34, r: 4.6 };
const SUP_FLOWERS = ["#f472b6", "#facc15", "#fb7185", "#c084fc", "#fde68a"];
export function SupplierSite() {
  const flowers = useMemo(() => {
    const R = rand(64);
    const out: { p: [number, number, number]; c: string }[] = [];
    // beds along the plant front, either side of the entrance, and round the sign
    const beds: [number, number, number, number][] = [
      [94.5, -12.4, 4, 0.9],
      [106.5, -12.4, 4, 0.9],
      [80, -0.4, 6, 1.2],
      [SUP_POND.x, SUP_POND.z, 0, 0],
    ];
    for (const [bx, bz, w, d] of beds) {
      const n = w ? 26 : 30;
      for (let i = 0; i < n; i++) {
        const [x, z] = w
          ? [bx + (R() - 0.5) * w, bz + (R() - 0.5) * d]
          : (() => {
              const a = R() * PI * 2;
              const r = SUP_POND.r + 0.9 + R() * 0.9;
              return [bx + Math.cos(a) * r, bz + Math.sin(a) * r];
            })();
        out.push({ p: [x, 0.32 + R() * 0.12, z], c: SUP_FLOWERS[Math.floor(R() * 5)]! });
      }
    }
    return out;
  }, []);
  return (
    <group>
      {/* lawn over the whole site, with a paved forecourt and loading yard in front of the plant */}
      <mesh
        rotation-x={-PI / 2}
        position={[(SUP.x0 + SUP.x1) / 2, 0.014, (SUP.z0 + SUP.z1) / 2]}
        receiveShadow
      >
        <planeGeometry args={[SUP.x1 - SUP.x0, SUP.z1 - SUP.z0]} />
        <SurfaceMat name="grass" rx={16} ry={14} color="#86b866" roughness={1} />
      </mesh>
      <mesh rotation-x={-PI / 2} position={[104.5, 0.02, -5.5]} receiveShadow>
        <planeGeometry args={[39, 14]} />
        <SurfaceMat name="slab" rx={9} ry={3.5} color="#c3c6ca" />
      </mesh>
      {/* footpaths: forecourt → pond, and round the back of the plant */}
      {(
        [
          [116, -20, 2, 14],
          [100, -26, 34, 1.8],
          [83, -18, 1.8, 18],
        ] as const
      ).map(([x, z, w, d], i) => (
        <mesh key={i} rotation-x={-PI / 2} position={[x, 0.022, z]} receiveShadow>
          <planeGeometry args={[w, d]} />
          <SurfaceMat name="paving" rx={w / 2} ry={d / 2} color="#d9d5cc" />
        </mesh>
      ))}
      {/* parking bays on the east side of the forecourt */}
      <Instances limit={8}>
        <planeGeometry args={[0.12, 4.6]} />
        <meshStandardMaterial color="#f1f1ee" roughness={0.6} />
        {Array.from({ length: 6 }, (_, i) => (
          <Instance key={i} position={[112.5 + i * 2.6, 0.03, -9.4]} rotation-x={-PI / 2} />
        ))}
      </Instances>
      {(
        [
          ["#e5e7eb", 113.8],
          ["#1e3a5f", 116.4],
          ["#b91c1c", 121.6],
        ] as const
      ).map(([c, x]) => (
        <Car key={x} color={c} x={x} z={-9.4} yaw={PI / 2} />
      ))}
      {/* hedges */}
      <Instances limit={12} castShadow receiveShadow>
        <boxGeometry />
        {std("#3f7d3a", 0.95)}
        {SUP_HEDGES.map(([x, z, len, alongX], i) => (
          <Instance
            key={i}
            position={[x, 0.55, z]}
            scale={alongX ? [len, 1.1, 1.1] : [1.1, 1.1, len]}
          />
        ))}
      </Instances>
      {/* flower beds: dark soil with blooms */}
      {(
        [
          [94.5, -12.4, 4.4, 1.2],
          [106.5, -12.4, 4.4, 1.2],
          [80, -0.4, 6.6, 1.6],
        ] as const
      ).map(([x, z, w, d], i) => (
        <mesh key={i} position={[x, 0.12, z]} receiveShadow>
          <boxGeometry args={[w, 0.24, d]} />
          {std("#5b4636", 1)}
        </mesh>
      ))}
      <Instances limit={140}>
        <sphereGeometry args={[0.17, 8, 6]} />
        <meshStandardMaterial roughness={0.7} />
        {flowers.map((f, i) => (
          <Instance key={i} position={f.p} color={f.c} />
        ))}
      </Instances>
      {/* pond with a stone rim */}
      <mesh rotation-x={-PI / 2} position={[SUP_POND.x, 0.05, SUP_POND.z]}>
        <ringGeometry args={[SUP_POND.r, SUP_POND.r + 0.6, 48]} />
        {std("#a8a29e", 0.9)}
      </mesh>
      <mesh rotation-x={-PI / 2} position={[SUP_POND.x, 0.04, SUP_POND.z]}>
        <circleGeometry args={[SUP_POND.r, 48]} />
        <meshStandardMaterial color="#2f7fb0" roughness={0.08} metalness={0.3} />
      </mesh>
      {/* entrance sign on a low plinth */}
      <group position={[80, 0, -0.4]}>
        <mesh position-y={0.9} castShadow>
          <boxGeometry args={[6.2, 1.4, 0.5]} />
          {std("#334155", 0.6, 0.3)}
        </mesh>
        <Sign text="SUPPLIER · PUMP PARTS" width={5.6} position={[0, 0.95, 0.27]} color="#f9a8d4" />
      </group>
      {/* benches by the pond */}
      {[-1, 1].map((s) => (
        <mesh
          key={s}
          position={[SUP_POND.x + s * 7.4, 0.4, SUP_POND.z]}
          rotation-y={PI / 2}
          castShadow
        >
          <boxGeometry args={[2, 0.16, 0.6]} />
          {std("#8b5a2b", 0.8)}
        </mesh>
      ))}
      <Fence segs={SUP_FENCE} />
    </group>
  );
}
