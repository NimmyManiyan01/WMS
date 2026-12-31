// Generated canvas textures (facades, signs, QR codes, GRN/location/FG labels, foliage) and the Sign component.
import { useMemo } from "react";
import * as THREE from "three";
import QRCode from "qrcode";
import { PI, PUT_SLOT, rand } from "./shared";

// ---------- generated facade, sign and foliage textures ----------
const facadeCache = new Map<string, ReturnType<typeof facade>>();
export function facadeCached(kind: "office" | "tower" | "factory", seed: number) {
  const k = `${kind}${seed % 5}`;
  let f = facadeCache.get(k);
  if (!f) facadeCache.set(k, (f = facade(kind, seed % 5)));
  return f;
}
export function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!] as const;
}
/** Window-wall texture: colour map plus a roughness (G) / metalness (B) map so the glass reflects the sky. */
function facade(kind: "office" | "tower" | "factory", seed: number) {
  const S = 512;
  const [c, g] = canvas(S, S);
  const [rc, r] = canvas(S, S);
  const R = rand(seed);
  const rect = (
    x: number,
    y: number,
    w: number,
    h: number,
    color: string,
    rough: number,
    metal: number,
  ) => {
    g.fillStyle = color;
    g.fillRect(x, y, w, h);
    r.fillStyle = `rgb(0,${Math.round(rough * 255)},${Math.round(metal * 255)})`;
    r.fillRect(x, y, w, h);
  };
  const glass = (x: number, y: number, w: number, h: number, base: [number, number, number]) => {
    const v = 0.8 + R() * 0.4;
    const grad = g.createLinearGradient(0, y, 0, y + h);
    grad.addColorStop(0, `rgb(${base[0] * v * 1.3},${base[1] * v * 1.3},${base[2] * v * 1.3})`);
    grad.addColorStop(1, `rgb(${base[0] * v},${base[1] * v},${base[2] * v})`);
    g.fillStyle = grad;
    g.fillRect(x, y, w, h);
    r.fillStyle = `rgb(0,13,217)`;
    r.fillRect(x, y, w, h);
    if (R() < 0.25) rect(x + 3, y + 3, w - 6, h * (0.2 + R() * 0.5), "#9aa5ae", 0.7, 0); // blinds
  };
  if (kind === "office") {
    for (let f = 0; f < 2; f++) {
      const y = f * 256;
      rect(0, y, S, 74, "#d8d4cc", 0.9, 0);
      for (let p = 0; p < 4; p++) glass(p * 128, y + 74, 128, 182, [30, 52, 72]);
      for (let p = 0; p <= 4; p++) rect(p * 128 - 3, y + 74, 6, 182, "#8d969f", 0.35, 0.9);
    }
  } else if (kind === "tower") {
    for (let f = 0; f < 2; f++) {
      const y = f * 256;
      rect(0, y, S, 36, "#2a3644", 0.25, 0.7);
      for (let p = 0; p < 4; p++) glass(p * 128, y + 36, 128, 220, [34, 70, 104]);
      for (let p = 0; p <= 4; p++) rect(p * 128 - 2, y, 4, 256, "#aeb6be", 0.3, 0.95);
      rect(0, y + 34, S, 4, "#aeb6be", 0.3, 0.95);
    }
  } else {
    // factory: transparent sheet with a clerestory strip of windows near the top
    for (let p = 0; p < 4; p++) glass(p * 128 + 6, 30, 116, 70, [40, 60, 78]);
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const rm = new THREE.CanvasTexture(rc);
  for (const t of [map, rm]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
  }
  return { map, rm };
}
export function signTexture(text: string, color = "#f8fafc") {
  const [c, g] = canvas(1024, 160);
  g.font = "700 96px 'Segoe UI', Arial, sans-serif";
  g.fillStyle = color;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, 512, 84, 1000);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
/** A real, scannable QR code for `text`, drawn with a white quiet zone. */
const qrCache = new Map<string, THREE.CanvasTexture>();
export function qrTexture(text: string, px = 8) {
  const key = `${text}|${px}`;
  const hit = qrCache.get(key);
  if (hit) return hit;
  const q = QRCode.create(text, { errorCorrectionLevel: "L" });
  const n = q.modules.size;
  const pad = 3;
  const [c, g] = canvas((n + pad * 2) * px, (n + pad * 2) * px);
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "#0b1220";
  for (let r = 0; r < n; r++)
    for (let col = 0; col < n; col++)
      if (q.modules.get(r, col)) g.fillRect((col + pad) * px, (r + pad) * px, px, px);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  qrCache.set(key, t);
  return t;
}

/** A printed pallet label: coloured header, a real QR code and the details beside it. */
type LabelKind = "grn" | "loc" | "fg";
const LABEL_STYLE: Record<LabelKind, [string, string]> = {
  grn: ["#0e7490", "GRN · RAW MATERIAL"],
  loc: ["#b45309", "STORAGE LOCATION"],
  fg: ["#1d4ed8", "FINISHED GOOD"],
};
const labelCache = new Map<string, THREE.CanvasTexture>();
function labelTexture(kind: LabelKind, code: string, lines: readonly string[]) {
  const key = `${kind}|${code}|${lines.join("|")}`;
  const hit = labelCache.get(key);
  if (hit) return hit;
  const [W, H] = [640, 400];
  const [c, g] = canvas(W, H);
  const [band, title] = LABEL_STYLE[kind];
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, W, H);
  g.fillStyle = band;
  g.fillRect(0, 0, W, 78);
  g.fillStyle = "#ffffff";
  g.font = "800 40px 'Segoe UI', Arial, sans-serif";
  g.textBaseline = "middle";
  g.fillText(title, 24, 41, W - 48);
  // QR on the left
  const q = QRCode.create(code, { errorCorrectionLevel: "M" });
  const n = q.modules.size;
  const box = 280;
  const px = Math.floor(box / n);
  const qx = 22 + (box - px * n) / 2;
  const qy = 100 + (box - px * n) / 2;
  g.fillStyle = "#0b1220";
  for (let r = 0; r < n; r++)
    for (let col = 0; col < n; col++)
      if (q.modules.get(r, col)) g.fillRect(qx + col * px, qy + r * px, px, px);
  // details on the right
  g.fillStyle = "#0b1220";
  g.font = "800 50px 'Segoe UI', Arial, sans-serif";
  g.textBaseline = "alphabetic";
  g.fillText(code, 324, 160, W - 340);
  g.font = "600 29px 'Segoe UI', Arial, sans-serif";
  g.fillStyle = "#334155";
  lines.forEach((l, i) => g.fillText(l, 324, 214 + i * 48, W - 340));
  g.strokeStyle = band;
  g.lineWidth = 8;
  g.strokeRect(4, 4, W - 8, H - 8);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  labelCache.set(key, t);
  return t;
}
export const LABELS = {
  grn: (i: number) =>
    [
      "grn",
      `RM-0412-0${i}`,
      ["GRN-26-0412 · PO-26-0187", "QC PASSED ✓ 29-12-2026", "Pump parts · 40 pcs"],
    ] as const,
  loc: [
    "loc",
    PUT_SLOT.code,
    ["Rack A · Level 2 · Bay 04", "Raw material store", "Putaway task PT-0412"],
  ] as const,
  fg: [
    "fg",
    "FG-PUMP-0001",
    ["Pump assembly · Lot 26-12", "QC ✓ · Line 1 · 500 pcs", "FG store · F1-1-06"],
  ] as const,
};
export function LabelCard({
  label: [kind, code, lines],
  width = 0.95,
  position,
  yaw = 0,
}: {
  label: readonly [LabelKind, string, readonly string[]];
  width?: number;
  position?: [number, number, number];
  yaw?: number;
}) {
  const map = useMemo(() => labelTexture(kind, code, lines), [kind, code, lines]);
  return (
    <mesh position={position} rotation-y={yaw}>
      <planeGeometry args={[width, width * 0.625]} />
      <meshStandardMaterial
        map={map}
        roughness={0.55}
        emissive="#ffffff"
        emissiveMap={map}
        emissiveIntensity={0.3}
        polygonOffset
        polygonOffsetFactor={-2}
      />
    </mesh>
  );
}
/** One label on the front (+x) and both sides of a 1.3 × 1.2 × 1.1 forklift load, at height `y`. */
export function PalletLabels({
  label,
  y,
}: {
  label: readonly [LabelKind, string, readonly string[]];
  y: number;
}) {
  return (
    <>
      <LabelCard label={label} width={0.95} position={[0.66, y, 0]} yaw={PI / 2} />
      <LabelCard label={label} width={0.95} position={[0, y, 0.56]} />
      <LabelCard label={label} width={0.95} position={[0, y, -0.56]} yaw={PI} />
    </>
  );
}
export function leafTexture() {
  const [c, g] = canvas(256, 256);
  const R = rand(7);
  for (let i = 0; i < 520; i++) {
    const a = R() * PI * 2;
    const d = Math.sqrt(R()) * 112;
    g.save();
    g.translate(128 + Math.cos(a) * d, 128 + Math.sin(a) * d);
    g.rotate(R() * PI * 2);
    g.fillStyle = `hsl(${85 + R() * 30},${32 + R() * 22}%,${16 + R() * 22}%)`;
    g.beginPath();
    g.ellipse(0, 0, 4 + R() * 5, 2 + R() * 2.5, 0, 0, PI * 2);
    g.fill();
    g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function Sign({
  text,
  width,
  position,
  rotation = 0,
  color,
}: {
  text: string;
  width: number;
  position: [number, number, number];
  rotation?: number;
  color?: string;
}) {
  const map = useMemo(() => signTexture(text, color), [text, color]);
  return (
    <mesh position={position} rotation-y={rotation}>
      <planeGeometry args={[width, width * 0.156]} />
      <meshStandardMaterial
        map={map}
        transparent
        roughness={0.4}
        emissive="#ffffff"
        emissiveMap={map}
        emissiveIntensity={0.25}
      />
    </mesh>
  );
}
