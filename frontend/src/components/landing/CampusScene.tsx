import { Canvas, useFrame } from "@react-three/fiber";
import { Environment } from "@react-three/drei";
import { Suspense, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import { BUILDINGS, SCENES, type BuildingKey } from "./flow";
import { KEYS, PI, type SceneProps, TRUCK_AT } from "./campus/shared";
import { Teams, WALKS, Walker } from "./campus/people";
import { Factory, Gate, GateGuard, Office, Warehouse } from "./campus/buildings";
import { Car, Container, Forklift, TRUCK_IN, TRUCK_OUT, Truck } from "./campus/vehicles";
import { CALLOUTS, CALLOUT_ICON, GoodsReceipt, LocationLabel } from "./campus/traceability";
import { Handoff, PACKET, packetVisible } from "./campus/handoff";
import { Fence, Ground, Lamps, Trees } from "./campus/ground";
import { SupplierSite } from "./campus/supplier";
import { City } from "./campus/city";
import { Traffic } from "./campus/traffic";
import { Director, FOV, LABEL_AT } from "./campus/camera";
export type { SceneProps } from "./campus/shared";

// ---------- DOM labels that follow points in the scene ----------
type LabelEls = Partial<Record<BuildingKey | "packet", HTMLDivElement | null>>;

function Projector({
  els,
  calls,
  progress,
}: {
  els: RefObject<LabelEls>;
  calls: RefObject<Record<string, HTMLDivElement | null>>;
  progress: RefObject<number>;
}) {
  const v = useMemo(() => new THREE.Vector3(), []);
  const at = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera, size }) => {
    const show = (el: HTMLDivElement | null | undefined, at: THREE.Vector3, visible = true) => {
      if (!el) return;
      v.copy(at).project(camera);
      // hide labels that would sit under the text panel: on the left of wide screens, across the top of narrow ones
      const underPanel = size.width >= 1024 ? v.x < -0.3 && v.y > -0.6 : v.y > 0.12;
      const on = visible && !underPanel && v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05;
      el.style.opacity = on ? "1" : "0";
      if (on)
        el.style.transform = `translate(-50%,-100%) translate(${((v.x + 1) / 2) * size.width}px,${((1 - v.y) / 2) * size.height}px)`;
    };
    KEYS.forEach((k) => show(els.current?.[k], LABEL_AT[k]));
    show(els.current?.packet, PACKET.clone().setY(PACKET.y + 1.4), packetVisible);
    const p = progress.current ?? 0;
    for (const c of CALLOUTS) {
      const el = calls.current?.[c.id];
      if (!el) continue;
      const on = c.show(p);
      show(el, c.at(at, p), on);
      if (!on) continue;
      const text = c.text(p);
      if (el.dataset.text !== text) {
        el.dataset.text = text;
        const span = el.querySelector("[data-text]");
        if (span) span.textContent = text;
      }
    }
  });
  return null;
}

const PARKED: [string, number, number, number][] = [
  ["#c4c8cc", -46, -1.5, -PI / 2],
  ["#1f2937", -43, -1.5, -PI / 2],
  ["#f3f4f6", -37, -1.5, -PI / 2],
  ["#1e3a5f", -34, -1.5, -PI / 2],
  ["#7f1d1d", -31, -1.5, -PI / 2],
  ["#9ca3af", -79, 24, PI / 2],
];

function World({ progress, pointer, scene, beat }: SceneProps) {
  return (
    <>
      <Director progress={progress} pointer={pointer} />
      <Ground />
      <City />
      <Traffic />
      <Fence />
      <SupplierSite />
      <Lamps />
      <Trees />
      {(["procurement", "manager", "finance"] as const).map((k) => (
        <Office key={k} b={BUILDINGS[k]} k={k} />
      ))}
      {(["assembly", "supplier"] as const).map((k) => (
        <Factory
          key={k}
          b={BUILDINGS[k]}
          k={k}
          progress={k === "assembly" ? progress : undefined}
        />
      ))}
      <Warehouse progress={progress} />
      <Gate progress={progress} />
      <GateGuard progress={progress} scene={scene} />
      <Container x={112} z={2} color="#a33a2a" />
      <Container x={112} z={-1} color="#1f4e79" />
      <Container x={112} z={0.5} y={2.6} color="#3f6b3a" />
      <Container x={27.5} z={25} yaw={PI / 2} color="#a33a2a" />
      {PARKED.map(([c, x, z, yaw], i) => (
        <Car key={i} color={c} x={x} z={z} yaw={yaw} />
      ))}
      <Teams scene={scene} beat={beat} />
      {WALKS.map((w, i) => (
        <Walker key={i} {...w} seed={40 + i} />
      ))}
      <Truck keys={TRUCK_IN} progress={progress} livery="#1e3a8a" at={TRUCK_AT.in} />
      <Truck keys={TRUCK_OUT} progress={progress} livery="#0f766e" at={TRUCK_AT.out} />
      <Forklift progress={progress} />
      <GoodsReceipt progress={progress} />
      <LocationLabel progress={progress} />
      <Handoff key={scene} scene={scene} progress={progress} />
    </>
  );
}

export default function CampusScene(props: SceneProps) {
  const els = useRef<LabelEls>({});
  const calls = useRef<Record<string, HTMLDivElement | null>>({});
  const s = SCENES[props.scene]!;
  const lit = (k: BuildingKey) => props.scene > 0 && (s.from === k || s.to === k);
  return (
    <div className="absolute inset-0">
      <Canvas
        shadows="percentage"
        dpr={[1, 1.75]}
        // fog hides everything past 900, so the far plane can stay close; the logarithmic depth
        // buffer keeps the stacked ground layers (lawns, paving, roads) from z-fighting at a distance
        camera={{ fov: FOV, near: 0.5, far: 1400, position: [-80, 90, 180] }}
        gl={{
          antialias: true,
          powerPreference: "high-performance",
          toneMappingExposure: 0.95,
          logarithmicDepthBuffer: true,
        }}
      >
        <fog attach="fog" args={["#c8d4df", 260, 900]} />
        <directionalLight
          position={[80, 95, 60]}
          intensity={2.6}
          color="#fff3e0"
          castShadow
          shadow-mapSize={[4096, 4096]}
          shadow-camera-left={-130}
          shadow-camera-right={150}
          shadow-camera-top={100}
          shadow-camera-bottom={-100}
          shadow-camera-far={450}
          shadow-bias={-0.0003}
          shadow-normalBias={0.03}
        />
        <Suspense fallback={null}>
          <Environment files="/textures/sky_1k.hdr" background environmentIntensity={0.85} />
          <World {...props} />
        </Suspense>
        <Projector els={els} calls={calls} progress={props.progress} />
      </Canvas>
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {KEYS.map((k) => (
          <div
            key={k}
            ref={(el) => void (els.current[k] = el)}
            className={`absolute left-0 top-0 opacity-0 transition-opacity duration-300 ${props.scene === 0 ? "invisible" : ""}`}
          >
            <div
              className={`flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 py-1 text-[10px] font-bold tracking-[.18em] backdrop-blur-sm transition-all duration-500 ${lit(k) ? "scale-110 border-cyan-300 bg-[#07101f]/85 text-white shadow-[0_0_18px_rgba(34,211,238,.55)]" : "border-white/20 bg-[#07101f]/70 text-slate-200"}`}
            >
              <span className="size-1.5 rounded-full" style={{ background: BUILDINGS[k].color }} />
              {BUILDINGS[k].name}
            </div>
            <div className="mx-auto h-4 w-px bg-gradient-to-b from-white/60 to-transparent" />
          </div>
        ))}
        <div
          ref={(el) => void (els.current.packet = el)}
          className="absolute left-0 top-0 opacity-0"
        >
          <div className="whitespace-nowrap rounded border border-cyan-300/80 bg-[#07101f]/90 px-2 py-0.5 text-[10px] font-bold tracking-widest text-cyan-200 shadow-[0_0_14px_rgba(34,211,238,.5)]">
            {s.doc}
          </div>
        </div>
        {CALLOUTS.map((c) => {
          const Icon = CALLOUT_ICON[c.icon];
          return (
            <div
              key={c.id}
              ref={(el) => void (calls.current[c.id] = el)}
              className="absolute left-0 top-0 opacity-0 transition-opacity duration-300"
            >
              <div
                className="flex items-center gap-1.5 whitespace-nowrap rounded-md border bg-[#07101f]/90 px-2.5 py-1 text-[10px] font-bold tracking-[.14em] text-white backdrop-blur-sm"
                style={{ borderColor: c.color, boxShadow: `0 0 16px ${c.color}66` }}
              >
                <Icon className="size-3.5 shrink-0" style={{ color: c.color }} />
                <span data-text />
              </div>
              <div className="mx-auto h-3 w-px" style={{ background: c.color }} />
            </div>
          );
        })}
      </div>
    </div>
  );
}
