// Ambient traffic on the public roads.
import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import * as THREE from "three";
import { TRUCK_AT, rand } from "./shared";
import { Car, Lorry } from "./vehicles";
import { CITY_ROADS, type Seg } from "./ground";

// ---------- ambient traffic on the public roads (drives on the right) ----------
// Every car keeps its distance to the one ahead in its lane, and cars on the north-south streets
// wait at each junction until the east-west road (and the campus trucks on the main road) is clear.
type Crossing = { stop: number; z: number; w: number }; // stop line (distance along the lane)
type Mover = {
  a: THREE.Vector2;
  dir: THREE.Vector2;
  len: number;
  speed: number;
  offset: number;
  lorry: boolean;
  lane: number; // offset to the right of the road centre
  laneId: number; // movers sharing a lane and direction
  half: number; // half the vehicle's length
  ns: boolean; // runs north-south (gives way at junctions)
  x: number; // the street's x, for north-south movers
  crossings: Crossing[];
  color: string;
};
const CAR_COLORS = [
  "#c4c8cc",
  "#1f2937",
  "#f3f4f6",
  "#1e3a5f",
  "#7f1d1d",
  "#9ca3af",
  "#3f3f46",
  "#e5e7eb",
];
const MAIN_ROAD: Seg = [-382, 9, 300, 9, 9]; // the campus trucks' road; public traffic only off campus
const CAR_HALF = 2.3;
const LORRY_HALF = 5;
const MOVERS: Mover[] = (() => {
  const out: Mover[] = [];
  const R = rand(77);
  const lanes: Seg[] = [...CITY_ROADS, [-160, 9, -382, 9, 9]];
  const eastWest = [...CITY_ROADS.filter(([, z1, , z2]) => z1 === z2), MAIN_ROAD];
  let laneId = 0;
  lanes.forEach(([x1, z1, x2, z2, w], i) => {
    for (const back of [false, true]) {
      const a = back ? new THREE.Vector2(x2, z2) : new THREE.Vector2(x1, z1);
      const b = back ? new THREE.Vector2(x1, z1) : new THREE.Vector2(x2, z2);
      const len = a.distanceTo(b);
      const dir = b.clone().sub(a).normalize();
      const ns = x1 === x2;
      const count = len > 300 ? 2 : 1;
      const speed = 9 + R() * 6; // one speed per lane, so nobody catches up through the car ahead
      const start = R();
      laneId++;
      for (let k = 0; k < count; k++) {
        const lorry = (i + k + (back ? 1 : 0)) % 4 === 0;
        const half = lorry ? LORRY_HALF : CAR_HALF;
        const crossings: Crossing[] = ns
          ? eastWest
              .filter(([ex1, , ex2]) => x1 >= Math.min(ex1, ex2) && x1 <= Math.max(ex1, ex2))
              .map(([, ez, , , ew]) => ({
                stop: Math.abs(ez - a.y) - ew / 2 - 1.2 - half,
                z: ez,
                w: ew,
              }))
              .filter((c) => c.stop > 0)
              .sort((p, q) => p.stop - q.stop)
          : [];
        out.push({
          a,
          dir,
          len,
          speed,
          offset: ((start + k / count) % 1) * len,
          lorry,
          lane: w / 4 + 0.2,
          laneId,
          half,
          ns,
          x: x1,
          crossings,
          color: CAR_COLORS[Math.floor(R() * CAR_COLORS.length)]!,
        });
      }
    }
  });
  return out;
})();
const posX = (m: Mover, d: number) => m.a.x + m.dir.x * d - m.dir.y * m.lane;
const posZ = (m: Mover, d: number) => m.a.y + m.dir.y * d + m.dir.x * m.lane;
/** Is the junction of street x with the east-west road at z busy, or about to be? */
function junctionBusy(x: number, c: Crossing, dist: Float32Array) {
  const clear = 6 + 1.5; // half the street's width plus a margin
  for (let j = 0; j < MOVERS.length; j++) {
    const o = MOVERS[j]!;
    if (o.ns || Math.abs(o.a.y - c.z) > 0.1) continue;
    const ahead = (x - posX(o, dist[j]!)) * o.dir.x; // its distance to the junction
    if (ahead > -(o.half + clear) && ahead < 34) return true;
  }
  if (Math.abs(c.z - 9) < 0.1)
    for (const t of [TRUCK_AT.in, TRUCK_AT.out])
      if (Math.abs(t.z - 9) < 6 && Math.abs(t.x - x) < 14) return true;
  return false;
}
export function Traffic() {
  const refs = useRef<(THREE.Group | null)[]>([]);
  const dist = useRef<Float32Array | null>(null);
  useFrame((_, delta) => {
    if (!dist.current) dist.current = Float32Array.from(MOVERS, (m) => m.offset);
    const d = dist.current;
    const dt = Math.min(delta, 0.1);
    MOVERS.forEach((m, i) => {
      let next = d[i]! + m.speed * dt;
      // keep a gap to the vehicle ahead in the same lane
      MOVERS.forEach((o, j) => {
        if (j === i || o.laneId !== m.laneId) return;
        const gap = (((d[j]! - d[i]!) % m.len) + m.len) % m.len;
        const min = o.half + m.half + 3;
        if (gap > 0 && gap < min + m.speed * dt + 1) next = Math.min(next, d[i]! + gap - min);
      });
      // give way at junctions
      if (m.ns)
        for (const c of m.crossings) {
          if (d[i]! > c.stop + 0.01) continue; // already past this stop line
          if (next >= c.stop && junctionBusy(m.x, c, d)) next = Math.min(next, c.stop);
          break;
        }
      next = Math.max(d[i]!, next);
      if (next >= m.len) next -= m.len;
      d[i] = next;
      const g = refs.current[i];
      if (!g) return;
      g.position.set(posX(m, next), 0, posZ(m, next));
      g.rotation.y = Math.atan2(-m.dir.y, m.dir.x);
    });
  });
  return (
    <>
      {MOVERS.map((m, i) => (
        <group key={i} ref={(g) => void (refs.current[i] = g)}>
          {m.lorry ? (
            <Lorry livery={m.color === "#f3f4f6" ? "#334155" : m.color} />
          ) : (
            <Car color={m.color} x={0} z={0} yaw={0} />
          )}
        </group>
      ))}
    </>
  );
}
