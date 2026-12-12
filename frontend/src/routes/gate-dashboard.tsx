import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import gateDashboardBanner from "@/assets/gate-dashboard-banner.png";
import {
  ClipboardCheck,
  Clock3,
  Loader2,
  LogOut,
  Plus,
  ShieldCheck,
  Truck,
  Warehouse,
} from "lucide-react";
import { AppShell, StatusBadge } from "@/components/wms/app-shell";
import { StatCard } from "@/components/wms/primitives";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api-client";
import { requireRole } from "@/lib/auth-utils";

export const Route = createFileRoute("/gate-dashboard")({
  beforeLoad: () => requireRole("GATE_SECURITY"),
  head: () => ({ meta: [{ title: "Gate Security Dashboard · Warehub 360 degree" }] }),
  component: GateDashboard,
});

function GateDashboard() {
  const [loading, setLoading] = useState(true);
  const [dashboardData, setDashboardData] = useState<any>(null);
  const [exitingId, setExitingId] = useState<string | null>(null);

  const loadDashboard = async () => {
    try {
      setDashboardData(await api.getDashboardStats());
    } catch (error) {
      console.error("Failed to load gate dashboard", error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDashboard();
    const timer = window.setInterval(loadDashboard, 5_000);
    const handleRefresh = () => {
      void loadDashboard();
    };

    window.addEventListener("focus", handleRefresh);
    window.addEventListener("storage", handleRefresh);
    window.addEventListener("gate-entries:refresh", handleRefresh);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", handleRefresh);
      window.removeEventListener("storage", handleRefresh);
      window.removeEventListener("gate-entries:refresh", handleRefresh);
    };
  }, []);

  const isEligibleForInboundExit = (statusStr: string) => {
    const upper = (statusStr || "").toUpperCase().trim();
    return [
      "RECEIVING_COMPLETED",
      "COMPLETED",
      "RELEASED",
      "DOCK_RELEASED",
      "GRN_POSTED",
      "QUALITY_PASSED",
      "UNLOADED",
    ].includes(upper);
  };

  const handleMarkVehicleExited = async (entry: any) => {
    const vehName = entry.vehicle_number || "this vehicle";
    if (
      !confirm(
        `Confirm gate exit approval for ${vehName}? Confirm that vehicle has completed unloading/receiving and is cleared to leave facility.`,
      )
    )
      return;
    setExitingId(entry.id);
    try {
      const updated = await api.markInboundVehicleExited(entry.id);
      toast.success(`Gate exit approved for ${vehName}`, {
        description: `Status updated to VEHICLE_EXITED by ${updated.exited_by || "Security"}.`,
      });
      await loadDashboard();
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("gate-entries:refresh"));
      }
    } catch (error: any) {
      toast.error("Gate exit approval failed", {
        description:
          error?.message || "Ensure receiving/unloading is complete before approving vehicle exit.",
      });
    } finally {
      setExitingId(null);
    }
  };

  const stats = dashboardData?.stats || {};
  const entries = dashboardData?.gateEntries || [];

  return (
    <AppShell
      title=""
      mainClassName="bg-[#F5F8FF]"
    >
      <section aria-labelledby="gate-dashboard-title" className="relative isolate mb-6 overflow-hidden rounded-2xl border border-[#102D57] bg-gradient-to-r from-[#071D3B] via-[#0B2A59] to-[#0866FF] shadow-lg shadow-[#071D3B]/20">
        <div className="pointer-events-none absolute -left-20 -top-24 h-56 w-80 rounded-full bg-[#00D4FF]/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-20 right-1/3 h-48 w-72 rounded-full bg-[#0866FF]/30 blur-2xl" />
        <div className="relative z-10 grid gap-4 px-6 py-6 sm:px-8 xl:grid-cols-[minmax(0,1fr)_300px] xl:items-center">
          <div className="text-white">
            <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.14em] text-[#00D4FF]">
              <span aria-hidden="true" className="h-5 w-1 shrink-0 rounded-full bg-[#00D4FF] shadow-[0_0_10px_3px_rgba(0,212,255,0.9)] motion-safe:animate-pulse" />
              Gate Entry Workspace
            </div>
            <div className="flex items-center gap-4">
              <span className="hidden size-14 shrink-0 place-items-center rounded-2xl border border-white/20 bg-white/10 shadow-md backdrop-blur-md sm:grid">
                <ShieldCheck className="size-7 text-[#00D4FF]" />
              </span>
              <div>
                <h1 id="gate-dashboard-title" className="text-3xl font-extrabold leading-tight tracking-tight text-white sm:text-4xl lg:text-[38px]">Gate Entry Management</h1>
                <p className="mt-2 max-w-2xl text-sm font-medium leading-relaxed text-[#DCE6F3]/90 sm:text-base">
                  Manage vehicle arrivals, driver verification, ASN references, gate passes, and entry approvals in one centralized workspace.
                </p>
              </div>
            </div>
            <div className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-sm font-semibold text-white/95">
              <span className="flex items-center gap-2"><Truck className="size-4 text-[#00D4FF]" /> Smarter Vehicle Entry</span>
              <span className="flex items-center gap-2"><ShieldCheck className="size-4 text-[#00D4FF]" /> Better Security Control</span>
              <span className="flex items-center gap-2"><ClipboardCheck className="size-4 text-[#00D4FF]" /> Real-Time Visibility</span>
            </div>
          </div>
          <img
            src={gateDashboardBanner}
            alt="Gate entry workspace with security booth, arriving truck, QR gate pass, and verification checklist"
            className="pointer-events-none mx-auto w-full max-w-[280px] object-contain xl:justify-self-end"
            style={{
              maskImage: "linear-gradient(to right, transparent, black 4%, black 96%, transparent), linear-gradient(to bottom, transparent, black 4%, black 96%, transparent)",
              WebkitMaskImage: "linear-gradient(to right, transparent, black 4%, black 96%, transparent), linear-gradient(to bottom, transparent, black 4%, black 96%, transparent)",
              maskComposite: "intersect",
              WebkitMaskComposite: "source-in",
            }}
          />
          <div className="flex justify-end xl:col-span-2">
            <Button asChild className="h-[46px] rounded-xl border border-white bg-white px-6 font-bold text-[#071D3B] shadow-lg shadow-black/15 hover:bg-[#E8F2FF] hover:text-[#071D3B]">
              <Link to="/gate-entry"><Plus className="size-4" /> New Gate Entry</Link>
            </Button>
          </div>
        </div>
      </section>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <StatCard
            label="Total arrivals"
            value={loading ? "..." : String(stats.totalArrivals || 0)}
            delta="Vehicles recorded today"
            icon={Truck}
            tone="primary"
            to="/gate-entry"
          />
          <StatCard
            label="Verified POs"
            value={loading ? "..." : String(stats.verifiedArrivals || 0)}
            delta="PO matched at the gate"
            icon={ShieldCheck}
            tone="success"
            to="/gate-entry"
          />
          <StatCard
            label="Unscheduled"
            value={loading ? "..." : String(stats.unscheduledArrivals || 0)}
            delta="Requires manual review"
            icon={ClipboardCheck}
            tone="warning"
            to="/unscheduled-arrivals"
          />
          <StatCard
            label="Awaiting Dock"
            value={loading ? "..." : String(stats.awaitingDock ?? stats.awaiting_dock ?? 0)}
            delta="Needs dock allocation"
            icon={Clock3}
            tone={
              Number(stats.awaitingDock ?? stats.awaiting_dock ?? 0) > 0 ? "warning" : "primary"
            }
            to="/dock-management"
          />
          <StatCard
            label="Vehicles Exited"
            value={loading ? "..." : String(stats.vehiclesExited ?? stats.vehicles_exited ?? 0)}
            delta="Cleared & exited facility"
            icon={LogOut}
            tone="success"
            to="/gate-entry"
          />
          <StatCard
            label="Pending clearance"
            value={loading ? "..." : String(stats.vehiclesWaiting || 0)}
            delta="Not yet in dock queue"
            icon={Clock3}
            tone="teal"
            to="/gate-entry"
          />
      </div>

      <Card className="mt-4 border-border/50 shadow-soft">
        <CardHeader>
          <CardTitle className="text-base">Recent gate activity</CardTitle>
          <CardDescription>Latest vehicle entries and verification results</CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex h-36 items-center justify-center">
              <Loader2 className="size-6 animate-spin text-primary" />
            </div>
          ) : entries.length === 0 ? (
            <p className="py-12 text-center text-sm text-muted-foreground">
              No gate entries recorded yet.
            </p>
          ) : (
            <div className="divide-y divide-border/60">
              {entries.slice(0, 10).map((entry: any, index: number) => {
                const rawDock = entry.dock_name || entry.dock_number || entry.assigned_dock_id;
                const assignedDock =
                  rawDock && rawDock !== "—" && rawDock.toUpperCase() !== "UNASSIGNED"
                    ? rawDock.includes("Dock")
                      ? rawDock
                      : `Dock ${rawDock}`
                    : null;
                const statusUpper = (entry.status || "").toUpperCase();
                const isExited = statusUpper === "VEHICLE_EXITED" || !!entry.exited_at;

                return (
                  <div
                    key={entry.id || index}
                    className="flex flex-wrap items-center justify-between gap-3 py-3"
                  >
                    <div className="space-y-0.5">
                      <p className="text-sm font-semibold">
                        {entry.vehicle_number || "Vehicle pending"}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {entry.gate_entry_no || "Gate entry pending"} ·{" "}
                        {entry.vendor || entry.supplier_name || "Supplier pending"} ·{" "}
                        {entry.po_number || "No PO"}
                      </p>
                      {isExited && (
                        <p className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 flex items-center gap-1 mt-1">
                          <ShieldCheck className="size-3.5" /> Approved Exit at{" "}
                          {entry.exited_at
                            ? new Date(entry.exited_at).toLocaleString()
                            : "Recently"}{" "}
                          {entry.exited_by ? `by ${entry.exited_by}` : ""}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {assignedDock && (
                        <span className="inline-flex items-center gap-1.5 rounded-lg border border-primary/20 bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">
                          <Warehouse className="size-3.5 text-primary" />
                          {assignedDock}
                        </span>
                      )}
                      <StatusBadge status={entry.status || "Waiting"} />

                      {!isExited && isEligibleForInboundExit(entry.status) && (
                        <Button
                          size="sm"
                          className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl shadow-sm gap-1.5 text-xs h-8 px-3"
                          disabled={exitingId === entry.id}
                          onClick={() => void handleMarkVehicleExited(entry)}
                        >
                          {exitingId === entry.id ? (
                            <Loader2 className="size-3.5 animate-spin" />
                          ) : (
                            <ShieldCheck className="size-3.5" />
                          )}
                          Approve Gate Exit
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </AppShell>
  );
}
