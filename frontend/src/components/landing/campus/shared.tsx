// Shared helpers for the 3D campus: scene props, timing curves, traceability constants, materials and photo surfaces.
import { useTexture } from "@react-three/drei";
import { useMemo, type RefObject } from "react";
import * as THREE from "three";
import { BUILDINGS, type BuildingKey } from "../flow";

export interface SceneProps {
  progress: RefObject<number>; // scene index + position within the scene (0-1), driven by scroll
  pointer: RefObject<{ x: number; y: number }>;
  scene: number;
  beat: number; // 0 intro · 1 speaking · 2 document in flight · 3 reply
  live?: boolean; // false while the tour is off screen: the 3D stops rendering
}

export const PI = Math.PI;
export const KEYS = Object.keys(BUILDINGS) as BuildingKey[];
export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
export const smooth = (t: number) => t * t * (3 - 2 * t);
export const ramp = (t: number, a: number, b: number) => smooth(clamp01((t - a) / (b - a)));
export const sceneT = (p: number, i: number) => clamp01(p - i);
export const pulse = (p: number, a: number, b: number) =>
  Math.min(ramp(p, a, a + 0.05), 1 - ramp(p, b - 0.05, b));
export const rand = (seed: number) => {
  let s = seed % 2147483647 || 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
};

// ---------- traceability: where IDs and QR labels appear (scene + t) ----------
// Warehouse racking: every row shares one bay grid along x, so racks, pallets and labels line up.
export const BAYS = 7; // bays per rack row
export const BAY_W = 3.4; // bay width (upright to upright)
export const RACK_X0 = 1.3; // first upright
const LEVEL_H = 2.1; // beam spacing
export const bayX = (bay: number) => RACK_X0 + BAY_W / 2 + bay * BAY_W;
export const beamY = (lvl: number) => 0.1 + lvl * LEVEL_H; // beam (shelf deck) centre
export const palletY = (lvl: number) => 0.93 + lvl * LEVEL_H; // box centre, sitting on its wooden base
/** Rack rows: raw material A–D, finished goods F1–F2 in their own zone at the back. `face` is the
 * side the row is picked from (+1 = south aisle, −1 = north aisle). */
export const RACK_ROWS = [
  { row: "A", z: -10.6, face: 1, fg: false },
  { row: "B", z: -13.6, face: -1, fg: false },
  { row: "C", z: -18.6, face: 1, fg: false },
  { row: "D", z: -21.6, face: -1, fg: false },
  { row: "F1", z: -27.6, face: 1, fg: true },
  { row: "F2", z: -30.6, face: -1, fg: true },
] as const;
export const FG_ZONE = { z0: -24.6, z1: -34.0 }; // finished goods store, painted and signed separately
export const FG_SLOT: [number, number, number] = [bayX(5), palletY(0), -27.6]; // the new finished good's slot
export const RM_QR_AT = 12.62; // raw material QR labels print once QC has passed
export const PUT_SLOT = { code: "A2-04", bay: 3, lvl: 1 }; // putaway location, labelled in scene 13
export const LOC_PASTED_AT = 13.62; // the location label lands on the pallet
// The waiting pallet's front face during scene 13: the forklift parks at (12, -7.4) facing +z.
export const PALLET_FRONT = new THREE.Vector3(12, 0.6, -4.93);
export const TRUCK_AT = { in: new THREE.Vector3(999, 0, 0), out: new THREE.Vector3(999, 0, 0) };
export const STICKER = new THREE.Vector3(); // the location label on its way to the rack
/** A slot's location label: on the picking face, in the gap left of the pallet, at box height. */
export const slotLabel = (bay: number, lvl: number, z: number, face = 1) =>
  new THREE.Vector3(bayX(bay) - 1.36, palletY(lvl) + 0.25, z + face * 0.57);

// ---------- shared materials ----------
const matCache = new Map<string, THREE.MeshStandardMaterial>();
export function mat(color: string, roughness = 0.8, metalness = 0) {
  const k = `${color}|${roughness}|${metalness}`;
  let m = matCache.get(k);
  if (!m) matCache.set(k, (m = new THREE.MeshStandardMaterial({ color, roughness, metalness })));
  return m;
}
export const GLASS = new THREE.MeshStandardMaterial({
  color: "#1b2a3a",
  roughness: 0.05,
  metalness: 0.9,
});
export const std = (color: string, roughness = 0.8, metalness = 0) => (
  <meshStandardMaterial color={color} roughness={roughness} metalness={metalness} />
);

// ---------- photo textures (Poly Haven, CC0) ----------
const SURFACES = {
  grass: ["/textures/leafy_grass_Diffuse.jpg", "/textures/leafy_grass_nor_gl.jpg"],
  asphalt: ["/textures/asphalt_02_Diffuse.jpg", "/textures/asphalt_02_nor_gl.jpg"],
  paving: ["/textures/concrete_pavement_Diffuse.jpg", "/textures/concrete_pavement_nor_gl.jpg"],
  slab: ["/textures/concrete_floor_02_Diffuse.jpg", "/textures/concrete_floor_02_nor_gl.jpg"],
  cladding: ["/textures/corrugated_iron_02_Diffuse.jpg", "/textures/corrugated_iron_02_nor_gl.jpg"],
};
type Surface = keyof typeof SURFACES;
function useSurface(name: Surface, rx: number, ry: number, rotate = 0) {
  const [map, normal] = useTexture(SURFACES[name]);
  return useMemo(() => {
    const m = map!.clone();
    const n = normal!.clone();
    for (const t of [m, n]) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(rx, ry);
      t.rotation = rotate;
      t.anisotropy = 8;
      t.needsUpdate = true;
    }
    m.colorSpace = THREE.SRGBColorSpace;
    return { map: m, normalMap: n };
  }, [map, normal, rx, ry, rotate]);
}
export function SurfaceMat({
  name,
  rx,
  ry,
  rotate = 0,
  color = "#ffffff",
  roughness = 0.9,
  metalness = 0,
  own,
}: {
  name: Surface;
  rx: number;
  ry: number;
  rotate?: number;
  color?: string;
  roughness?: number;
  metalness?: number;
  own?: (m: THREE.MeshStandardMaterial | null) => void;
}) {
  const t = useSurface(name, rx, ry, rotate);
  return (
    <meshStandardMaterial
      ref={own}
      {...(name === "cladding" ? { normalMap: t.normalMap } : t)}
      color={color}
      roughness={roughness}
      metalness={metalness}
    />
  );
}
