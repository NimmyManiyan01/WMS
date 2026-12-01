import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { Package, Box, RefreshCw, Loader2, CheckCircle2, ScanLine, PackageCheck, Send } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/wms/app-shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api-client";

export const Route = createFileRoute("/dispatch-picking-packing")({
  component: DispatchPickingPackingPage,
});

function DispatchPickingPackingPage() {
  const [loading, setLoading] = useState(true);
  const [dispatches, setDispatches] = useState<any[]>([]);
  const [selectedDispatchId, setSelectedDispatchId] = useState<string>("");
  const [selectedDispatch, setSelectedDispatch] = useState<any | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const status = String(selectedDispatch?.status || "").toUpperCase();
  const pickPackComplete = ["PACKED", "DISPATCH_READY", "DRIVER_ALLOCATED", "VEHICLE_ALLOCATED", "ROUTE_ASSIGNED", "LOADING_STARTED", "LOADING_VERIFIED", "READY_FOR_GATE_EXIT", "DISPATCHED", "IN_TRANSIT", "DELIVERED", "CLOSED"].includes(status);
  const loadingComplete = ["LOADING_VERIFIED", "READY_FOR_GATE_EXIT", "DISPATCHED", "IN_TRANSIT", "DELIVERED", "CLOSED"].includes(status);
  const dispatchConfirmed = ["DISPATCHED", "IN_TRANSIT", "DELIVERED", "CLOSED"].includes(status);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getDispatches();
      const items = res.items || [];
      setDispatches(items);
      if (items.length > 0) {
        const current = items.find((item: any) => item.id === selectedDispatchId) || (!selectedDispatchId ? items[0] : null);
        if (current) {
          setSelectedDispatchId(current.id);
          setSelectedDispatch(current);
        } else {
          setSelectedDispatch(null);
          setSelectedDispatchId("");
        }
      } else {
        setSelectedDispatch(null);
        setSelectedDispatchId("");
      }
    } catch (e) {
      toast.error("Failed to load dispatches", { description: e instanceof Error ? e.message : undefined });
    } finally {
      setLoading(false);
    }
  }, [selectedDispatchId]);

  useEffect(() => { void loadData(); }, [loadData]);

  const handleSelectDispatch = (id: string) => {
    setSelectedDispatchId(id);
    const found = dispatches.find(d => d.id === id);
    setSelectedDispatch(found || null);
  };

  const handleCompleteWorkflow = async () => {
    if (!selectedDispatch) {
      toast.error("Please select a dispatch order");
      return;
    }
    if (pickPackComplete) {
      toast.info("Picking and packing are already complete", { description: `Dispatch ${selectedDispatch.dispatch_number} is ${selectedDispatch.status}.` });
      return;
    }
    setSubmitting(true);
    try {
      const items = (selectedDispatch.items || []).map((i: any) => ({
        id: i.id,
        material_code: i.material_code,
        quantity_picked: Number(i.quantity_reserved ?? i.quantity_ordered ?? 0),
        quantity_packed: Number(i.quantity_reserved ?? i.quantity_ordered ?? 0)
      }));
      if (!items.length) throw new Error("This dispatch has no items to pick or pack");
      let currentStatus = status;
      if (!["STOCK_RESERVED", "PICKING_IN_PROGRESS"].includes(currentStatus)) {
        const reserved = await api.reserveDispatchStock(selectedDispatch.id);
        currentStatus = String(reserved?.status || "STOCK_RESERVED").toUpperCase();
      }
      if (currentStatus === "STOCK_RESERVED") await api.startDispatchPicking(selectedDispatch.id);
      else if (currentStatus !== "PICKING_IN_PROGRESS") throw new Error(`Dispatch must have stock reserved before picking (current status: ${currentStatus})`);
      await api.pickDispatchItems(selectedDispatch.id, items);
      await api.startDispatchPacking(selectedDispatch.id);
      const packed = await api.packDispatchItems(selectedDispatch.id, items);

      if (packed) setSelectedDispatch(packed);
      toast.success("Picking & Packing Completed!", {
        description: `Dispatch ${selectedDispatch.dispatch_number} is packed. Continue to loading on this page.`
      });
      void loadData();
    } catch (err) {
      toast.error("Failed to complete workflow", { description: err instanceof Error ? err.message : undefined });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCompleteLoading = async () => {
    if (!selectedDispatch || !pickPackComplete) return;
    setSubmitting(true);
    try {
      if (status !== "LOADING_STARTED") await api.startDispatchLoading(selectedDispatch.id);
      await api.verifyDispatchLoading(selectedDispatch.id);
      const ready = await api.verifyDispatchFinal(selectedDispatch.id);
      if (ready) setSelectedDispatch(ready);
      toast.success("Loading verified", { description: "The dispatch is ready to be confirmed." });
      await loadData();
    } catch (error) {
      toast.error("Could not complete loading", { description: error instanceof Error ? error.message : undefined });
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDispatch = async () => {
    if (!selectedDispatch || status !== "READY_FOR_GATE_EXIT") return;
    setSubmitting(true);
    try {
      const dispatched = await api.dispatchOrder(selectedDispatch.id);
      if (dispatched) setSelectedDispatch(dispatched);
      toast.success("Dispatch confirmed", { description: `${selectedDispatch.dispatch_number} has left the warehouse.` });
      await loadData();
    } catch (error) {
      toast.error("Could not confirm dispatch", { description: error instanceof Error ? error.message : undefined });
    } finally {
      setSubmitting(false);
    }
  };

  const productRows = selectedDispatch?.items || [];

  const totalItems = productRows.reduce((acc: number, i: any) => acc + Number(i.quantity_ordered ?? i.quantity ?? 0), 0);

  return (
    <AppShell
      title="Picking & Packing"
      subtitle="Integrated warehouse execution screen for product picking, barcode scan verification, and cartonization"
      actions={
        <Button variant="outline" className="rounded-xl" onClick={() => void loadData()}>
          <RefreshCw className="size-4 mr-2" /> Refresh
        </Button>
      }
    >
      {loading ? (
        <div className="grid h-64 place-items-center"><Loader2 className="size-8 animate-spin text-primary" /></div>
      ) : (
        <div className="max-w-4xl mx-auto space-y-6">
          {/* Main Card matching wireframe */}
          <Card className="rounded-2xl p-6 shadow-sm border-border/80 bg-card space-y-6">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b pb-4">
              <div className="flex items-center gap-3">
                <div className="grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary">
                  <Package className="size-6" />
                </div>
                <div>
                  <h2 className="text-lg font-bold tracking-tight">PICKING & PACKING</h2>
                  <p className="text-xs text-muted-foreground font-mono">Unified Execution Terminal</p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <Label className="text-xs font-bold uppercase text-muted-foreground">Select Dispatch:</Label>
                <select
                  value={selectedDispatchId}
                  onChange={(e) => handleSelectDispatch(e.target.value)}
                  className="rounded-xl border border-input bg-background px-3 py-2 text-xs font-bold shadow-sm focus:ring-2 focus:ring-primary text-primary font-mono"
                >
                  <option value="">-- Choose Dispatch --</option>
                  {dispatches.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.dispatch_number} - {d.customer_name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {selectedDispatch && (
              <div className="p-3 rounded-xl bg-muted/30 border font-mono text-xs font-bold text-primary flex items-center justify-between">
                <span>Dispatch No: {selectedDispatch.dispatch_number} | Customer: {selectedDispatch.customer_name}</span>
                <span className="text-muted-foreground">Status: {selectedDispatch.status}</span>
              </div>
            )}

            {pickPackComplete && (
              <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20 space-y-3">
                <div className="flex items-center gap-2 text-emerald-700 font-bold text-sm">
                  <CheckCircle2 className="size-5" /> Picking & Packing Completed
                </div>
                <p className="text-xs text-muted-foreground">
                  {dispatchConfirmed
                    ? "Dispatch is confirmed and has left the warehouse."
                    : loadingComplete
                      ? "Loading is complete. Confirm dispatch to finish the warehouse handoff."
                      : "Continue with loading, then confirm dispatch here."}
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  {!loadingComplete && (
                    <Button size="sm" className="rounded-xl text-xs font-bold" disabled={submitting} onClick={() => void handleCompleteLoading()}>
                      {submitting ? <Loader2 className="size-3.5 mr-1.5 animate-spin" /> : <PackageCheck className="size-3.5 mr-1.5" />}
                      Complete Loading
                    </Button>
                  )}
                  {status === "READY_FOR_GATE_EXIT" && (
                    <Button size="sm" className="rounded-xl text-xs font-bold" disabled={submitting} onClick={() => void handleConfirmDispatch()}>
                      {submitting ? <Loader2 className="size-3.5 mr-1.5 animate-spin" /> : <Send className="size-3.5 mr-1.5" />}
                      Confirm Dispatch
                    </Button>
                  )}
                  {dispatchConfirmed && <span className="inline-flex items-center rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white">DISPATCHED</span>}
                </div>
              </div>
            )}

            {/* 1. PRODUCT TABLE SECTION */}
            <div className="space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Product Verification</h3>
              <div className="border rounded-xl overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-muted/50 uppercase text-[10px] text-muted-foreground font-bold">
                    <tr>
                      <th className="px-4 py-2.5">Product</th>
                      <th className="px-4 py-2.5 text-right">Required</th>
                      <th className="px-4 py-2.5 text-right">Picked</th>
                      <th className="px-4 py-2.5 text-right">Packed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {productRows.map((item: any, idx: number) => (
                      <tr key={idx} className="border-t font-medium">
                        <td className="px-4 py-3 font-semibold text-foreground">{item.material_name || item.material_code || "—"}</td>
                        <td className="px-4 py-3 text-right font-mono">{item.quantity_ordered ?? 0}</td>
                        <td className="px-4 py-3 text-right font-mono text-amber-600 font-bold">{item.quantity_picked ?? 0}</td>
                        <td className="px-4 py-3 text-right font-mono text-emerald-600 font-bold">{item.quantity_packed ?? 0}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* 2. PICKING SECTION */}
            <div className="p-4 rounded-xl border bg-muted/20 space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-primary flex items-center gap-2">
                <ScanLine className="size-4" /> Picking Execution
              </h3>
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-xs text-muted-foreground">Picking is confirmed through the backend workflow.</span>
                <span className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/10 px-3 py-1 text-xs font-bold text-emerald-600">
                  {selectedDispatch?.status || "No dispatch selected"}
                </span>
              </div>
            </div>

            {/* 3. PACKING SECTION */}
            <div className="p-4 rounded-xl border bg-muted/20 space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-primary flex items-center gap-2">
                <Box className="size-4" /> Packing & Cartonization
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <Label className="text-[10px] font-bold uppercase text-muted-foreground">Package No</Label>
                  <Input value={selectedDispatch?.dispatch_number || ""} readOnly className="mt-1 rounded-xl text-xs font-mono font-bold" />
                </div>
                <div>
                  <Label className="text-[10px] font-bold uppercase text-muted-foreground">Package Type</Label>
                  <Input value="" readOnly placeholder="Not returned by backend" className="mt-1 rounded-xl text-xs font-semibold" />
                </div>
                <div>
                  <Label className="text-[10px] font-bold uppercase text-muted-foreground">Weight</Label>
                  <Input value="" readOnly placeholder="Provided by packing backend" className="mt-1 rounded-xl text-xs font-bold" />
                </div>
              </div>

              <div className="flex items-center justify-between pt-2">
                <span className="text-xs text-muted-foreground">Package details are read from the dispatch backend.</span>
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/10 px-3 py-1 text-xs font-bold text-emerald-600">
                  {selectedDispatch?.status || "No dispatch selected"}
                </span>
              </div>
            </div>

            {/* Summary & Footer Actions */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-4 border-t">
              <div className="flex items-center gap-6 text-xs font-mono font-bold">
                <div>Total Items: <span className="text-primary text-base">{totalItems}</span></div>
                <div>Total Packages: <span className="text-purple-600 text-base">—</span></div>
              </div>
              <div className="flex items-center gap-3">
                <Button type="button" disabled={submitting || !selectedDispatch || pickPackComplete} className="rounded-xl text-xs font-bold px-6 shadow-glow" onClick={() => void handleCompleteWorkflow()}>
                  {submitting ? <Loader2 className="size-4 animate-spin mr-2" /> : <CheckCircle2 className="size-4 mr-2" />}
                  Complete Workflow
                </Button>
              </div>
            </div>
          </Card>
        </div>
      )}
    </AppShell>
  );
}
