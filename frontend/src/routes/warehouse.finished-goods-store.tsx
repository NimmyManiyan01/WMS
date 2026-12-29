import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useRef } from "react";
import jsQR from "jsqr";
import QRCode from "qrcode";
import { Boxes, Camera, ClipboardList, FileUp, PackageCheck, Plus, QrCode, RefreshCw, Trash2, Truck, Upload, Warehouse } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/wms/app-shell";
import { StatCard } from "@/components/wms/primitives";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { api } from "@/lib/api-client";
import { hasRole } from "@/lib/auth-utils";

export const Route = createFileRoute("/warehouse/finished-goods-store")({ component: FinishedGoodsStore });
type Tab = "putaway" | "pickup" | "inventory";
type DeleteTarget = { type: "zone" | "bin"; item: any } | null;

function FinishedGoodsStore() {
  const canExecutePutaway = hasRole(["STORE_MANAGER", "STORE_KEEPER", "ADMIN", "SUPERUSER"]);
  const [tab, setTab] = useState<Tab>("putaway");
  const [store, setStore] = useState<any>(null);
  const [putaways, setPutaways] = useState<any[]>([]);
  const [pickups, setPickups] = useState<any[]>([]);
  const [inventory, setInventory] = useState<any[]>([]);
  const [zones, setZones] = useState<any[]>([]);
  const [bins, setBins] = useState<any[]>([]);
  const [selectedZoneId, setSelectedZoneId] = useState("");
  const [zoneHistory, setZoneHistory] = useState<any[]>([]);
  const [binHistory, setBinHistory] = useState<any[]>([]);
  const [savingZone, setSavingZone] = useState(false);
  const [savingBin, setSavingBin] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget>(null);
  const [deleting, setDeleting] = useState(false);
  const [storeSetupMessage, setStoreSetupMessage] = useState("");
  const [storeLookupFailed, setStoreLookupFailed] = useState(false);
  const [qr, setQr] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [qrPreview, setQrPreview] = useState<{ task: any; value: string; image: string } | null>(null);
  const viewTaskQr = async (task: any) => {
    const value = task.material_qr || task.placement_metadata?.unit_qr;
    if (!value) { toast.error("No finished-goods unit QR is recorded for this task."); return; }
    try {
      const image = await QRCode.toDataURL(value, { width: 480, margin: 4, errorCorrectionLevel: "M" });
      setQrPreview({ task, value, image });
    } catch { toast.error("Unable to display the finished-goods QR."); }
  };
  const binFormRef = useRef<HTMLFormElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    let storeLoadError = "";
    const [stores, putawayRows, pickupRows, balances] = await Promise.all([
      api.getStores().catch((error: any) => {
        storeLoadError = error?.message || "Unable to load stores. Check your warehouse access and refresh.";
        return [];
      }), api.getPutawayTasks().catch(() => []),
      api.getPickupTasks().catch(() => []), api.getInventoryLocationBalances().catch(() => []),
    ]);
    const storeRows = Array.isArray(stores) ? stores : [];
    // Assembly always sends finished goods to STR-FG, so another store of the
    // same type must not take its place here.
    const fg = storeRows.find((s: any) => String(s.store_code || s.storeCode || "").toUpperCase() === "STR-FG") || storeRows.find((s: any) => {
      const storeType = String(s.store_type || s.storeType || "").toUpperCase().replace(/[\s-]+/g, "_");
      const storeName = String(s.store_name || s.storeName || "").toUpperCase();
      return storeType.includes("FINISHED_GOODS") || storeName.includes("FINISHED GOODS");
    });
    setStoreLookupFailed(Boolean(storeLoadError));
    if (fg?.id) setStoreSetupMessage("");
    else setStoreSetupMessage(storeLoadError || "A Finished Goods Store will be created automatically when you add the first zone.");
    setStore(fg || null);
    setPutaways((putawayRows || []).filter((t: any) => t.is_finished_goods || t.finished_goods_id));
    setPickups((pickupRows || []).filter((t: any) => String(t.store_name || "").toUpperCase().includes("FINISHED GOODS")));
    setInventory((balances || []).filter((b: any) => fg && (b.store_id === fg.id || b.store_code === fg.store_code)));
    if (fg?.id) {
      const zoneRows = await api.getStoreZones(fg.id, "ALL").catch(() => []);
      setZoneHistory(zoneRows || []);
      setZones((zoneRows || []).filter((zone: any) => String(zone.status || "ACTIVE").toUpperCase() === "ACTIVE"));
      const binRows = await api.getStoreBins(fg.id, "ALL").catch(() => []);
      setBinHistory(binRows || []);
      setBins((binRows || []).filter((bin: any) => String(bin.status || "ACTIVE").toUpperCase() === "ACTIVE"));
    } else {
      setZones([]);
      setBins([]);
      setZoneHistory([]);
      setBinHistory([]);
    }
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!zones.some((zone) => zone.id === selectedZoneId)) {
      setSelectedZoneId(zones[0]?.id || "");
    }
  }, [zones, selectedZoneId]);

  const pendingPutaways = useMemo(() => putaways.filter((t) => !["COMPLETED", "STORED", "PUTAWAY_COMPLETED"].includes(String(t.status).toUpperCase())), [putaways]);
  const pendingPickups = useMemo(() => pickups.filter((t) => !["COMPLETED", "CANCELLED"].includes(String(t.status).toUpperCase())), [pickups]);
  const storedUnits = inventory.reduce((sum, row) => sum + Number(row.available_quantity ?? row.quantity ?? 0), 0);
  const selectedZone = zones.find((zone) => zone.id === selectedZoneId) || zones[0];
  const nextZoneName = nextOrderedName("Zone", zoneHistory.map((zone) => zone.zone_name), 1);
  const nextBinName = nextOrderedName(
    "Bin",
    binHistory.filter((bin) => bin.zone_id === selectedZone?.id).map((bin) => bin.bin_name),
    2,
  );

  async function scanAndStore(code: string) {
    if (!code.trim()) return; setBusy(true); setQr(code);
    try {
      const resolved = await api.resolveFinishedGoodsQr(code.trim());
      const task = putaways.find((t) => t.id === resolved.putaway_task_id) || resolved;
      if (!resolved.putaway_task_id) throw new Error("No active finished-goods putaway task found for this QR.");
      if (String(task.status || "").toUpperCase() !== "PUTAWAY_IN_PROGRESS") await api.startPutaway(resolved.putaway_task_id);
      const destination = resolved.destination_bin_code || resolved.destination_bin || task.destination_bin_code || task.destination_bin;
      if (!destination) throw new Error("This putaway task has no destination bin configured.");
      const taskQuantity = Number(task.quantity || 1);
      const availableQuantity = Number(resolved.available_quantity || taskQuantity);
      await api.completePutaway(resolved.putaway_task_id, { material_scan: code.trim(), location_scan: destination, quantity: Math.min(taskQuantity, availableQuantity) });
      setQr(""); toast.success("Finished good stored in FG Store"); await load();
    } catch (error: any) { toast.error("Unable to store finished good", { description: error?.message }); }
    finally { setBusy(false); }
  }

  async function addZone(event: FormEvent) {
    event.preventDefault();
    setSavingZone(true);
    try {
      const targetStore = store?.id
        ? store
        : await api.createStore({
            store_name: "Finished Goods Store",
            store_type: "FINISHED_GOODS",
            warehouse_id: "Main Warehouse",
            description: "Dedicated storage for assembly finished goods.",
            status: "ACTIVE",
          });
      setStore(targetStore);
      const createdZone = await api.createZone(targetStore.id, { zone_name: nextZoneName });
      toast.success(`${nextZoneName} added to Finished Goods Store`);
      await load();
      if (createdZone?.id) setSelectedZoneId(createdZone.id);
    }
    catch (error: any) { toast.error("Unable to add zone", { description: error?.message }); }
    finally { setSavingZone(false); }
  }

  async function addBin(event: FormEvent) {
    event.preventDefault();
    if (!selectedZone?.id) return;
    setSavingBin(true);
    try { await api.createBin(selectedZone.id, { bin_name: nextBinName, capacity: 10000 }); toast.success(`${nextBinName} added to ${selectedZone.zone_code}`); await load(); }
    catch (error: any) { toast.error("Unable to add bin", { description: error?.message }); }
    finally { setSavingBin(false); }
  }

  async function confirmDeleteLocation() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      if (deleteTarget.type === "zone") {
        await api.deleteZone(deleteTarget.item.id);
        if (selectedZoneId === deleteTarget.item.id) setSelectedZoneId("");
      } else {
        await api.deleteBin(deleteTarget.item.id);
      }
      toast.success(`${deleteTarget.item.zone_name || deleteTarget.item.bin_name} deleted`);
      setDeleteTarget(null);
      await load();
    } catch (error: any) {
      toast.error("Unable to delete location", { description: error?.message });
    } finally {
      setDeleting(false);
    }
  }

  return <AppShell title="" subtitle="">
    <div className="space-y-5">
      <Card className="rounded-2xl border-0 bg-[#0B2A55] p-5 text-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-4">
            <div className="grid size-14 shrink-0 place-items-center rounded-2xl border border-white/20 bg-white/10 text-white">
              <Warehouse className="size-7" />
            </div>
            <h1 className="text-xl font-bold text-white">Finished Goods Store</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link to="/warehouse/dispatch-tracking" className="rounded-xl border border-white/30 bg-white px-3 py-2 text-xs font-semibold text-[#0B2A55] hover:bg-blue-50">Dispatch Dashboard</Link>
            <Link to="/inventory" className="rounded-xl border border-white/30 bg-white px-3 py-2 text-xs font-semibold text-[#0B2A55] hover:bg-blue-50">Inventory</Link>
            <Button
              type="button"
              variant="outline"
              disabled={loading}
              onClick={() => void load()}
              className="rounded-xl border-white/30 bg-white text-xs font-semibold text-[#0B2A55] hover:bg-blue-50"
            >
              <RefreshCw className={`mr-2 size-4 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </Button>
          </div>
        </div>
      </Card>
      <div className="grid auto-rows-fr gap-4 sm:grid-cols-2 xl:grid-cols-4"><Metric icon={PackageCheck} label="Putaway Pending" value={loading ? "..." : pendingPutaways.length} /><Metric icon={Truck} label="Pickup / Dispatch" value={loading ? "..." : pendingPickups.length} /><Metric icon={Boxes} label="Stored Units" value={loading ? "..." : storedUnits} /><Metric icon={ClipboardList} label="Inventory Lines" value={loading ? "..." : inventory.length} /></div>
      <Card className="rounded-2xl border-border/70 p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">Zones &amp; Bins</h2>
            <p className="text-sm text-muted-foreground">Manage the physical storage layout of the Finished Goods Store.</p>
          </div>
          <Badge variant="secondary">{zones.length} zones · {bins.length} bins</Badge>
        </div>
        <div className="mt-5 grid gap-4 xl:grid-cols-2">
          <section className="rounded-xl border border-border/70 bg-card p-4 sm:p-5" aria-labelledby="fg-zones-title">
            <div className="flex items-center justify-between gap-3 border-b border-border/60 pb-3">
              <div>
                <h3 id="fg-zones-title" className="text-sm font-bold">Active zones</h3>
                <p className="mt-0.5 text-xs text-muted-foreground">Choose a zone to add bins to it.</p>
              </div>
              <Badge variant="outline">{zones.length}</Badge>
            </div>
            <div className="mt-3 space-y-2">
              {zones.map((zone, index) => (
                <div key={zone.id} className={`rounded-xl border p-3 ${selectedZone?.id === zone.id ? "border-primary/40 bg-primary/5" : "border-border/60 bg-muted/20"}`}>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <button type="button" onClick={() => setSelectedZoneId(zone.id)} aria-pressed={selectedZone?.id === zone.id} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                      <span className={`grid size-9 shrink-0 place-items-center rounded-lg text-sm font-bold ${selectedZone?.id === zone.id ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>{index + 1}</span>
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">{zone.zone_name}</span>
                        <span className="block truncate font-mono text-xs text-primary">{zone.zone_code}</span>
                      </span>
                      {selectedZone?.id === zone.id && <Badge className="ml-auto hidden sm:inline-flex">Selected</Badge>}
                    </button>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button type="button" size="sm" variant={selectedZone?.id === zone.id ? "default" : "outline"} onClick={() => { setSelectedZoneId(zone.id); binFormRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }); }} className="h-8 rounded-lg">
                        <Plus className="mr-1.5 size-3.5" /> Add bin
                      </Button>
                      <Button type="button" variant="ghost" size="icon" aria-label={`Delete ${zone.zone_name}`} title={`Delete ${zone.zone_name}`} onClick={() => setDeleteTarget({ type: "zone", item: zone })} className="size-8 text-muted-foreground hover:bg-destructive/10 hover:text-destructive">
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
              {!zones.length && <p className="text-sm text-muted-foreground">No zones configured.</p>}
            </div>
            <form onSubmit={addZone} className="mt-4 rounded-xl border border-dashed border-border/80 bg-muted/20 p-3">
              <label className="mb-2 block text-xs font-semibold text-muted-foreground" htmlFor="fg-next-zone">Next zone name</label>
              <div className="flex flex-wrap gap-2">
                <input id="fg-next-zone" aria-label="Auto-generated zone name" value={nextZoneName} readOnly className="h-10 min-w-0 flex-1 rounded-xl border border-border/70 bg-background px-3 font-mono text-sm font-semibold text-foreground" />
                <Button size="sm" type="submit" disabled={loading || savingZone || storeLookupFailed} className="h-10 rounded-xl px-4">{savingZone ? "Adding..." : "Add Zone"}</Button>
              </div>
              {!loading && !store?.id && <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">{storeSetupMessage}</p>}
            </form>
          </section>

          <section className="rounded-xl border border-border/70 bg-card p-4 sm:p-5" aria-labelledby="fg-bins-title">
            <div className="flex items-center justify-between gap-3 border-b border-border/60 pb-3">
              <div>
                <h3 id="fg-bins-title" className="text-sm font-bold">Active bins</h3>
                <p className="mt-0.5 text-xs text-muted-foreground">Bins are grouped under their zone.</p>
              </div>
              <Badge variant="outline">{bins.length}</Badge>
            </div>
            <div className="mt-3 max-h-72 space-y-3 overflow-y-auto pr-1">
              {zones.map((zone) => {
                const zoneBins = bins.filter((bin) => bin.zone_id === zone.id);
                return (
                  <div key={zone.id} className={`rounded-xl border p-3 ${selectedZone?.id === zone.id ? "border-primary/40 bg-primary/5" : "border-border/60 bg-muted/20"}`}>
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold">{zone.zone_name}</p>
                        <p className="truncate font-mono text-[11px] text-muted-foreground">{zone.zone_code}</p>
                      </div>
                      <span className="shrink-0 text-xs text-muted-foreground">{zoneBins.length} {zoneBins.length === 1 ? "bin" : "bins"}</span>
                    </div>
                    {zoneBins.length ? <div className="grid gap-2 sm:grid-cols-2">{zoneBins.map((bin) => (
                      <div key={bin.id} className="flex min-w-0 items-start justify-between gap-2 rounded-lg border border-border/60 bg-background px-3 py-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold">{bin.bin_name}</p>
                          <p className="truncate font-mono text-[11px] text-primary">{bin.bin_code}</p>
                        </div>
                        <Button type="button" variant="ghost" size="icon" aria-label={`Delete ${bin.bin_name}`} title={`Delete ${bin.bin_name}`} onClick={() => setDeleteTarget({ type: "bin", item: bin })} className="size-7 shrink-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive">
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    ))}</div> : <p className="rounded-lg border border-dashed border-border/70 px-3 py-2 text-xs text-muted-foreground">No bins in this zone yet.</p>}
                  </div>
                );
              })}
              {!zones.length && <p className="text-sm text-muted-foreground">Create a zone to start adding bins.</p>}
            </div>
            <form ref={binFormRef} onSubmit={addBin} className="mt-4 rounded-xl border border-primary/20 bg-primary/5 p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-muted-foreground" htmlFor="fg-next-bin">Add bin to</label>
                {selectedZone && <Badge>{selectedZone.zone_name}</Badge>}
              </div>
              <div className="flex flex-wrap gap-2">
                <input id="fg-next-bin" aria-label="Auto-generated bin name" value={selectedZone ? nextBinName : "Create a zone first"} readOnly className="h-10 min-w-0 flex-1 rounded-xl border border-border/70 bg-background px-3 font-mono text-sm font-semibold text-foreground" />
                <Button size="sm" type="submit" disabled={loading || !selectedZone || savingBin} className="h-10 rounded-xl px-4">
                  {savingBin ? "Adding..." : `Add ${nextBinName}`}
                </Button>
              </div>
            </form>
          </section>
        </div>
      </Card>
      <div className="flex gap-2 overflow-x-auto rounded-2xl border bg-card p-2">{([["putaway", "Putaway Tasks", PackageCheck], ["pickup", "Pickup & Dispatch", Truck], ["inventory", "Store Inventory", Boxes]] as const).map(([value, label, Icon]) => <Button key={value} variant={tab === value ? "default" : "ghost"} className="shrink-0 rounded-xl" onClick={() => setTab(value)}><Icon className="mr-2 size-4" />{label}</Button>)}<Button variant="ghost" className="ml-auto shrink-0 rounded-xl" onClick={() => void load()}><RefreshCw className={loading ? "mr-2 size-4 animate-spin" : "mr-2 size-4"} />Refresh</Button></div>
      {tab === "putaway" && <Card className="rounded-2xl p-5"><h2 className="text-lg font-bold">Assembly Finished Goods Putaway</h2><p className="text-sm text-muted-foreground">Scan the finished-product QR after Assembly completes production.</p>{canExecutePutaway ? <QrScanWidget onDetected={(code) => void scanAndStore(code)} disabled={busy} /> : <p className="mt-3 text-sm text-muted-foreground">Putaway tracking is read-only for Warehouse. Assigned Store personnel confirm physical putaway.</p>}<TaskList tasks={pendingPutaways} empty="No Assembly finished-goods are waiting for putaway." onViewQr={(task) => void viewTaskQr(task)} /></Card>}
      {tab === "pickup" && <Card className="rounded-2xl p-5"><h2 className="text-lg font-bold">Finished Goods Pickup & Dispatch</h2><p className="text-sm text-muted-foreground">Monitor finished goods issued from this store for dispatch.</p><TaskList tasks={pickups} empty="No finished-goods pickup tasks." /></Card>}
      {tab === "inventory" && <Card className="rounded-2xl p-5"><h2 className="text-lg font-bold">Finished Goods Inventory</h2><p className="text-sm text-muted-foreground">Current quantity stored by material and location.</p><div className="mt-4 overflow-x-auto"><table className="w-full text-left text-sm"><thead className="border-b text-xs uppercase text-muted-foreground"><tr><th className="p-3">Material</th><th className="p-3">Location</th><th className="p-3">Available</th><th className="p-3">Total</th></tr></thead><tbody>{inventory.map((row, i) => <tr key={row.id || i} className="border-b last:border-0"><td className="p-3 font-semibold">{row.material_name || row.material_code}</td><td className="p-3 font-mono text-muted-foreground">{row.zone_code && row.bin_code ? `${row.zone_code} / ${row.bin_code}` : row.location_code || "—"}</td><td className="p-3 font-bold text-emerald-600">{row.available_quantity ?? 0}</td><td className="p-3">{row.quantity ?? row.total_quantity ?? 0}</td></tr>)}</tbody></table>{!loading && inventory.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">No finished goods stored yet.</p>}</div></Card>}
    </div>
    <Dialog open={!!qrPreview} onOpenChange={(open) => !open && setQrPreview(null)}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden rounded-2xl border-[#DCE6F3] bg-white p-0 shadow-2xl sm:max-w-lg [&>button]:text-white [&>button]:right-5 [&>button]:top-5">
        <DialogHeader className="shrink-0 bg-[#0B2A55] px-6 py-5 pr-14 text-left"><DialogTitle className="flex items-center gap-3 text-lg font-extrabold text-white"><QrCode className="size-5" />Finished Goods QR</DialogTitle><DialogDescription className="mt-2 text-xs text-blue-100/80">Existing unit QR for this finished-goods putaway task.</DialogDescription></DialogHeader>
        {qrPreview && <>
          <div className="min-h-0 space-y-4 overflow-y-auto bg-[#F8FAFD] p-5">
            <div className="rounded-xl border border-[#DCE6F3] bg-white p-4"><img src={qrPreview.image} alt="Finished-goods unit QR" className="mx-auto aspect-square w-full max-w-60 object-contain" /></div>
            <div className="space-y-2 rounded-xl border border-[#DCE6F3] bg-white p-4 text-sm"><p className="font-bold text-[#101D3A]">{qrPreview.task.material_name || qrPreview.task.item_code}</p><p className="break-all font-mono text-xs text-[#526580]">{qrPreview.task.task_number}</p><p className="text-xs text-[#526580]">Quantity: {qrPreview.task.remaining_quantity ?? qrPreview.task.quantity} {qrPreview.task.uom || "PCS"}</p></div>
            <details className="rounded-xl border border-[#DCE6F3] bg-white p-3"><summary className="cursor-pointer text-xs font-semibold text-[#526580]">View full QR data</summary><code className="mt-3 block max-h-32 overflow-y-auto break-all text-[11px]">{qrPreview.value}</code></details>
          </div>
          <div className="flex shrink-0 justify-end gap-2 border-t border-[#DCE6F3] bg-white px-6 py-4"><Button variant="outline" className="rounded-xl" onClick={() => setQrPreview(null)}>Close</Button><Button asChild className="rounded-xl bg-[#0866FF] text-white hover:bg-[#0054D6]"><a href={qrPreview.image} download={`${String(qrPreview.task.task_number).replace(/[^a-z0-9._-]/gi, "-")}-QR.png`}>Download PNG</a></Button></div>
        </>}
      </DialogContent>
    </Dialog>
    <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(open) => { if (!open && !deleting) setDeleteTarget(null); }}>
      <AlertDialogContent className="gap-0 overflow-hidden rounded-2xl border-[#DCE6F3] bg-white p-0 shadow-2xl sm:max-w-lg">
        <AlertDialogHeader className="bg-[#0B2A55] px-6 py-5 text-left">
          <AlertDialogTitle className="flex items-center gap-3 text-lg font-extrabold text-white"><span className="grid size-10 shrink-0 place-items-center rounded-xl border border-white/20 bg-white/10"><Trash2 className="size-5 text-blue-100" /></span>Delete {deleteTarget?.type === "zone" ? "zone" : "bin"}?</AlertDialogTitle>
          <p className="mt-2 text-xs text-blue-100/80">Confirm removal from the Finished Goods Store layout.</p>
        </AlertDialogHeader>
        <div className="bg-[#F8FAFD] px-6 py-5">
          <AlertDialogDescription className="rounded-xl border border-[#DCE6F3] bg-white p-4 text-sm leading-6 text-[#526580]">
            This will permanently delete <span className="font-semibold text-foreground">{deleteTarget?.item?.zone_name || deleteTarget?.item?.bin_name}</span>
            {deleteTarget?.type === "zone" ? " and its bins." : "."} Locations containing stock cannot be deleted.
          </AlertDialogDescription>
        </div>
        <AlertDialogFooter className="gap-2 border-t border-[#DCE6F3] bg-white px-6 py-4">
          <AlertDialogCancel className="rounded-xl border-[#DCE6F3] text-xs font-semibold text-[#101D3A] hover:bg-[#F5F8FF]" disabled={deleting}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={deleting}
            onClick={(event) => { event.preventDefault(); void confirmDeleteLocation(); }}
            className="rounded-xl bg-[#E5484D] px-5 text-xs font-bold text-white hover:bg-[#CC3F44]"
          >
            {deleting ? "Deleting..." : "Delete"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </AppShell>;
}

function nextOrderedName(prefix: string, names: string[], digits: number) {
  const pattern = new RegExp(`^${prefix}[- ]?(\\d+)$`, "i");
  const highest = names.reduce((max, name) => {
    const match = pattern.exec(String(name || "").trim());
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
  return `${prefix}-${String(highest + 1).padStart(digits, "0")}`;
}

function QrScanWidget({ onDetected, disabled }: { onDetected: (code: string) => void; disabled: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [error, setError] = useState("");
  const [uploadMode, setUploadMode] = useState(true);
  const [manual, setManual] = useState("");

  useEffect(() => {
    let frame = 0;
    const scan = () => {
      const video = videoRef.current, canvas = canvasRef.current;
      if (video && canvas && video.readyState >= 2) {
        canvas.width = video.videoWidth; canvas.height = video.videoHeight;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (ctx) { ctx.drawImage(video, 0, 0, canvas.width, canvas.height); const result = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height); if (result?.data) { onDetected(result.data.trim()); return; } }
      }
      frame = requestAnimationFrame(scan);
    };
    if (!uploadMode && !disabled) navigator.mediaDevices?.getUserMedia({ video: { facingMode: { ideal: "environment" } } }).then((stream) => { streamRef.current = stream; if (videoRef.current) { videoRef.current.srcObject = stream; void videoRef.current.play(); frame = requestAnimationFrame(scan); } }).catch((e) => setError(e.message || "Camera unavailable"));
    return () => { cancelAnimationFrame(frame); streamRef.current?.getTracks().forEach((track) => track.stop()); streamRef.current = null; };
  }, [disabled, onDetected, uploadMode]);

  const upload = (event: React.ChangeEvent<HTMLInputElement>) => { const file = event.target.files?.[0]; if (!file) return; const reader = new FileReader(); reader.onload = () => { const img = new Image(); img.onload = () => { const canvas = document.createElement("canvas"); canvas.width = img.width; canvas.height = img.height; const ctx = canvas.getContext("2d"); if (ctx) { ctx.drawImage(img, 0, 0); const result = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height); if (result?.data) onDetected(result.data.trim()); else setError("No QR code found in image"); } }; img.src = String(reader.result); }; reader.readAsDataURL(file); };
  return <div className="mt-4 space-y-3 rounded-2xl border bg-card p-4"><div className="flex flex-wrap items-center justify-between gap-2"><div className="flex items-center gap-2 text-xs font-bold"><QrCode className="size-4 text-primary" /> Scan finished-product QR</div><div className="flex gap-1"><Button type="button" size="sm" variant={!uploadMode ? "default" : "outline"} className="h-7 rounded-lg text-[11px]" onClick={() => { setUploadMode(false); setError(""); }}><Camera className="mr-1 size-3" /> Camera</Button><Button type="button" size="sm" variant={uploadMode ? "default" : "outline"} className="h-7 rounded-lg text-[11px]" onClick={() => setUploadMode(true)}><Upload className="mr-1 size-3" /> Upload</Button></div></div>{uploadMode ? <label className="flex cursor-pointer flex-col items-center rounded-xl border border-dashed p-6 text-center"><FileUp className="mb-2 size-6 text-primary" /><span className="text-xs font-semibold">Upload QR image</span><input type="file" accept="image/*" className="hidden" onChange={upload} /></label> : <div className="relative aspect-video overflow-hidden rounded-xl bg-black"><video ref={videoRef} className="size-full object-cover" playsInline muted /><canvas ref={canvasRef} className="hidden" /><div className="pointer-events-none absolute inset-0 grid place-items-center"><div className="size-44 rounded-xl border-2 border-dashed border-emerald-400" /></div>{error && <div className="absolute inset-0 grid place-items-center bg-background/90 p-4 text-center text-xs text-destructive">{error}<Button type="button" size="sm" variant="outline" className="ml-2" onClick={() => setUploadMode(true)}>Use Upload</Button></div>}</div>}<div className="flex gap-2"><input value={manual} onChange={(e) => setManual(e.target.value)} onKeyDown={(e) => e.key === "Enter" && onDetected(manual)} placeholder="Use scanner device if camera is unavailable" className="h-9 flex-1 rounded-xl border px-3 text-xs font-mono" /><Button type="button" size="sm" disabled={!manual.trim() || disabled} onClick={() => onDetected(manual)} className="rounded-xl">Verify</Button></div></div>;
}

function TaskList({ tasks, empty, onViewQr }: { tasks: any[]; empty: string; onViewQr?: (task: any) => void }) { return <div className="mt-5 space-y-2">{tasks.map((task) => <div key={task.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4"><div className="min-w-0"><p className="font-semibold">{task.material_name || task.material_code || task.item_code}</p><p className="break-words text-xs text-muted-foreground">{task.task_number} · Qty {task.remaining_quantity ?? task.quantity ?? task.requested_quantity} {task.uom || "PCS"}</p></div><div className="flex flex-wrap items-center gap-3"><Badge variant="outline">{String(task.status || "PENDING").replaceAll("_", " ")}</Badge>{onViewQr && <Button size="sm" variant="outline" className="rounded-xl border-blue-200 text-xs font-bold text-[#0866FF]" disabled={!task.material_qr && !task.placement_metadata?.unit_qr} onClick={() => onViewQr(task)}><QrCode className="size-4" />View QR</Button>}</div></div>)}{tasks.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">{empty}</p>}</div>; }
function Metric({ icon, label, value }: { icon: any; label: string; value: number | string }) { return <StatCard icon={icon} label={label} value={String(value)} tone="primary" compact />; }
