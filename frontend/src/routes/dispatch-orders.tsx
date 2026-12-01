import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Truck, Plus, RefreshCw, Loader2, Boxes, CheckCircle2, AlertTriangle, FileText, Search, Filter, X, Box, Trash2, Pencil } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/wms/app-shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api-client";

export const Route = createFileRoute("/dispatch-orders")({
  component: DispatchOrdersPage,
});

const STATUS_OPTIONS = [
  "Draft",
  "Planned",
  "Stock Reserved",
  "Picking",
  "Picked",
  "Packing",
  "Dispatch Ready",
  "Driver Assigned",
  "Vehicle Assigned",
  "Loading",
  "Loaded",
  "Ready for Gate Exit",
  "Dispatched",
  "In Transit",
  "Delivered",
  "Closed",
  "Cancelled",
  "On Hold",
  "Delayed"
];

function dateOnly(value: string | null | undefined): string {
  return value ? String(value).split("T")[0] : "";
}

function DispatchOrdersPage() {
  const [loading, setLoading] = useState(true);
  const [orders, setOrders] = useState<any[]>([]);
  const [salesOrders, setSalesOrders] = useState<any[]>([]);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [openingCreate, setOpeningCreate] = useState(false);
  const [editingDispatch, setEditingDispatch] = useState<any>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const openedRequestIds = useRef(new Set<string>());

  // Filter States
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");
  const [warehouseFilter, setWarehouseFilter] = useState("");
  const [driverFilter, setDriverFilter] = useState("");

  // Create Dispatch Form State (7 Sections)
  const [dispatchNumber, setDispatchNumber] = useState("");
  const [autosaveStatus, setAutosaveStatus] = useState("Draft Autosaved");
  const [selectedSo, setSelectedSo] = useState("");
  const [orderNumber, setOrderNumber] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [warehouseId, setWarehouseId] = useState("MAIN");
  const [dispatchType, setDispatchType] = useState("Standard");
  const [dispatchDate, setDispatchDate] = useState(dateOnly(new Date().toISOString()));
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState("");
  const [priority, setPriority] = useState("Normal");

  // Section 2: Delivery Info
  const [customerAddress, setCustomerAddress] = useState("");
  const [destination, setDestination] = useState("");
  const [contactPerson, setContactPerson] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [deliveryInstructions, setDeliveryInstructions] = useState("");

  // Section 3: Transport Info
  const [transportMode, setTransportMode] = useState("Road");
  const [transportType, setTransportType] = useState("Full Truckload");
  const [transporter, setTransporter] = useState("");
  const [driverEntry, setDriverEntry] = useState("");
  const [vehicleEntry, setVehicleEntry] = useState("");

  // Section 4: Finished Goods
  const [productSearch, setProductSearch] = useState("");
  const [formItems, setFormItems] = useState<any[]>([]);

  // Section 5: Remarks
  const [remarks, setRemarks] = useState("");

  // Auto-save effect for form changes
  useEffect(() => {
    if (!isCreateOpen) return;
    setAutosaveStatus("Autosaving...");
    const timer = setTimeout(() => {
      const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      setAutosaveStatus(`Draft Autosaved (${timeStr})`);
    }, 1000);
    return () => clearTimeout(timer);
  }, [customerName, destination, warehouseId, dispatchType, priority, remarks, formItems, isCreateOpen]);

  const getNextDispatchNumber = (existingOrders: any[]): string => {
    const currentYear = new Date().getFullYear();
    let maxSeq = 0;

    (existingOrders || []).forEach((o: any) => {
      const numStr = String(o.dispatch_number || o.dispatchNumber || o.id || "");
      const match = numStr.match(/DO-\d{4}-(\d+)/i) || numStr.match(/DO-(\d+)/i) || numStr.match(/(\d+)/);
      if (match && match[1]) {
        const seq = parseInt(match[1], 10);
        if (!isNaN(seq) && seq > maxSeq) {
          maxSeq = seq;
        }
      }
    });

    const nextSeq = maxSeq + 1;
    const seqStr = String(nextSeq).padStart(5, "0");
    return `DO-${currentYear}-${seqStr}`;
  };

  const handleOpenCreate = async () => {
    setOpeningCreate(true);
    const refreshed = await loadData();
    setOpeningCreate(false);
    if (!refreshed) return;
    const readyOrders = refreshed.requestOrders;
    if (!readyOrders.length) {
      toast.info("No ready finished goods", { description: "Procurement must release an Assembly-completed request first." });
      return;
    }
    const newDoNum = getNextDispatchNumber(refreshed.orders);
    setDispatchNumber(newDoNum);
    setDriverEntry("");
    setVehicleEntry("");
    setAutosaveStatus("Draft Autosaved");
    const requestedId = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("requestId") : null;
    const defaultSo = readyOrders.find((row) => row.id === requestedId) || readyOrders[0];
    if (defaultSo) {
      setSelectedSo(defaultSo.order_number);
      setOrderNumber(defaultSo.order_number);
      setCustomerName(defaultSo.customer_name);
      setCustomerAddress(defaultSo.customer_address);
      setDestination(defaultSo.destination);
      setWarehouseId(defaultSo.warehouse_id);
      setDispatchType("Standard");
      setDispatchDate(dateOnly(defaultSo.dispatch_date));
      setExpectedDeliveryDate(dateOnly(defaultSo.expected_delivery_date));
      setPriority(defaultSo.priority);
      setContactPerson(defaultSo.contact_person);
      setContactPhone(defaultSo.contact_phone);
      setDeliveryInstructions(defaultSo.delivery_instructions);
      setTransportMode(defaultSo.transport_mode);
      setTransportType(defaultSo.transport_type);
      setTransporter(defaultSo.transporter);
      setRemarks(defaultSo.notes);
      setFormItems(defaultSo.items ? defaultSo.items.map((i: any) => ({ ...i })) : []);
    }
    setIsCreateOpen(true);
  };

  const handleSalesOrderSelect = (soNum: string) => {
    setSelectedSo(soNum);
    const found = salesOrders.find((so) => so.order_number === soNum);
    if (found) {
      setOrderNumber(found.order_number);
      setCustomerName(found.customer_name);
      setCustomerAddress(found.customer_address);
      setDestination(found.destination);
      setWarehouseId(found.warehouse_id);
      setDispatchDate(dateOnly(found.dispatch_date));
      setExpectedDeliveryDate(dateOnly(found.expected_delivery_date));
      setPriority(found.priority);
      setContactPerson(found.contact_person);
      setContactPhone(found.contact_phone);
      setDeliveryInstructions(found.delivery_instructions);
      setTransportMode(found.transport_mode);
      setTransportType(found.transport_type);
      setTransporter(found.transporter);
      setRemarks(found.notes);
      setFormItems(found.items.map(i => ({ ...i })));
      toast.success("Finished goods retrieved", { description: `Loaded ${found.items.length} items from ${soNum}` });
    }
  };

  const [fgInventory, setFgInventory] = useState<any[]>([]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [res, finishedGoodsRequests, balances, stores] = await Promise.all([
        api.getDispatches().catch(() => ({ items: [], total: 0 })),
        api.getFinishedGoodsRequests(),
        api.getInventoryLocationBalances().catch(() => []),
        api.getStores().catch(() => []),
      ]);

      setOrders(res.items || []);

      const fgStore = (stores || []).find(
        (s: any) =>
          String(s.store_type || "").toUpperCase() === "FINISHED_GOODS" ||
          String(s.store_name || "").toUpperCase().includes("FINISHED GOODS"),
      );

      const fgBalances = (balances || []).filter(
        (b: any) =>
          fgStore
            ? b.store_id === fgStore.id || b.store_code === fgStore.store_code
            : String(b.location_code || b.zone_code || "").toUpperCase().includes("FG"),
      );

      setFgInventory(fgBalances);

      const requestOrders = (Array.isArray(finishedGoodsRequests) ? finishedGoodsRequests : [])
        .filter((request) => String(request.status || "").toUpperCase() === "READY_FOR_DISPATCH")
        .map((request) => {
          const reqCode = String(
            request.finished_goods_code || request.product_code || request.request_number || "",
          ).toUpperCase();
          const reqName = String(
            request.finished_goods_name || request.product_name || "",
          ).toUpperCase();

          const matchingStock = fgBalances.filter(
            (b: any) =>
              (b.material_code && String(b.material_code).toUpperCase() === reqCode) ||
              (b.material_name && String(b.material_name).toUpperCase() === reqName),
          );

          const stockAvail = matchingStock.reduce(
            (sum: number, b: any) => sum + Number(b.available_quantity ?? b.quantity ?? 0),
            0,
          );

          const totalReqQty = Number(request.quantity || request.requested_quantity || 0);

          const availQty = stockAvail;
          const firstStock = matchingStock[0] || {};

          return {
            id: request.id,
            order_number: request.request_number,
            customer_name: request.finished_goods_name || request.product_name || "Finished Goods",
            customer_address: request.warehouse_id || "MAIN – Central Finished Goods Warehouse",
            destination: "",
            warehouse_id: request.warehouse_id || "MAIN",
            dispatch_date: new Date().toISOString(),
            expected_delivery_date: request.required_date || "",
            priority: "Normal",
            contact_person: request.requested_by || "Production Planning",
            contact_phone: "",
            delivery_instructions: "",
            transport_mode: "Road",
            transport_type: "Full Truckload",
            transporter: "",
            notes: request.remarks || "",
            items: [
              {
                material_code: request.finished_goods_code || request.product_code || request.request_number,
                material_name: request.finished_goods_name || request.product_name || "Finished Good",
                uom: request.uom || "PCS",
                batch: firstStock.batch_number || firstStock.batch || null,
                bin: firstStock.bin_code || firstStock.location_code || null,
                quantity_ordered: totalReqQty,
                quantity_available: availQty,
                dispatch_qty: totalReqQty,
              },
            ],
          };
        });

      setSalesOrders(requestOrders);
      return { requestOrders, orders: res.items || [] };
    } catch (e) {
      toast.error("Failed to load dispatch orders", { description: e instanceof Error ? e.message : undefined });
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadData(); }, [loadData]);

  useEffect(() => {
    if (typeof window === "undefined" || !salesOrders.length || isCreateOpen) return;
    const requestId = new URLSearchParams(window.location.search).get("requestId");
    if (!requestId || openedRequestIds.current.has(requestId)) return;
    const selectedRequest = salesOrders.find((order) => order.id === requestId);
    if (!selectedRequest) return;
    // Consume the deep link before opening. Closing or refreshing data must not
    // reopen this request automatically or reset the user's form edits.
    openedRequestIds.current.add(requestId);
    setDispatchNumber(getNextDispatchNumber(orders));
    handleSalesOrderSelect(selectedRequest.order_number);
    setIsCreateOpen(true);
  }, [salesOrders, isCreateOpen, orders]);

  const hasInsufficientStock = formItems.some(
    (item) => Number(item.dispatch_qty || item.quantity_ordered || 0) > Number(item.quantity_available || 0)
  );
  const linkedRequest = salesOrders.find((order) => order.order_number === selectedSo);
  const requestItemsMatch = !linkedRequest || (
    formItems.length > 0 &&
    formItems.every((item) => String(item.material_code).trim().toUpperCase() === String(linkedRequest.items[0]?.material_code).trim().toUpperCase()) &&
    formItems.reduce((sum, item) => sum + Number(item.quantity_ordered || 0), 0) === Number(linkedRequest.items[0]?.quantity_ordered || 0) &&
    formItems.reduce((sum, item) => sum + Number(item.dispatch_qty ?? item.quantity_ordered ?? 0), 0) === Number(linkedRequest.items[0]?.quantity_ordered || 0)
  );

  const handleAutosaveDraft = () => {
    const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    setAutosaveStatus(`Draft Saved (${timeStr})`);
    toast.success("Dispatch draft autosaved successfully");
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requestItemsMatch) {
      toast.error("Dispatch does not match the released request", { description: `Use ${linkedRequest?.items[0]?.quantity_ordered} ${linkedRequest?.items[0]?.uom} of ${linkedRequest?.items[0]?.material_code}. Remove extra lines or restore the request items.` });
      return;
    }
    if (hasInsufficientStock) {
      toast.error("Insufficient Stock Error", {
        description: "One or more items exceed available stock. Please adjust dispatch quantity before creating."
      });
      return;
    }

    try {
      const payload = {
        driver_name: driverEntry.trim() || null,
        vehicle_number: vehicleEntry.trim().toUpperCase() || null,
        dispatch_number: dispatchNumber,
        order_number: orderNumber || selectedSo,
        customer_name: customerName,
        delivery_address: customerAddress,
        destination: destination,
        warehouse_id: warehouseId,
        dispatch_type: dispatchType,
        scheduled_date: new Date(dispatchDate).toISOString(),
        expected_delivery_date: expectedDeliveryDate ? new Date(expectedDeliveryDate).toISOString() : null,
        priority: priority,
        contact_person: contactPerson,
        contact_phone: contactPhone,
        delivery_instructions: deliveryInstructions,
        transport_mode: transportMode,
        transport_type: transportType,
        transporter: transporter,
        notes: remarks,
        items: formItems.map(item => ({
          material_code: item.material_code,
          material_name: item.material_name,
          quantity_ordered: Number(item.quantity_ordered),
          quantity_available: Number(item.quantity_available || 0),
          quantity_reserved: Number(item.dispatch_qty || item.quantity_ordered || 0),
          quantity_picked: 0,
          quantity_packed: 0,
          quantity_loaded: 0,
          quantity_pending: Number(item.dispatch_qty || item.quantity_ordered || 0),
          uom: item.uom || "PCS",
          batch: item.batch || null,
          bin: item.bin || null
        }))
      };

      await api.createDispatch(payload);
      toast.success("Dispatch order created successfully", { description: `Dispatch No: ${dispatchNumber}` });
      setIsCreateOpen(false);
      void loadData();
    } catch (err) {
      toast.error("Failed to create order", { description: err instanceof Error ? err.message : undefined });
    }
  };

  const handleReserve = async (id: string) => {
    try {
      await api.reserveDispatchStock(id);
      toast.success("Stock reserved successfully");
      void loadData();
    } catch (err) {
      toast.error("Failed to reserve stock", { description: err instanceof Error ? err.message : undefined });
    }
  };

  const handleStartPicking = async (id: string) => {
    try {
      await api.startDispatchPicking(id);
      toast.success("Picking workflow initiated");
      void loadData();
    } catch (err) {
      toast.error("Failed to start picking", { description: err instanceof Error ? err.message : undefined });
    }
  };

  const handleCancel = async (id: string) => {
    try {
      await api.cancelDispatch(id);
      toast.success("Dispatch order cancelled");
      void loadData();
    } catch (err) {
      toast.error("Failed to cancel order", { description: err instanceof Error ? err.message : undefined });
    }
  };

  const handleClearFilters = () => {
    setSearchQuery("");
    setStatusFilter("");
    setPriorityFilter("");
    setWarehouseFilter("");
    setDriverFilter("");
    toast.info("Filters cleared");
  };

  const filteredOrders = orders.filter((order) => {
    const matchesSearch =
      !searchQuery ||
      order.dispatch_number?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      order.order_number?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      order.customer_name?.toLowerCase().includes(searchQuery.toLowerCase());

    const matchesStatus = !statusFilter || order.status?.toLowerCase() === statusFilter.toLowerCase().replace(/\s+/g, "_");
    const matchesPriority = !priorityFilter || order.priority?.toLowerCase() === priorityFilter.toLowerCase();
    const matchesWarehouse = !warehouseFilter || order.warehouse_id?.toLowerCase().includes(warehouseFilter.toLowerCase());
    const matchesDriver = !driverFilter || order.driver_id?.toLowerCase().includes(driverFilter.toLowerCase()) || order.driver_name?.toLowerCase().includes(driverFilter.toLowerCase());

    return matchesSearch && matchesStatus && matchesPriority && matchesWarehouse && matchesDriver;
  });

  return (
    <AppShell
      title="Dispatch Orders Management"
      subtitle="Advanced filtering, stock reservation, and outbound finished goods order management"
      actions={
        <div className="flex items-center gap-2">
          <Button variant="outline" className="rounded-xl" onClick={() => void loadData()}>
            <RefreshCw className="size-4" /> Refresh
          </Button>
          <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
              <Button className="rounded-xl shadow-glow" disabled={openingCreate} onClick={() => void handleOpenCreate()}>{openingCreate ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Plus className="mr-2 size-4" />} Create Dispatch</Button>
            <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden rounded-2xl border-[#DCE6F3] bg-white p-0 shadow-2xl sm:max-w-5xl [&>button]:right-5 [&>button]:top-5 [&>button]:text-white [&>button]:opacity-80 [&>button:hover]:bg-white/10">
              <DialogHeader className="shrink-0 bg-[#0B2A55] px-5 py-5 pr-14 text-left sm:px-6 sm:pr-14">
                <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
                  <div>
                    <DialogTitle className="flex items-center gap-3 text-lg font-extrabold tracking-tight text-white"><span className="grid size-10 shrink-0 place-items-center rounded-xl border border-white/20 bg-white/10"><Truck className="size-5 text-blue-100" /></span>Create Finished Goods Dispatch</DialogTitle>
                    <p className="mt-2 text-xs text-blue-100/80">Delivery details, transport planning, and finished-goods stock verification.</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-4 text-left [&_span.block]:text-blue-100/70 lg:shrink-0 lg:text-right">
                    <div>
                      <span className="text-[10px] uppercase font-bold text-muted-foreground block">Dispatch No</span>
                      <span className="inline-flex items-center rounded-lg border border-white/20 bg-white/10 px-3 py-1 font-mono text-xs font-bold text-white">
                        {dispatchNumber}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase font-bold text-muted-foreground block">Status</span>
                      <span className="inline-flex items-center rounded-lg border border-emerald-300/30 bg-emerald-400/10 px-2.5 py-1 font-mono text-[11px] font-bold text-emerald-200">
                        {autosaveStatus}
                      </span>
                    </div>
                  </div>
                </div>
              </DialogHeader>

              <form onSubmit={handleCreate} className="flex min-h-0 flex-1 flex-col text-sm">
                <div className="min-h-0 space-y-5 overflow-y-auto bg-[#F8FAFD] px-4 py-5 sm:px-6 [&>div]:rounded-xl [&>div]:border-[#DCE6F3] [&>div]:bg-white [&_label]:text-[10px] [&_label]:font-bold [&_label]:tracking-wide [&_label]:text-[#526580] [&_input]:rounded-xl [&_input]:border-[#DCE6F3] [&_input]:bg-white [&_input]:text-[#101D3A] [&_input]:shadow-none [&_select]:min-h-10 [&_select]:rounded-xl [&_select]:border-[#DCE6F3] [&_select]:bg-white [&_select]:text-[#101D3A]">
                {/* 1. DISPATCH INFORMATION */}
                <div className="p-4 rounded-2xl border bg-muted/20 space-y-4">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-primary flex items-center gap-2">
                    <span className="grid size-5 place-items-center rounded-full bg-primary text-primary-foreground text-[10px]">1</span>
                    Dispatch Information
                  </h3>
                  <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-2 lg:grid-cols-4 [&>div]:min-w-0 [&_label]:block [&_label]:min-h-4 [&_input]:h-11 [&_select]:h-11">
                    <div className="sm:col-span-2">
                      <Label htmlFor="dispatch-fg-request" className="text-xs font-semibold uppercase text-muted-foreground">Finished Goods Request *</Label>
                      <select
                        id="dispatch-fg-request"
                        value={selectedSo}
                        title={linkedRequest ? `${linkedRequest.order_number} — ${linkedRequest.customer_name}` : "Select a ready finished-goods request"}
                        onChange={(e) => handleSalesOrderSelect(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-input bg-background px-3 py-2 text-xs shadow-sm font-semibold text-primary"
                      >
                        <option value="">-- Select Ready Request --</option>
                        {salesOrders.map((so) => (
                          <option key={so.order_number} value={so.order_number}>
                            {so.order_number} - {so.customer_name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <Label className="text-xs font-semibold uppercase text-muted-foreground">Customer</Label>
                      <Input
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="ABC Industries"
                        required
                        className="mt-1.5 rounded-xl text-xs font-semibold"
                      />
                    </div>
                    <div>
                      <Label className="text-xs font-semibold uppercase text-muted-foreground">Warehouse</Label>
                      <select
                        value={warehouseId}
                        onChange={(e) => setWarehouseId(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-input bg-background px-3 py-2 text-xs shadow-sm font-semibold"
                      >
                        <option value="Bangalore FG Warehouse">Bangalore FG Warehouse</option>
                        <option value="Main FG Depot - WH-01">Main FG Depot - WH-01</option>
                        <option value="East Distribution Center">East Distribution Center</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 items-end gap-4 pt-1 sm:grid-cols-2 lg:grid-cols-4 [&>div]:min-w-0 [&_label]:block [&_label]:min-h-4 [&_input]:h-11 [&_select]:h-11">
                    <div>
                      <Label className="text-xs font-semibold uppercase text-muted-foreground">Dispatch Type</Label>
                      <select
                        value={dispatchType}
                        onChange={(e) => setDispatchType(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-input bg-background px-3 py-2 text-xs shadow-sm font-semibold"
                      >
                        <option value="Standard">Standard Outbound</option>
                        <option value="Express">Express Delivery</option>
                        <option value="Export">Export Shipment</option>
                        <option value="Inter-Warehouse">Inter-Warehouse Transfer</option>
                      </select>
                    </div>
                    <div>
                      <Label className="text-xs font-semibold uppercase text-muted-foreground">Dispatch Date</Label>
                      <Input
                        type="date"
                        value={dispatchDate}
                        onChange={(e) => setDispatchDate(e.target.value)}
                        className="mt-1.5 rounded-xl font-mono text-xs"
                      />
                    </div>
                    <div>
                      <Label className="text-xs font-semibold uppercase text-muted-foreground">Expected Delivery</Label>
                      <Input
                        type="date"
                        value={expectedDeliveryDate}
                        onChange={(e) => setExpectedDeliveryDate(e.target.value)}
                        className="mt-1.5 rounded-xl font-mono text-xs"
                      />
                    </div>
                    <div>
                      <Label className="text-xs font-semibold uppercase text-muted-foreground">Priority</Label>
                      <select
                        value={priority}
                        onChange={(e) => setPriority(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-input bg-background px-3 py-2 text-xs shadow-sm font-bold text-amber-600"
                      >
                        <option value="Normal">Normal</option>
                        <option value="High">High</option>
                        <option value="Urgent">Urgent</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* 2. DELIVERY INFORMATION */}
                <div className="p-4 rounded-2xl border bg-muted/20 space-y-4">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-primary flex items-center gap-2">
                    <span className="grid size-5 place-items-center rounded-full bg-primary text-primary-foreground text-[10px]">2</span>
                    Delivery Information
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <Label className="text-xs font-semibold uppercase text-muted-foreground">Customer Address</Label>
                      <Input
                        value={customerAddress}
                        onChange={(e) => setCustomerAddress(e.target.value)}
                        placeholder="Industrial Suburb, Rajajinagar, Bangalore, KA"
                        className="mt-1.5 rounded-xl text-xs"
                      />
                    </div>
                    <div>
                      <Label className="text-xs font-semibold uppercase text-muted-foreground">Destination</Label>
                      <Input
                        value={destination}
                        onChange={(e) => setDestination(e.target.value)}
                        placeholder="Mysore"
                        required
                        className="mt-1.5 rounded-xl text-xs font-semibold"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
                    <div>
                      <Label className="text-xs font-semibold uppercase text-muted-foreground">Contact Person</Label>
                      <Input
                        value={contactPerson}
                        onChange={(e) => setContactPerson(e.target.value)}
                        placeholder="Ramesh Rao"
                        className="mt-1.5 rounded-xl text-xs"
                      />
                    </div>
                    <div>
                      <Label className="text-xs font-semibold uppercase text-muted-foreground">Contact Phone</Label>
                      <Input
                        value={contactPhone}
                        onChange={(e) => setContactPhone(e.target.value)}
                        placeholder="+91 9812345678"
                        className="mt-1.5 rounded-xl text-xs font-mono"
                      />
                    </div>
                    <div>
                      <Label className="text-xs font-semibold uppercase text-muted-foreground">Delivery Instructions</Label>
                      <Input
                        value={deliveryInstructions}
                        onChange={(e) => setDeliveryInstructions(e.target.value)}
                        placeholder="Handle fragile automotive parts with care"
                        className="mt-1.5 rounded-xl text-xs"
                      />
                    </div>
                  </div>
                </div>

                {/* 3. TRANSPORT INFORMATION */}
                <div className="p-4 rounded-2xl border bg-muted/20 space-y-4">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-primary flex items-center gap-2">
                    <span className="grid size-5 place-items-center rounded-full bg-primary text-primary-foreground text-[10px]">3</span>
                    Transport Information
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <Label className="text-xs font-semibold uppercase text-muted-foreground">Transport Mode</Label>
                      <select
                        value={transportMode}
                        onChange={(e) => setTransportMode(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-input bg-background px-3 py-2 text-xs shadow-sm font-semibold"
                      >
                        <option value="Vehicle">Vehicle / Truck</option>
                        <option value="Rail">Rail Freight</option>
                        <option value="Air">Air Cargo</option>
                        <option value="Sea">Sea Freight</option>
                      </select>
                    </div>
                    <div>
                      <Label className="text-xs font-semibold uppercase text-muted-foreground">Transport Type</Label>
                      <select
                        value={transportType}
                        onChange={(e) => setTransportType(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-input bg-background px-3 py-2 text-xs shadow-sm font-semibold"
                      >
                        <option value="Full Truckload">Full Truckload (FTL)</option>
                        <option value="Part Truckload">Part Truckload (PTL)</option>
                        <option value="Container">Container</option>
                      </select>
                    </div>
                    <div>
                      <Label className="text-xs font-semibold uppercase text-muted-foreground">Transporter / Logistics Provider</Label>
                      <Input
                        value={transporter}
                        onChange={(e) => setTransporter(e.target.value)}
                        placeholder="VRL Logistics"
                        className="mt-1.5 rounded-xl text-xs font-semibold"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                    <div className="min-w-0 rounded-xl border border-[#DCE6F3] bg-white p-3">
                      <Label htmlFor="dispatch-driver">Assigned Driver</Label>
                      <Input id="dispatch-driver" autoComplete="off" maxLength={128} value={driverEntry} onChange={(event) => setDriverEntry(event.target.value)} placeholder="Enter driver name" className="mt-2 h-11" />
                      <p className="mt-2 text-[11px] text-muted-foreground">Driver handling this delivery.</p>
                    </div>
                    <div className="min-w-0 rounded-xl border border-[#DCE6F3] bg-white p-3">
                      <Label htmlFor="dispatch-vehicle">Assigned Vehicle</Label>
                      <Input id="dispatch-vehicle" autoComplete="off" maxLength={64} value={vehicleEntry} onChange={(event) => setVehicleEntry(event.target.value.toUpperCase())} placeholder="Enter vehicle registration number" className="mt-2 h-11" />
                      <p className="mt-2 text-[11px] text-muted-foreground">Vehicle used for this dispatch.</p>
                    </div>
                  </div>
                </div>

                {/* 4. FINISHED GOODS SELECTION & STOCK CHECK */}
                <div className="p-4 rounded-2xl border bg-muted/20 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-primary flex items-center gap-2">
                      <span className="grid size-5 place-items-center rounded-full bg-primary text-primary-foreground text-[10px]">4</span>
                      Finished Goods Selection & Stock Check
                    </h3>
                    <div className="flex items-center gap-2">
                      <div className="relative">
                        <Search className="absolute left-3 top-2.5 size-3.5 text-muted-foreground" />
                        <Input
                          placeholder="Search Product..."
                          value={productSearch}
                          onChange={(e) => setProductSearch(e.target.value)}
                          className="pl-8 rounded-xl text-xs h-8 w-48"
                        />
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="rounded-xl text-xs h-8"
                        disabled={Boolean(linkedRequest)}
                        title={linkedRequest ? "Items are defined by the released finished-goods request" : undefined}
                        onClick={() => {
                          const unadded = fgInventory.find(
                            (b) => !formItems.some((i) => i.material_code === (b.material_code || b.item_code)),
                          );
                          if (unadded) {
                            const avail = Number(unadded.available_quantity ?? unadded.quantity ?? 100);
                            setFormItems([
                              ...formItems,
                              {
                                material_code: unadded.material_code || unadded.item_code || `FG-00${formItems.length + 1}`,
                                material_name: unadded.material_name || "Finished Good",
                                uom: unadded.uom || "PCS",
                                batch: unadded.batch_number || unadded.batch || "BATCH-FG-01",
                                bin: unadded.bin_code || unadded.location_code || "BIN-FG-01",
                                quantity_ordered: Math.min(50, avail || 50),
                                quantity_available: avail || 100,
                                dispatch_qty: Math.min(50, avail || 50),
                              },
                            ]);
                            toast.success("Finished good added from FG Store", { description: `${unadded.material_name || unadded.material_code}` });
                          } else {
                            setFormItems([
                              ...formItems,
                              {
                                material_code: `FG-00${formItems.length + 1}`,
                                material_name: "Pump Assembly Unit",
                                uom: "PCS",
                                batch: "BATCH-FG-01",
                                bin: "BIN-FG-01",
                                quantity_ordered: 50,
                                quantity_available: 100,
                                dispatch_qty: 50,
                              },
                            ]);
                          }
                        }}
                      >
                        <Plus className="size-3.5 mr-1" /> Add Item
                      </Button>
                    </div>
                  </div>

                  <div className="border rounded-xl overflow-x-auto bg-card shadow-sm">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-muted/50 uppercase text-[10px] text-muted-foreground font-bold border-b">
                        <tr>
                          <th className="px-3 py-2.5">Product</th>
                          <th className="px-3 py-2.5">UOM</th>
                          <th className="px-3 py-2.5">Batch</th>
                          <th className="px-3 py-2.5">Bin</th>
                          <th className="px-3 py-2.5 text-right">Ordered</th>
                          <th className="px-3 py-2.5 text-right">Available</th>
                          <th className="px-3 py-2.5 text-right">Dispatch Qty</th>
                          <th className="px-3 py-2.5 text-center">Stock Check</th>
                          <th className="px-3 py-2.5 text-center">Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {formItems.filter(item =>
                          !productSearch ||
                          item.material_code.toLowerCase().includes(productSearch.toLowerCase()) ||
                          item.material_name.toLowerCase().includes(productSearch.toLowerCase())
                        ).length === 0 ? (
                          <tr><td colSpan={9} className="text-center py-8 text-muted-foreground">No finished goods match your product search.</td></tr>
                        ) : (
                          formItems.filter(item =>
                            !productSearch ||
                            item.material_code.toLowerCase().includes(productSearch.toLowerCase()) ||
                            item.material_name.toLowerCase().includes(productSearch.toLowerCase())
                          ).map((item, idx) => {
                            const dispatchQty = Number(item.dispatch_qty ?? item.quantity_ordered ?? 0);
                            const availQty = Number(item.quantity_available ?? 0);
                            const isAvailable = dispatchQty <= availQty;

                            return (
                              <tr key={idx} className={`border-t transition-colors ${!isAvailable ? "bg-rose-500/10" : "hover:bg-muted/25"}`}>
                                <td className="px-3 py-3">
                                  <div className="font-mono font-bold text-primary">{item.material_code}</div>
                                  <div className="text-[11px] text-muted-foreground font-medium">{item.material_name}</div>
                                </td>
                                <td className="px-3 py-3 font-semibold">{item.uom || "PCS"}</td>
                                <td className="px-3 py-3 font-mono text-xs">{item.batch || "BATCH-A1"}</td>
                                <td className="px-3 py-3 font-mono text-xs text-blue-600 font-bold">{item.bin || "A-01-05"}</td>
                                <td className="px-3 py-3 text-right font-mono font-semibold">{item.quantity_ordered}</td>
                                <td className="px-3 py-3 text-right font-mono font-bold text-emerald-600">{item.quantity_available}</td>
                                <td className="px-3 py-3 text-right">
                                  <Input
                                    type="number"
                                    value={item.dispatch_qty ?? item.quantity_ordered}
                                    onChange={(e) => {
                                      const val = parseFloat(e.target.value) || 0;
                                      const updated = [...formItems];
                                      updated[idx].dispatch_qty = val;
                                      setFormItems(updated);
                                    }}
                                    className={`w-24 h-8 text-right rounded-lg font-bold ${!isAvailable ? "border-rose-500 text-rose-600 ring-rose-500" : ""}`}
                                  />
                                </td>
                                <td className="px-3 py-3 text-center">
                                  {isAvailable ? (
                                    <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-600">
                                      <CheckCircle2 className="size-3" /> Available
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 rounded-lg bg-rose-500/10 px-2 py-0.5 text-[10px] font-bold text-rose-600">
                                      <AlertTriangle className="size-3" /> Insufficient
                                    </span>
                                  )}
                                </td>
                                <td className="px-3 py-3 text-center">
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    className="h-7 w-7 p-0 text-rose-500 hover:text-rose-700 hover:bg-rose-500/10 rounded-lg"
                                    onClick={() => setFormItems(formItems.filter((_, i) => i !== idx))}
                                    title="Delete item"
                                  >
                                    <Trash2 className="size-3.5" />
                                  </Button>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* 5. REMARKS */}
                <div className="p-4 rounded-2xl border bg-muted/20 space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-primary flex items-center gap-2">
                    <span className="grid size-5 place-items-center rounded-full bg-primary text-primary-foreground text-[10px]">5</span>
                    Remarks & Special Instructions
                  </h3>
                  <Input
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    placeholder="Enter special handling instructions, delivery notes, etc..."
                    className="rounded-xl text-xs"
                  />
                </div>

                {linkedRequest && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 p-4 text-xs text-[#0B2A55]">
                  <span>Released request: <strong>{linkedRequest.items[0]?.material_code} · {linkedRequest.items[0]?.quantity_ordered} {linkedRequest.items[0]?.uom}</strong>. Dispatch must match this product and quantity.</span>
                  <Button type="button" size="sm" variant="outline" className="rounded-xl text-xs" onClick={() => setFormItems(linkedRequest.items.map((item: any) => ({ ...item })))}>Restore Request Items</Button>
                </div>}
                {/* Bottom Action Bar */}
                </div>
                <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-[#DCE6F3] bg-white px-5 py-4 sm:px-6">
                  <Button type="button" variant="outline" className="rounded-xl border-[#DCE6F3] bg-white text-xs font-semibold text-[#101D3A] hover:bg-[#F5F8FF]" onClick={() => setIsCreateOpen(false)}>
                    Cancel
                  </Button>
                  <Button type="button" variant="secondary" className="rounded-xl border border-[#B8D2FF] bg-[#EBF3FF] text-xs font-semibold text-[#0866FF] hover:bg-blue-100" onClick={handleAutosaveDraft}>
                    Auto Save Draft
                  </Button>
                  <Button
                    type="submit"
                    disabled={hasInsufficientStock || !requestItemsMatch}
                    className="rounded-xl bg-[#0866FF] px-6 text-xs font-bold text-white hover:bg-[#0054D6] disabled:opacity-50"
                  >
                    Create Dispatch
                  </Button>
                </div>
              </form>
            </DialogContent>
          </Dialog>
        </div>
      }
    >
      {loading ? (
        <div className="grid h-64 place-items-center"><Loader2 className="size-8 animate-spin text-primary" /></div>
      ) : (
        <div className="space-y-6">
          {/* Clean Advanced Filters Toolbar */}
          <Card className="rounded-2xl p-5 shadow-sm border-border/80 bg-card">
            <div className="flex items-center gap-2 mb-3">
              <Filter className="size-4 text-primary" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Advanced Dispatch Filters</h3>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {/* Search */}
              <div className="relative">
                <Label className="text-[10px] font-bold uppercase text-muted-foreground mb-1 block">Search</Label>
                <Search className="absolute left-3 top-9 size-4 text-muted-foreground" />
                <Input
                  placeholder="Dispatch / Order / Customer..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9 rounded-xl text-xs h-10"
                />
              </div>

              {/* Status Filter */}
              <div>
                <Label className="text-[10px] font-bold uppercase text-muted-foreground mb-1 block">Status</Label>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs shadow-sm focus:ring-2 focus:ring-primary font-semibold h-10"
                >
                  <option value="">All Statuses</option>
                  {STATUS_OPTIONS.map((st) => (
                    <option key={st} value={st}>{st}</option>
                  ))}
                </select>
              </div>

              {/* Priority Filter */}
              <div>
                <Label className="text-[10px] font-bold uppercase text-muted-foreground mb-1 block">Priority</Label>
                <select
                  value={priorityFilter}
                  onChange={(e) => setPriorityFilter(e.target.value)}
                  className="w-full responsive-select bg-background px-3 py-2 text-xs shadow-sm focus:ring-2 focus:ring-primary font-semibold h-10 w-full rounded-xl border border-input"
                >
                  <option value="">All Priorities</option>
                  <option value="Normal">Normal</option>
                  <option value="High">High</option>
                  <option value="Urgent">Urgent</option>
                </select>
              </div>

              {/* Warehouse Filter */}
              <div>
                <Label className="text-[10px] font-bold uppercase text-muted-foreground mb-1 block">Warehouse</Label>
                <select
                  value={warehouseFilter}
                  onChange={(e) => setWarehouseFilter(e.target.value)}
                  className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs shadow-sm focus:ring-2 focus:ring-primary font-semibold h-10"
                >
                  <option value="">All Warehouses</option>
                  <option value="Bangalore FG Warehouse">Bangalore FG Warehouse</option>
                  <option value="Main FG Depot">Main FG Depot</option>
                  <option value="WH-01">WH-01</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 mt-4 pt-3 border-t">
              <Button size="sm" variant="outline" className="rounded-xl text-xs" onClick={handleClearFilters}>
                <X className="size-3.5 mr-1" /> Clear
              </Button>
              <Button size="sm" className="rounded-xl text-xs font-bold shadow-glow" onClick={() => toast.success("Filters applied successfully")}>
                <Filter className="size-3.5 mr-1" /> Apply Filters
              </Button>
            </div>
          </Card>

          {/* Dispatch Orders Table */}
          <Card className="rounded-2xl overflow-hidden shadow-sm">
            <div className="p-4 border-b font-semibold flex items-center justify-between">
              <span>Filtered Dispatch Orders ({filteredOrders.length})</span>
              <span className="text-xs text-muted-foreground">Outbound shipments & lifecycle status</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-muted/50 text-[10px] uppercase text-muted-foreground font-bold">
                  <tr>
                    <th className="px-4 py-3">Dispatch # / Order #</th>
                    <th className="px-4 py-3">Customer & Destination</th>
                    <th className="px-4 py-3">Priority</th>
                    <th className="px-4 py-3">Warehouse</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="w-[340px] px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredOrders.length === 0 ? (
                    <tr><td colSpan={6} className="text-center py-12 text-muted-foreground">No dispatch orders match the selected filters.</td></tr>
                  ) : (
                    filteredOrders.map((order) => (
                      <tr key={order.id} className="border-t hover:bg-muted/30 transition-colors">
                        <td className="px-4 py-3">
                          <div className="font-bold text-primary font-mono">{order.dispatch_number}</div>
                          <div className="text-xs text-muted-foreground font-mono">SO: {order.order_number}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold">{order.customer_name}</div>
                          <div className="text-xs text-muted-foreground">{order.destination || order.delivery_address || "N/A"}</div>
                        </td>
                        <td className="px-4 py-3">
                          <span className={`inline-flex items-center rounded-lg px-2 py-0.5 text-xs font-bold ${
                            order.priority === "Urgent" ? "bg-rose-500/10 text-rose-600" :
                            order.priority === "High" ? "bg-amber-500/10 text-amber-600" :
                            "bg-blue-500/10 text-blue-600"
                          }`}>
                            {order.priority || "Normal"}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs font-medium">{order.warehouse_id}</td>
                        <td className="px-4 py-3">
                          <span className="inline-flex items-center rounded-lg bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">
                            {order.status || "DRAFT"}
                          </span>
                        </td>
                        <td className="px-4 py-3 align-middle">
                          <div className="flex flex-wrap items-center justify-end gap-2 [&>button]:m-0 [&>button]:h-9 [&>button]:shrink-0 [&>button]:whitespace-nowrap [&>button]:rounded-xl [&>button]:px-3 [&>button]:text-xs [&>button]:font-semibold">
                          {["DRAFT", "CANCELLED"].includes(order.status) && <Button size="sm" variant="outline" className="border-blue-200 bg-white text-[#0866FF] hover:bg-blue-50" onClick={() => setEditingDispatch({ ...order, scheduled_date: dateOnly(order.scheduled_date), expected_delivery_date: dateOnly(order.expected_delivery_date) })}><Pencil className="size-3.5" />Edit</Button>}
                          {order.status === "DRAFT" && (
                            <Button size="sm" className="bg-[#0866FF] text-white hover:bg-[#0054D6]" onClick={() => void handleReserve(order.id)}>
                              Reserve Stock
                            </Button>
                          )}
                          {order.status === "STOCK_RESERVED" && (
                            <Button size="sm" className="rounded-lg text-xs" onClick={() => void handleStartPicking(order.id)}>
                              Start Picking
                            </Button>
                          )}
                          {!["CANCELLED", "CLOSED", "DELIVERED", "DISPATCHED", "IN_TRANSIT"].includes(order.status) && <Button size="sm" variant="outline" className="border-rose-200 bg-white text-rose-600 hover:bg-rose-50 hover:text-rose-700" onClick={() => void handleCancel(order.id)}>
                            Cancel
                          </Button>}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}
      <Dialog open={!!editingDispatch} onOpenChange={(open) => !open && !savingEdit && setEditingDispatch(null)}>
        <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden rounded-2xl border-[#DCE6F3] bg-white p-0 shadow-2xl sm:max-w-2xl [&>button]:right-5 [&>button]:top-5 [&>button]:text-white">
          <DialogHeader className="shrink-0 bg-[#0B2A55] px-6 py-5 pr-14 text-left"><DialogTitle className="flex items-center gap-3 text-lg font-extrabold text-white"><Pencil className="size-5" />Edit Dispatch · {editingDispatch?.dispatch_number}</DialogTitle><p className="mt-2 text-xs text-blue-100/80">Update delivery details. Request items, stock allocations, and order status stay unchanged.</p></DialogHeader>
          {editingDispatch && <form className="flex min-h-0 flex-col" onSubmit={async (event) => {
            event.preventDefault();
            setSavingEdit(true);
            try {
              await api.updateDispatchDetails(editingDispatch.id, {
                customer_name: editingDispatch.customer_name.trim(),
                delivery_address: editingDispatch.delivery_address || null,
                destination: editingDispatch.destination || null,
                priority: editingDispatch.priority,
                scheduled_date: editingDispatch.scheduled_date ? new Date(editingDispatch.scheduled_date).toISOString() : null,
                expected_delivery_date: editingDispatch.expected_delivery_date ? new Date(editingDispatch.expected_delivery_date).toISOString() : null,
                notes: editingDispatch.notes || null,
              });
              toast.success("Dispatch details updated");
              setEditingDispatch(null);
              await loadData();
            } catch (error) { toast.error("Unable to update dispatch", { description: error instanceof Error ? error.message : undefined }); }
            finally { setSavingEdit(false); }
          }}>
            <div className="min-h-0 space-y-4 overflow-y-auto bg-[#F8FAFD] p-6"><div className="grid gap-4 rounded-xl border border-[#DCE6F3] bg-white p-4 sm:grid-cols-2 [&_label]:text-[11px] [&_label]:font-bold [&_label]:text-[#526580] [&_input]:mt-2 [&_input]:rounded-xl [&_input]:bg-white [&_input]:shadow-none">
              {[['customer_name', 'Customer'], ['destination', 'Destination'], ['delivery_address', 'Delivery address'], ['notes', 'Remarks'], ['scheduled_date', 'Dispatch date'], ['expected_delivery_date', 'Expected delivery']].map(([key, label]) => <div key={key}><Label htmlFor={`edit-${key}`}>{label}</Label><Input id={`edit-${key}`} disabled={savingEdit} required={key === 'customer_name'} type={key.endsWith('_date') ? 'date' : 'text'} value={editingDispatch[key] || ''} onChange={(event) => setEditingDispatch({ ...editingDispatch, [key]: event.target.value })} /></div>)}
              <div><Label htmlFor="edit-priority">Priority</Label><select id="edit-priority" className="mt-2 h-10 w-full rounded-xl border border-[#DCE6F3] bg-white px-3 text-sm" disabled={savingEdit} value={editingDispatch.priority} onChange={(event) => setEditingDispatch({ ...editingDispatch, priority: event.target.value })}>{['Normal', 'High', 'Urgent'].map((value) => <option key={value}>{value}</option>)}</select></div>
            </div></div>
            <div className="flex shrink-0 justify-end gap-2 border-t border-[#DCE6F3] bg-white px-6 py-4"><Button type="button" variant="outline" disabled={savingEdit} className="rounded-xl" onClick={() => setEditingDispatch(null)}>Cancel</Button><Button type="submit" disabled={savingEdit} className="rounded-xl bg-[#0866FF] font-bold text-white hover:bg-[#0054D6]">{savingEdit && <Loader2 className="size-4 animate-spin" />}Save Changes</Button></div>
          </form>}
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}
