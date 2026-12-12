import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  FileCheck2,
  Clock,
  CheckCircle2,
  XCircle,
  TrendingUp,
  TrendingDown,
  ArrowRight,
  ShieldCheck,
  CreditCard,
  Building2,
  Calendar,
  Loader2,
  Table as TableIcon,
} from "lucide-react";
import { AppShell, StatusBadge } from "@/components/wms/app-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/api-client";
import { toast } from "sonner";
import financeDashboardBanner from "@/assets/finance-dashboard-banner.png";
import { cn } from "@/lib/utils";
import { requireRole } from "@/lib/auth-utils";

export const Route = createFileRoute("/finance-dashboard")({
  beforeLoad: () => requireRole("FINANCE"),
  component: FinanceDashboard,
});

function FinanceDashboard() {
  const formatCurrency = (value: number) =>
    `₹${value.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const getOrderTotal = (po: any) =>
    Number(
      po.quotation?.totalAmount ??
        po.quotation?.total_amount ??
        po.totalAmount ??
        po.total_amount ??
        0,
    );
  const [stats, setStats] = useState({
    pending: 0,
    approved: 0,
    rejected: 0,
    totalValue: 0,
  });
  const [approvals, setApprovals] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const loadData = async (quiet = false) => {
    try {
      if (!quiet) setLoading(true);
      const allPos = await api.getPurchaseOrders();

      const pending = allPos.filter((p: any) => p.status === "PENDING_FINANCE");
      const approvedStatuses = new Set(["APPROVED", "SENT", "ACKNOWLEDGED", "DISPATCHED", "SHIPPED", "RECEIVED"]);
      const approved = allPos.filter((p: any) => approvedStatuses.has(String(p.status || "").toUpperCase()));
      const rejected = allPos.filter((p: any) => p.status === "REJECTED");
      const totalValue = approved.reduce((sum: number, p: any) => sum + getOrderTotal(p), 0);

      setStats({
        pending: pending.length,
        approved: approved.length,
        rejected: rejected.length,
        totalValue,
      });

      setApprovals(pending);
    } catch (e) {
      if (!quiet) toast.error("Failed to load dashboard data");
    } finally {
      if (!quiet) setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    const interval = setInterval(() => loadData(true), 10000);
    return () => clearInterval(interval);
  }, []);

  // Group pending by RFQ
  const groupedByRfq = approvals.reduce((acc: any, po: any) => {
    const rfqId = po.rfqId || "no-rfq";
    if (!acc[rfqId]) acc[rfqId] = [];
    acc[rfqId].push(po);
    return acc;
  }, {});

  return (
    <AppShell title="" mainClassName="bg-[#F5F8FF]">
      <section aria-labelledby="finance-dashboard-title" className="relative isolate mb-6 overflow-hidden rounded-2xl border border-[#102D57] bg-gradient-to-r from-[#071D3B] via-[#0B2A59] to-[#0866FF] shadow-lg shadow-[#071D3B]/20">
        <div className="pointer-events-none absolute -left-20 -top-24 h-56 w-80 rounded-full bg-[#00D4FF]/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-20 right-1/3 h-48 w-72 rounded-full bg-[#0866FF]/30 blur-2xl" />
        <div className="relative z-10 grid gap-4 px-6 py-6 sm:px-8 xl:grid-cols-[minmax(0,1fr)_300px] xl:items-center">
          <div className="text-white">
            <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.14em] text-[#00D4FF]">
              <span aria-hidden="true" className="h-5 w-1 shrink-0 rounded-full bg-[#00D4FF] shadow-[0_0_10px_3px_rgba(0,212,255,0.9)] motion-safe:animate-pulse" />
              Finance Workspace
            </div>
            <div className="flex items-center gap-4">
              <span className="hidden size-14 shrink-0 place-items-center rounded-2xl border border-white/20 bg-white/10 shadow-md backdrop-blur-md sm:grid">
                <CreditCard className="size-7 text-[#00D4FF]" />
              </span>
              <div>
                <h1 id="finance-dashboard-title" className="text-3xl font-extrabold leading-tight tracking-tight text-white sm:text-4xl lg:text-[38px]">Finance Management</h1>
                <p className="mt-2 max-w-2xl text-sm font-medium leading-relaxed text-[#DCE6F3]/90 sm:text-base">
                  Review procurement financial authorizations, approve purchase orders, and track authorized spend in one centralized workspace.
                </p>
              </div>
            </div>
            <div className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-sm font-semibold text-white/95">
              <span className="flex items-center gap-2"><CheckCircle2 className="size-4 text-[#00D4FF]" /> Smarter Approvals</span>
              <span className="flex items-center gap-2"><ShieldCheck className="size-4 text-[#00D4FF]" /> Better Financial Control</span>
              <span className="flex items-center gap-2"><TrendingUp className="size-4 text-[#00D4FF]" /> Clear Spend Visibility</span>
            </div>
          </div>
          <img
            src={financeDashboardBanner}
            alt="Finance workspace with invoices, payment dashboard, and financial reporting checklist"
            className="pointer-events-none mx-auto max-h-[200px] w-full max-w-[280px] object-contain xl:justify-self-end"
            style={{
              maskImage: "linear-gradient(to right, transparent, black 4%, black 96%, transparent), linear-gradient(to bottom, transparent, black 4%, black 96%, transparent)",
              WebkitMaskImage: "linear-gradient(to right, transparent, black 4%, black 96%, transparent), linear-gradient(to bottom, transparent, black 4%, black 96%, transparent)",
              maskComposite: "intersect",
              WebkitMaskComposite: "source-in",
            }}
          />
          <div className="flex justify-end xl:col-span-2">
            <Button asChild className="h-[46px] rounded-xl border border-white bg-white px-6 font-bold text-[#071D3B] shadow-lg shadow-black/15 hover:bg-[#E8F2FF] hover:text-[#071D3B]">
              <Link to="/finance/approvals"><FileCheck2 className="size-4" /> Pending Approvals</Link>
            </Button>
          </div>
        </div>
      </section>
      <section aria-labelledby="finance-overview" className="mb-6 space-y-3">
        <h2 id="finance-overview" className="text-lg font-bold text-[#101D3A]">
          Finance overview
        </h2>
        <div className="grid auto-rows-fr gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatsCard
            title="Pending Approval"
            value={stats.pending}
            icon={Clock}
            color="text-warning"
            bg="bg-warning-soft/20"
            to="/finance/approvals"
          />
          <StatsCard
            title="Total Approved"
            value={stats.approved}
            icon={CheckCircle2}
            color="text-success"
            bg="bg-success-soft/20"
            to="/procurement/purchase-orders"
          />
          <StatsCard
            title="Rejected"
            value={stats.rejected}
            icon={XCircle}
            color="text-destructive"
            bg="bg-destructive-soft/20"
            to="/procurement/purchase-orders"
          />
          <StatsCard
            title="Authorized Spend"
            value={formatCurrency(stats.totalValue)}
            icon={TrendingUp}
            color="text-primary"
            bg="bg-primary-soft/20"
            to="/procurement/purchase-orders"
          />
        </div>
      </section>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        {/* Approval Queue */}
        <div className="min-w-0">
          <Card className="gap-0 rounded-2xl border-[#DCE6F3] bg-white py-0 shadow-xs">
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 rounded-t-2xl border-b border-[#DCE6F3] bg-[#F5F8FF] px-5 py-4">
              <div>
                <CardTitle className="text-lg font-bold tracking-tight">
                  Priority Approvals
                </CardTitle>
                <p className="text-sm text-muted-foreground">
                  Purchase orders awaiting your signature
                </p>
              </div>
              <Button variant="ghost" size="sm" className="rounded-xl text-primary" asChild>
                <Link to="/finance/approvals">
                  View All <ArrowRight className="ml-2 size-4" />
                </Link>
              </Button>
            </CardHeader>
            <CardContent className="p-5">
              {loading ? (
                <div className="flex h-48 items-center justify-center">
                  <Loader2 className="size-8 animate-spin text-primary" />
                </div>
              ) : Object.keys(groupedByRfq).length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-center bg-muted/10 rounded-2xl border-dashed border-2">
                  <ShieldCheck className="size-10 text-muted-foreground/30 mb-2" />
                  <p className="text-sm font-medium text-muted-foreground">Your queue is clear</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {Object.entries(groupedByRfq).map(
                    ([rfqId, rfqApprovals]: [string, any], index) => (
                      <Link
                        key={rfqId}
                        to="/finance/approvals"
                        className="flex flex-col gap-4 rounded-xl border border-[#DCE6F3] bg-white p-4 transition-colors hover:border-primary/40 hover:bg-[#F5F8FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="flex items-center gap-4">
                          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#EBF3FF] text-primary">
                            <TableIcon className="size-5" />
                          </div>
                          <div>
                            <p className="text-sm font-bold uppercase tracking-tight">
                              {rfqId === "no-rfq"
                                ? "Direct Purchase Orders"
                                : `RFQ: ${rfqApprovals[0]?.rfqNumber || `RFQ-${String(index + 1).padStart(4, "0")}`}`}
                            </p>
                            <p className="text-[11px] text-muted-foreground">
                              {rfqApprovals.length} Proposal(s) awaiting signature ·{" "}
                              {rfqApprovals
                                .map((p: any) => p.supplier_name || p.supplierName || "Supplier")
                                .join(", ")}
                            </p>
                          </div>
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 sm:text-right">
                          <div>
                            <p className="text-sm font-black text-primary">
                              ₹
                              {rfqApprovals
                                .reduce((sum: number, po: any) => sum + getOrderTotal(po), 0)
                                .toLocaleString("en-IN", {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                })}
                            </p>
                            <p className="text-[10px] text-muted-foreground uppercase font-bold tracking-widest">
                              Total Value
                            </p>
                          </div>
                          <span className="rounded-xl border border-[#CBE0FC] bg-[#EBF3FF] px-3 py-2 text-xs font-semibold text-[#0866FF]">
                            View Approvals
                          </span>
                        </div>
                      </Link>
                    ),
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Finance Policy */}
        <Card className="gap-0 rounded-2xl border-[#DCE6F3] bg-white py-0 shadow-xs">
          <CardHeader className="rounded-t-2xl border-b border-[#DCE6F3] bg-[#F5F8FF] px-5 py-4">
            <CardTitle className="text-lg font-bold tracking-tight">Finance Controls</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 p-5">
            <PolicyItem
              title="Budget Threshold"
              desc="PO above ₹5.0L requires secondary CFO approval."
              status="Enforced"
            />
            <PolicyItem
              title="Vendor Compliance"
              desc="GST validation is mandatory for all active suppliers."
              status="Enforced"
            />
            <div className="p-4 rounded-2xl bg-primary/5 border border-primary/10">
              <h4 className="text-xs font-black uppercase text-primary mb-2">Quick Actions</h4>
              <div className="grid gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  className="w-full justify-start text-[11px] h-8 rounded-lg font-bold"
                >
                  <Building2 className="size-3.5 mr-2" /> Vendor Payment Terms
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="w-full justify-start text-[11px] h-8 rounded-lg font-bold"
                >
                  <Calendar className="size-3.5 mr-2" /> Monthly Spend Report
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}

function StatsCard({ title, value, icon: Icon, color, bg, to }: any) {
  const content = (
    <CardContent className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
            {title}
          </p>
          <p className={cn("mt-2 text-3xl font-extrabold tabular-nums tracking-tight", color)}>
            {value}
          </p>
        </div>
        <div className={cn("size-12 rounded-2xl flex items-center justify-center", bg, color)}>
          <Icon className="size-6" />
        </div>
      </div>
    </CardContent>
  );

  return (
    <Card
      className={cn(
        "h-full rounded-2xl border-[#DCE6F3] bg-white py-0 shadow-xs transition-shadow",
        to && "hover:border-primary/30 hover:shadow-glow cursor-pointer",
      )}
    >
      {to ? <Link to={to}>{content}</Link> : content}
    </Card>
  );
}

function PolicyItem({ title, desc, status }: any) {
  return (
    <div className="space-y-2 rounded-xl border border-[#DCE6F3] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-bold text-foreground">{title}</p>
        <span className="text-[9px] font-black uppercase bg-success-soft/20 text-success px-1.5 py-0.5 rounded border border-success/20">
          {status}
        </span>
      </div>
      <p className="text-[11px] text-muted-foreground leading-relaxed">{desc}</p>
    </div>
  );
}
