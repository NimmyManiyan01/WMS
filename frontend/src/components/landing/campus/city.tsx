// The commercial district around the campus: factories, logistics depots, offices and towers.
import { Instance, Instances } from "@react-three/drei";
import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { GLASS, PI, SurfaceMat, mat, rand, std } from "./shared";
import { canvas, signTexture } from "./textures";
import { FacadeBox, RoofUnits } from "./buildings";
import { Lorry } from "./vehicles";
import { GX, GZ, STREET, type Tree, Trees } from "./ground";

// ---------- the commercial district around the campus ----------
// The campus and the supplier each sit in their own grid block with a landscaped green belt, so
// the working sites stand apart from the city of shops, offices and towers around them.
const CAMPUS_BLOCK = { x: -186, z: -128 }; // the grid block the campus fills
const SUPPLIER_BLOCK = { x: 58, z: -128 }; // north half kept as the supplier's grounds and a park

/** The district round the work sites: factories, logistics depots and company offices. */
type LotKind = "factory" | "logistics" | "office" | "tower";
type Lot = {
  x: number; // plot centre and size
  z: number;
  lw: number;
  ld: number;
  bx: number; // building centre (set back towards the rear of the plot)
  bz: number;
  w: number;
  d: number;
  h: number;
  kind: LotKind;
  seed: number;
  name: string; // company name on the sign
};
const COMPANIES = [
  "APEX ENGINEERING",
  "NOVA MOTORS",
  "ORBIT PLASTICS",
  "TITAN STEEL",
  "HELIX PHARMA",
  "VERTEX ELECTRONICS",
  "ZENITH FOODS",
  "SUMMIT TEXTILES",
  "KINETIC AUTO PARTS",
  "ATLAS CHEMICALS",
  "PRIME PACKAGING",
  "BLUE RIVER LOGISTICS",
  "QUANTUM MACHINES",
  "EVEREST CABLES",
];
const TOWERS = ["TRADE CENTRE", "BUSINESS HUB", "TECH PARK", "FINANCE TOWER", "CORPORATE PLAZA"];
const ALL_LOTS: Lot[] = (() => {
  const out: Lot[] = [];
  const R = rand(99);
  for (let i = 0; i < GX.length - 1; i++)
    for (let j = 0; j < GZ.length - 1; j++) {
      if (GX[i] === CAMPUS_BLOCK.x && GZ[j] === CAMPUS_BLOCK.z) continue; // the campus itself
      const x1 = GX[i]! + STREET;
      const x2 = GX[i + 1]! - STREET;
      const z1 = GZ[j]! + STREET;
      const z2 = GZ[j + 1]! - STREET;
      const nx = Math.max(1, Math.round((x2 - x1) / 48));
      const nz = Math.max(1, Math.round((z2 - z1) / 48));
      const lw = (x2 - x1) / nx;
      const ld = (z2 - z1) / nz;
      for (let a = 0; a < nx; a++)
        for (let b = 0; b < nz; b++) {
          const x = x1 + (a + 0.5) * lw;
          const z = z1 + (b + 0.5) * ld;
          const r = R();
          const kind: LotKind =
            r < 0.42 ? "factory" : r < 0.62 ? "logistics" : r < 0.88 ? "office" : "tower";
          let w = lw * 0.6 - R() * 4;
          let d = ld * 0.4 - R() * 3;
          if (kind === "factory" || kind === "logistics") {
            w = lw * 0.62 - R() * 3; // halls leave room beside them for silos and the yard
            d = ld * 0.42 - R() * 2;
          }
          if (kind === "tower") w = d = Math.min(w, d + 2, 16);
          const h =
            kind === "factory"
              ? 9 + R() * 4
              : kind === "logistics"
                ? 10 + R() * 2
                : kind === "office"
                  ? 4.2 + 3.5 * (3 + Math.floor(R() * 4))
                  : 6 + 3.5 * (10 + Math.floor(R() * 10));
          const pd = kind === "tower" ? d + 4 : d;
          if (z - ld / 2 < 21 && z + ld / 2 > -3) continue; // keep the main road clear
          if (GX[i] === SUPPLIER_BLOCK.x && z < 24) continue; // the suppliers' plots
          out.push({
            x,
            z,
            lw,
            ld,
            bx: x + (R() - 0.5) * (lw - w - 12) * 0.5,
            bz: z - ld / 2 + pd / 2 + 6, // building at the back, car park in front
            w,
            d,
            h,
            kind,
            seed: Math.floor(R() * 1000),
            name:
              kind === "tower"
                ? TOWERS[Math.floor(R() * TOWERS.length)]!
                : COMPANIES[Math.floor(R() * COMPANIES.length)]!,
          });
        }
    }
  return out;
})();
/** A steady pseudo-random number for a plot, so thinning the city never reshuffles what stays. */
const plotHash = (x: number, z: number) => {
  const v = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return v - Math.floor(v);
};
/** Fewer buildings: about four plots in ten are left as small parks instead. */
/** The plots straight behind the assembly hall stay open, so the hall stands clear on the skyline. */
const behindAssembly = (l: { x: number; z: number }) => l.z < -128 && l.x > -130 && l.x < -40;
const keep = (l: Lot) => plotHash(l.x, l.z) > 0.4 && !behindAssembly(l);
const LOTS = ALL_LOTS.filter(keep);
const PARKS = ALL_LOTS.filter((l) => !keep(l));
const PARK_TREES: Tree[] = (() => {
  const R = rand(515);
  const out: Tree[] = [];
  for (const l of PARKS)
    for (let k = 0; k < 4; k++)
      out.push({
        x: l.x + (R() - 0.5) * (l.lw - 12),
        z: l.z + (R() - 0.5) * (l.ld - 12),
        s: 0.85 + R() * 0.35,
      });
  return out;
})();
/** Car-park stalls in front of each building: two facing rows with an aisle between. */
type Stall = { x: number; z: number; flip: boolean; car: string | null };
const PARK_COLORS = ["#c4c8cc", "#1f2937", "#f3f4f6", "#1e3a5f", "#7f1d1d", "#9ca3af", "#3f3f46"];
const STALLS: Stall[] = (() => {
  const R = rand(321);
  const out: Stall[] = [];
  for (const l of LOTS) {
    if (l.kind === "logistics") continue; // its forecourt is a truck yard
    const pd = l.kind === "tower" ? l.d + 4 : l.d;
    const z0 = l.bz + pd / 2 + 5; // clear of the entrance canopy
    const z1 = l.z + l.ld / 2 - 5; // inside the front planting strip
    if (z1 - z0 < 6) continue;
    const rows = z1 - z0 > 13 ? [z0 + 2.5, z1 - 2.5] : [z0 + 2.5];
    for (const [ri, rz] of rows.entries())
      for (let x = l.x - l.lw / 2 + 7; x <= l.x + l.lw / 2 - 7; x += 2.9)
        out.push({
          x,
          z: rz,
          flip: ri === 1,
          car: R() < 0.62 ? PARK_COLORS[Math.floor(R() * PARK_COLORS.length)]! : null,
        });
  }
  return out;
})();
/** A few street trees: one at a front corner of about a third of the plots. */
/** Woods in the fields round the district, so no bare ground shows on the horizon. */
const OUTER_TREES: Tree[] = (() => {
  const R = rand(777);
  const out: Tree[] = [];
  const [gx0, gx1] = [GX[0]! - 14, GX[GX.length - 1]! + 14];
  const [gz0, gz1] = [GZ[0]! - 14, GZ[GZ.length - 1]! + 14];
  for (let g = 0; g < 400 && out.length < 420; g++) {
    const cx = -760 + R() * 1440;
    const cz = -620 + R() * 1220;
    if (cx > gx0 - 10 && cx < gx1 + 10 && cz > gz0 - 10 && cz < gz1 + 10) continue;
    const n = 3 + Math.floor(R() * 5);
    for (let k = 0; k < n; k++) {
      const x = cx + (R() - 0.5) * 34;
      const z = cz + (R() - 0.5) * 34;
      if (x > gx0 && x < gx1 && z > gz0 && z < gz1) continue;
      out.push({ x, z, s: 1 + R() * 0.6 });
    }
  }
  return out;
})();
const CITY_TREES: Tree[] = (() => {
  const R = rand(123);
  const out: Tree[] = [];
  for (const l of LOTS) {
    if (R() > 0.35) continue;
    const sx = R() < 0.5 ? -1 : 1;
    out.push({ x: l.x + sx * (l.lw / 2 - 4), z: l.z + l.ld / 2 - 2.2, s: 0.85 + R() * 0.3 });
  }
  return out;
})();
function storefrontTexture(seed: number) {
  const [c, g] = canvas(512, 256);
  const R = rand(seed + 11);
  // warm lit interior behind glass, shelving and displays, then mullions and a transom
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, "#f4e2c4");
  grad.addColorStop(1, "#8a6a48");
  g.fillStyle = grad;
  g.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 26; i++) {
    g.fillStyle = `hsl(${R() * 360},${30 + R() * 40}%,${35 + R() * 30}%)`;
    g.fillRect(R() * 500, 110 + R() * 110, 10 + R() * 30, 12 + R() * 40);
  }
  g.fillStyle = "rgba(20,30,40,.25)";
  g.fillRect(0, 0, 512, 256);
  g.fillStyle = "#3b4048";
  g.fillRect(0, 0, 512, 46); // transom
  for (let p = 0; p <= 4; p++) g.fillRect(p * 128 - 4, 0, 8, 256);
  g.fillRect(0, 248, 512, 8);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
const storefrontCache = new Map<number, THREE.CanvasTexture>();
function storefront(seed: number) {
  const k = seed % 4;
  let t = storefrontCache.get(k);
  if (!t) storefrontCache.set(k, (t = storefrontTexture(k)));
  return t;
}
const CLAD = ["#e7e3da", "#d6d9dd", "#cfc6b8", "#eceff1"];
/** A podium: lit glass shopfronts at street level, solid cladding elsewhere. */
function Podium({ w, d, h, seed }: { w: number; d: number; h: number; seed: number }) {
  const mats = useMemo(() => {
    const t = storefront(seed).clone();
    t.repeat.set(Math.max(1, Math.round(w / 6)), 1);
    t.needsUpdate = true;
    const front = new THREE.MeshStandardMaterial({
      map: t,
      emissive: "#ffffff",
      emissiveMap: t,
      emissiveIntensity: 0.35,
      roughness: 0.15,
      metalness: 0.25,
    });
    const clad = mat(CLAD[seed % 4]!, 0.85);
    return [clad, clad, mat("#7a7f86", 0.95), clad, front, clad];
  }, [w, seed]);
  return (
    <mesh position-y={h / 2} material={mats} castShadow receiveShadow>
      <boxGeometry args={[w, h, d]} />
    </mesh>
  );
}
function NameSign({ text, w, color }: { text: string; w: number; color: string }) {
  const map = useMemo(() => signTexture(text), [text]);
  return (
    <group>
      <mesh castShadow>
        <boxGeometry args={[w, w * 0.16, 0.25]} />
        {std(color, 0.5, 0.2)}
      </mesh>
      <mesh position-z={0.13}>
        <planeGeometry args={[w * 0.94, w * 0.15]} />
        <meshStandardMaterial
          map={map}
          transparent
          emissive="#ffffff"
          emissiveMap={map}
          emissiveIntensity={0.6}
        />
      </mesh>
    </group>
  );
}
const HALL_TINT = ["#d5d9de", "#c9ced4", "#e2ddd2", "#b8c4cf", "#dcd6c8"];
const HALL_BAND = ["#1e3a8a", "#0f766e", "#9a3412", "#334155", "#166534", "#7c2d12"];
const rollerDoors = (w: number) => {
  const n = Math.max(2, Math.floor(w / 7));
  return Array.from({ length: n }, (_, k) => -w / 2 + ((k + 0.5) * w) / n);
};
/** A sawtooth roof: sloped sheet bays, each with a north-light glazing strip at its high edge. */
function SawtoothRoof({ w, d, bays }: { w: number; d: number; bays: number }) {
  const bw = w / bays;
  const rise = 1.7;
  const ang = Math.atan2(rise, bw);
  const len = Math.hypot(bw, rise);
  return (
    <>
      {Array.from({ length: bays }, (_, i) => {
        const x0 = -w / 2 + i * bw;
        return (
          <group key={i}>
            <mesh position={[x0 + bw / 2, rise / 2, 0]} rotation-z={ang} castShadow receiveShadow>
              <boxGeometry args={[len, 0.16, d]} />
              {std("#8d959c", 0.55, 0.55)}
            </mesh>
            <mesh position={[x0 + bw - 0.05, rise / 2, 0]} material={GLASS}>
              <boxGeometry args={[0.08, rise, d - 0.3]} />
            </mesh>
          </group>
        );
      })}
    </>
  );
}
/** A factory: clad production hall with a sawtooth roof, roller doors, chimney stacks and silos. */
function CityFactory({ l }: { l: Lot }) {
  const { w, d, h, seed } = l;
  const tint = HALL_TINT[seed % HALL_TINT.length]!;
  const band = HALL_BAND[seed % HALL_BAND.length]!;
  const stacks = 1 + (seed % 2);
  const tanks = seed % 3 === 0 ? 0 : 2 + (seed % 2);
  return (
    <group position={[l.bx, 0, l.bz]}>
      <mesh position-y={h / 2} castShadow receiveShadow>
        <boxGeometry args={[w, h, d]} />
        <SurfaceMat
          name="cladding"
          rx={w / 2.5}
          ry={1}
          rotate={PI / 2}
          color={tint}
          roughness={0.55}
          metalness={0.5}
        />
      </mesh>
      <group position-y={h}>
        <SawtoothRoof w={w} d={d} bays={Math.max(3, Math.round(w / 5))} />
      </group>
      {/* company band, name and roller doors on the yard side */}
      <mesh position={[0, h - 0.8, d / 2 + 0.04]}>
        <boxGeometry args={[w, 1.1, 0.06]} />
        {std(band, 0.5, 0.3)}
      </mesh>
      <group position={[-w / 4, h - 0.8, d / 2 + 0.12]}>
        <NameSign text={l.name} w={Math.min(w * 0.42, 11)} color={band} />
      </group>
      {rollerDoors(w).map((dx, k) => (
        <group key={k} position={[dx, 0, d / 2 + 0.05]}>
          <mesh position-y={2.3}>
            <boxGeometry args={[3.6, 4.6, 0.08]} />
            {std("#4b5563", 0.5, 0.5)}
          </mesh>
          <mesh position-y={4.9}>
            <boxGeometry args={[4.2, 0.18, 1.2]} />
            {std("#374151", 0.5, 0.5)}
          </mesh>
        </group>
      ))}
      {/* chimney stacks with red and white bands */}
      {Array.from({ length: stacks }, (_, k) => {
        const sx = w / 2 - 2.5 - k * 3.2;
        const sh = h + 10 + k * 2;
        return (
          <group key={k} position={[sx, 0, -d / 2 + 2.5]}>
            <mesh position-y={sh / 2} castShadow>
              <cylinderGeometry args={[0.55, 0.85, sh, 16]} />
              {std("#b9b4ab", 0.8)}
            </mesh>
            {[sh - 1.2, sh - 3].map((y, j) => (
              <mesh key={y} position-y={y}>
                <cylinderGeometry args={[0.6, 0.6, 0.9, 16]} />
                {std(j ? "#f8fafc" : "#b91c1c", 0.6)}
              </mesh>
            ))}
          </group>
        );
      })}
      {/* silos / process tanks beside the hall */}
      {Array.from({ length: tanks }, (_, k) => (
        <group key={k} position={[w / 2 + 3, 0, -d / 2 + 3 + k * 4.2]}>
          <mesh position-y={4} castShadow>
            <cylinderGeometry args={[1.8, 1.8, 8, 20]} />
            {std("#cfd4d9", 0.35, 0.8)}
          </mesh>
          <mesh position-y={8.7} castShadow>
            <coneGeometry args={[1.8, 1.4, 20]} />
            {std("#cfd4d9", 0.35, 0.8)}
          </mesh>
          <mesh position={[0, 4, 1.85]}>
            <boxGeometry args={[0.08, 8, 0.08]} />
            {std("#6b7280", 0.5, 0.7)}
          </mesh>
        </group>
      ))}
      {tanks > 0 && (
        <mesh position={[w / 2 + 1.2, 6.5, -d / 2 + 3]}>
          <boxGeometry args={[2.4, 0.3, 0.3]} />
          {std("#6b7280", 0.5, 0.7)}
        </mesh>
      )}
    </group>
  );
}
/** A logistics depot: tall distribution shed with a row of dock doors, a canopy and a trailer. */
function CityDepot({ l }: { l: Lot }) {
  const { w, d, h, seed } = l;
  const band = HALL_BAND[(seed + 2) % HALL_BAND.length]!;
  const docks = Math.max(3, Math.floor(w / 4.5));
  const xs = Array.from({ length: docks }, (_, k) => -w / 2 + ((k + 0.5) * w) / docks);
  const parked = xs[Math.floor(docks / 2)]!;
  const lights = Math.max(2, Math.floor(w / 8));
  return (
    <group position={[l.bx, 0, l.bz]}>
      <mesh position-y={h / 2} castShadow receiveShadow>
        <boxGeometry args={[w, h, d]} />
        <SurfaceMat
          name="cladding"
          rx={w / 2.5}
          ry={1}
          rotate={PI / 2}
          color="#d9dde2"
          roughness={0.5}
          metalness={0.55}
        />
      </mesh>
      {/* roof with translucent skylight strips */}
      {Array.from({ length: lights }, (_, k) => (
        <mesh key={k} position={[-w / 2 + ((k + 0.5) * w) / lights, h + 0.06, 0]}>
          <boxGeometry args={[1.2, 0.1, d - 3]} />
          {std("#e8f1f6", 0.3, 0.1)}
        </mesh>
      ))}
      <mesh position={[0, h - 0.9, d / 2 + 0.04]}>
        <boxGeometry args={[w, 1.3, 0.06]} />
        {std(band, 0.5, 0.3)}
      </mesh>
      <group position={[0, h - 0.9, d / 2 + 0.12]}>
        <NameSign text={l.name} w={Math.min(w * 0.45, 12)} color={band} />
      </group>
      <mesh position={[0, 4.6, d / 2 + 1.4]} castShadow>
        <boxGeometry args={[w, 0.2, 2.8]} />
        {std("#9aa3ad", 0.5, 0.6)}
      </mesh>
      {xs.map((dx) => (
        <group key={dx} position={[dx, 0, d / 2 + 0.05]}>
          <mesh position-y={2.2}>
            <boxGeometry args={[2.8, 3.2, 0.08]} />
            {std("#475569", 0.5, 0.5)}
          </mesh>
          {[-1.5, 1.5].map((bx) => (
            <mesh key={bx} position={[bx, 0.75, 0.2]}>
              <boxGeometry args={[0.25, 0.5, 0.3]} />
              {std("#111827", 0.9)}
            </mesh>
          ))}
        </group>
      ))}
      <group position={[parked, 0, d / 2 + 5.4]} rotation-y={-PI / 2}>
        <Lorry livery={band} />
      </group>
    </group>
  );
}
function CityBuilding({ l }: { l: Lot }) {
  const { kind, w, d, h, seed } = l;
  if (kind === "factory") return <CityFactory l={l} />;
  if (kind === "logistics") return <CityDepot l={l} />;
  const podH = kind === "tower" ? 6 : 4.4;
  const pw = kind === "tower" ? w + 4 : w;
  const pd = kind === "tower" ? d + 4 : d;
  const upper = h - podH;
  return (
    <group position={[l.bx, 0, l.bz]}>
      <Podium w={pw} d={pd} h={podH} seed={seed} />
      {/* entrance canopy over the lobby */}
      <mesh position={[0, podH - 0.9, pd / 2 + 1.1]} castShadow>
        <boxGeometry args={[Math.min(pw * 0.55, 12), 0.22, 2.2]} />
        {std("#2f3640", 0.4, 0.6)}
      </mesh>
      <group position-y={podH}>
        <FacadeBox
          kind={kind === "tower" ? "tower" : "office"}
          w={w}
          h={upper}
          d={d}
          seed={seed}
          floors={Math.max(1, Math.round(upper / 3.5))}
        />
        {kind === "tower" ? (
          <>
            {/* crown: a darker glass band and a set-back plant room */}
            <mesh position-y={upper + 1.2} castShadow material={GLASS}>
              <boxGeometry args={[w + 0.5, 2.4, d + 0.5]} />
            </mesh>
            <group position={[0, upper + 1.6, d / 2 + 0.3]}>
              <NameSign text={l.name} w={Math.min(w * 0.8, 11)} color="#0f172a" />
            </group>
            <RoofUnits w={w - 2} d={d - 2} h={upper + 2.4} seed={seed} />
            {seed % 3 === 0 && (
              <mesh position-y={upper + 6} castShadow>
                <cylinderGeometry args={[0.08, 0.14, 7, 8]} />
                {std("#9ca3af", 0.4, 0.8)}
              </mesh>
            )}
          </>
        ) : (
          <RoofUnits w={w} d={d} h={upper} seed={seed} />
        )}
      </group>
      {kind === "office" && (
        <group position={[0, h + 1.1, d / 2 - 0.4]}>
          <NameSign text={l.name} w={Math.min(w * 0.55, 9)} color="#0f172a" />
        </group>
      )}
    </group>
  );
}
/** Darkens everything inside it (on its own copies of the materials), so the city recedes and our
 * campus and the suppliers stand out. Keeps checking for a few seconds, for late-loading parts. */
function Dim({ k, children }: { k: number; children: React.ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  const frames = useRef(0);
  const copies = useMemo(() => new Map<THREE.Material, THREE.Material>(), []);
  useFrame(() => {
    if (frames.current > 240 || !ref.current) return;
    frames.current++;
    const dim = (m: THREE.Material) => {
      if (m.userData.dimmed) return m;
      let c = copies.get(m);
      if (!c) {
        c = m.clone();
        c.userData.dimmed = true;
        const s = c as THREE.MeshStandardMaterial;
        s.color?.multiplyScalar(k);
        s.emissive?.multiplyScalar(k);
        copies.set(m, c);
      }
      return c;
    };
    ref.current.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(dim) : dim(mesh.material);
    });
  });
  return <group ref={ref}>{children}</group>;
}

export function City() {
  const stripes = useMemo(() => STALLS.map((s) => ({ x: s.x - 1.45, z: s.z })), []);
  const cars = useMemo(() => STALLS.filter((s) => s.car), []);
  return (
    // the whole district is dimmed, so our campus and the suppliers stand out
    <Dim k={0.42}>
      {/* each plot: paved forecourt, planted borders, an asphalt car park in front of the building */}
      <Instances frustumCulled={false} limit={LOTS.length + 4} receiveShadow>
        <planeGeometry />
        {std("#cfccc5", 0.95)}
        {LOTS.map((l, i) => (
          <Instance
            key={i}
            position={[l.x, 0.02, l.z]}
            rotation-x={-PI / 2}
            scale={[l.lw - 2, l.ld - 2, 1]}
          />
        ))}
      </Instances>
      <Instances frustumCulled={false} limit={LOTS.length * 4 + 4} receiveShadow>
        <planeGeometry />
        {std("#7fae5c", 1)}
        {LOTS.flatMap((l, i) => [
          <Instance
            key={`f${i}`}
            position={[l.x, 0.026, l.z + l.ld / 2 - 2.2]}
            rotation-x={-PI / 2}
            scale={[l.lw - 2, 2.8, 1]}
          />,
          <Instance
            key={`b${i}`}
            position={[l.x, 0.026, l.z - l.ld / 2 + 2.2]}
            rotation-x={-PI / 2}
            scale={[l.lw - 2, 2.8, 1]}
          />,
          ...[-1, 1].map((sx) => (
            <Instance
              key={`s${i}${sx}`}
              position={[l.x + sx * (l.lw / 2 - 2.2), 0.026, l.z]}
              rotation-x={-PI / 2}
              scale={[2.8, l.ld - 2, 1]}
            />
          )),
        ])}
      </Instances>
      <Instances frustumCulled={false} limit={LOTS.length + 4} receiveShadow>
        <planeGeometry />
        {std("#6b7077", 0.95)}
        {LOTS.map((l, i) => {
          const pd = l.kind === "tower" ? l.d + 4 : l.d;
          const z0 = l.bz + pd / 2 + 4;
          const z1 = l.z + l.ld / 2 - 4;
          return (
            <Instance
              key={i}
              position={[l.x, 0.03, (z0 + z1) / 2]}
              rotation-x={-PI / 2}
              scale={[l.lw - 10, Math.max(0.01, z1 - z0), 1]}
            />
          );
        })}
      </Instances>
      <Instances frustumCulled={false} limit={stripes.length + 4}>
        <planeGeometry args={[0.12, 4.8]} />
        <meshStandardMaterial color="#eeeeea" roughness={0.6} />
        {stripes.map((s, i) => (
          <Instance key={i} position={[s.x, 0.035, s.z]} rotation-x={-PI / 2} />
        ))}
      </Instances>
      {/* parked cars: body, glasshouse and a dark undercarriage */}
      <Instances frustumCulled={false} limit={cars.length + 4} castShadow>
        <boxGeometry args={[1.8, 0.72, 4.4]} />
        <meshStandardMaterial roughness={0.3} metalness={0.7} />
        {cars.map((c, i) => (
          <Instance key={i} position={[c.x, 0.72, c.z]} color={c.car!} />
        ))}
      </Instances>
      <Instances frustumCulled={false} limit={cars.length + 4}>
        <boxGeometry args={[1.58, 0.58, 2.3]} />
        <meshStandardMaterial color="#1b2a3a" roughness={0.05} metalness={0.9} />
        {cars.map((c, i) => (
          <Instance key={i} position={[c.x, 1.36, c.z + (c.flip ? 0.25 : -0.25)]} />
        ))}
      </Instances>
      <Instances frustumCulled={false} limit={cars.length + 4}>
        <boxGeometry args={[1.86, 0.5, 3.3]} />
        <meshStandardMaterial color="#111317" roughness={0.9} />
        {cars.map((c, i) => (
          <Instance key={i} position={[c.x, 0.3, c.z]} />
        ))}
      </Instances>
      <Trees list={CITY_TREES} />
      {/* the plots left open: a lawn with a few trees */}
      <Instances frustumCulled={false} limit={PARKS.length + 2} receiveShadow>
        <planeGeometry />
        {std("#86b866", 1)}
        {PARKS.map((l, i) => (
          <Instance
            key={i}
            position={[l.x, 0.02, l.z]}
            rotation-x={-PI / 2}
            scale={[l.lw - 4, l.ld - 4, 1]}
          />
        ))}
      </Instances>
      <Trees list={PARK_TREES} />
      <Trees list={OUTER_TREES} />
      {LOTS.map((l, i) => (
        <CityBuilding key={i} l={l} />
      ))}
    </Dim>
  );
}
