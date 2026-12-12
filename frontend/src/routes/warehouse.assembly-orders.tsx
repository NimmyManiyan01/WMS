import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/wms/app-shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { GenealogyModal } from "@/components/assembly/genealogy-modal";
import { api } from "@/lib/api-client";
import { requireRole } from "@/lib/auth-utils";

export const Route = createFileRoute("/warehouse/assembly-orders")({
  beforeLoad: () => { if (typeof window !== "undefined") requireRole(["WAREHOUSE", "WAREHOUSE_MANAGER"]); },
  component: WarehouseAssemblyTracking,
});

function WarehouseAssemblyTracking() {
  const [orders, setOrders] = useState<any[]>([]);
  const [tasks, setTasks] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<any>(null);
  const [genealogy, setGenealogy] = useState<string | null>(null);
  const [issue, setIssue] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const [orderRows, pickupRows] = await Promise.all([api.getAssemblyOrders(), api.getPickupTasks()]);
      setOrders(orderRows); setTasks(pickupRows);
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to load warehouse tracking"); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const completeIssue = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); if (!issue) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    try {
      if (issue.status === "ASSIGNED_TO_STORE") await api.startPickupTask(issue.id);
      await api.completePickupTask(issue.id, {
        material_scan: String(form.get("material_scan") || ""),
        zone_scan: String(form.get("zone_scan") || ""), quantity: Number(form.get("quantity")),
      });
      toast.success("Material issue recorded"); setIssue(null); await load();
    } catch (error) { toast.error(error instanceof Error ? error.message : "Material issue failed"); }
    finally { setBusy(false); }
  };
  return <AppShell title="Assembly Tracking & Material Issues">
    <p className="mb-4 text-sm text-muted-foreground">Production details are read-only. Material issues require an approved, store-assigned requisition.</p>
    <Button variant="outline" disabled={loading} onClick={() => void load()}>Refresh</Button>
    {error && <p role="alert" className="my-4 text-destructive">{error}</p>}
    {loading ? <p role="status" className="my-4">Loading warehouse records…</p> : <>
      <Card className="my-4 overflow-x-auto p-4"><h2 className="mb-3 font-bold">Assembly orders · read-only</h2>
        <table className="w-full text-left text-sm"><thead><tr><th>Order</th><th>Product</th><th>Planned</th><th>Completed</th><th>Status</th><th>Details</th></tr></thead>
          <tbody>{orders.map(order => <tr key={order.id} className="border-t"><td className="py-3">{order.order_number}</td><td>{order.product_name}</td><td>{order.planned_quantity}</td><td>{order.completed_quantity}</td><td>{order.status}</td><td><Button variant="outline" size="sm" onClick={() => setSelected(order)}>View</Button></td></tr>)}</tbody></table>
        {!orders.length && <p>No assembly orders recorded.</p>}
      </Card>
      <Card className="overflow-x-auto p-4"><h2 className="mb-3 font-bold">Requisition material issues</h2>
        <table className="w-full text-left text-sm"><thead><tr><th>Requisition</th><th>Store</th><th>Material</th><th>Requested</th><th>Issued</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>{tasks.map(task => <tr key={task.id} className="border-t"><td className="py-3">{task.requisition_number}</td><td>{task.store_name}</td><td>{task.material_code}</td><td>{task.requested_quantity}</td><td>{task.picked_quantity}</td><td>{task.status}</td><td>{!["COMPLETED", "CANCELLED"].includes(task.status) && <Button size="sm" onClick={() => setIssue(task)}>Issue material</Button>}</td></tr>)}</tbody></table>
        {!tasks.length && <p>No material pickup tasks recorded.</p>}
      </Card>
    </>}
    <Dialog open={!!selected} onOpenChange={open => !open && setSelected(null)}><DialogContent className="max-h-[85vh] overflow-y-auto"><DialogHeader><DialogTitle>{selected?.order_number}</DialogTitle><DialogDescription>Read-only production tracking</DialogDescription></DialogHeader>
      {selected && <><p>Source: {selected.request_number} · Product: {selected.product_name}</p><p>Production: {selected.status} · Putaway: {selected.putaway_status}</p>
        <ul>{(selected.items || []).map((item: any, index: number) => <li key={item.material_code || index}>{item.material_code} · {item.material_name}: {item.quantity} {item.uom}</li>)}</ul>
        {selected.putaway_status === "PUTAWAY_COMPLETED" && <Button onClick={() => setGenealogy(selected.id)}>View genealogy</Button>}</>}
    </DialogContent></Dialog>
    <GenealogyModal identifier={genealogy} open={!!genealogy} onOpenChange={open => !open && setGenealogy(null)} />
    <Dialog open={!!issue} onOpenChange={open => !open && !busy && setIssue(null)}><DialogContent><DialogHeader><DialogTitle>Issue {issue?.material_code}</DialogTitle><DialogDescription>{issue?.requisition_number} · {issue?.store_name}</DialogDescription></DialogHeader>
      <form onSubmit={event => void completeIssue(event)} className="space-y-4"><label className="block">Material QR or code<Input name="material_scan" required /></label><label className="block">Source zone QR or code<Input name="zone_scan" required /></label><label className="block">Quantity<Input name="quantity" type="number" step="any" min="0" max={issue?.remaining_quantity} required /></label><Button type="submit" disabled={busy}>{busy ? "Recording…" : "Confirm material issue"}</Button></form>
    </DialogContent></Dialog>
  </AppShell>;
}
