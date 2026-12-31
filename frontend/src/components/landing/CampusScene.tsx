import { Canvas, useFrame } from "@react-three/fiber";
import { Environment, PerformanceMonitor, Preload } from "@react-three/drei";
import { memo, Suspense, useMemo, useRef, useState, type RefObject } from "react";
import * as THREE from "three";
import { BUILDINGS, SCENES, type BuildingKey } from "./flow";
import { KEYS, PI, type SceneProps, TRUCK_AT, ramp } from "./campus/shared";
import { Teams, WALKS, Walker } from "./campus/people";
import { Factory, Gate, GateGuard, Office, Warehouse } from "./campus/buildings";
import { Car, Container, Forklift, TRUCK_IN, TRUCK_OUT, Truck } from "./campus/vehicles";
import { CALLOUTS, CALLOUT_ICON, GoodsReceipt, LocationLabel } from "./campus/traceability";
import { Handoff, PACKET, PACKET2, packet2Visible, packetVisible } from "./campus/handoff";
import { Fence, Ground, Lamps, Trees } from "./campus/ground";
import { SelectedSupplier, SupplierBSite, SupplierSite } from "./campus/supplier";
import { City } from "./campus/city";
import { Traffic } from "./campus/traffic";
import { Director, FOV, LABEL_AT } from "./campus/camera";
export type { SceneProps } from "./campus/shared";

// ---------- DOM labels that follow points in the scene ----------
type LabelEls = Partial<Record<BuildingKey | "packet" | "packet2", HTMLDivElement | null>>;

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
    // the finance block is faded out for the street view of step 1: its label goes with it
    const street = Math.floor(progress.current ?? 0) === 1;
    KEYS.forEach((k) => show(els.current?.[k], LABEL_AT[k], !(street && k === "finance")));
    show(els.current?.packet, PACKET.clone().setY(PACKET.y + 1.4), packetVisible);
    show(els.current?.packet2, PACKET2.clone().setY(PACKET2.y + 1.4), packet2Visible);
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
  ["#c4c8cc", -60, -3.5, -PI / 2],
  ["#1f2937", -57, -3.5, -PI / 2],
  ["#f3f4f6", -51, -3.5, -PI / 2],
  ["#1e3a5f", -48, -3.5, -PI / 2],
  ["#7f1d1d", -45, -3.5, -PI / 2],
  ["#9ca3af", -97, 36, PI / 2],
];

/** Everything that never changes with the story: built once, never re-rendered by scene changes. */
/** Fades its children out while the camera looks past them: the finance block stands in front of
 * procurement, so it steps aside for the street-level view of the first hand-off. */
function FadeAround({
  progress,
  from,
  to,
  children,
}: {
  progress: RefObject<number>;
  from: number;
  to: number;
  children: React.ReactNode;
}) {
  const ref = useRef<THREE.Group>(null);
  const mats = useRef<THREE.Material[] | null>(null);
  const last = useRef(1);
  useFrame(() => {
    const g = ref.current;
    if (!g) return;
    if (!mats.current) {
      // own copies of the materials, so other buildings sharing them stay solid
      const list: THREE.Material[] = [];
      g.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const one = (x: THREE.Material) => {
          const c = x.clone();
          list.push(c);
          return c;
        };
        m.material = Array.isArray(m.material) ? m.material.map(one) : one(m.material);
      });
      mats.current = list;
    }
    const p = progress.current ?? 0;
    const a = 1 - Math.min(ramp(p, from - 0.3, from), 1 - ramp(p, to, to + 0.3));
    if (Math.abs(a - last.current) < 0.005) return;
    last.current = a;
    g.visible = a > 0.02;
    for (const m of mats.current) {
      m.transparent = a < 0.999;
      m.opacity = a;
      m.depthWrite = a > 0.5;
    }
  });
  return <group ref={ref}>{children}</group>;
}

const Scenery = memo(function Scenery({ progress }: { progress: RefObject<number> }) {
  return (
    <>
      <Ground />
      <City />
      <Traffic />
      <Fence />
      <SupplierSite />
      <SupplierBSite />
      <SelectedSupplier progress={progress} />
      <Lamps />
      <Trees />
      {(["procurement", "manager"] as const).map((k) => (
        <Office key={k} b={BUILDINGS[k]} k={k} />
      ))}
      <FadeAround progress={progress} from={1} to={2}>
        <Office b={BUILDINGS.finance} k="finance" />
      </FadeAround>
      {(["assembly", "supplier", "supplier2"] as const).map((k) => (
        <Factory
          key={k}
          b={BUILDINGS[k]}
          k={k}
          progress={k === "assembly" ? progress : undefined}
        />
      ))}
      <Warehouse progress={progress} />
      <Gate progress={progress} />
      <Container x={112} z={2} color="#a33a2a" />
      <Container x={112} z={-1} color="#1f4e79" />
      <Container x={112} z={0.5} y={2.6} color="#3f6b3a" />
      <Container x={27.5} z={25} yaw={PI / 2} color="#a33a2a" />
      {PARKED.map(([c, x, z, yaw], i) => (
        <Car key={i} color={c} x={x} z={z} yaw={yaw} />
      ))}
      {WALKS.map((w, i) => (
        <Walker key={i} {...w} seed={40 + i} />
      ))}
      <Truck route={TRUCK_IN} progress={progress} livery="#1e3a8a" at={TRUCK_AT.in} />
      <Truck route={TRUCK_OUT} progress={progress} livery="#0f766e" at={TRUCK_AT.out} />
      <Forklift progress={progress} />
      <GoodsReceipt progress={progress} />
      <LocationLabel progress={progress} />
    </>
  );
});

function World({ progress, pointer, scene, beat }: SceneProps) {
  return (
    <>
      <Director progress={progress} />
      <Scenery progress={progress} />
      <GateGuard progress={progress} scene={scene} />
      <Teams scene={scene} beat={beat} />
      <Handoff key={scene} scene={scene} progress={progress} />
    </>
  );
}

/** Re-renders only when the scene or beat changes (not on every dialogue line or scroll frame). */
export default memo(function CampusScene(props: SceneProps) {
  // render at up to 1.5x resolution, dropping to 1x if the frame rate struggles
  const [dpr, setDpr] = useState(1.5);
  const els = useRef<LabelEls>({});
  const calls = useRef<Record<string, HTMLDivElement | null>>({});
  const s = SCENES[props.scene]!;
  const lit = (k: BuildingKey) =>
    props.scene > 0 && (s.from === k || s.to === k || !!s.also?.includes(k));
  return (
    <div className="absolute inset-0">
      <Canvas
        shadows="percentage"
        dpr={dpr}
        // only draw while the tour is on screen; elsewhere on the page the GPU and main thread rest
        frameloop={props.live === false ? "never" : "always"}
        // only a faint haze past 900 keeps the view clear; the logarithmic depth
        // buffer keeps the stacked ground layers (lawns, paving, roads) from z-fighting at a distance
        camera={{ fov: FOV, near: 0.5, far: 2400, position: [-80, 90, 180] }}
        gl={{
          antialias: true,
          powerPreference: "high-performance",
          toneMappingExposure: 0.95,
          logarithmicDepthBuffer: true,
        }}
      >
        <fog attach="fog" args={["#cfd9e3", 420, 1400]} />
        <directionalLight
          position={[80, 95, 60]}
          intensity={2.6}
          color="#fff3e0"
          castShadow
          shadow-mapSize={[2048, 2048]}
          shadow-camera-left={-175}
          shadow-camera-right={150}
          shadow-camera-top={100}
          shadow-camera-bottom={-100}
          shadow-camera-far={450}
          shadow-bias={-0.0003}
          shadow-normalBias={0.03}
        />
        {/* soft light pools over our campus and the two supplier sites, so they read brighter
            than the dimmed district round them */}
        {(
          [
            [-120, -60],
            [-120, 50],
            [-20, -60],
            [-20, 50],
            [122, -26],
            [122, -92],
          ] as const
        ).map(([x, z]) => (
          <pointLight
            key={`${x}${z}`}
            position={[x, 46, z]}
            intensity={0.9}
            distance={120}
            decay={0}
            color="#fff7ea"
          />
        ))}
        <PerformanceMonitor onDecline={() => setDpr(1)} onIncline={() => setDpr(1.5)} />
        <Suspense fallback={null}>
          <Environment files="/textures/sky_1k.hdr" background environmentIntensity={0.85} />
          <World {...props} />
          {/* compile every shader and upload every texture up front: no hitch when new areas appear */}
          <Preload all />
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
              className={`flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 py-1 text-[10px] font-bold tracking-[.18em] transition-all duration-500 ${lit(k) ? "scale-110 border-cyan-300 bg-[#07101f]/90 text-white shadow-[0_0_18px_rgba(34,211,238,.55)]" : "border-white/20 bg-[#07101f]/85 text-slate-200"}`}
            >
              <span className="size-1.5 rounded-full" style={{ background: BUILDINGS[k].color }} />
              {BUILDINGS[k].name}
              {k === "supplier" && props.scene >= 7 && props.scene <= 9 && (
                <span className="ml-1 rounded bg-pink-400 px-1.5 py-px text-[9px] tracking-wider text-[#2a0a1a]">
                  ✓ SELECTED
                </span>
              )}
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
        <div
          ref={(el) => void (els.current.packet2 = el)}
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
                className="flex items-center gap-1.5 whitespace-nowrap rounded-md border bg-[#07101f]/92 px-2.5 py-1 text-[10px] font-bold tracking-[.14em] text-white"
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
});
