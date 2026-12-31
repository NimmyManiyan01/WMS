// Ambient traffic on the public roads.
import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import * as THREE from "three";
import { rand } from "./shared";
import { Car, Lorry } from "./vehicles";
import { CITY_ROADS, type Seg } from "./ground";

// ---------- ambient traffic on the public roads (drives on the right) ----------
type Mover = {
  a: THREE.Vector2;
  dir: THREE.Vector2;
  len: number;
  speed: number;
  offset: number;
  lorry: boolean;
  lane: number; // offset to the right of the road centre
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
const MOVERS: Mover[] = (() => {
  const out: Mover[] = [];
  const R = rand(77);
  const lanes: Seg[] = [...CITY_ROADS, [70, 9, 300, 9, 9], [-160, 9, -382, 9, 9]];
  lanes.forEach(([x1, z1, x2, z2, w], i) => {
    for (const back of [false, true]) {
      const a = back ? new THREE.Vector2(x2, z2) : new THREE.Vector2(x1, z1);
      const b = back ? new THREE.Vector2(x1, z1) : new THREE.Vector2(x2, z2);
      const len = a.distanceTo(b);
      const dir = b.clone().sub(a).normalize();
      const count = len > 300 ? 2 : 1;
      for (let k = 0; k < count; k++)
        out.push({
          a,
          dir,
          len,
          speed: 9 + R() * 6,
          offset: R() * len,
          lorry: (i + k + (back ? 1 : 0)) % 4 === 0,
          lane: w / 4 + 0.2,
          color: CAR_COLORS[Math.floor(R() * CAR_COLORS.length)]!,
        });
    }
  });
  return out;
})();
export function Traffic() {
  const refs = useRef<(THREE.Group | null)[]>([]);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    MOVERS.forEach((m, i) => {
      const g = refs.current[i];
      if (!g) return;
      const d = (m.offset + t * m.speed) % m.len;
      const lane = m.lane;
      // right-hand lane: offset to the right of the heading
      g.position.set(m.a.x + m.dir.x * d - m.dir.y * lane, 0, m.a.y + m.dir.y * d + m.dir.x * lane);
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
