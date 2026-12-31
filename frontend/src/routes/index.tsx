import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  BadgeCheck,
  Bell,
  ChevronsRight,
  Headset,
  Handshake,
  Landmark,
  BarChart3,
  Boxes,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Factory,
  ScanLine,
  ShieldCheck,
  Truck,
  Warehouse,
} from "lucide-react";
import { getDefaultRouteForUser, getUserInfo, isAuthenticated } from "@/lib/auth-utils";
import logoUrl from "@/assets/Logo.png";
import {
  BUILDINGS,
  PHASES,
  SCENES,
  SPEAKER,
  phaseOf,
  type BuildingKey,
} from "@/components/landing/flow";

// The 3D campus loads only in the browser, after the page itself is on screen.
const CampusScene = lazy(() => import("@/components/landing/CampusScene"));

export const Route = createFileRoute("/")({
  head: () => ({
    links: [
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap",
      },
    ],
  }),
  component: HomePage,
});

const N = SCENES.length; // SCENES[0] is unused here; the scroll story runs steps 1..18
const STEPS = N - 1;
const SLIDE_VH = 80; // scroll distance per slide
const BG = "#060b14";
const beatOf = (t: number) => (t < 0.18 ? 0 : t < 0.45 ? 1 : t < 0.85 ? 2 : 3);

function HomePage() {
  const navigate = useNavigate();
  const trackRef = useRef<HTMLElement>(null);
  const fillRef = useRef<HTMLDivElement>(null);
  const progress = useRef(1); // smoothed scene position, read by the 3D scene every frame
  const pointer = useRef({ x: 0, y: 0 });
  const [scene, setScene] = useState(1);
  const [beat, setBeat] = useState(0);
  const [mounted, setMounted] = useState(false);
  const [loggedIn, setLoggedIn] = useState(false);
  const [inFlow, setInFlow] = useState(false); // false while the hero is on screen
  // In the 3D tour the header tucks away; it comes back when the pointer nears the top edge.
  const [navNear, setNavNear] = useState(false);
  const navHide = useRef(0);

  const s = SCENES[scene]!;
  const phase = phaseOf(scene);
  const open = (route: string) =>
    navigate(
      loggedIn ? { to: route as any } : { to: "/login", search: { redirect: route } as any },
    );
  const launch = () =>
    navigate({ to: (loggedIn ? getDefaultRouteForUser(getUserInfo()) : "/login") as any });

  /** Slide 0 is the photo hero; slides 1..18 are the steps. Lands a little way into a step so the team is already talking. */
  const goTo = useCallback((i: number) => {
    const el = trackRef.current;
    if (!el) return;
    if (i <= 0) return window.scrollTo({ top: 0, behavior: "smooth" });
    const k = Math.min(STEPS, i);
    const span = el.offsetHeight - window.innerHeight;
    window.scrollTo({ top: el.offsetTop + ((k - 1 + 0.3) / STEPS) * span, behavior: "smooth" });
  }, []);

  /** Jump past the guided 3D tour to the platform overview. */
  const skipTour = useCallback(() => {
    document.getElementById("platform")?.scrollIntoView({ behavior: "smooth" });
  }, []);

  // Scroll → progress, smoothed in a rAF loop; DOM writes go straight to refs.
  useEffect(() => {
    setMounted(true);
    setLoggedIn(isAuthenticated());
    let raf = 0;
    let last = 0;
    const target = () => {
      const el = trackRef.current;
      if (!el) return 1;
      const span = el.offsetHeight - window.innerHeight;
      return (
        1 + Math.max(0, Math.min(STEPS - 0.001, ((window.scrollY - el.offsetTop) / span) * STEPS))
      );
    };
    progress.current = target();
    const tick = (now: number) => {
      const dt = last ? Math.min((now - last) / 1000, 0.1) : 0;
      last = now;
      progress.current += (target() - progress.current) * (1 - Math.exp(-6 * dt));
      const p = progress.current;
      const i = Math.max(1, Math.min(N - 1, Math.floor(p + 0.0005)));
      setScene(i);
      setBeat(beatOf(p - i));
      const tr = trackRef.current;
      setInFlow(
        !!tr &&
          window.scrollY > tr.offsetTop - window.innerHeight * 0.5 &&
          window.scrollY < tr.offsetTop + tr.offsetHeight - window.innerHeight * 0.5,
      );
      if (fillRef.current)
        fillRef.current.style.transform = `scaleX(${Math.min(1, Math.max(0, p - 1) / (N - 2))})`;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const key = (e: KeyboardEvent) => {
      const dir = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!dir) return;
      e.preventDefault();
      const onHero = window.scrollY < (trackRef.current?.offsetTop ?? 0) - 10;
      goTo(onHero ? (dir > 0 ? 1 : 0) : Math.floor(progress.current + 0.0005) + dir);
    };
    const reveal = (near: boolean) => {
      window.clearTimeout(navHide.current);
      if (near) setNavNear(true);
      else navHide.current = window.setTimeout(() => setNavNear(false), 350);
    };
    const touch = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") reveal(e.clientY < 72);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      reveal(e.clientY < 96);
      pointer.current.x = (e.clientX / window.innerWidth) * 2 - 1;
      pointer.current.y = (e.clientY / window.innerHeight) * 2 - 1;
    };
    window.addEventListener("keydown", key);
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerdown", touch, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(navHide.current);
      window.removeEventListener("pointerdown", touch);
      window.removeEventListener("keydown", key);
      window.removeEventListener("pointermove", move);
    };
  }, [goTo]);

  const speech = beat === 3 && s.reply ? s.reply : beat >= 1 ? s.line : null;

  return (
    <div className="text-white" style={{ background: BG }}>
      <header
        className={`fixed inset-x-0 top-0 z-50 flex h-16 items-center justify-between gap-4 border-b border-white/10 bg-[#070d18]/80 px-4 backdrop-blur-md transition-[opacity,transform] duration-300 ease-out focus-within:translate-y-0 focus-within:opacity-100 md:px-8 ${
          inFlow && !navNear ? "-translate-y-full opacity-0" : "translate-y-0 opacity-100"
        }`}
      >
        <button
          type="button"
          onClick={() => goTo(0)}
          className="flex items-center gap-3 text-left"
          aria-label="Back to top"
        >
          <img src={logoUrl} alt="Kaizentrix" className="h-8 w-auto" />
          <span className="hidden border-l border-white/10 pl-3 sm:block">
            <span className="block font-display text-[15px] font-bold leading-tight tracking-tight">
              Warehub 360°
            </span>
            <span className="block text-[10px] font-medium uppercase tracking-[.14em] text-slate-400">
              Enterprise logistics digital twin
            </span>
          </span>
        </button>
        <nav className="hidden rounded-lg border border-white/10 bg-white/4 p-1 xl:flex">
          {PHASES.map((p) => (
            <button
              key={p.name}
              type="button"
              onClick={() => goTo(p.from)}
              className={`rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors ${inFlow && p === phase ? "bg-white/10 text-white" : "text-slate-400 hover:text-white"}`}
            >
              {titleCase(p.name)}
            </button>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <Link
            to="/login"
            className="hidden rounded-md border border-white/15 px-3.5 py-2 text-[13px] font-medium text-slate-200 transition-colors hover:bg-white/10 sm:inline-block"
          >
            Sign in
          </Link>
          <button
            type="button"
            onClick={launch}
            className="whitespace-nowrap rounded-md bg-cyan-500 px-3.5 py-2 text-[13px] font-semibold text-[#04121c] transition-colors hover:bg-cyan-400 sm:px-4"
          >
            {loggedIn ? "Dashboard" : "Launch app"}
          </button>
        </div>
      </header>

      <Hero onStart={() => goTo(1)} onSkip={skipTour} onLaunch={launch} loggedIn={loggedIn} />

      {/* Scroll track: each slide is SLIDE_VH of scrolling while the stage stays pinned */}
      <section
        ref={trackRef}
        className="relative"
        style={{ height: `calc(${STEPS * SLIDE_VH}vh + 100dvh)` }}
      >
        <div className="sticky top-0 h-dvh min-h-150 overflow-hidden" style={{ background: BG }}>
          {mounted && (
            <Suspense fallback={<Loading />}>
              <CampusScene progress={progress} pointer={pointer} scene={scene} beat={beat} />
            </Suspense>
          )}
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_55%,rgba(3,7,15,.65))]" />
          <div className="pointer-events-none absolute inset-y-0 left-0 w-[46%] bg-gradient-to-r from-[#060b14]/85 via-[#060b14]/40 to-transparent" />

          {/* step panel */}
          <div
            key={scene}
            className="animate-fade-up absolute left-4 top-24 w-[min(30rem,calc(100%-2rem))] md:left-10 md:top-28"
          >
            <p className="flex items-center gap-2 text-[11px] font-bold tracking-[.25em] text-cyan-300">
              <span className="h-px w-8 bg-cyan-400" />
              {`${phase?.name} · STEP ${String(scene).padStart(2, "0")} / ${STEPS}`}
            </p>
            <h1 className="mt-3 font-display text-3xl font-bold leading-[1.08] tracking-[-0.01em] text-white drop-shadow-[0_2px_12px_rgba(0,0,0,.6)] md:text-[2.75rem]">
              {s.title}
            </h1>
            {scene > 0 && (
              <div className="mt-4 flex flex-wrap items-center gap-2 text-[10px] font-bold tracking-wider">
                <Chip k={s.from} />
                {s.from !== s.to && (
                  <>
                    <ArrowRight className="size-3.5 text-cyan-300" />
                    <Chip k={s.to} />
                  </>
                )}
                {s.notify && (
                  <span className="inline-flex items-center gap-1.5 text-amber-300">
                    <Bell className="size-3.5" />
                    <Chip k={s.notify} />
                  </span>
                )}
                {s.doc && (
                  <span className="rounded border border-cyan-400/60 bg-cyan-500/15 px-2 py-1 text-cyan-200">
                    {s.doc}
                  </span>
                )}
              </div>
            )}
            <p className="mt-4 max-w-md text-sm leading-relaxed text-slate-300 md:text-base">
              {s.text}
            </p>
            <button
              type="button"
              onClick={() => open(s.route)}
              className="mt-5 inline-flex items-center gap-2 rounded-md border border-cyan-400/60 bg-cyan-500/15 px-4 py-2 text-xs font-bold tracking-wider text-cyan-100 shadow-[0_0_18px_rgba(34,211,238,.3)] backdrop-blur hover:bg-cyan-500/30"
            >
              {`OPEN ${s.short}`} <ArrowRight className="size-3.5" />
            </button>
          </div>

          {/* skip the guided tour */}
          <button
            type="button"
            onClick={skipTour}
            className="absolute right-4 top-20 z-10 inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-[#07101f]/70 px-4 py-2 text-[11px] font-bold tracking-[.2em] text-slate-100 backdrop-blur transition-colors hover:border-cyan-400/60 hover:bg-cyan-500/20 md:right-8 md:top-24"
          >
            SKIP TOUR <ChevronsRight className="size-4 text-cyan-300" />
          </button>

          {/* dialogue */}
          <div className="pointer-events-none absolute inset-x-0 bottom-36 flex justify-center px-4 md:bottom-40">
            {speech && <Subtitle key={`${scene}-${speech[1]}`} who={speech[0]} text={speech[1]} />}
          </div>

          {/* bottom bar: step arrows + timeline */}
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#060b14] via-[#060b14]/90 to-transparent px-3 pb-3 pt-10 md:px-8">
            <div className="mb-2 flex items-center justify-center gap-2">
              <Ctrl label="Previous step" onClick={() => goTo(scene - 1)}>
                <ChevronLeft className="size-4" />
              </Ctrl>
              <span className="w-24 text-center font-display text-xs font-semibold tabular-nums tracking-[.12em] text-slate-300">
                {`${String(scene).padStart(2, "0")} / ${STEPS}`}
              </span>
              <Ctrl label="Next step" onClick={() => goTo(scene + 1)}>
                <ChevronRight className="size-4" />
              </Ctrl>
            </div>
            <Timeline active={scene} fillRef={fillRef} onSelect={goTo} />
          </div>
        </div>
      </section>

      <Modules />
      <Workflow onSelect={goTo} />
      <Roles />

      <section className="relative flex min-h-[80vh] flex-col items-center justify-center border-t border-white/10 px-6 py-24 text-center">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_40%,rgba(6,182,212,.18),transparent_70%)]" />
        <Reveal className="relative flex flex-col items-center">
          <p className="relative inline-flex items-center gap-2 rounded-full border border-cyan-500/40 bg-cyan-500/10 px-5 py-2 text-xs font-bold tracking-widest text-cyan-300">
            <CheckCircle2 className="size-4" /> FULL WAREHOUSE LIFECYCLE COMPLETE
          </p>
          <h2 className="relative mt-6 font-display text-3xl font-bold tracking-tight text-white sm:text-6xl">
            EVERY MOVEMENT TRACKED
          </h2>
          <p className="relative mt-4 max-w-2xl text-slate-400">
            From the finished goods request and procurement to gate entry, GRN, putaway, assembly,
            dispatch and gate exit — every team on one connected platform.
          </p>
          <div className="relative mt-8 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={launch}
              className="inline-flex items-center gap-2 rounded-lg bg-cyan-600 px-7 py-3.5 text-sm font-black tracking-wider hover:bg-cyan-500"
            >
              ENTER WMS DASHBOARD <ArrowRight className="size-4" />
            </button>
            <button
              type="button"
              onClick={() => goTo(0)}
              className="rounded-lg border border-white/20 bg-white/5 px-7 py-3.5 text-sm font-bold hover:bg-white/10"
            >
              Back to the start
            </button>
          </div>
        </Reveal>
      </section>

      <SiteFooter
        onTour={() => goTo(1)}
        onTop={() => goTo(0)}
        onLaunch={launch}
        loggedIn={loggedIn}
      />
    </div>
  );
}

const scrollToId = (id: string) =>
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });

/** Closing footer: brand, page links, modules and getting started, over a large watermark. */
/** "PLANNING & REQUISITION" → "Planning & Requisition" for calmer navigation labels. */
const titleCase = (t: string) => t.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

function SiteFooter({
  onTour,
  onTop,
  onLaunch,
  loggedIn,
}: {
  onTour: () => void;
  onTop: () => void;
  onLaunch: () => void;
  loggedIn: boolean;
}) {
  const quick: [string, () => void][] = [
    ["Home", onTop],
    ["3D Campus Tour", onTour],
    ["Platform", () => scrollToId("platform")],
    ["Workflow", () => scrollToId("workflow")],
    ["Teams", () => scrollToId("teams")],
  ];
  const heading = "text-[11px] font-semibold uppercase tracking-[.22em] text-cyan-300/90";
  const link = "text-left text-sm text-slate-300/80 transition-colors hover:text-white";
  // Extruded lettering: stacked 1px offsets build the depth, then a soft cast shadow.
  const depth = Array.from(
    { length: 10 },
    (_, i) => `${0}px ${i + 1}px 0 hsl(214 58% ${13 - i * 0.6}%)`,
  );
  const wordmark3d = [
    "0 -1px 0 rgba(103,232,249,.35)",
    ...depth,
    "0 18px 24px rgba(0,0,0,.55)",
    "0 34px 60px rgba(8,145,178,.18)",
  ].join(", ");
  return (
    <footer className="relative overflow-hidden border-t border-white/10 bg-[#081426]">
      {/* soft glow behind the columns */}
      <div
        aria-hidden
        className="pointer-events-none absolute -top-40 left-1/2 h-80 w-[60rem] -translate-x-1/2 rounded-full bg-cyan-500/[.06] blur-3xl"
      />

      <div className="relative mx-auto grid max-w-7xl gap-x-16 gap-y-14 px-6 pb-20 pt-24 md:grid-cols-2 md:px-10 lg:grid-cols-[1.35fr_.75fr_.95fr_1.15fr] lg:gap-x-20">
        <div>
          <button type="button" onClick={onTop} className="flex items-center gap-3 text-left">
            <img src={logoUrl} alt="Kaizentrix" className="h-7 w-auto" />
            <span className="whitespace-nowrap text-xl font-semibold tracking-tight text-white">
              Warehub 360°
            </span>
          </button>
          <p className="mt-6 max-w-xs text-sm leading-7 text-slate-300/75">
            Connecting procurement, suppliers, the gate, docks, inventory, assembly and dispatch on
            one live platform, so every request, truck and pallet is tracked from order to exit.
          </p>
        </div>

        <nav aria-label="Quick links">
          <p className={heading}>Quick links</p>
          <ul className="mt-7 space-y-4">
            {quick.map(([label, go]) => (
              <li key={label}>
                <button type="button" onClick={go} className={link}>
                  {label}
                </button>
              </li>
            ))}
          </ul>
        </nav>

        <div>
          <p className={heading}>Our modules</p>
          <ul className="mt-7 space-y-4">
            {MODULES.slice(0, 6).map(([, title]) => (
              <li key={title}>
                <button type="button" onClick={() => scrollToId("platform")} className={link}>
                  {title}
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <p className={heading}>Support &amp; access</p>
          <ul className="mt-7 space-y-4 text-sm text-slate-300/80">
            <li className="flex items-center gap-3">
              <ShieldCheck className="size-4 shrink-0 text-cyan-300" />
              Role-based access &amp; audit trail
            </li>
            <li className="flex items-center gap-3">
              <Headset className="size-4 shrink-0 text-cyan-300" />
              Built-in Warehub 360° Assistant
            </li>
          </ul>
          <div className="mt-8 flex max-w-xs gap-3">
            {!loggedIn && (
              <Link
                to="/login"
                className="flex-1 whitespace-nowrap rounded-md border border-white/15 bg-white/5 px-4 py-2.5 text-center text-[13px] font-medium text-white transition-colors hover:bg-white/10"
              >
                Sign in
              </Link>
            )}
            <button
              type="button"
              onClick={onLaunch}
              className="inline-flex flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-md bg-cyan-500 px-4 py-2.5 text-[13px] font-semibold text-[#04121c] shadow-[0_6px_24px_rgba(34,211,238,.22)] transition-colors hover:bg-cyan-400"
            >
              {loggedIn ? "Open dashboard" : "Launch app"} <ArrowRight className="size-3.5" />
            </button>
          </div>
        </div>
      </div>

      <div className="relative mx-auto max-w-7xl px-6 md:px-10">
        <div className="flex flex-col gap-4 border-t border-white/10 py-7 text-xs text-slate-400 sm:flex-row sm:items-center sm:justify-between">
          <p>© 2026 Kaizentrix Global Solutions · All Rights Reserved.</p>
          <div className="flex flex-wrap items-center gap-x-8 gap-y-2">
            <button type="button" onClick={onTop} className="transition-colors hover:text-white">
              Back to top
            </button>
            <Link to="/login" className="transition-colors hover:text-white">
              Sign in
            </Link>
            <span>3D textures: Poly Haven (CC0)</span>
          </div>
        </div>
      </div>

      {/* 3D wordmark in its own band below everything, tilted back and fading into the floor */}
      <div aria-hidden className="pointer-events-none relative select-none [perspective:900px]">
        <p
          className="origin-bottom whitespace-nowrap pb-6 pt-4 text-center font-black uppercase leading-none tracking-tight text-[#14315a] [transform:rotateX(24deg)]"
          style={{
            fontSize: "clamp(2.75rem, 11vw, 11.5rem)",
            textShadow: wordmark3d,
            WebkitMaskImage: "linear-gradient(to bottom, #000 45%, transparent 100%)",
            maskImage: "linear-gradient(to bottom, #000 45%, transparent 100%)",
          }}
        >
          Warehub 360°
        </p>
      </div>
    </footer>
  );
}

function Loading() {
  return (
    <div className="absolute inset-0 grid place-items-center">
      <p className="animate-pulse font-display text-sm font-semibold tracking-[.24em] text-cyan-300">
        LOADING CAMPUS…
      </p>
    </div>
  );
}

function Chip({ k }: { k: BuildingKey }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded border border-white/20 bg-white/5 px-2 py-1 text-slate-100 backdrop-blur">
      <span className="size-2 rounded-full" style={{ background: BUILDINGS[k].color }} />
      {BUILDINGS[k].name}
    </span>
  );
}

/** Speaker caption with a typewriter reveal. */
function Subtitle({ who, text }: { who: BuildingKey; text: string }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    const id = setInterval(
      () => setN((v) => (v >= text.length ? (clearInterval(id), v) : v + 1)),
      22,
    );
    return () => clearInterval(id);
  }, [text]);
  return (
    <div className="max-w-2xl animate-in fade-in slide-in-from-bottom-2 rounded-lg border border-white/15 bg-[#07101f]/80 px-5 py-3 text-center backdrop-blur-md duration-300">
      <p className="text-[10px] font-bold tracking-[.25em]" style={{ color: BUILDINGS[who].color }}>
        {SPEAKER[who]}
      </p>
      <p className="mt-1 text-sm font-medium text-white md:text-base">
        “{text.slice(0, n)}
        <span className="opacity-0">{text.slice(n)}</span>”
      </p>
    </div>
  );
}

function Ctrl({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="grid size-8 place-items-center rounded-full border border-white/20 bg-white/5 text-white transition-colors hover:border-cyan-400/60 hover:bg-cyan-500/20"
    >
      {children}
    </button>
  );
}

function Timeline({
  active,
  fillRef,
  onSelect,
}: {
  active: number;
  fillRef: React.RefObject<HTMLDivElement | null>;
  onSelect: (i: number) => void;
}) {
  const cols = "grid grid-cols-[repeat(18,minmax(0,1fr))]";
  return (
    <div>
      <div className={cols}>
        {PHASES.map((p) => (
          <div
            key={p.name}
            style={{ gridColumn: `${p.from} / ${p.to + 1}` }}
            className={`mx-1 truncate border-b pb-1 text-center text-[9px] font-semibold tracking-[.15em] md:text-[10px] ${active >= p.from && active <= p.to ? "border-cyan-400/60 text-white" : "border-white/15 text-slate-400"}`}
          >
            {p.name}
          </div>
        ))}
      </div>
      <div className={`relative mt-2.5 ${cols}`}>
        <div className="absolute left-[2.78%] right-[2.78%] top-1.75 h-px bg-white/15">
          <div
            ref={fillRef}
            className="h-full origin-left bg-cyan-400"
            style={{ transform: "scaleX(0)" }}
          />
        </div>
        {SCENES.slice(1).map((sc, idx) => {
          const i = idx + 1;
          const on = i === active;
          return (
            <button
              key={i}
              type="button"
              onClick={() => onSelect(i)}
              title={sc.title}
              className="step-dot group relative flex flex-col items-center"
            >
              <span
                className={`relative grid size-3.75 place-items-center rounded-full border transition-colors ${on ? "border-cyan-200 bg-cyan-300 shadow-[0_0_16px_4px_rgba(34,211,238,.7)]" : i < active ? "border-cyan-400/70 bg-[#0b2a3a]" : "border-slate-500 bg-[#0d1626] group-hover:border-cyan-400/60"}`}
              >
                {i < active && <span className="size-1.5 rounded-full bg-cyan-400" />}
              </span>
              <span
                className={`mt-1 text-[10px] font-semibold ${on ? "text-white" : "hidden text-slate-400 sm:block"}`}
              >
                {String(i).padStart(2, "0")}
              </span>
              <span
                className={`hidden max-w-full truncate px-0.5 text-[8.5px] tracking-wide xl:block ${on ? "text-cyan-200" : "text-slate-500"}`}
              >
                {sc.short}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

const STATS = [
  ["18", "connected workflow steps"],
  ["7", "teams on one platform"],
  ["100%", "gate-to-gate traceability"],
  ["Live", "stock, dock and yard status"],
];

const LIVE = [
  ["GATE ENTRY", "Truck verified against ASN", "bg-emerald-400"],
  ["DOCK ALLOCATION", "Dock 2 assigned for unloading", "bg-sky-400"],
  ["GRN", "Goods received, QC passed", "bg-cyan-300"],
  ["PUTAWAY", "Pallets moving to rack B-04", "bg-amber-300"],
] as const;

/** Slide 1: what the product is, over the logistics campus image. */
function Hero({
  onStart,
  onSkip,
  onLaunch,
  loggedIn,
}: {
  onStart: () => void;
  onSkip: () => void;
  onLaunch: () => void;
  loggedIn: boolean;
}) {
  const d = (ms: number) => ({ animationDelay: `${ms}ms` });
  return (
    <section className="relative flex h-dvh min-h-150 flex-col overflow-hidden">
      <img
        src="/images/hero-campus.webp"
        alt="Logistics campus with a warehouse, control tower and security gate at sunrise"
        className="lp-kenburns absolute inset-0 size-full object-cover object-[62%_center]"
        fetchPriority="high"
      />
      {/* light sweep + scan line */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="lp-sweep absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/10 to-transparent" />
        <div className="lp-scan absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-transparent via-cyan-300/[.06] to-transparent" />
      </div>
      <div className="absolute inset-0 bg-gradient-to-r from-[#060b14] via-[#060b14]/70 via-45% to-[#060b14]/0 to-90%" />
      <div className="absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-[#060b14]/80 to-transparent" />
      <div className="absolute inset-x-0 bottom-0 h-48 bg-gradient-to-t from-[#060b14] to-transparent" />

      {/* live operations feed */}
      <ul className="absolute right-6 top-1/2 hidden w-68 -translate-y-1/2 flex-col gap-2.5 xl:flex 2xl:right-16">
        {LIVE.map(([k, v, dot], i) => (
          <li key={k} className="lp-pop" style={d(900 + i * 450)}>
            <div
              className="lp-float rounded-xl border border-white/10 bg-[#0a1424]/70 px-4 py-3 shadow-[0_10px_30px_rgba(0,0,0,.35)] backdrop-blur-md"
              style={d(i * 700)}
            >
              <p className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[.14em] text-slate-300">
                <span className={`size-1.5 rounded-full ${dot}`} />
                {k}
                <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-emerald-400/10 px-1.5 py-0.5 text-[9px] font-semibold tracking-[.12em] text-emerald-300">
                  <span className="size-1 animate-pulse rounded-full bg-emerald-400" />
                  LIVE
                </span>
              </p>
              <p className="mt-1.5 text-[13px] font-medium text-slate-100">{v}</p>
            </div>
          </li>
        ))}
      </ul>

      <div className="relative mx-auto flex w-full max-w-7xl flex-1 flex-col justify-center px-5 pt-16 md:px-10">
        <div className="max-w-2xl">
          <p
            className="lp-pop inline-flex items-center gap-2 rounded-full border border-white/15 bg-[#07101f]/60 px-3 py-1 text-[11px] font-semibold uppercase tracking-[.16em] text-cyan-200 backdrop-blur"
            style={d(100)}
          >
            <span className="size-1.5 animate-pulse rounded-full bg-emerald-400" /> Warehouse
            management system
          </p>
          <h1
            className="lp-pop mt-6 font-display text-[2.5rem] font-bold leading-[1.06] tracking-[-0.03em] text-white md:text-[3.6rem]"
            style={d(250)}
          >
            Run every warehouse operation from{" "}
            <span className="bg-gradient-to-r from-cyan-300 to-sky-400 bg-clip-text text-transparent">
              one live platform
            </span>
            .
          </h1>
          <p
            className="lp-pop mt-6 max-w-xl text-base leading-7 text-slate-300 md:text-[17px] md:leading-8"
            style={d(450)}
          >
            Warehub 360 connects procurement, suppliers, the gate, docks, inventory, assembly and
            dispatch — so every request, truck and pallet is tracked from order to exit.
          </p>
          <div className="lp-pop mt-8 flex flex-wrap items-center gap-3" style={d(650)}>
            <button
              type="button"
              onClick={onLaunch}
              className="inline-flex h-11 items-center gap-2 rounded-lg bg-cyan-500 px-5 text-sm font-semibold text-[#04121c] shadow-[0_8px_24px_rgba(34,211,238,.25)] transition-colors hover:bg-cyan-400"
            >
              {loggedIn ? "Open dashboard" : "Get started"} <ArrowRight className="size-4" />
            </button>
            <button
              type="button"
              onClick={onStart}
              className="inline-flex h-11 items-center gap-2 rounded-lg border border-white/20 bg-[#07101f]/50 px-5 text-sm font-medium text-white backdrop-blur transition-colors hover:bg-white/10"
            >
              See how it works <ChevronDown className="size-4" />
            </button>
            <button
              type="button"
              onClick={onSkip}
              className="inline-flex h-11 items-center gap-1 px-2 text-sm font-medium text-slate-400 underline-offset-4 transition-colors hover:text-white hover:underline"
            >
              Skip the tour <ChevronsRight className="size-4" />
            </button>
          </div>
        </div>
      </div>
      <div className="lp-pop relative mx-auto w-full max-w-7xl px-5 pb-10 md:px-10" style={d(850)}>
        <dl className="grid grid-cols-2 gap-y-5 border-t border-white/10 pt-6 md:grid-cols-4 md:divide-x md:divide-white/10">
          {STATS.map(([v, l]) => (
            <div key={l} className="md:px-6 md:first:pl-0">
              <dt className="font-display text-2xl font-semibold tabular-nums tracking-tight text-white md:text-[1.75rem]">
                {v}
              </dt>
              <dd className="mt-1 text-[13px] leading-snug text-slate-400">{l}</dd>
            </div>
          ))}
        </dl>
        <button
          type="button"
          onClick={onStart}
          className="mx-auto mt-7 flex flex-col items-center text-[10px] font-medium tracking-[.22em] text-slate-400 transition-colors hover:text-white"
        >
          SCROLL TO FOLLOW AN ORDER THROUGH THE CAMPUS
          <ChevronDown className="mt-1 size-5 animate-bounce text-cyan-300" />
        </button>
      </div>
    </section>
  );
}

/** Fades and lifts its children in the first time they scroll into view. */
function Reveal({
  children,
  delay = 0,
  className = "",
}: {
  children: React.ReactNode;
  delay?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting) {
          el.classList.add("is-in");
          io.disconnect();
        }
      },
      { threshold: 0.15 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className={`lp-reveal ${className}`} style={{ transitionDelay: `${delay}ms` }}>
      {children}
    </div>
  );
}

const MODULES = [
  [
    ClipboardList,
    "Procurement & RFQs",
    "Finished goods requests, BOMs, material requests, RFQs, quotations and bid comparison with approvals.",
  ],
  [
    ShieldCheck,
    "Gate & security",
    "ASN-based gate entry, driver and vehicle verification, and controlled gate exit.",
  ],
  [
    Truck,
    "Dock & inbound",
    "Dock allocation, unloading, GRN with quality checks, and dock release.",
  ],
  [
    Warehouse,
    "Putaway & inventory",
    "Directed putaway to racks and bins with live stock levels by location.",
  ],
  [
    Factory,
    "Assembly & production",
    "Material issue against the BOM and finished goods back into stock.",
  ],
  [Boxes, "Dispatch", "Pick, pack and load outbound trucks with full shipment records."],
  [
    ScanLine,
    "Scanning & mobile",
    "Barcode and QR scanning for every movement on the warehouse floor.",
  ],
  [
    BarChart3,
    "Dashboards & reports",
    "Role-based dashboards for managers, finance, warehouse and assembly teams.",
  ],
] as const;

function Modules() {
  return (
    <section id="platform" className="scroll-mt-16 border-t border-white/10 px-6 py-24">
      <div className="mx-auto max-w-6xl">
        <Reveal>
          <p className="text-xs font-semibold tracking-[.25em] text-cyan-300">PLATFORM</p>
          <h2 className="mt-3 max-w-2xl text-3xl font-bold tracking-tight text-white md:text-4xl">
            Everything your warehouse runs on, connected end to end.
          </h2>
          <p className="mt-4 max-w-2xl text-slate-400">
            Each module hands work to the next automatically, so teams stop chasing paperwork and
            every document has an owner and a status.
          </p>
        </Reveal>
        <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {MODULES.map(([Icon, title, text], i) => (
            <Reveal key={title} delay={(i % 4) * 90}>
              <div className="h-full rounded-xl border border-white/10 bg-white/[.03] p-5 transition-colors hover:border-cyan-400/40 hover:bg-white/[.05]">
                <span className="grid size-10 place-items-center rounded-lg bg-cyan-500/15 text-cyan-300">
                  <Icon className="size-5" />
                </span>
                <h3 className="mt-4 font-semibold text-white">{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-400">{text}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

/** Slide: the whole flow at a glance, grouped by phase. Each step jumps back into the 3D tour. */
function Workflow({ onSelect }: { onSelect: (i: number) => void }) {
  return (
    <section
      id="workflow"
      className="scroll-mt-16 relative overflow-hidden border-t border-white/10 px-6 py-24"
    >
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_80%_0%,rgba(14,165,233,.12),transparent_60%)]" />
      <div className="relative mx-auto max-w-6xl">
        <Reveal>
          <p className="text-xs font-semibold tracking-[.25em] text-cyan-300">WORKFLOW</p>
          <h2 className="mt-3 max-w-2xl text-3xl font-bold tracking-tight text-white md:text-4xl">
            Four phases, eighteen steps, one record from request to gate exit.
          </h2>
          <p className="mt-4 max-w-2xl text-slate-400">
            Pick any step to jump straight to it in the campus tour.
          </p>
        </Reveal>
        <div className="relative mt-14 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
          <svg
            className="pointer-events-none absolute -top-5 left-0 hidden h-2 w-full lg:block"
            preserveAspectRatio="none"
            viewBox="0 0 100 2"
            aria-hidden
          >
            <line
              x1="0"
              y1="1"
              x2="100"
              y2="1"
              stroke="rgba(34,211,238,.55)"
              strokeWidth="0.15"
              className="lp-dash"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          {PHASES.map((p, pi) => (
            <Reveal key={p.name} delay={pi * 140}>
              <div className="h-full rounded-xl border border-white/10 bg-white/[.03] p-5">
                <p className="flex items-center gap-2 text-[11px] font-bold tracking-[.2em] text-cyan-300">
                  <span className="grid size-6 place-items-center rounded-full border border-cyan-400/50 bg-cyan-500/15 text-[10px] text-cyan-100">
                    {pi + 1}
                  </span>
                  PHASE
                </p>
                <h3 className="mt-3 min-h-12 font-semibold tracking-wide text-white">{p.name}</h3>
                <ol className="mt-4 space-y-1.5">
                  {SCENES.slice(p.from, p.to + 1).map((sc, k) => {
                    const i = p.from + k;
                    return (
                      <li key={i}>
                        <button
                          type="button"
                          onClick={() => onSelect(i)}
                          className="group flex w-full items-start gap-3 rounded-md px-2 py-1.5 text-left text-[13px] leading-snug text-slate-300 transition-colors hover:bg-cyan-500/10 hover:text-white"
                        >
                          <span className="mt-0.5 font-display text-[10px] font-semibold tabular-nums text-slate-500 group-hover:text-cyan-300">
                            {String(i).padStart(2, "0")}
                          </span>
                          <span>{sc.title}</span>
                          <ArrowRight className="ml-auto mt-0.5 size-3.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-100" />
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

const ROLES: [BuildingKey, typeof Truck, string][] = [
  [
    "procurement",
    ClipboardList,
    "Raise material requests, run RFQs and turn approved bids into purchase orders.",
  ],
  [
    "manager",
    BadgeCheck,
    "Approve requests and bid comparisons with the full history in one place.",
  ],
  ["finance", Landmark, "Review quotations side by side and sign off purchase orders."],
  ["supplier", Handshake, "Respond to RFQs, confirm orders and send advance shipping notices."],
  ["gate", ShieldCheck, "Verify trucks against the ASN and record every entry and exit."],
  ["warehouse", Warehouse, "Allocate docks, post GRNs, put away stock and pick for dispatch."],
  ["assembly", Factory, "Request finished goods, receive materials and return output to stock."],
];

/** Slide: every team gets its own view of the same live data. */
function Roles() {
  return (
    <section id="teams" className="scroll-mt-16 border-t border-white/10 px-6 py-24">
      <div className="mx-auto max-w-6xl">
        <Reveal>
          <p className="text-xs font-semibold tracking-[.25em] text-cyan-300">TEAMS</p>
          <h2 className="mt-3 max-w-2xl text-3xl font-bold tracking-tight text-white md:text-4xl">
            A workspace for every team that touches the order.
          </h2>
          <p className="mt-4 max-w-2xl text-slate-400">
            Role-based access means each person sees the tasks waiting for them, and nothing moves
            forward without the right approval.
          </p>
        </Reveal>
        <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {ROLES.map(([k, Icon, text], i) => (
            <Reveal key={k} delay={(i % 3) * 110}>
              <div className="group relative h-full overflow-hidden rounded-xl border border-white/10 bg-white/[.03] p-5 transition-all hover:-translate-y-1 hover:border-white/25">
                <span
                  className="absolute inset-x-0 top-0 h-0.5 origin-left scale-x-0 transition-transform duration-500 group-hover:scale-x-100"
                  style={{ background: BUILDINGS[k].color }}
                />
                <div className="flex items-center gap-3">
                  <span
                    className="grid size-10 place-items-center rounded-lg"
                    style={{ background: `${BUILDINGS[k].color}26`, color: BUILDINGS[k].color }}
                  >
                    <Icon className="size-5" />
                  </span>
                  <div>
                    <h3 className="font-semibold text-white">{BUILDINGS[k].name}</h3>
                    <p className="text-xs text-slate-500">{BUILDINGS[k].team}</p>
                  </div>
                </div>
                <p className="mt-4 text-sm leading-relaxed text-slate-400">{text}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
