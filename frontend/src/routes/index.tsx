import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { ArrowRight, CheckCircle2, Sun, Moon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { getDefaultRouteForUser, getUserInfo, isAuthenticated } from "@/lib/auth-utils";
import logoUrl from "@/assets/Logo.png";
import { WarehouseJourney } from "@/components/journey/WarehouseJourney";

export const Route = createFileRoute("/")({
  component: HomePage,
});

function HomePage() {
  const navigate = useNavigate();
  const loggedIn = isAuthenticated();
  const userInfo = getUserInfo();
  const [isDarkMode, setIsDarkMode] = useState(false);

  const goToDashboard = () => {
    if (loggedIn) {
      navigate({ to: getDefaultRouteForUser(userInfo) as any });
    } else {
      navigate({ to: "/login" });
    }
  };

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div className={`relative min-h-screen font-sans transition-colors duration-300 ${isDarkMode ? "bg-slate-950 text-white selection:bg-cyan-500 selection:text-white" : "bg-white text-slate-900 selection:bg-cyan-600 selection:text-white"}`}>
      {/* Top Floating Glass Header */}
      <header className={`fixed top-0 left-0 right-0 z-50 border-b backdrop-blur-xl transition-colors duration-300 ${isDarkMode ? "border-white/10 bg-slate-950/75" : "border-slate-200 bg-white/80"}`}>
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-2 py-2.5 sm:gap-0 sm:px-6 sm:py-4 max-[359px]:flex-wrap">
          <button
            type="button"
            onClick={goToDashboard}
            className="flex shrink-0 items-center gap-1 text-left group cursor-pointer focus:outline-none sm:gap-3.5"
          >
            <div className="relative flex h-9 items-center justify-center rounded-2xl bg-gradient-to-r from-cyan-500/10 via-blue-500/10 to-indigo-500/10 px-1 sm:h-11 sm:px-3.5 border border-cyan-500/30 backdrop-blur-md shadow-[0_0_20px_rgba(6,182,212,0.25)] transition-all duration-300 group-hover:scale-105 group-hover:border-cyan-400/60 group-hover:shadow-[0_0_30px_rgba(6,182,212,0.5)]">
              <div className="absolute inset-0 rounded-2xl bg-gradient-to-r from-cyan-500/20 to-indigo-500/20 opacity-0 group-hover:opacity-100 transition-opacity duration-300 blur-sm -z-10" />
              <img
                src={logoUrl}
                alt="Kaizentrix Logo"
                className="h-5 w-auto max-w-12 object-contain drop-shadow-[0_2px_8px_rgba(6,182,212,0.45)] sm:h-8 sm:max-w-none"
              />
            </div>
            <div className="flex flex-col">
              <div className="flex items-center gap-1.5">
                <span className="whitespace-nowrap text-[9px] font-black tracking-[0.02em] uppercase bg-gradient-to-r from-cyan-500 via-blue-600 to-indigo-600 dark:from-cyan-300 dark:via-blue-400 dark:to-indigo-300 bg-clip-text text-transparent sm:text-base sm:tracking-wider">
                  Warehub 360 degree
                </span>
                <span className="hidden items-center gap-1 rounded-full bg-cyan-500/15 border border-cyan-500/30 px-2 py-0.5 text-[9px] font-mono font-bold text-cyan-600 dark:text-cyan-300 min-[480px]:inline-flex">
                  <span className="size-1.5 rounded-full bg-cyan-400 animate-pulse" />
                  3D OS
                </span>
              </div>
              <span className="mt-0.5 hidden text-[10px] font-mono tracking-widest text-slate-500 dark:text-slate-400 uppercase font-bold min-[480px]:block">
                Kaizentrix Logistics OS
              </span>
            </div>
          </button>

          <div className="flex shrink-0 items-center gap-0.5 sm:gap-3 max-[359px]:ml-auto max-[359px]:w-full max-[359px]:justify-end">
            <Button
              variant="ghost"
              onClick={() => navigate({ to: "/login" })}
              className={`h-8 px-1.5 text-[10px] font-bold sm:h-10 sm:px-3 sm:text-xs ${isDarkMode ? "text-white hover:bg-white/10" : "text-slate-700 hover:bg-slate-100"}`}
            >
              Sign In
            </Button>
            <Button
              onClick={goToDashboard}
              className="h-8 whitespace-nowrap rounded-xl bg-cyan-600 px-1.5 py-1.5 text-[10px] font-black uppercase tracking-wide text-white shadow-[0_0_20px_rgba(6,182,212,0.4)] hover:bg-cyan-500 sm:h-10 sm:px-5 sm:py-2 sm:text-xs sm:tracking-wider"
            >
              {loggedIn ? "Dashboard" : "Launch App"} <ArrowRight className="ml-1 size-3 sm:ml-1.5 sm:size-3.5" />
            </Button>
          </div>
        </div>
      </header>

      {/* Main 3D Continuous Scroll-Controlled Warehouse Journey */}
      <main className="w-full">
        <WarehouseJourney />

        {/* Final Lifecycle Completion Screen */}
        <section
          id="journey-complete-screen"
          className={`relative min-h-screen w-full flex flex-col items-center justify-center px-6 py-32 text-center border-t transition-colors duration-300 ${isDarkMode ? "bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 border-white/10 text-white" : "bg-gradient-to-b from-slate-50 via-white to-slate-50 border-slate-200 text-slate-900"}`}
        >
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_40%,rgba(6,182,212,0.18),transparent_70%)]" />
          <div className="relative z-10 mx-auto w-full min-w-0 max-w-4xl space-y-8">
            <Badge className={`px-5 py-2 text-sm font-bold uppercase tracking-widest max-[359px]:whitespace-normal max-[359px]:px-3 max-[359px]:text-[10px] ${isDarkMode ? "border-cyan-500/40 bg-cyan-500/10 text-cyan-300" : "border-cyan-600/30 bg-cyan-50 text-cyan-700"}`}>
              <CheckCircle2 className="size-4 inline mr-2 text-cyan-600 dark:text-cyan-400" />
              Full Warehouse Lifecycle Complete
            </Badge>

            <h2 className={`text-4xl sm:text-7xl font-black tracking-tight ${isDarkMode ? "text-white" : "text-slate-950"}`}>
              EVERY MOVEMENT TRACKED
            </h2>

            <p className="text-xl sm:text-2xl font-bold text-cyan-600 dark:text-cyan-400 font-mono">
              Every material accounted for. Every operation connected.
            </p>

            <p className={`text-base max-w-2xl mx-auto leading-relaxed ${isDarkMode ? "text-slate-400" : "text-slate-600"}`}>
              From security gate arrival and dock manifest inspection to automated forklift putaway, live inventory ledgers, robotic assembly, dispatch consolidation, and vehicle exit clearance.
            </p>

            <div className="pt-6 flex flex-wrap justify-center gap-4">
              <Button
                size="lg"
                onClick={goToDashboard}
                className="bg-cyan-600 hover:bg-cyan-500 text-white font-black rounded-2xl px-8 h-14 shadow-[0_0_25px_rgba(6,182,212,0.5)] text-base tracking-wider uppercase max-[359px]:h-auto max-[359px]:min-w-0 max-[359px]:max-w-full max-[359px]:whitespace-normal max-[359px]:px-4 max-[359px]:py-3 max-[359px]:text-sm max-[359px]:tracking-normal"
              >
                Enter WMS Dashboard <ArrowRight className="size-5 ml-2" />
              </Button>
              <Button
                size="lg"
                variant="outline"
                onClick={scrollToTop}
                className={`font-bold rounded-2xl px-8 h-14 text-base max-[359px]:h-auto max-[359px]:min-w-0 max-[359px]:max-w-full max-[359px]:whitespace-normal max-[359px]:px-4 max-[359px]:py-3 max-[359px]:text-sm ${isDarkMode ? "border-white/20 bg-white/5 text-white hover:bg-white/10" : "border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200"}`}
              >
                Replay 3D Journey
              </Button>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className={`border-t py-10 text-center text-xs transition-colors duration-300 relative z-10 ${isDarkMode ? "border-white/10 bg-slate-950 text-slate-500" : "border-slate-200 bg-slate-50 text-slate-600"}`}>
        <div className="mx-auto max-w-7xl px-6 flex flex-col sm:flex-row items-center justify-between gap-4">
          <p>© 2026 Kaizentrix Global Solutions. Warehub 360 degree Enterprise Logistics OS.</p>
          <p className="font-mono text-cyan-600 dark:text-cyan-500/60">Continuous 3D Logistics Lifecycle • Gate to Exit</p>
        </div>
      </footer>
    </div>
  );
}
