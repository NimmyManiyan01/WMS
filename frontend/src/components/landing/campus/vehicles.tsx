// Vehicles and keyframed routes: lorries, the inbound/outbound truck, cars, the forklift and containers.
import { useFrame } from "@react-three/fiber";
import { Instance, Instances, RoundedBox } from "@react-three/drei";
import { useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import {
  FG_SLOT,
  GLASS,
  LOC_PASTED_AT,
  PI,
  RM_QR_AT,
  SurfaceMat,
  clamp01,
  mat,
  pulse,
  smooth,
  std,
} from "./shared";
import { LABELS, PalletLabels, signTexture } from "./textures";
import { Person } from "./people";

// ---------- vehicles (forward is +x); forklift keyframes are [time (scene + t), x, z, yaw] ----------
type Key = [number, number, number, number];
// ---------- truck routes: smooth curves, the cab always facing the way it drives ----------
/** One movement: drive (or reverse) along a curve through pts between progress t[0] and t[1]. */
type Leg = { t: [number, number]; pts: [number, number][]; rev?: boolean };
/** start = [x, z, yaw] before the first leg; between legs the truck waits where it stopped. */
export type Route = { start: [number, number, number]; legs: Leg[] };
// Lanes on the main road (centre z = 9, drive on the right): westbound north, eastbound south.
const WEST = 6.6;
const EAST = 11.4;
/** Off-screen parking spot, east of the visible road (hidden beyond x = 200). */
const AWAY = 230;
export const TRUCK_IN: Route = {
  start: [90.3, -6, -PI / 2],
  legs: [
    // out of the supplier's yard, right turn onto the main road, up to the gate barrier
    {
      t: [10.05, 10.6],
      pts: [
        [90.3, -6],
        [90.3, 0],
        [89.6, 3.8],
        [86.8, 6.1],
        [82, WEST],
        [60, WEST],
        [36.4, WEST],
      ],
    },
    // waits for the guard's scan, then pulls past bay 2 ...
    {
      t: [10.82, 11.3],
      pts: [
        [36.4, WEST],
        [27, WEST],
        [14, WEST],
        [1, WEST],
      ],
    },
    // ... and reverses in, swinging the trailer round onto the dock
    {
      t: [11.3, 11.8],
      rev: true,
      pts: [
        [1, WEST],
        [5, WEST],
        [8.6, 5.8],
        [11, 4.1],
        [12, 1.9],
        [12, 0.6],
      ],
    },
    // unloaded: left turn across to the eastbound lane, stops at the exit barrier ...
    {
      t: [13.2, 13.52],
      pts: [
        [12, 0.6],
        [12, 3.6],
        [12.6, 7.4],
        [14.6, 10.4],
        [17, EAST],
        [24, EAST],
      ],
    },
    // ... and leaves once it lifts
    {
      t: [13.62, 14.05],
      pts: [
        [24, EAST],
        [40, EAST],
        [100, EAST],
        [AWAY, EAST],
      ],
    },
  ],
};
export const TRUCK_OUT: Route = {
  start: [AWAY, WEST, PI],
  legs: [
    {
      t: [16.6, 16.98],
      pts: [
        [AWAY, WEST],
        [120, WEST],
        [42, WEST],
      ],
    },
    {
      t: [17.06, 17.38],
      pts: [
        [42, WEST],
        [30, WEST],
        [16, WEST],
        [7, WEST],
      ],
    },
    {
      t: [17.38, 17.62],
      rev: true,
      pts: [
        [7, WEST],
        [11, WEST],
        [14.6, 5.8],
        [17, 4.1],
        [18, 1.9],
        [18, 0.6],
      ],
    },
    {
      t: [18.15, 18.4],
      pts: [
        [18, 0.6],
        [18, 3.6],
        [18.6, 7.4],
        [20.6, 10.4],
        [23, EAST],
        [25.5, EAST],
      ],
    },
    {
      t: [18.66, 19],
      pts: [
        [25.5, EAST],
        [33, EAST],
        [42, EAST],
      ],
    },
  ],
};
const curves = new WeakMap<Leg, THREE.CatmullRomCurve3>();
const curveOf = (l: Leg) => {
  let c = curves.get(l);
  if (!c) {
    c = new THREE.CatmullRomCurve3(
      l.pts.map(([x, z]) => new THREE.Vector3(x, 0, z)),
      false,
      "centripetal",
    );
    curves.set(l, c);
  }
  return c;
};
const AT = new THREE.Vector3();
function drive(o: THREE.Object3D, r: Route, p: number) {
  let [x, z, yaw] = r.start;
  for (const l of r.legs) {
    if (p < l.t[0]) break;
    const u = smooth(clamp01((p - l.t[0]) / (l.t[1] - l.t[0])));
    const c = curveOf(l);
    c.getPointAt(u, AT);
    x = AT.x;
    z = AT.z;
    c.getTangentAt(u, AT);
    // forward is local +x; when reversing the cab points away from the direction of travel
    yaw = l.rev ? Math.atan2(AT.z, -AT.x) : Math.atan2(-AT.z, AT.x);
    if (p < l.t[1]) break;
  }
  o.position.set(x, 0, z);
  o.rotation.y = yaw;
  o.visible = x < 200;
}

const FORKLIFT: Key[] = [
  [0, 5, -7, 0],
  [12.1, 5, -7, 0],
  [12.35, 12, -6.2, -PI / 2],
  [12.55, 12, -3.6, -PI / 2],
  [12.75, 12, -6.6, -PI / 2],
  [13, 12, -7.4, -PI / 2],
  [14.05, 12, -7.4, -PI / 2],
  [14.35, 14, -8.4, PI / 2],
  [14.75, 14, -8.4, PI / 2],
  [14.95, 5, -7.5, PI],
  [15.15, -12, -7.5, PI],
  [15.35, -12, -20, PI / 2],
  [15.55, -12, -56, PI / 2],
  [15.7, -35, -58, PI],
  [15.95, -35, -58, PI],
  [16.15, -35, -58, PI],
  [16.3, -12, -55, -PI / 2],
  [16.55, -12, -9, -PI / 2],
  [16.75, 10, -7.2, 0],
  // finished goods go to their own rack in the FG store at the back, not the raw material racks:
  // east cross aisle, north, then along the FG aisle to the slot
  [16.83, 27.8, -7.2, 0],
  [16.9, 27.8, -25.1, PI / 2],
  [16.97, FG_SLOT[0], -25.1, PI],
  [17.0, FG_SLOT[0], FG_SLOT[2] + 2.2, PI / 2],
  [17.2, FG_SLOT[0], FG_SLOT[2] + 2.2, PI / 2],
  [17.25, FG_SLOT[0], -25.1, PI / 2],
  [17.35, 27.8, -25.1, 0],
  [17.47, 27.8, -7.2, -PI / 2],
  [17.6, 18, -6.6, -PI / 2],
  [17.7, 18, -3.6, -PI / 2],
  [17.9, 18, -6.6, -PI / 2],
  [18.2, 5, -7, 0],
];
function place(o: THREE.Object3D, keys: Key[], p: number) {
  let i = 0;
  while (i < keys.length - 2 && p > keys[i + 1]![0]) i++;
  const a = keys[i]!;
  const b = keys[i + 1]!;
  const f = smooth(clamp01((p - a[0]) / Math.max(1e-6, b[0] - a[0])));
  const dy = Math.atan2(Math.sin(b[3] - a[3]), Math.cos(b[3] - a[3]));
  o.position.set(a[1] + (b[1] - a[1]) * f, 0, a[2] + (b[2] - a[2]) * f);
  o.rotation.y = a[3] + dy * f;
  o.visible = o.position.x < 200;
}

const WHEEL = new THREE.CylinderGeometry(0.5, 0.5, 0.34, 22);
const RIM = new THREE.CylinderGeometry(0.27, 0.27, 0.36, 16);
function Wheels({ xs, z, r = 1 }: { xs: number[]; z: number; r?: number }) {
  return (
    <>
      {xs.flatMap((x) =>
        [z, -z].map((zz) => (
          <group key={`${x}${zz}`} position={[x, 0.5 * r, zz]} rotation-x={PI / 2} scale={r}>
            <mesh geometry={WHEEL} material={mat("#141414", 0.9)} castShadow />
            <mesh geometry={RIM} material={mat("#c0c4c8", 0.3, 0.9)} />
          </group>
        )),
      )}
    </>
  );
}

const RIBS = Array.from({ length: 12 }, (_, i) => -4.45 + i * 0.59);
export function Lorry({ livery }: { livery: string }) {
  const logo = useMemo(() => signTexture("WAREHUB 360 LOGISTICS", "#0f172a"), []);
  return (
    <group>
      {/* insulated box body with corrugation ribs, roof rails and a livery stripe */}
      <RoundedBox
        args={[6.9, 2.9, 2.5]}
        radius={0.06}
        position={[-1.2, 2.2, 0]}
        castShadow
        receiveShadow
      >
        {std("#f4f5f6", 0.45, 0.1)}
      </RoundedBox>
      <Instances frustumCulled={false} limit={32}>
        <boxGeometry />
        {std("#dde1e5", 0.5, 0.3)}
        {[1.265, -1.265].flatMap((z) =>
          RIBS.map((x) => (
            <Instance key={`${x}${z}`} position={[x, 2.2, z]} scale={[0.05, 2.82, 0.03]} />
          )),
        )}
      </Instances>
      {[1.24, -1.24].map((z) => (
        <mesh key={z} position={[-1.2, 3.62, z]}>
          <boxGeometry args={[6.9, 0.08, 0.06]} />
          {std("#aeb4ba", 0.4, 0.7)}
        </mesh>
      ))}
      {[1.29, -1.29].map((z) => (
        <group key={z}>
          <mesh position={[-1.2, 1.15, z]}>
            <boxGeometry args={[6.9, 0.32, 0.02]} />
            {std(livery, 0.4, 0.2)}
          </mesh>
          <mesh position={[-1.2, 2.45, z]} rotation-y={z > 0 ? 0 : PI}>
            <planeGeometry args={[5, 0.78]} />
            <meshStandardMaterial map={logo} transparent roughness={0.5} />
          </mesh>
        </group>
      ))}
      {/* rear doors: frame, split, locking bars, tail lights and underrun guard */}
      <mesh position={[-4.67, 2.2, 0]}>
        <boxGeometry args={[0.06, 2.86, 2.46]} />
        {std("#e2e5e8", 0.5, 0.3)}
      </mesh>
      {[-0.75, -0.25, 0.25, 0.75].map((z) => (
        <mesh key={z} position={[-4.71, 2.2, z]}>
          <boxGeometry args={[0.04, 2.6, 0.05]} />
          {std("#8a9096", 0.4, 0.8)}
        </mesh>
      ))}
      <mesh position={[-4.71, 2.2, 0]}>
        <boxGeometry args={[0.03, 2.8, 0.03]} />
        {std("#3a3f45", 0.6)}
      </mesh>
      {[1.0, -1.0].map((z) => (
        <mesh key={z} position={[-4.72, 0.95, z]}>
          <boxGeometry args={[0.05, 0.22, 0.35]} />
          <meshStandardMaterial color="#b91c1c" emissive="#ef4444" emissiveIntensity={1.4} />
        </mesh>
      ))}
      <mesh position={[-4.6, 0.55, 0]}>
        <boxGeometry args={[0.1, 0.14, 2.2]} />
        {std("#2b2f36", 0.6, 0.5)}
      </mesh>
      {/* chassis, side guards, fuel tank and mudflaps */}
      <mesh position={[0, 0.72, 0]} castShadow>
        <boxGeometry args={[9.3, 0.3, 1.9]} />
        {std("#1f2328", 0.7, 0.4)}
      </mesh>
      {[1.12, -1.12].map((z) => (
        <group key={z}>
          <mesh position={[-0.4, 0.7, z]}>
            <boxGeometry args={[3.2, 0.1, 0.04]} />
            {std("#9aa1a8", 0.4, 0.8)}
          </mesh>
          <mesh position={[-4.15, 0.55, z * 0.95]}>
            <boxGeometry args={[0.04, 0.6, 0.5]} />
            {std("#111317", 0.9)}
          </mesh>
        </group>
      ))}
      <mesh position={[1.75, 0.82, 1.0]} rotation-z={PI / 2} castShadow>
        <cylinderGeometry args={[0.3, 0.3, 1.1, 18]} />
        {std("#c9ced3", 0.25, 0.9)}
      </mesh>
      {/* cab: body, roof deflector, raked windscreen, grille, bumper, mirrors, steps */}
      <RoundedBox args={[2.3, 2.4, 2.45]} radius={0.18} position={[3.45, 2.0, 0]} castShadow>
        {std(livery, 0.3, 0.4)}
      </RoundedBox>
      <mesh position={[3.05, 3.42, 0]} rotation-z={0.32} castShadow>
        <boxGeometry args={[1.7, 0.1, 2.3]} />
        {std(livery, 0.3, 0.4)}
      </mesh>
      {[1.13, -1.13].map((z) => (
        <mesh key={z} position={[2.85, 3.38, z]} rotation-z={0.32}>
          <boxGeometry args={[1.45, 0.42, 0.05]} />
          {std(livery, 0.3, 0.4)}
        </mesh>
      ))}
      <mesh position={[4.57, 2.5, 0]} rotation-z={-0.1} material={GLASS}>
        <boxGeometry args={[0.06, 1.0, 2.15]} />
      </mesh>
      {[1.235, -1.235].map((z) => (
        <mesh key={z} position={[3.8, 2.5, z]} material={GLASS}>
          <boxGeometry args={[1.05, 0.85, 0.03]} />
        </mesh>
      ))}
      <mesh position={[4.62, 1.3, 0]}>
        <boxGeometry args={[0.08, 0.8, 1.5]} />
        {std("#1c1f24", 0.5, 0.6)}
      </mesh>
      {[1.05, 1.25, 1.45, 1.65].map((y) => (
        <mesh key={y} position={[4.67, y, 0]}>
          <boxGeometry args={[0.03, 0.05, 1.45]} />
          {std("#c9ced3", 0.25, 0.9)}
        </mesh>
      ))}
      <mesh position={[4.68, 0.78, 0]} castShadow>
        <boxGeometry args={[0.24, 0.42, 2.5]} />
        {std("#3b4049", 0.5, 0.4)}
      </mesh>
      {[0.95, -0.95].map((z) => (
        <mesh key={z} position={[4.66, 1.32, z]}>
          <boxGeometry args={[0.06, 0.22, 0.38]} />
          <meshStandardMaterial color="#fffbe6" emissive="#fff3c4" emissiveIntensity={1.5} />
        </mesh>
      ))}
      {[1, -1].map((s) => (
        <group key={s}>
          <mesh position={[4.35, 2.75, s * 1.4]}>
            <boxGeometry args={[0.05, 0.05, 0.35]} />
            {std("#1c1f24", 0.5, 0.5)}
          </mesh>
          <mesh position={[4.32, 2.5, s * 1.58]}>
            <boxGeometry args={[0.08, 0.55, 0.18]} />
            {std("#1c1f24", 0.4, 0.5)}
          </mesh>
          <mesh position={[3.0, 0.82, s * 1.2]}>
            <boxGeometry args={[0.55, 0.07, 0.3]} />
            {std("#9aa1a8", 0.4, 0.8)}
          </mesh>
          <mesh position={[3.6, 1.13, s * 1.1]}>
            <boxGeometry args={[1.25, 0.1, 0.4]} />
            {std("#1c1f24", 0.7)}
          </mesh>
        </group>
      ))}
      <Wheels xs={[3.6, -2.3, -3.6]} z={1.05} />
      <Wheels xs={[-2.3, -3.6]} z={0.7} />
    </group>
  );
}
export function Truck({
  route,
  progress,
  livery,
  at,
}: {
  route: Route;
  progress: RefObject<number>;
  livery: string;
  at?: THREE.Vector3; // receives the truck's position each frame (for its gate ID tag)
}) {
  const ref = useRef<THREE.Group>(null);
  useFrame(() => {
    if (!ref.current) return;
    drive(ref.current, route, progress.current ?? 0);
    at?.copy(ref.current.position);
  });
  return (
    <group ref={ref}>
      <Lorry livery={livery} />
    </group>
  );
}

export function Car({ color, x, z, yaw }: { color: string; x: number; z: number; yaw: number }) {
  return (
    <group position={[x, 0, z]} rotation-y={yaw}>
      <RoundedBox args={[4.5, 0.75, 1.82]} radius={0.22} position-y={0.72} castShadow>
        {std(color, 0.25, 0.75)}
      </RoundedBox>
      <RoundedBox args={[2.4, 0.62, 1.62]} radius={0.22} position={[-0.25, 1.28, 0]} castShadow>
        <meshStandardMaterial color="#1b2a3a" roughness={0.05} metalness={0.9} />
      </RoundedBox>
      <Wheels xs={[1.45, -1.4]} z={0.82} r={0.7} />
    </group>
  );
}

export function Forklift({ progress }: { progress: RefObject<number> }) {
  const ref = useRef<THREE.Group>(null);
  const forks = useRef<THREE.Group>(null);
  const loads = useRef<(THREE.Group | null)[]>([]);
  const firstQr = useRef<THREE.Group>(null);
  const locOn = useRef<THREE.Group>(null);
  useFrame(() => {
    const p = progress.current ?? 0;
    if (ref.current) place(ref.current, FORKLIFT, p);
    if (forks.current) forks.current.position.y = 1.9 * pulse(p, 14.4, 14.8);
    const show = [
      pulse(p, 12.55, 14.75),
      pulse(p, 14.95, 15.8),
      pulse(p, 16.05, 17.0) + pulse(p, 17.2, 17.7),
    ];
    loads.current.forEach((m, i) => m && (m.visible = (show[i] ?? 0) > 0.5));
    // the unloaded pallet is only labelled once it passes quality inspection,
    // and gets its location label once that is printed and pasted on (scene 13)
    if (firstQr.current) firstQr.current.visible = p > RM_QR_AT;
    if (locOn.current) locOn.current.visible = p > LOC_PASTED_AT;
  });
  return (
    <group ref={ref}>
      <RoundedBox args={[1.9, 1, 1.3]} radius={0.12} position={[0, 0.8, 0]} castShadow>
        {std("#e8a90c", 0.35, 0.3)}
      </RoundedBox>
      <mesh position={[-0.9, 1, 0]} castShadow>
        <boxGeometry args={[0.45, 1.2, 1.25]} />
        {std("#2d3136", 0.6, 0.5)}
      </mesh>
      {[-0.55, 0.55].flatMap((z) =>
        [-0.5, 0.6].map((x) => (
          <mesh key={`${x}${z}`} position={[x, 2.05, z]}>
            <boxGeometry args={[0.06, 1.5, 0.06]} />
            {std("#1a1d21", 0.5, 0.6)}
          </mesh>
        )),
      )}
      <mesh position={[0.05, 2.8, 0]}>
        <boxGeometry args={[1.3, 0.06, 1.2]} />
        {std("#1a1d21", 0.5, 0.6)}
      </mesh>
      <mesh position={[1.05, 1.7, 0]}>
        <boxGeometry args={[0.12, 3.2, 1]} />
        {std("#25292e", 0.5, 0.6)}
      </mesh>
      <group ref={forks}>
        {[-0.36, 0.36].map((z) => (
          <mesh key={z} position={[1.75, 0.22, z]}>
            <boxGeometry args={[1.35, 0.06, 0.16]} />
            {std("#8b9198", 0.4, 0.8)}
          </mesh>
        ))}
        {(
          [
            ["#b48a5c", LABELS.grn(1)], // unloaded raw material, then putaway
            ["#b48a5c", LABELS.grn(7)], // raw material issued to assembly
            ["#3f6db5", LABELS.fg], // finished good
          ] as const
        ).map(([c, label], i) => (
          <group
            key={i}
            ref={(m) => void (loads.current[i] = m)}
            position={[1.8, 0.9, 0]}
            visible={false}
          >
            <mesh castShadow>
              <boxGeometry args={[1.3, 1.2, 1.1]} />
              {std(c, 0.85)}
            </mesh>
            {/* labels on the front and both sides: GRN / FG on top, location below */}
            <group ref={i === 0 ? firstQr : undefined}>
              <PalletLabels label={label} y={0.3} />
            </group>
            {i === 0 && (
              <group ref={locOn}>
                <PalletLabels label={LABELS.loc} y={-0.3} />
              </group>
            )}
          </group>
        ))}
      </group>
      <Wheels xs={[0.65, -0.6]} z={0.6} r={0.62} />
      <Person outfit="vest" mode="sit" seed={11} position={[-0.25, 0.15, 0]} yaw={PI / 2} />
    </group>
  );
}

export function Container({
  x,
  z,
  yaw = 0,
  y = 0,
  color,
}: {
  x: number;
  z: number;
  yaw?: number;
  y?: number;
  color: string;
}) {
  return (
    <mesh position={[x, y + 1.3, z]} rotation-y={yaw} castShadow receiveShadow>
      <boxGeometry args={[6.1, 2.6, 2.45]} />
      <SurfaceMat
        name="cladding"
        rx={3}
        ry={1}
        rotate={PI / 2}
        color={color}
        roughness={0.6}
        metalness={0.4}
      />
    </mesh>
  );
}
