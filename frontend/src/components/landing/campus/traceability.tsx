// Traceability: rack locations, QR tags, the FG store, goods receipt, location labelling, the production line and callouts.
import { useFrame } from "@react-three/fiber";
import { Instance, Instances } from "@react-three/drei";
import { useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import { BadgeCheck, Bell, Boxes, Factory as FactoryIcon, IdCard, QrCode } from "lucide-react";
import { BUILDINGS } from "../flow";
import {
  BAYS,
  BAY_W,
  FG_SLOT,
  FG_ZONE,
  LOC_PASTED_AT,
  PALLET_FRONT,
  PI,
  PUT_SLOT,
  RACK_ROWS,
  RACK_X0,
  RM_QR_AT,
  STICKER,
  TRUCK_AT,
  bayX,
  beamY,
  palletY,
  pulse,
  ramp,
  rand,
  slotLabel,
  smooth,
  std,
} from "./shared";
import { LABELS, LabelCard, Sign, qrTexture, signTexture } from "./textures";
import { Person, headPos } from "./people";

// ---------- traceability: QR labels, quality check, production, FG store ----------
/** A printed QR label facing +z (turned by `yaw`). */
function QrTag({
  text,
  size = 0.5,
  res = 8,
  position,
  yaw = 0,
}: {
  text: string;
  size?: number;
  res?: number; // pixels per QR module; small rack labels use fewer
  position?: [number, number, number];
  yaw?: number;
}) {
  const map = useMemo(() => qrTexture(text, res), [text, res]);
  return (
    <mesh position={position} rotation-y={yaw}>
      <planeGeometry args={[size, size]} />
      <meshStandardMaterial
        map={map}
        roughness={0.6}
        emissive="#ffffff"
        emissiveMap={map}
        emissiveIntensity={0.15}
      />
    </mesh>
  );
}

/** Every rack row on one grid: uprights, beam decks, then a wooden base and box per filled slot.
 * Raw material rows are blue and orange; finished goods rows are green, in their own zone. */
const SLOT_EMPTY = new Set([`A-${PUT_SLOT.bay}-${PUT_SLOT.lvl}`, "F1-5-0"]); // filled during the tour
export function Racking() {
  const { uprights, beams, raw, fg } = useMemo(() => {
    const R = rand(3);
    const uprights: [number, number, boolean][] = [];
    const beams: [number, number, boolean][] = [];
    const raw: [number, number, number][] = [];
    const fg: [number, number, number, number][] = [];
    for (const r of RACK_ROWS) {
      for (let i = 0; i <= BAYS; i++) uprights.push([RACK_X0 + i * BAY_W, r.z, r.fg]);
      for (let l = 0; l < 3; l++) beams.push([beamY(l), r.z, r.fg]);
      for (let bay = 0; bay < BAYS; bay++)
        for (let lvl = 0; lvl < 3; lvl++) {
          if (SLOT_EMPTY.has(`${r.row}-${bay}-${lvl}`) || R() > 0.82) continue;
          if (r.fg) fg.push([bayX(bay), palletY(lvl), r.z, r.face]);
          else raw.push([bayX(bay), palletY(lvl), r.z]);
        }
    }
    return { uprights, beams, raw, fg };
  }, []);
  const mid = RACK_X0 + (BAYS * BAY_W) / 2;
  const all = [...raw, ...fg];
  return (
    <>
      {([false, true] as const).map((isFg) => (
        <group key={String(isFg)}>
          <Instances frustumCulled={false} limit={64} castShadow>
            <boxGeometry />
            {std(isFg ? "#15803d" : "#1e40af", 0.4, 0.5)}
            {uprights
              .filter(([, , f]) => f === isFg)
              .map(([x, z], i) => (
                <Instance key={i} position={[x, 3.3, z]} scale={[0.12, 6.6, 1.1]} />
              ))}
          </Instances>
          <Instances frustumCulled={false} limit={24} castShadow receiveShadow>
            <boxGeometry />
            {std(isFg ? "#84cc16" : "#ea580c", 0.45, 0.4)}
            {beams
              .filter(([, , f]) => f === isFg)
              .map(([y, z], i) => (
                <Instance key={i} position={[mid, y, z]} scale={[BAYS * BAY_W + 0.2, 0.12, 1.2]} />
              ))}
          </Instances>
        </group>
      ))}
      <Instances frustumCulled={false} limit={160} castShadow receiveShadow>
        <boxGeometry />
        {std("#8b5a2b", 0.9)}
        {all.map(([x, y, z], i) => (
          <Instance key={i} position={[x, y - 0.7, z]} scale={[2.3, 0.14, 1.1]} />
        ))}
      </Instances>
      <Instances frustumCulled={false} limit={120} castShadow receiveShadow>
        <boxGeometry />
        {std("#b48a5c", 0.9)}
        {raw.map(([x, y, z], i) => (
          <Instance key={i} position={[x, y, z]} scale={[2.1, 1.25, 1.0]} />
        ))}
      </Instances>
      <Instances frustumCulled={false} limit={60} castShadow receiveShadow>
        <boxGeometry />
        {std("#3f6db5", 0.7)}
        {fg.map(([x, y, z], i) => (
          <Instance key={i} position={[x, y, z]} scale={[2.1, 1.25, 1.0]} />
        ))}
      </Instances>
      {fg.map(([x, y, z, face], i) => (
        <QrTag
          key={i}
          text={`FG-PUMP-04${String(i).padStart(2, "0")}`}
          size={0.42}
          res={4}
          position={[x + 0.6, y + 0.1, z + face * 0.505]}
          yaw={face > 0 ? 0 : PI}
        />
      ))}
    </>
  );
}

/** A location QR on every rack slot, on the side each row is picked from. */
export function RackLabels() {
  const slots = useMemo(() => {
    const out: { code: string; at: THREE.Vector3; yaw: number }[] = [];
    for (const r of RACK_ROWS)
      for (let bay = 0; bay < BAYS; bay++)
        for (let lvl = 0; lvl < 3; lvl++) {
          const bb = String(bay + 1).padStart(2, "0");
          const code = r.fg ? `${r.row}-${lvl + 1}-${bb}` : `${r.row}${lvl + 1}-${bb}`;
          out.push({ code, at: slotLabel(bay, lvl, r.z, r.face), yaw: r.face > 0 ? 0 : PI });
        }
    return out;
  }, []);
  return (
    <>
      {slots.map(({ code, at, yaw }) => (
        <QrTag
          key={code}
          text={`LOC-${code}`}
          size={0.4}
          res={4}
          position={[at.x, at.y, at.z]}
          yaw={yaw}
        />
      ))}
    </>
  );
}

/** The finished goods store: its own painted zone and signs at the back, apart from raw material. */
export function FgStore({ progress }: { progress: RefObject<number> }) {
  const incoming = useRef<THREE.Group>(null);
  useFrame(() => {
    const p = progress.current ?? 0;
    if (incoming.current) incoming.current.visible = p >= 17.0 && p < 17.2;
  });
  const floor = useMemo(() => signTexture("FINISHED GOODS STORE", "#bbf7d0"), []);
  const rawFloor = useMemo(() => signTexture("RAW MATERIAL STORE", "#a5f3fc"), []);
  const mid = RACK_X0 + (BAYS * BAY_W) / 2;
  const depth = FG_ZONE.z0 - FG_ZONE.z1;
  return (
    <group>
      <mesh
        position={[15.5, 0.125, (FG_ZONE.z0 + FG_ZONE.z1) / 2]}
        rotation-x={-PI / 2}
        receiveShadow
      >
        <planeGeometry args={[31.4, depth]} />
        <meshStandardMaterial color="#16a34a" transparent opacity={0.22} roughness={0.9} />
      </mesh>
      {/* yellow safety line between the raw material and finished goods stores */}
      <mesh position={[15.5, 0.13, FG_ZONE.z0]} rotation-x={-PI / 2}>
        <planeGeometry args={[31.4, 0.22]} />
        <meshStandardMaterial color="#facc15" roughness={0.6} />
      </mesh>
      <mesh position={[mid, 0.14, FG_ZONE.z0 - 0.9]} rotation-x={-PI / 2}>
        <planeGeometry args={[9, 1.4]} />
        <meshStandardMaterial map={floor} transparent roughness={0.9} />
      </mesh>
      <mesh position={[mid, 0.14, -7.6]} rotation-x={-PI / 2}>
        <planeGeometry args={[9, 1.4]} />
        <meshStandardMaterial map={rawFloor} transparent roughness={0.9} />
      </mesh>
      <Sign
        text="FINISHED GOODS STORE"
        width={7}
        position={[mid, 8.4, FG_ZONE.z0 - 0.2]}
        color="#4ade80"
      />
      <Sign text="RAW MATERIAL STORE" width={7} position={[mid, 8.4, -16.1]} color="#67e8f9" />
      <group ref={incoming} position={FG_SLOT} visible={false}>
        <mesh position-y={-0.7} scale={[2.3, 0.14, 1.1]} castShadow>
          <boxGeometry />
          {std("#8b5a2b", 0.9)}
        </mesh>
        <mesh scale={[2.1, 1.25, 1.0]} castShadow>
          <boxGeometry />
          {std("#3f6db5", 0.7)}
        </mesh>
        <LabelCard label={LABELS.fg} width={0.96} position={[0, 0, 0.505]} />
      </group>
    </group>
  );
}

/** Scene 12: unloaded pallets are inspected, pass QC and each gets a raw material QR. */
const STAGING_X = [14.6, 17.0, 19.4];
const STAGING_Z = -6.4;
export function GoodsReceipt({ progress }: { progress: RefObject<number> }) {
  const grp = useRef<THREE.Group>(null);
  const beam = useRef<THREE.Mesh>(null);
  const tags = useRef<(THREE.Group | null)[]>([]);
  useFrame(() => {
    const p = progress.current ?? 0;
    if (grp.current) grp.current.visible = p > 12.22 && p < 14.9;
    if (beam.current) {
      beam.current.visible = p > 12.3 && p < 12.58;
      beam.current.position.x = THREE.MathUtils.lerp(20.9, 13.2, ramp(p, 12.3, 12.56));
    }
    tags.current.forEach((g, i) => {
      if (!g) return;
      const s = ramp(p, RM_QR_AT + i * 0.04, RM_QR_AT + 0.03 + i * 0.04);
      g.visible = s > 0.01;
      g.scale.setScalar(Math.max(0.01, s));
    });
  });
  return (
    <group ref={grp} visible={false}>
      {STAGING_X.map((x, i) => (
        <group key={x} position={[x, 0, STAGING_Z]}>
          <mesh position-y={0.75} scale={[2.1, 1.25, 1.05]} castShadow receiveShadow>
            <boxGeometry />
            {std("#b48a5c", 0.9)}
          </mesh>
          <group ref={(g) => void (tags.current[i] = g)} position={[0, 0.78, 0.535]}>
            <LabelCard label={LABELS.grn(i + 1)} width={1.15} />
          </group>
        </group>
      ))}
      {/* the inspector's scan sweeping over the pallets */}
      <mesh ref={beam} position={[20, 1.1, STAGING_Z]} rotation-y={PI / 2}>
        <planeGeometry args={[1.5, 2.2]} />
        <meshBasicMaterial
          color="#34d399"
          transparent
          opacity={0.35}
          side={THREE.DoubleSide}
          toneMapped={false}
        />
      </mesh>
      <Person
        outfit="shirt-blue"
        mode="work"
        seed={23}
        position={[21.9, 0, STAGING_Z]}
        yaw={-PI / 2}
      />
    </group>
  );
}

/** Scene 13: a QR label for the putaway location is printed and pasted on the waiting pallet,
 * under its GRN label; the target slot in the rack lights up. */
const PRINTER = new THREE.Vector3(7.5, 1.3, -6.0);
export function LocationLabel({ progress }: { progress: RefObject<number> }) {
  const tag = useRef<THREE.Group>(null);
  const frame = useRef<THREE.Group>(null);
  const glow = useRef<THREE.MeshBasicMaterial>(null);
  const dest = PALLET_FRONT;
  const mid = useMemo(() => PRINTER.clone().lerp(dest, 0.5).setY(3.4), [dest]);
  useFrame(({ clock }) => {
    const p = progress.current ?? 0;
    const out = ramp(p, 13.3, 13.42); // label comes out of the printer
    const f = ramp(p, 13.42, LOC_PASTED_AT); // flies to the pallet
    const u = 1 - f;
    STICKER.set(
      u * u * PRINTER.x + 2 * u * f * mid.x + f * f * dest.x,
      u * u * (PRINTER.y + out * 0.4) + 2 * u * f * mid.y + f * f * dest.y,
      u * u * PRINTER.z + 2 * u * f * mid.z + f * f * dest.z,
    );
    if (tag.current) {
      tag.current.visible = p > 13.3 && p <= LOC_PASTED_AT; // then it is part of the pallet
      tag.current.position.copy(STICKER);
      tag.current.scale.setScalar(Math.max(0.01, out) * (1 + 0.6 * Math.sin(f * PI)));
    }
    if (frame.current) frame.current.visible = p > 13.3 && p < 14.95;
    if (glow.current) glow.current.opacity = 0.55 + 0.35 * Math.sin(clock.elapsedTime * 5);
  });
  const sx = bayX(PUT_SLOT.bay);
  const sy = palletY(PUT_SLOT.lvl);
  return (
    <>
      <mesh position={[PRINTER.x, 0.45, PRINTER.z]} castShadow receiveShadow>
        <boxGeometry args={[1.6, 0.9, 0.7]} />
        {std("#cbd5e1", 0.6, 0.3)}
      </mesh>
      <mesh position={[PRINTER.x, 1.07, PRINTER.z]} castShadow>
        <boxGeometry args={[0.6, 0.34, 0.5]} />
        {std("#1f2937", 0.5, 0.4)}
      </mesh>
      <mesh position={[PRINTER.x + 0.18, 1.12, PRINTER.z + 0.26]}>
        <boxGeometry args={[0.12, 0.05, 0.02]} />
        <meshBasicMaterial color="#22d3ee" toneMapped={false} />
      </mesh>
      <Person
        outfit="vest"
        mode="work"
        seed={31}
        position={[PRINTER.x, 0, PRINTER.z + 0.9]}
        yaw={PI}
      />
      <group ref={tag} visible={false}>
        <LabelCard label={LABELS.loc} width={0.95} />
      </group>
      <group ref={frame} position={[sx, sy, -10.0]} visible={false}>
        {(
          [
            [0, 0.78, 3.1, 0.06],
            [0, -0.7, 3.1, 0.06],
            [-1.55, 0.04, 0.06, 1.5],
            [1.55, 0.04, 0.06, 1.5],
          ] as const
        ).map(([x, y, w, h], i) => (
          <mesh key={i} position={[x, y, 0]}>
            <boxGeometry args={[w, h, 0.04]} />
            <meshBasicMaterial
              ref={i === 0 ? glow : undefined}
              color="#22d3ee"
              transparent
              toneMapped={false}
            />
          </mesh>
        ))}
      </group>
    </>
  );
}

/** Inside the assembly building: a running line that turns parts into QR-labelled pumps.
 * Local to the building; the shop floor is at y = 1.2. */
export const LINE = { x0: -6.4, x1: 5.0, z: 0.5, top: 2.05, qrX: 3.4, n: 9, speed: 1.1 };
export const FG_OUT = { x: 6.6, printer: new THREE.Vector3(8.7, 1.12, LINE.z - 0.7) }; // output pallet, label printer
const FG_PASTE = [15.62, 15.86] as const; // the batch is done: its FG label is printed and pasted on
const FG_FACE = new THREE.Vector3(FG_OUT.x, 0.83, LINE.z + 0.62); // the pallet's front face
export function ProductionLine({ progress }: { progress: RefObject<number> }) {
  const items = useRef<(THREE.Group | null)[]>([]);
  const arm = useRef<THREE.Group>(null);
  const head = useRef<THREE.MeshStandardMaterial>(null);
  const label = useRef<THREE.Group>(null);
  const flash = useRef<THREE.MeshBasicMaterial>(null);
  useFrame(({ clock }) => {
    const p = progress.current ?? 0;
    // print, carry and press the FG label onto the finished pallet, then it stays on
    if (label.current) {
      const f = ramp(p, FG_PASTE[0], FG_PASTE[1]);
      const g = label.current;
      g.visible = p > FG_PASTE[0];
      g.position.lerpVectors(FG_OUT.printer, FG_FACE, smooth(f));
      g.position.y += Math.sin(f * PI) * 0.7;
      g.rotation.x = ((1 - smooth(f)) * -PI) / 2; // lies flat on the printer, stands up on the box
      g.scale.setScalar(1 + 0.18 * pulse(p, FG_PASTE[1] - 0.04, FG_PASTE[1] + 0.06));
    }
    if (flash.current)
      flash.current.opacity = 0.85 * pulse(p, FG_PASTE[1] - 0.03, FG_PASTE[1] + 0.12);
    const t = clock.elapsedTime;
    const span = LINE.x1 - LINE.x0;
    let near = false;
    items.current.forEach((g, i) => {
      if (!g) return;
      const x = LINE.x0 + ((t * LINE.speed + (i * span) / LINE.n) % span);
      g.position.x = x;
      const [raw, built, qr] = g.children;
      if (raw) raw.visible = x < -0.6;
      if (built) built.visible = x >= -0.6;
      if (qr) qr.visible = x > LINE.qrX;
      if (Math.abs(x - LINE.qrX) < 0.35) near = true;
    });
    if (arm.current) arm.current.rotation.y = Math.sin(t * 2.2) * 0.9;
    if (head.current) head.current.emissiveIntensity = near ? 3 : 0.4;
  });
  return (
    <group position-y={1.2}>
      {/* conveyor */}
      <mesh position={[(LINE.x0 + LINE.x1) / 2, 0.8, LINE.z]} castShadow receiveShadow>
        <boxGeometry args={[LINE.x1 - LINE.x0 + 0.6, 0.14, 1.1]} />
        {std("#1f2937", 0.6, 0.3)}
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[(LINE.x0 + LINE.x1) / 2, 0.86, LINE.z + s * 0.6]}>
          <boxGeometry args={[LINE.x1 - LINE.x0 + 0.6, 0.12, 0.08]} />
          {std("#f59e0b", 0.5, 0.4)}
        </mesh>
      ))}
      {[-6, -3, 0, 3, 5].map((x) => (
        <mesh key={x} position={[x, 0.37, LINE.z]}>
          <boxGeometry args={[0.12, 0.74, 1]} />
          {std("#475569", 0.5, 0.6)}
        </mesh>
      ))}
      {Array.from({ length: LINE.n }, (_, i) => (
        <group
          key={i}
          ref={(g) => void (items.current[i] = g)}
          position={[0, LINE.top - 1.2, LINE.z]}
        >
          <mesh position-y={0.2}>
            <boxGeometry args={[0.5, 0.36, 0.5]} />
            {std("#9ca3af", 0.4, 0.7)}
          </mesh>
          <mesh position-y={0.33} castShadow>
            <boxGeometry args={[0.75, 0.62, 0.75]} />
            {std("#3f6db5", 0.7)}
          </mesh>
          <group position={[0, 0.36, 0.38]}>
            <QrTag text={`FG-PUMP-${String(i + 1).padStart(4, "0")}`} size={0.4} />
          </group>
        </group>
      ))}
      {/* robot arm at the first station */}
      <group position={[-3.6, 0, LINE.z + 1.4]}>
        <mesh position-y={0.45} castShadow>
          <cylinderGeometry args={[0.35, 0.45, 0.9, 18]} />
          {std("#f97316", 0.5, 0.4)}
        </mesh>
        <group ref={arm} position-y={0.95}>
          <mesh position={[0, 0.45, 0]} castShadow>
            <boxGeometry args={[0.24, 0.9, 0.24]} />
            {std("#f97316", 0.5, 0.4)}
          </mesh>
          <mesh position={[0, 0.85, -0.6]} castShadow>
            <boxGeometry args={[0.2, 0.2, 1.3]} />
            {std("#fb923c", 0.5, 0.4)}
          </mesh>
          <mesh position={[0, 0.65, -1.2]}>
            <boxGeometry args={[0.1, 0.4, 0.1]} />
            {std("#334155", 0.4, 0.7)}
          </mesh>
        </group>
      </group>
      {/* assembly workers behind the line, facing the camera side */}
      {[-1.4, 0.8].map((x, i) => (
        <Person key={x} outfit="vest" mode="work" seed={50 + i} position={[x, 0, LINE.z - 1.0]} />
      ))}
      {/* QR labelling gantry */}
      <group position={[LINE.qrX, 0, LINE.z]}>
        {[-0.75, 0.75].map((z) => (
          <mesh key={z} position={[0, 1.3, z]} castShadow>
            <boxGeometry args={[0.12, 2.6, 0.12]} />
            {std("#94a3b8", 0.4, 0.7)}
          </mesh>
        ))}
        <mesh position={[0, 2.6, 0]}>
          <boxGeometry args={[0.3, 0.2, 1.62]} />
          {std("#94a3b8", 0.4, 0.7)}
        </mesh>
        <mesh position={[0, 2.25, 0.3]}>
          <boxGeometry args={[0.36, 0.5, 0.36]} />
          <meshStandardMaterial
            ref={head}
            color="#0e7490"
            emissive="#22d3ee"
            emissiveIntensity={0.4}
          />
        </mesh>
      </group>
      {/* FG label printer and the worker who pastes the pallet label */}
      <mesh position={[FG_OUT.printer.x, 0.5, FG_OUT.printer.z]} castShadow>
        <boxGeometry args={[1.2, 1, 0.8]} />
        {std("#475569", 0.5, 0.5)}
      </mesh>
      <mesh position={[FG_OUT.printer.x, 1.06, FG_OUT.printer.z]} castShadow>
        <boxGeometry args={[0.6, 0.14, 0.5]} />
        {std("#1f2937", 0.5, 0.4)}
      </mesh>
      <Person
        outfit="vest"
        mode="work"
        seed={57}
        position={[FG_OUT.printer.x - 0.1, 0, FG_OUT.printer.z + 1.3]}
        yaw={PI / 2}
      />
      <group ref={label} visible={false}>
        <LabelCard label={LABELS.fg} width={1.0} />
      </group>
      <mesh position={[FG_FACE.x, FG_FACE.y, FG_FACE.z + 0.01]}>
        <planeGeometry args={[1.25, 0.85]} />
        <meshBasicMaterial ref={flash} color="#93c5fd" transparent opacity={0} toneMapped={false} />
      </mesh>
      {/* finished goods waiting at the end of the line */}
      <group position={[FG_OUT.x, 0, LINE.z]}>
        <mesh position-y={0.08}>
          <boxGeometry args={[1.6, 0.16, 1.4]} />
          {std("#a16207", 0.9)}
        </mesh>
        {[-0.4, 0.4].flatMap((x) =>
          [0, 1].map((l) => (
            <mesh key={`${x}${l}`} position={[x, 0.5 + l * 0.66, 0]} castShadow>
              <boxGeometry args={[0.75, 0.62, 1.2]} />
              {std("#3f6db5", 0.7)}
            </mesh>
          )),
        )}
      </group>
    </group>
  );
}

/** On-screen tags for the IDs and QR codes, placed in the scene by the Projector. */
type Callout = {
  id: string;
  icon: "qr" | "id" | "check" | "line" | "store" | "bell";
  color: string;
  at: (v: THREE.Vector3, p: number) => THREE.Vector3;
  show: (p: number) => boolean;
  text: (p: number) => string;
};
export const AS = BUILDINGS.assembly.pos;
export const CALLOUTS: Callout[] = [
  {
    // scene 9: the ASN goes to procurement, and the warehouse gets a notification of the inbound
    id: "asnNotify",
    icon: "bell",
    color: "#fbbf24",
    at: (v) => v.copy(headPos("warehouse")).setY(4.4),
    show: (p) => p > 9.76 && p < 9.99,
    text: () => "ASN NOTIFICATION · INBOUND TRUCK EN-4012",
  },
  {
    id: "gateIn",
    icon: "id",
    color: "#fbbf24",
    at: (v) => v.copy(TRUCK_AT.in).setY(4.2),
    show: (p) => p > 10.45 && p < 11.3,
    text: (p) => (p < 10.72 ? "VERIFYING ASN · TRUCK EN-4012" : "GATE ENTRY ID · GE-26-04012"),
  },
  {
    id: "qc",
    icon: "check",
    color: "#34d399",
    at: (v) => v.set(STAGING_X[1]!, 2.6, STAGING_Z),
    show: (p) => p > 12.28 && p < RM_QR_AT,
    text: (p) => (p < 12.56 ? "QUALITY INSPECTION · 48 PALLETS" : "QC PASSED ✓ 48 / 48"),
  },
  {
    id: "rmQr",
    icon: "qr",
    color: "#22d3ee",
    at: (v) => v.set(STAGING_X[1]!, 2.6, STAGING_Z),
    show: (p) => p >= RM_QR_AT && p < 13.25,
    text: () => "RAW MATERIAL QR · RM-0412-01 … 48",
  },
  {
    id: "locQr",
    icon: "qr",
    color: "#22d3ee",
    at: (v, p) => (p < 14.05 ? v.copy(STICKER).setY(STICKER.y + 1.4) : v.set(13.2, 3.9, -10.1)),
    show: (p) => p > 13.3 && p < 14.95,
    text: (p) =>
      p < 13.42
        ? `LOCATION QR GENERATED · ${PUT_SLOT.code}`
        : p < 14.55
          ? `GRN + LOCATION LABELS ON PALLET · ${PUT_SLOT.code}`
          : `SCANNED ✓ STORED AT ${PUT_SLOT.code}`,
  },
  {
    id: "line",
    icon: "line",
    color: "#f59e0b",
    at: (v) => v.set(AS[0] - 1, 4.8, AS[1] + LINE.z),
    show: (p) => p > 15.0 && p < FG_PASTE[0],
    text: (p) => `PRODUCTION LINE 1 · ${Math.round(500 * ramp(p, 15.05, 15.55))} / 500 PUMPS`,
  },
  {
    id: "fgQr",
    icon: "qr",
    color: "#60a5fa",
    at: (v, p) =>
      p < FG_PASTE[1]
        ? v.set(AS[0] + LINE.qrX, 4.6, AS[1] + LINE.z)
        : v.set(AS[0] + FG_OUT.x, 3.6, AS[1] + LINE.z),
    show: (p) => p >= FG_PASTE[0] && p < 16.6,
    text: (p) =>
      p < FG_PASTE[1]
        ? "PRINTING FG QR · FG-PUMP-0001 … 0500"
        : "FG QR PASTED ✓ · FG-PUMP-0001 · 500 PCS",
  },
  {
    id: "fgStore",
    icon: "store",
    color: "#4ade80",
    at: (v) => v.set(FG_SLOT[0], 3.2, FG_SLOT[2]),
    show: (p) => p > 16.97 && p < 17.25,
    text: () => "FG STORE · SEPARATE FROM RAW MATERIAL",
  },
  {
    id: "gateOut",
    icon: "id",
    color: "#fbbf24",
    at: (v) => v.copy(TRUCK_AT.out).setY(4.2),
    show: (p) => p > 18.3 && p < 18.95,
    text: (p) => (p < 18.5 ? "CHECKING GATE PASS · EN-4012" : "GATE EXIT ID · GX-26-04012"),
  },
];
export const CALLOUT_ICON = {
  qr: QrCode,
  id: IdCard,
  check: BadgeCheck,
  line: FactoryIcon,
  store: Boxes,
  bell: Bell,
};
