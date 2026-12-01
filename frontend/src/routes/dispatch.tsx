import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, ClipboardList, Loader2, PackageCheck, RefreshCw, Truck } from "lucide-react";
import { toast } from "sonner";
import { AppShell, StatusBadge } from "@/components/wms/app-shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { api } from "@/lib/api-client";
import { getUserInfo } from "@/lib/auth-utils";

export const Route = createFileRoute("/dispatch")({
  component: DispatchOverviewPage,
});

const PROCUREMENT_ROLES = ["PROCUREMENT", "PROCUREMENT_MANAGER", "PROCUREMENT_OFFICER"];
const RELEASEABLE_STATUSES = new Set(["ASSEMBLY_COMPLETED", "COMPLETED"]);

function DispatchOverviewPage() {
  const user = getUserInfo();
  const isProcurement = Boolean(user?.roles.some((role) => PROCUREMENT_ROLES.includes(role)));
  const [loading, setLoading] = useState(true);
  const [releasingId, setReleasingId] = useState<string | null>(null);
  const [requests, setRequests] = useState<any[]>([]);
  const [dispatches, setDispatches] = useState<any[]>([]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [requestRows, dispatchRows] = await Promise.all([
        api.getFinishedGoodsRequests(),
        isProcurement ? Promise.resolve({ items: [] as any[] }) : api.getDispatches(),
      ]);
      setRequests(Array.isArray(requestRows) ? requestRows : []);
      setDispatches(dispatchRows.items || []);
    } catch (error) {
      toast.error("Could not load the dispatch handoff", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setLoading(false);
    }
  }, [isProcurement]);

  useEffect(() => { void loadData(); }, [loadData]);

  const reviewQueue = useMemo(() => requests.filter((row) =>
    RELEASEABLE_STATUSES.has(String(row.status || "").toUpperCase()),
  ), [requests]);
  const readyQueue = useMemo(() => requests.filter((row) =>
    String(row.status || "").toUpperCase() === "READY_FOR_DISPATCH",
  ), [requests]);
  const activeDispatches = useMemo(() => dispatches.filter((row) =>
    !["DISPATCHED", "IN_TRANSIT", "DELIVERED", "CLOSED", "CANCELLED"].includes(String(row.status || "").toUpperCase()),
  ), [dispatches]);

  const markReady = async (row: any) => {
    setReleasingId(row.id);
    try {
      await api.markFinishedGoodsReadyForDispatch(row.id);
      toast.success("Released to dispatch", { description: `${row.request_number} is now in the Dispatch queue.` });
      await loadData();
    } catch (error) {
      toast.error("Could not release this request", { description: error instanceof Error ? error.message : undefined });
    } finally {
      setReleasingId(null);
    }
  };

  return (
    <AppShell
      title={isProcurement ? "Finished Goods Dispatch Handoff" : "Finished Goods Dispatch"}
      subtitle={isProcurement
        ? "Review assembly-completed goods and release approved requests to Warehouse Dispatch."
        : "Create and progress shipments for finished goods released by Procurement."}
      actions={<Button variant="outline" className="rounded-xl" onClick={() => void loadData()} disabled={loading}>
        <RefreshCw className={`mr-2 size-4 ${loading ? "animate-spin" : ""}`} />Refresh
      </Button>}
    >
      {loading ? (
        <div className="grid h-48 place-items-center"><Loader2 className="size-7 animate-spin text-primary" /></div>
      ) : isProcurement ? (
        <Card className="overflow-hidden rounded-2xl border-border/80 bg-white p-5 shadow-soft">
          <div className="mb-4 flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-xl bg-blue-50 text-blue-600"><PackageCheck className="size-5" /></span>
            <div>
              <h2 className="font-bold text-foreground">Assembly completed · Procurement review</h2>
              <p className="text-sm text-muted-foreground">Release completed goods to the dispatch team when ready.</p>
            </div>
            <span className="ml-auto rounded-full bg-blue-50 px-3 py-1 text-xs font-bold text-blue-700">{reviewQueue.length} awaiting review</span>
          </div>
          <div className="overflow-x-auto rounded-xl border border-blue-100">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-[#12588c] text-xs uppercase tracking-wide text-white">
                <tr><th className="px-4 py-3">Request</th><th className="px-4 py-3">Finished good</th><th className="px-4 py-3">Quantity</th><th className="px-4 py-3">Assembly status</th><th className="px-4 py-3 text-right">Action</th></tr>
              </thead>
              <tbody className="divide-y divide-blue-100">
                {reviewQueue.length ? reviewQueue.map((row) => (
                  <tr key={row.id} className="bg-blue-50/70">
                    <td className="px-4 py-3 font-bold text-blue-700">{row.request_number}</td>
                    <td className="px-4 py-3"><div className="font-semibold text-slate-900">{row.finished_goods_name || row.product_name}</div><div className="text-xs text-slate-500">{row.finished_goods_code || row.product_code || "—"}</div></td>
                    <td className="px-4 py-3 font-semibold">{row.quantity ?? row.requested_quantity} {row.uom || "PCS"}</td>
                    <td className="px-4 py-3"><StatusBadge status={row.status} /></td>
                    <td className="px-4 py-3 text-right"><Button className="rounded-xl" onClick={() => void markReady(row)} disabled={releasingId === row.id}>
                      {releasingId === row.id ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Check className="mr-2 size-4" />}Ready to Dispatch
                    </Button></td>
                  </tr>
                )) : <tr><td colSpan={5} className="h-28 text-center text-muted-foreground">No assembly-completed goods awaiting procurement review.</td></tr>}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs text-slate-500">Releasing a request sends a notification to Warehouse and adds it to the Dispatch queue.</p>
        </Card>
      ) : (
        <div className="space-y-5">
          <Card className="overflow-hidden rounded-2xl border-border/80 bg-white p-5 shadow-soft">
            <div className="mb-4 flex items-center gap-3">
              <span className="grid size-10 place-items-center rounded-xl bg-emerald-50 text-emerald-700"><Truck className="size-5" /></span>
              <div><h2 className="font-bold text-foreground">Ready to Dispatch</h2><p className="text-sm text-muted-foreground">Create a shipment for goods released by Procurement.</p></div>
              <span className="ml-auto rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">{readyQueue.length} ready</span>
            </div>
            <div className="overflow-x-auto rounded-xl border border-blue-100">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="bg-[#12588c] text-xs uppercase tracking-wide text-white">
                  <tr><th className="px-4 py-3">Request</th><th className="px-4 py-3">Finished good</th><th className="px-4 py-3">Quantity</th><th className="px-4 py-3">Warehouse</th><th className="px-4 py-3 text-right">Action</th></tr>
                </thead>
                <tbody className="divide-y divide-blue-100">
                  {readyQueue.length ? readyQueue.map((row) => (
                    <tr key={row.id} className="bg-blue-50/70">
                      <td className="px-4 py-3 font-bold text-blue-700">{row.request_number}</td>
                      <td className="px-4 py-3"><div className="font-semibold text-slate-900">{row.finished_goods_name || row.product_name}</div><div className="text-xs text-slate-500">{row.finished_goods_code || row.product_code || "—"}</div></td>
                      <td className="px-4 py-3 font-semibold">{row.quantity ?? row.requested_quantity} {row.uom || "PCS"}</td>
                      <td className="px-4 py-3 text-slate-600">{row.warehouse_id || "MAIN"}</td>
                      <td className="px-4 py-3 text-right"><a href={`/dispatch-orders?requestId=${encodeURIComponent(row.id)}`}><Button className="rounded-xl"><Truck className="mr-2 size-4" />Create Dispatch</Button></a></td>
                    </tr>
                  )) : <tr><td colSpan={5} className="h-24 text-center text-muted-foreground">No finished goods are ready for dispatch.</td></tr>}
                </tbody>
              </table>
            </div>
          </Card>

          <Card className="overflow-hidden rounded-2xl border-border/80 bg-white p-5 shadow-soft">
            <div className="mb-4 flex items-center gap-3">
              <span className="grid size-10 place-items-center rounded-xl bg-blue-50 text-blue-600"><ClipboardList className="size-5" /></span>
              <div><h2 className="font-bold text-foreground">Active Dispatches</h2><p className="text-sm text-muted-foreground">Assign transport, pick and pack goods, then confirm dispatch.</p></div>
              <span className="ml-auto rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700">{activeDispatches.length} active</span>
              <Link to="/dispatch-orders"><Button variant="outline" className="rounded-xl">Open Dispatch Orders</Button></Link>
            </div>
            <div className="overflow-x-auto rounded-xl border border-blue-100">
              <table className="w-full min-w-[700px] text-left text-sm">
                <thead className="bg-[#12588c] text-xs uppercase tracking-wide text-white"><tr><th className="px-4 py-3">Dispatch</th><th className="px-4 py-3">Request</th><th className="px-4 py-3">Driver</th><th className="px-4 py-3">Vehicle</th><th className="px-4 py-3">Status</th></tr></thead>
                <tbody className="divide-y divide-blue-100">
                  {activeDispatches.length ? activeDispatches.map((row) => (
                    <tr key={row.id} className="bg-blue-50/70"><td className="px-4 py-3 font-bold text-blue-700">{row.dispatch_number}</td><td className="px-4 py-3">{row.order_number}</td><td className="px-4 py-3">{row.driver_name || "Unassigned"}</td><td className="px-4 py-3">{row.vehicle_number || "Unassigned"}</td><td className="px-4 py-3"><StatusBadge status={row.status} /></td></tr>
                  )) : <tr><td colSpan={5} className="h-20 text-center text-muted-foreground">No active dispatches yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}
    </AppShell>
  );
}
