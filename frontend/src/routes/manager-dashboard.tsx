import { createFileRoute, Link } from "@tanstack/react-router";
import { Children, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ClipboardList,
  Loader2,
  PackageCheck,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import managerDashboardBanner from "@/assets/manager-dashboard-banner.png";

import { AppShell, StatusBadge } from "@/components/wms/app-shell";
import { StatCard } from "@/components/wms/primitives";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api-client";
import { requireRole } from "@/lib/auth-utils";

export const Route = createFileRoute("/manager-dashboard")({
  beforeLoad: () => requireRole(["MANAGER", "ADMIN", "SUPERUSER"]),
  component: ManagerDashboard,
});

function ManagerDashboard() {
  const [materialRequests, setMaterialRequests] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [detailRequest, setDetailRequest] = useState<any>(null);

  // Rejection reason dialog state
  const [rejectDialog, setRejectDialog] = useState<{
    open: boolean;
    type: "material_request" | "supplier";
    item: any;
    reason: string;
  }>({
    open: false,
    type: "material_request",
    item: null,
    reason: "",
  });

  const loadData = async (quiet = false) => {
    try {
      if (!quiet) setLoading(true);
      const withTimeout = <T,>(promise: Promise<T>, fallback: T): Promise<T> =>
        Promise.race([
          promise,
          new Promise<T>((resolve) => window.setTimeout(() => resolve(fallback), 8000)),
        ]).catch(() => fallback);
      const [requests, supplierData] = await Promise.all([
        withTimeout(api.getMaterialRequests(), []),
        withTimeout(api.getSuppliers(), []),
      ]);
      setMaterialRequests(Array.isArray(requests) ? requests : []);
      setSuppliers(Array.isArray(supplierData) ? supplierData : []);
    } catch (error) {
      console.error("Failed to load manager dashboard", error);
      if (!quiet) toast.error("Failed to load manager dashboard");
    } finally {
      if (!quiet) setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();

    const refreshQuietly = () => void loadData(true);
    window.addEventListener("focus", refreshQuietly);
    window.addEventListener("material-requests:changed", refreshQuietly);
    window.addEventListener("suppliers:changed", refreshQuietly);
    return () => {
      window.removeEventListener("focus", refreshQuietly);
      window.removeEventListener("material-requests:changed", refreshQuietly);
      window.removeEventListener("suppliers:changed", refreshQuietly);
    };
  }, []);

  const normalizeStatus = (status: unknown) =>
    String(status || "")
      .trim()
      .toLowerCase();

  const requestId = (request: any) => String(request?.id || request?.requestId || "");
  const supplierIdOf = (supplier: any) =>
    String(supplier?.supplierId || supplier?.supplier_id || supplier?.id || "");

  const requestIdOf = (request: any) =>
    request?.requestNumber ||
    request?.request_number ||
    request?.number ||
    (request?.id ? `Request ${String(request.id).slice(0, 8)}` : "Material Request");

  const pendingRequests = useMemo(
    () =>
      materialRequests.filter((request) =>
        ["submitted", "pending approval"].includes(normalizeStatus(request.status)),
      ),
    [materialRequests],
  );

  const approvedRequests = useMemo(
    () => materialRequests.filter((request) => normalizeStatus(request.status) === "approved"),
    [materialRequests],
  );

  const rejectedRequests = useMemo(
    () => materialRequests.filter((request) => normalizeStatus(request.status) === "rejected"),
    [materialRequests],
  );

  const pendingSuppliers = useMemo(
    () =>
      suppliers.filter(
        (supplier) => normalizeStatus(supplier.status || "Pending Approval") === "pending approval",
      ),
    [suppliers],
  );

  const approvedSuppliers = useMemo(
    () => suppliers.filter((supplier) => normalizeStatus(supplier.status) === "active"),
    [suppliers],
  );

  const stats = useMemo(
    () => ({
      totalRequests: materialRequests.length,
      pending: pendingRequests.length,
      approved: approvedRequests.length,
      rejected: rejectedRequests.length,
      pendingSupplierApprovals: pendingSuppliers.length,
      approvedSuppliers: approvedSuppliers.length,
    }),
    [
      approvedRequests.length,
      materialRequests.length,
      pendingRequests.length,
      rejectedRequests.length,
      pendingSuppliers.length,
      approvedSuppliers.length,
    ],
  );

  const updateMaterialRequest = async (request: any, nextStatus: "Approved" | "Rejected") => {
    const id = requestId(request);
    const key = `mr-${id}`;
    try {
      setBusyKey(key);
      await api.updateMaterialRequestStatus(
        id,
        nextStatus,
        nextStatus === "Approved"
          ? "Manager approved material request"
          : "Manager rejected material request",
        "Manager",
      );
      toast.success(
        nextStatus === "Approved" ? "Material request approved" : "Material request rejected",
      );
      await loadData(true);
      window.dispatchEvent(new Event("material-requests:changed"));
    } catch (error: any) {
      toast.error(error.message || "Failed to update material request");
    } finally {
      setBusyKey(null);
    }
  };

  const updateSupplier = async (supplier: any, nextStatus: "Active" | "Blocked") => {
    const supplierId = supplierIdOf(supplier);
    const key = `supplier-${supplierId}`;
    try {
      setBusyKey(key);
      await api.updateSupplierStatus(
        supplierId,
        nextStatus,
        nextStatus === "Active"
          ? "Manager approved supplier onboarding"
          : "Manager rejected supplier onboarding",
      );
      toast.success(nextStatus === "Active" ? "Supplier approved" : "Supplier rejected");
      await loadData(true);
      window.dispatchEvent(new Event("suppliers:changed"));
    } catch (error: any) {
      toast.error(error.message || "Failed to update supplier");
    } finally {
      setBusyKey(null);
    }
  };

  const handleOpenReject = (item: any, type: "material_request" | "supplier") => {
    setRejectDialog({
      open: true,
      type,
      item,
      reason: "",
    });
  };

  const handleConfirmReject = async () => {
    if (!rejectDialog.item) return;
    const reason = rejectDialog.reason.trim();
    if (!reason) {
      toast.error("Please specify a reason for rejection.");
      return;
    }

    if (rejectDialog.type === "material_request") {
      const id = requestId(rejectDialog.item);
      const reqNum = requestIdOf(rejectDialog.item);
      const key = `mr-${id}`;
      try {
        setBusyKey(key);
        await api.updateMaterialRequestStatus(id, "Rejected", reason, "Manager");
        toast.success(`Material request ${reqNum} rejected`, {
          description: `Reason: ${reason}`,
        });
        setRejectDialog((prev) => ({ ...prev, open: false }));
        await loadData(true);
        window.dispatchEvent(new Event("material-requests:changed"));
      } catch (error: any) {
        toast.error(error.message || "Failed to reject material request");
      } finally {
        setBusyKey(null);
      }
    } else {
      const supplierId = supplierIdOf(rejectDialog.item);
      const supplierName =
        rejectDialog.item?.supplierName || rejectDialog.item?.supplier_name || "Supplier";
      const key = `supplier-${supplierId}`;
      try {
        setBusyKey(key);
        await api.updateSupplierStatus(supplierId, "Blocked", reason);
        toast.success(`Supplier "${supplierName}" onboarding rejected`, {
          description: `Reason: ${reason}`,
        });
        setRejectDialog((prev) => ({ ...prev, open: false }));
        await loadData(true);
        window.dispatchEvent(new Event("suppliers:changed"));
      } catch (error: any) {
        toast.error(error.message || "Failed to reject supplier");
      } finally {
        setBusyKey(null);
      }
    }
  };

  return (
    <AppShell
      title=""
      mainClassName="bg-[#F5F8FF]"
    >
      <section aria-labelledby="manager-dashboard-title" className="relative isolate mb-6 overflow-hidden rounded-2xl border border-[#102D57] bg-gradient-to-r from-[#071D3B] via-[#0B2A59] to-[#0866FF] shadow-lg shadow-[#071D3B]/20">
        <div className="pointer-events-none absolute -left-20 -top-24 h-56 w-80 rounded-full bg-[#00D4FF]/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-20 right-1/3 h-48 w-72 rounded-full bg-[#0866FF]/30 blur-2xl" />
        <div className="relative z-10 grid gap-4 px-6 py-6 sm:px-8 xl:grid-cols-[minmax(0,1fr)_300px] xl:items-center">
          <div className="text-white">
            <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.14em] text-[#00D4FF]">
              <span aria-hidden="true" className="h-5 w-1 shrink-0 rounded-full bg-[#00D4FF] shadow-[0_0_10px_3px_rgba(0,212,255,0.9)] motion-safe:animate-pulse" />
              Manager Workspace
            </div>
            <div className="flex items-center gap-4">
              <span className="hidden size-14 shrink-0 place-items-center rounded-2xl border border-white/20 bg-white/10 shadow-md backdrop-blur-md sm:grid">
                <ClipboardList className="size-7 text-[#00D4FF]" />
              </span>
              <div>
                <h1 id="manager-dashboard-title" className="text-3xl font-extrabold leading-tight tracking-tight text-white sm:text-4xl lg:text-[38px]">Manager Dashboard</h1>
                <p className="mt-2 max-w-2xl text-sm font-medium leading-relaxed text-[#DCE6F3]/90 sm:text-base">
                  Review warehouse material requests, approve supplier onboarding, and track approval decisions in one centralized workspace.
                </p>
              </div>
            </div>
            <div className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-sm font-semibold text-white/95">
              <span className="flex items-center gap-2"><CheckCircle2 className="size-4 text-[#00D4FF]" /> Smarter Approvals</span>
              <span className="flex items-center gap-2"><PackageCheck className="size-4 text-[#00D4FF]" /> Better Request Control</span>
              <span className="flex items-center gap-2"><ClipboardList className="size-4 text-[#00D4FF]" /> Clear Approval Tracking</span>
            </div>
          </div>
          <img
            src={managerDashboardBanner}
            alt="Manager workspace with operations dashboard, approval checklist, and warehouse performance charts"
            className="pointer-events-none mx-auto max-h-[200px] w-full max-w-[280px] object-contain xl:justify-self-end"
            style={{
              maskImage: "linear-gradient(to right, transparent, black 4%, black 96%, transparent), linear-gradient(to bottom, transparent, black 4%, black 96%, transparent)",
              WebkitMaskImage: "linear-gradient(to right, transparent, black 4%, black 96%, transparent), linear-gradient(to bottom, transparent, black 4%, black 96%, transparent)",
              maskComposite: "intersect",
              WebkitMaskComposite: "source-in",
            }}
          />
          <div className="flex justify-end xl:col-span-2">
            <Button variant="outline" className="rounded-xl border-white/30 bg-white/10 text-sm text-white hover:bg-white/20 hover:text-white" onClick={() => loadData()}>
              <RefreshCw className="size-4" /> Refresh
            </Button>
          </div>
        </div>
      </section>
      <div className="mb-6 grid gap-4 md:grid-cols-3 xl:grid-cols-6">
        <MetricCard
          title="Total Material Requests"
          value={stats.totalRequests}
          icon={ClipboardList}
          tone="blue"
        />
        <MetricCard
          title="Pending Material Requests"
          value={stats.pending}
          icon={PackageCheck}
          tone="amber"
        />
        <MetricCard
          title="Approved Material Requests"
          value={stats.approved}
          icon={CheckCircle2}
          tone="green"
        />
        <MetricCard
          title="Rejected Material Requests"
          value={stats.rejected}
          icon={XCircle}
          tone="red"
        />
        <MetricCard
          title="Pending Supplier Approvals"
          value={stats.pendingSupplierApprovals}
          icon={PackageCheck}
          tone="amber"
        />
        <MetricCard
          title="Approved Suppliers"
          value={stats.approvedSuppliers}
          icon={CheckCircle2}
          tone="green"
        />
      </div>

      {loading ? (
        <div className="flex h-64 items-center justify-center">
          <Loader2 className="size-8 animate-spin text-primary" />
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid gap-6 xl:grid-cols-2">
            <ApprovalQueue
              title="Material Request Approvals"
              emptyText="No warehouse material requests are waiting for manager approval."
            >
              {pendingRequests.map((request) => (
                <RequestCard key={requestId(request)} request={request} onViewDetails={setDetailRequest}>
                  <div className="mt-4 flex flex-wrap justify-end gap-2">
                    <Button
                      variant="outline"
                      className="rounded-xl border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700 dark:border-red-900/50 dark:hover:bg-red-950/30"
                      disabled={busyKey === `mr-${requestId(request)}`}
                      onClick={() => handleOpenReject(request, "material_request")}
                    >
                      <XCircle className="size-4" /> Reject
                    </Button>
                    <Button
                      className="rounded-xl"
                      disabled={busyKey === `mr-${requestId(request)}`}
                      onClick={() => updateMaterialRequest(request, "Approved")}
                    >
                      <CheckCircle2 className="size-4" /> Approve
                    </Button>
                  </div>
                </RequestCard>
              ))}
            </ApprovalQueue>

            <ApprovalQueue
              title="Supplier Onboarding Approvals"
              emptyText="No suppliers are waiting for manager approval."
            >
              {pendingSuppliers.map((supplier) => {
                const supplierId = supplierIdOf(supplier);
                const category =
                  supplier.category || supplier.categories || supplier.materialCategories;
                const categoryText = Array.isArray(category)
                  ? category.filter(Boolean).join(", ")
                  : String(category || "").trim();
                return (
                  <div key={supplierId} className="rounded-xl border border-border/60 bg-card p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-black">
                            {supplier.supplierName || supplier.supplier_name || "Supplier"}
                          </p>
                          <StatusBadge status={supplier.status || "Pending Approval"} />
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {supplier.registeredCompanyName ||
                            supplier.registered_company_name ||
                            "Company"}{" "}
                          {" / "}
                          {categoryText || "Category not set"}
                        </p>
                      </div>
                      <Link
                        to="/supplier/$supplierId"
                        params={{ supplierId }}
                        search={{ module: "manager" } as any}
                        className="text-xs font-bold text-primary hover:underline"
                      >
                        View profile
                      </Link>
                    </div>
                    <div className="mt-4 flex flex-wrap justify-end gap-2">
                      <Button
                        variant="outline"
                        className="rounded-xl border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700 dark:border-red-900/50 dark:hover:bg-red-950/30"
                        disabled={busyKey === `supplier-${supplierId}`}
                        onClick={() => handleOpenReject(supplier, "supplier")}
                      >
                        <XCircle className="size-4" /> Reject
                      </Button>
                      <Button
                        className="rounded-xl"
                        disabled={busyKey === `supplier-${supplierId}`}
                        onClick={() => updateSupplier(supplier, "Active")}
                      >
                        <CheckCircle2 className="size-4" /> Approve Supplier
                      </Button>
                    </div>
                  </div>
                );
              })}
            </ApprovalQueue>
          </div>

          {/* Recent Requests Section in Table Format below Supplier Onboarding Approvals */}
          <RecentRequestsTable requests={materialRequests} onViewDetails={setDetailRequest} />
        </div>
      )}

      <RequestDetails request={detailRequest} onClose={() => setDetailRequest(null)} />
      {/* Rejection Reason Modal */}
      <Dialog
        open={rejectDialog.open}
        onOpenChange={(open) => !open && setRejectDialog((prev) => ({ ...prev, open: false }))}
      >
        <DialogContent className="gap-0 overflow-hidden rounded-2xl border-[#DCE6F3] bg-white p-0 shadow-2xl sm:max-w-lg [&>button]:right-5 [&>button]:top-5 [&>button]:text-white [&>button]:opacity-80 [&>button:hover]:bg-white/10 [&>button:hover]:opacity-100">
          <DialogHeader className="bg-[#0B2A55] px-6 py-5 pr-14 text-left">
            <div className="mb-1 flex items-center gap-3">
              <div className="grid size-10 place-items-center rounded-xl border border-red-300/30 bg-red-400/15 text-red-200">
                <AlertCircle className="size-5" />
              </div>
              <DialogTitle className="text-lg font-bold text-white">
                {rejectDialog.type === "material_request"
                  ? "Reject Material Request"
                  : "Reject Supplier Onboarding"}
              </DialogTitle>
            </div>
            <DialogDescription className="pl-[52px] text-xs leading-5 text-blue-100/80">
              {rejectDialog.type === "material_request" ? (
                <>
                  Specify why request{" "}
                  <strong className="font-mono text-white">{requestIdOf(rejectDialog.item)}</strong>{" "}
                  is being rejected. The requester will be notified of this reason.
                </>
              ) : (
                <>
                  Specify why supplier{" "}
                  <strong className="text-white">
                    {rejectDialog.item?.supplierName ||
                      rejectDialog.item?.supplier_name ||
                      "Supplier"}
                  </strong>{" "}
                  is being rejected.
                </>
              )}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5 px-6 py-5">
            <div className="space-y-2">
              <Label
                htmlFor="rejection-reason"
                className="text-xs font-bold uppercase tracking-wider text-[#526580]"
              >
                Rejection Reason <span className="text-red-500">*</span>
              </Label>
              <Textarea
                id="rejection-reason"
                placeholder="Enter detailed reason for rejection..."
                value={rejectDialog.reason}
                onChange={(e) => setRejectDialog((prev) => ({ ...prev, reason: e.target.value }))}
                rows={3}
                className="resize-none rounded-xl border-[#DCE6F3] bg-[#F8FAFD] text-sm focus-visible:border-[#0866FF] focus-visible:ring-[#0866FF]/20"
                required
              />
            </div>

            {/* Quick Reason Chips */}
            <div className="space-y-2">
              <span className="text-xs font-semibold text-[#526580]">Quick reasons:</span>
              <div className="flex flex-wrap gap-1.5">
                {(rejectDialog.type === "material_request"
                  ? [
                      "Budget limit exceeded",
                      "Invalid specification",
                      "Duplicate request",
                      "Inventory already in stock",
                      "Missing authorization",
                    ]
                  : [
                      "Incomplete compliance documents",
                      "Failed quality check",
                      "Duplicate vendor profile",
                      "Invalid GST/tax credentials",
                    ]
                ).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() =>
                      setRejectDialog((prev) => ({
                        ...prev,
                        reason: prev.reason ? `${prev.reason}; ${preset}` : preset,
                      }))
                    }
                    className="rounded-lg border border-[#DCE6F3] bg-[#F5F8FF] px-2.5 py-1.5 text-[11px] font-semibold text-[#526580] transition hover:border-[#0866FF]/40 hover:bg-[#EBF3FF] hover:text-[#0866FF]"
                  >
                    + {preset}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <DialogFooter className="flex flex-col-reverse gap-2 border-t border-[#DCE6F3] bg-[#F8FAFD] px-6 py-4 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              className="rounded-xl border-[#DCE6F3] bg-white text-[#101D3A] hover:bg-[#F5F8FF]"
              onClick={() => setRejectDialog((prev) => ({ ...prev, open: false }))}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              className="gap-1.5 rounded-xl bg-[#E5484D] font-bold text-white hover:bg-[#CC3F44]"
              disabled={!rejectDialog.reason.trim() || !!busyKey}
              onClick={handleConfirmReject}
            >
              <XCircle className="size-4" />
              Confirm Rejection
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}

function RequestDetails({ request, onClose }: { request: any; onClose: () => void }) {
  const [detail, setDetail] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setDetail(null);
    setFailed(false);
    if (!request) return;
    let cancelled = false;
    setLoading(true);
    api.getMaterialRequest(String(request.id || request.requestId))
      .then((data) => { if (!cancelled) setDetail(data); })
      .catch(() => { if (!cancelled) setFailed(true); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [request]);
  const data = detail || request;
  const items = Array.isArray(data?.items) ? data.items : [];
  const history = data?.approvalHistory || data?.approval_history || [];
  return (
    <Dialog open={!!request} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden rounded-2xl border-[#DCE6F3] bg-white p-0 shadow-2xl sm:max-w-3xl [&>button]:right-5 [&>button]:top-5 [&>button]:text-white [&>button]:opacity-80 [&>button:hover]:bg-white/10 [&>button:hover]:opacity-100">
        <DialogHeader className="shrink-0 bg-[#0B2A55] px-6 py-5 pr-14 text-left">
          <div className="flex items-center gap-3">
            <div className="grid size-10 shrink-0 place-items-center rounded-xl border border-white/20 bg-white/10 text-blue-100"><ClipboardList className="size-5" /></div>
            <div className="min-w-0">
              <DialogTitle className="break-words text-lg font-extrabold text-white">{data?.requestNumber || data?.request_number || data?.number || "Request details"}</DialogTitle>
              <DialogDescription className="mt-1 text-xs text-blue-100/80">Material request information &amp; approval history</DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto bg-[#F8FAFD] px-4 py-5 sm:px-6">
        {loading && <p role="status" className="text-sm text-muted-foreground">Loading full request details…</p>}
        {failed && <p role="alert" className="text-sm text-amber-700">Could not load full details. Showing the available request information.</p>}
        {data && <>
          <div className="flex items-center justify-between gap-3"><h3 className="text-xs font-bold uppercase tracking-wider text-[#526580]">Request overview</h3><StatusBadge status={data.status || "Unknown"} /></div>
          <dl className="grid grid-cols-1 gap-4 rounded-xl border border-[#DCE6F3] bg-white p-4 text-sm sm:grid-cols-2 sm:p-5 [&_dt]:mb-1 [&_dt]:text-[11px] [&_dt]:font-bold [&_dt]:uppercase [&_dt]:tracking-wide [&_dt]:text-[#526580] [&_dd]:text-[#101D3A]">
            {[
              ["Warehouse", data.warehouseName || data.warehouse_name || data.warehouseId || data.warehouse_id],
              ["Department", data.department || data.departmentName || data.department_name],
              ["Requested by", data.requestedBy || data.requested_by || data.createdBy || data.created_by],
              ["Required date", formatDate(data.requiredDate || data.required_date)],
              ["Priority", data.priority],
              ["Remarks", data.remarks || data.rejection_reason],
            ].map(([label, value]) => <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="whitespace-pre-wrap break-words font-medium">{value || "—"}</dd></div>)}
          </dl>
          <h3 className="flex items-center gap-2 text-sm font-bold text-[#101D3A]"><PackageCheck className="size-4 text-[#0866FF]" />Requested materials <span className="rounded-full bg-[#EBF3FF] px-2 py-0.5 text-xs text-[#0866FF]">{items.length}</span></h3>
          {items.length ? <div className="overflow-x-auto rounded-xl border border-[#DCE6F3] bg-white"><table className="w-full text-left text-sm [&_th]:bg-[#0B2A55] [&_th]:px-4 [&_th]:py-3 [&_th]:text-[11px] [&_th]:font-bold [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-white [&_td]:border-[#DCE6F3] [&_td]:px-4 [&_td]:py-3 [&_td]:text-[#101D3A] [&_tbody_tr]:bg-white [&_tbody_tr:nth-child(even)]:bg-[#F5F8FF]">
            <thead><tr><th className="p-2">Material</th><th className="p-2">Code</th><th className="p-2">Quantity</th><th className="p-2">Unit</th></tr></thead>
            <tbody>{items.map((item: any, index: number) => <tr key={item.id || index} className="border-t"><td className="p-2">{item.materialName || item.material_name || "—"}</td><td className="p-2">{item.materialCode || item.material_code || "—"}</td><td className="p-2">{item.quantity ?? "—"}</td><td className="p-2">{item.uom || "—"}</td></tr>)}</tbody>
          </table></div> : <p className="text-sm text-muted-foreground">No material line items are recorded for this request.</p>}
          <h3 className="flex items-center gap-2 text-sm font-bold text-[#101D3A]"><CheckCircle2 className="size-4 text-[#0866FF]" />Approval history</h3>
          <div className="space-y-3 [&>div]:rounded-xl [&>div]:border-[#DCE6F3] [&>div]:bg-white [&>div]:p-4 [&>div]:text-[#101D3A] [&>div>p:first-child]:text-[#0B2A55] [&>div>p:last-child]:mt-1 [&>div>p:last-child]:text-xs [&>div>p:last-child]:text-[#526580]">
          {Array.isArray(history) && history.length ? history.map((entry: any, index: number) => <div key={index} className="rounded-lg border p-3 text-sm"><p className="font-semibold">{entry.status} · {entry.actor || entry.approved_by || "—"}</p><p>{entry.comments || "—"}</p><p className="text-muted-foreground">{formatDate(entry.timestamp || entry.created_at)}</p></div>) : <p className="text-sm text-muted-foreground">No approval history recorded.</p>}
          </div>
        </>}
        </div>
        <DialogFooter className="shrink-0 border-t border-[#DCE6F3] bg-white px-6 py-4"><Button className="rounded-xl bg-[#0866FF] px-6 font-bold text-white hover:bg-[#0054D6]" onClick={onClose}>Close</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RequestCard({ request, children, onViewDetails }: any) {
  const id = String(request?.id || request?.requestId || "");
  const requestNumber =
    request?.requestNumber ||
    request?.request_number ||
    request?.number ||
    (id ? `Request ${id.slice(0, 8)}` : "Material Request");
  const warehouse =
    request?.warehouseId ||
    request?.warehouse_id ||
    request?.warehouseName ||
    request?.warehouse_name ||
    "Warehouse";
  const department =
    request?.department || request?.departmentName || request?.department_name || "Department";
  const items = Array.isArray(request?.items) ? request.items : [];

  const isRejected = (request?.status || "").toUpperCase() === "REJECTED";
  const history = Array.isArray(request?.approval_history) ? request.approval_history : [];
  const rejectedHistory = history.filter((h: any) => (h.status || "").toUpperCase() === "REJECTED");
  const lastRejection = rejectedHistory[rejectedHistory.length - 1];
  const rejectionComment = lastRejection?.comments || request?.remarks || request?.rejection_reason;

  return (
    <div className="rounded-xl border border-border/60 bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-mono text-sm font-black">{requestNumber}</p>
            <StatusBadge status={request?.status || "Unknown"} />
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {warehouse} {" / "}
            {department} {" / "} {items.length} item(s)
          </p>
        </div>
        <button
          type="button"
          onClick={() => onViewDetails(request)}
          className="text-xs font-bold text-primary hover:underline"
        >
          View details
        </button>
      </div>

      {isRejected && rejectionComment && (
        <div className="mt-3 rounded-lg border border-red-200 bg-red-50/70 p-2.5 text-xs text-red-800 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
          <span className="font-bold flex items-center gap-1.5 mb-0.5">
            <XCircle className="size-3.5 text-red-600" />
            Rejection Reason:
          </span>
          <p className="italic">{rejectionComment}</p>
        </div>
      )}

      {children}
    </div>
  );
}

function MetricCard({ title, value, icon: Icon, tone = "blue" }: any) {
  const tones: Record<string, "primary" | "warning" | "success" | "danger"> = {
    blue: "primary", amber: "warning", green: "success", red: "danger",
  };
  return <StatCard label={title} value={String(value ?? 0)} icon={Icon} tone={tones[tone] || "primary"} compact />;
}

function ApprovalQueue({ title, emptyText, children }: any) {
  const isEmpty = Children.count(children) === 0;
  return (
    <Card className="border-border/40 shadow-soft">
      <CardHeader>
        <CardTitle className="text-base font-bold tracking-tight">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        {isEmpty ? (
          <div className="flex h-40 items-center justify-center rounded-xl border border-dashed border-border/60 bg-muted/20 px-6 text-center text-sm text-muted-foreground">
            {emptyText}
          </div>
        ) : (
          <div className="space-y-3">{children}</div>
        )}
      </CardContent>
    </Card>
  );
}

function formatDate(dateValue: any) {
  if (!dateValue) return "—";
  try {
    const d = new Date(dateValue);
    if (isNaN(d.getTime())) return String(dateValue);
    return d.toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  } catch {
    return String(dateValue);
  }
}

function RecentRequestsTable({ requests, onViewDetails }: { requests: any[]; onViewDetails: (request: any) => void }) {
  const [filterQuery, setFilterQuery] = useState("");
  const [showAll, setShowAll] = useState(false);

  const filtered = useMemo(() => {
    const sorted = [...requests].sort((a, b) => new Date(b.updatedAt || b.updated_at || b.createdAt || b.created_at || 0).getTime() - new Date(a.updatedAt || a.updated_at || a.createdAt || a.created_at || 0).getTime());
    const visible = showAll || filterQuery.trim() ? sorted : sorted.slice(0, 8);
    if (!filterQuery.trim()) return visible;
    const q = filterQuery.toLowerCase();
    return visible.filter((r) => {
      const num = String(
        r?.requestNumber || r?.request_number || r?.number || r?.id || "",
      ).toLowerCase();
      const wh = String(
        r?.warehouseId || r?.warehouse_id || r?.warehouseName || r?.warehouse_name || "",
      ).toLowerCase();
      const dept = String(
        r?.department || r?.departmentName || r?.department_name || "",
      ).toLowerCase();
      const by = String(
        r?.requestedBy || r?.requested_by || r?.createdBy || r?.created_by || "",
      ).toLowerCase();
      const status = String(r?.status || "").toLowerCase();
      return (
        num.includes(q) ||
        wh.includes(q) ||
        dept.includes(q) ||
        by.includes(q) ||
        status.includes(q)
      );
    });
  }, [requests, filterQuery, showAll]);

  return (
    <Card className="border-border/40 shadow-soft overflow-hidden">
      <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-border/40 px-6 py-4">
        <div>
          <div className="flex items-center gap-2.5">
            <CardTitle className="text-base font-bold tracking-tight">Recent Requests</CardTitle>
            <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">
              {requests.length} requests
            </span>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Overview of recently submitted, approved, or rejected material requests
          </p>
        </div>

        <div className="flex items-center gap-3">
          <input
            type="text"
            placeholder="Search recent requests..."
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
            className="h-8 rounded-lg border border-border/60 bg-muted/30 px-3 text-xs focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary w-48 sm:w-60"
          />
          <button
            type="button"
            onClick={() => setShowAll((value) => !value)}
            className="text-xs font-bold text-primary hover:underline flex items-center gap-1 shrink-0"
          >
            {showAll ? "Show recent requests" : "View all requests"}
          </button>
        </div>
      </CardHeader>
      <CardContent className="p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm border-collapse">
            <thead className="bg-muted/50 border-b border-border/60 text-[11px] uppercase tracking-wider font-bold text-muted-foreground">
              <tr>
                <th className="px-5 py-3.5">Request #</th>
                <th className="px-4 py-3.5">Warehouse / Dept</th>
                <th className="px-4 py-3.5 text-center">Items</th>
                <th className="px-4 py-3.5">Requested By</th>
                <th className="px-4 py-3.5">Date</th>
                <th className="px-4 py-3.5">Status</th>
                <th className="px-4 py-3.5">Rejection / Remarks</th>
                <th className="px-5 py-3.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/40">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-muted-foreground">
                    <ClipboardList className="mx-auto size-9 opacity-30 mb-2" />
                    <p className="font-semibold text-sm">
                      {filterQuery ? "No matching requests found" : "No material requests found"}
                    </p>
                    <p className="text-xs mt-0.5">
                      {filterQuery
                        ? "Try clearing your search query."
                        : "Recent requests will appear here once submitted."}
                    </p>
                  </td>
                </tr>
              ) : (
                filtered.map((request) => {
                  const id = String(request?.id || request?.requestId || "");
                  const requestNumber =
                    request?.requestNumber ||
                    request?.request_number ||
                    request?.number ||
                    (id ? `REQ-${id.slice(0, 8)}` : "Material Request");
                  const warehouse =
                    request?.warehouseId ||
                    request?.warehouse_id ||
                    request?.warehouseName ||
                    request?.warehouse_name ||
                    "—";
                  const department =
                    request?.department ||
                    request?.departmentName ||
                    request?.department_name ||
                    "—";
                  const items = Array.isArray(request?.items) ? request.items : [];
                  const requestedBy =
                    request?.requestedBy ||
                    request?.requested_by ||
                    request?.createdBy ||
                    request?.created_by ||
                    "—";
                  const dateVal =
                    request?.requestedDate ||
                    request?.requested_date ||
                    request?.updatedAt ||
                    request?.updated_at ||
                    request?.createdAt ||
                    request?.created_at;

                  const isRejected = (request?.status || "").toUpperCase() === "REJECTED";
                  const history = Array.isArray(request?.approval_history)
                    ? request.approval_history
                    : [];
                  const rejectedHistory = history.filter(
                    (h: any) => (h.status || "").toUpperCase() === "REJECTED",
                  );
                  const lastRejection = rejectedHistory[rejectedHistory.length - 1];
                  const rejectionComment =
                    lastRejection?.comments || request?.remarks || request?.rejection_reason;

                  return (
                    <tr key={id || requestNumber} className="hover:bg-muted/30 transition-colors">
                      <td className="px-5 py-3.5">
                        <span className="font-mono text-xs font-bold text-primary">
                          {requestNumber}
                        </span>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="font-medium text-foreground text-xs">{warehouse}</div>
                        <div className="text-[11px] text-muted-foreground">{department}</div>
                      </td>
                      <td className="px-4 py-3.5 text-center">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-muted text-foreground">
                          {items.length} item{items.length === 1 ? "" : "s"}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-foreground font-medium">
                        {requestedBy}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-muted-foreground whitespace-nowrap">
                        {formatDate(dateVal)}
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge status={request?.status || "Unknown"} />
                      </td>
                      <td className="px-4 py-3.5 max-w-xs">
                        {isRejected && rejectionComment ? (
                          <div className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50/80 px-2.5 py-1 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300 font-medium">
                            <XCircle className="size-3.5 shrink-0 text-red-600" />
                            <span className="truncate max-w-[200px]" title={rejectionComment}>
                              {rejectionComment}
                            </span>
                          </div>
                        ) : request?.remarks ? (
                          <span
                            className="text-xs text-muted-foreground truncate block max-w-[200px]"
                            title={request.remarks}
                          >
                            {request.remarks}
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground/60">—</span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onViewDetails(request)}
                          className="inline-flex items-center text-xs font-semibold text-primary hover:underline gap-1"
                        >
                          View details
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}
