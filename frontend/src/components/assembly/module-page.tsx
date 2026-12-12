import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { CheckCircle2, Clipboard, ClipboardList, Download, GitFork, Loader2, MoreHorizontal, QrCode, RefreshCw, Search } from "lucide-react";
import QRCode from "qrcode";
import { toast } from "sonner";

import { AppShell } from "@/components/wms/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { GenealogyModal } from "@/components/assembly/genealogy-modal";
import { StatCard } from "@/components/wms/primitives";
import { api } from "@/lib/api-client";

const sectionInfo: Record<string, { title: string; subtitle: string }> = {
  "material-requirements": { title: "Material Requirements", subtitle: "Required components, availability, and shortages by assembly order" },
  "material-reservations": { title: "Material Reservations", subtitle: "Stock protected for released assembly orders" },
  "material-issues": { title: "Material Issues", subtitle: "Warehouse material handoffs to the assembly area" },
  "work-orders": { title: "Work Orders", subtitle: "Assembly execution, steps, targets, and team assignments" },
  "assembly-progress": { title: "Assembly Progress", subtitle: "Target, completed, remaining, and current progress" },
  "material-consumption": { title: "Material Consumption", subtitle: "Planned versus actual component consumption and variance" },
  "scrap-wastage": { title: "Scrap / Wastage", subtitle: "Damaged material, reasons, responsibility, and approvals" },
  "quality-inspection": { title: "Quality Inspection", subtitle: "Finished assembly inspection results and reconciliation" },
  rework: { title: "Rework", subtitle: "Quality failures returned to assembly teams for correction" },
  "finished-goods": { title: "Finished Goods", subtitle: "Quality-approved products transferred into Finished Goods Store inventory" },
};

function badgeTone(value: string) {
  const normalized = value.toUpperCase();
  if (["AVAILABLE", "ISSUED", "COMPLETED", "PASSED", "APPROVED", "CLOSED", "ON_TARGET"].includes(normalized)) return "bg-emerald-100 text-emerald-700";
  if (["FAILED", "SHORTAGE", "OVER_CONSUMPTION", "REJECTED"].includes(normalized)) return "bg-red-100 text-red-700";
  if (["PENDING", "PENDING_INSPECTION", "PENDING_APPROVAL", "PUTAWAY_PENDING", "REWORK_REQUIRED", "ON_HOLD"].includes(normalized)) return "bg-amber-100 text-amber-700";
  return "bg-blue-100 text-blue-700";
}

function assemblyColumnWidth(key: string) {
  const normalized = key.toLowerCase();
  if (normalized.includes("qr")) return "260px";
  if (normalized.includes("product")) return "140px";
  if (normalized.includes("quantity")) return "110px";
  if (normalized.includes("store")) return "150px";
  if (normalized.includes("location")) return "170px";
  if (normalized.includes("order")) return "150px";
  if (normalized.includes("status")) return "140px";
  if (normalized.includes("posted") || normalized.includes("date")) return "165px";
  return "150px";
}

export function AssemblyModulePage({ section }: { section: string }) {
  const info = sectionInfo[section] || { title: "Assembly Module", subtitle: "Assembly operational module" };
  const [data, setData] = useState<any>();
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [selectedGenealogyId, setSelectedGenealogyId] = useState<string | null>(null);
  const [genealogyOpen, setGenealogyOpen] = useState(false);
  const [qrPreview, setQrPreview] = useState<{ value: string; image: string; row: any } | null>(null);

  const load = useCallback(async () => {
    try { setData(await api.getAssemblyModuleOverview(section)); }
    catch (error) { toast.error(`Unable to load ${info.title.toLowerCase()}`, { description: error instanceof Error ? error.message : undefined }); }
    finally { setLoading(false); }
  }, [info.title, section]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 10000);
    return () => window.clearInterval(timer);
  }, [load]);
  const rows = useMemo(() => (data?.rows || []).filter((row: any) => JSON.stringify(row).toLowerCase().includes(query.toLowerCase())), [data, query]);
  const columns = data?.columns || [];
  const isFinishedGoods = section === "finished-goods";
  const finishedGoodsWidth = (key: string) => ({ product: "21%", quantity: "9%", store: "14%", order_number: "13%", status: "13%", posted: "14%" } as Record<string, string>)[key] || "14%";
  const visibleColumns = columns.filter((column: any) => !(
    section === "finished-goods" && ["qr_code", "location"].includes(column.key)
  ));

  const openGenealogy = (item: any) => {
    const target = item.id || item.qr_code || item.serial_number || item.order_id || item.order || item.code || item.product;
    if (target) {
      setSelectedGenealogyId(target);
      setGenealogyOpen(true);
    }
  };

  const getFinishedGoodsQr = (row: any) => row.qr_code || row.qr || row.serial_number;

  const previewFinishedGoodsQr = async (row: any) => {
    const value = getFinishedGoodsQr(row);
    if (!value) { toast.error("No QR code is available for this finished good."); return; }
    const image = await QRCode.toDataURL(value, { width: 320, margin: 2, errorCorrectionLevel: "H" });
    setQrPreview({ value, image, row });
  };

  const copyFinishedGoodsQr = async (row: any) => {
    const value = getFinishedGoodsQr(row);
    if (!value) { toast.error("No QR code is available for this finished good."); return; }
    await navigator.clipboard.writeText(value);
    toast.success("Finished-goods QR copied");
  };

  const downloadFinishedGoodsQr = async (row: any) => {
    const value = getFinishedGoodsQr(row);
    if (!value) { toast.error("No QR code is available for this finished good."); return; }
    const image = await QRCode.toDataURL(value, { width: 640, margin: 3, errorCorrectionLevel: "H" });
    const link = document.createElement("a");
    link.href = image;
    link.download = `${row.product_code || row.code || "finished-good"}-${row.serial_number || "qr"}.png`;
    link.click();
  };

  return (
    <AppShell
      title={info.title}
      subtitle={info.subtitle}
      actions={
        <Button variant="outline" onClick={() => void load()}>
          <RefreshCw className="size-4 mr-1.5" />Refresh
        </Button>
      }
    >
      {loading ? (
        <div className="grid h-72 place-items-center">
          <Loader2 className="size-8 animate-spin text-primary" />
        </div>
      ) : (
        <>
          <div className={`mb-4 grid auto-rows-fr gap-4 sm:grid-cols-2 ${isFinishedGoods ? (["", "", "", "lg:grid-cols-3", "lg:grid-cols-4"][Math.min(4, 1 + (data?.status_summary || []).length)]) : "lg:grid-cols-4"}`}>
            <StatCard
              label="Total records"
              value={String(data?.total ?? data?.rows?.length ?? 0)}
              delta={isFinishedGoods ? "Finished goods units" : "Assembly orders"}
              icon={ClipboardList}
              tone="primary"
            />
            {(data?.status_summary || []).slice(0, 3).map((item: any) => {
              const status = String(item.status || "").toUpperCase();
              const completed = ["COMPLETED", "CLOSED", "PASSED", "APPROVED"].includes(status);
              const notStarted = ["NOT_STARTED", "OPEN", "DRAFT"].includes(status);
              return (
                <StatCard
                  key={item.status}
                  label={status.replaceAll("_", " ")}
                  value={String(item.count)}
                  delta={isFinishedGoods ? "Finished goods units" : completed ? "Orders completed" : notStarted ? "Waiting to start" : "Assembly orders"}
                  icon={completed ? CheckCircle2 : ClipboardList}
                  tone={completed ? "success" : notStarted ? "indigo" : "warning"}
                />
              );
            })}
          </div>

          <Card className="mb-4 rounded-2xl p-4 shadow-sm border">
            <div className="relative max-w-xl">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="pl-9 rounded-xl"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={`Search ${info.title.toLowerCase()}...`}
              />
            </div>
          </Card>

          <Card className="overflow-hidden rounded-2xl p-0 shadow-sm border">
            <div className="overflow-x-auto">
              <table className={`w-full ${isFinishedGoods ? "min-w-[1050px]" : section === "assembly-progress" ? "min-w-[700px]" : "min-w-[1455px]"} table-fixed text-left text-sm`}>
                <thead className="bg-muted/50">
                  <tr>
                    {visibleColumns.map((column: any) => (
                      <th
                        key={column.key}
                        style={{ width: isFinishedGoods ? finishedGoodsWidth(column.key) : section === "assembly-progress"
                          ? ({ order: "180px", product: "260px", status: "170px" } as Record<string, string>)[column.key] || "160px"
                          : assemblyColumnWidth(column.key) }}
                        className="px-3 py-3 text-[10px] font-black uppercase leading-tight tracking-wider text-muted-foreground"
                      >
                        {column.label}
                      </th>
                    ))}
                    <th style={isFinishedGoods ? { width: "16%" } : undefined} className={isFinishedGoods ? "px-3 py-3 text-right" : section === "assembly-progress" ? "w-[160px] px-3 py-3 text-right" : "w-[430px] px-3 py-3 text-right"}>Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {rows.length ? (
                    rows.map((row: any, index: number) => (
                      <tr
                        key={`${row.order_id || "row"}-${index}`}
                        className="hover:bg-muted/20 transition-colors"
                      >
                    {visibleColumns.map((column: any) => {
                          const value = row[column.key];
                          const isStatus = ["status", "result"].includes(column.key);
                          const isDate = ["date", "posted", "issued_at", "reserved_at"].includes(column.key);
                          return (
                            <td
                              key={column.key}
                              style={{ width: isFinishedGoods ? finishedGoodsWidth(column.key) : section === "assembly-progress"
                                ? ({ order: "180px", product: "260px", status: "170px" } as Record<string, string>)[column.key] || "160px"
                                : assemblyColumnWidth(column.key) }}
                              className="break-words align-middle px-3 py-3.5"
                            >
                              {isStatus ? (
                                <Badge className={`${badgeTone(String(value))} max-w-full rounded-lg text-[10px] leading-4`}>
                                  {String(value).replaceAll("_", " ")}
                                </Badge>
                              ) : isFinishedGoods && column.key === "product" ? (
                                <div className="space-y-1"><p className="text-sm font-bold text-[#101D3A]">{String(value || "—").replace(/\s*\([^)]*\)\s*$/, "")}</p><p className="font-mono text-[11px] text-[#526580]">{row.code || row.product_code || "—"}</p></div>
                              ) : isFinishedGoods && column.key === "quantity" ? (
                                <span className="whitespace-nowrap font-semibold tabular-nums">{String(value ?? "—").replace(/(\d+)\.0+(?=\s|$)/, "$1")}</span>
                              ) : isDate && value ? (
                                <span className="block text-xs leading-5"><span className="block">{new Date(value).toLocaleDateString()}</span><span className="text-muted-foreground">{new Date(value).toLocaleTimeString()}</span></span>
                              ) : (
                                <span className="font-medium text-foreground">
                                  {String(value ?? "—")}
                                </span>
                              )}
                            </td>
                          );
                        })}
                        <td className={`${isFinishedGoods ? "" : section === "assembly-progress" ? "w-[160px]" : "w-[430px]"} px-3 py-3.5 text-right align-middle`}>
                          {section === "finished-goods" && (
                            <div className="flex items-center justify-end gap-2">
                              <Button size="sm" variant="outline" className="h-8 rounded-lg border-blue-200 px-2 text-[11px] font-bold text-[#0866FF]" onClick={() => void previewFinishedGoodsQr(row)}>
                                <QrCode className="size-3.5 mr-1" /> View QR
                              </Button>
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild><Button size="icon" variant="outline" className="size-8 shrink-0 rounded-lg border-[#DCE6F3] bg-white" aria-label={`More actions for ${row.code || row.product || "finished good"}`}><MoreHorizontal className="size-4" /></Button></DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="min-w-44 rounded-xl border-[#DCE6F3] bg-white p-1.5 text-[#101D3A]">
                                  <DropdownMenuItem onSelect={() => void copyFinishedGoodsQr(row)}><Clipboard />Copy QR</DropdownMenuItem>
                                  <DropdownMenuItem onSelect={() => void downloadFinishedGoodsQr(row)}><Download />Download QR</DropdownMenuItem>
                                  <DropdownMenuItem onSelect={() => openGenealogy(row)}><GitFork />Genealogy</DropdownMenuItem>
                                  {row.order_id && <DropdownMenuItem asChild><Link to="/assembly-orders" search={{ q: row.order || row.assembly || "" } as any}><ClipboardList />Open Order</Link></DropdownMenuItem>}
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </div>
                          )}
                          {!isFinishedGoods && row.order_id && (
                            <Link
                              to="/assembly-orders"
                              search={{ q: row.order || row.assembly || "" } as any}
                              className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline"
                            >
                              <ClipboardList className="size-3.5" />
                              Open Order
                            </Link>
                          )}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td
                        colSpan={visibleColumns.length + 1}
                        className="px-4 py-16 text-center text-muted-foreground"
                      >
                        No records found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          <GenealogyModal
            identifier={selectedGenealogyId}
            open={genealogyOpen}
            onOpenChange={setGenealogyOpen}
          />
          <Dialog open={!!qrPreview} onOpenChange={(open) => !open && setQrPreview(null)}>
            <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden rounded-2xl border-[#DCE6F3] bg-white p-0 shadow-2xl sm:max-w-lg [&>button]:right-5 [&>button]:top-5 [&>button]:text-white [&>button]:opacity-80 [&>button:hover]:bg-white/10">
              <DialogHeader className="shrink-0 bg-[#0B2A55] px-5 py-5 pr-14 text-left sm:px-6 sm:pr-14">
                <DialogTitle className="flex items-center gap-3 text-lg font-extrabold text-white"><span className="grid size-10 shrink-0 place-items-center rounded-xl border border-white/20 bg-white/10"><QrCode className="size-5 text-blue-100" /></span>Finished Goods QR</DialogTitle>
                <DialogDescription className="mt-2 text-xs leading-5 text-blue-100/80">Scan this label during Finished Goods Store putaway.</DialogDescription>
              </DialogHeader>
              {qrPreview && (
                <>
                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto bg-[#F8FAFD] px-5 py-5 sm:px-6">
                  <div className="flex justify-center rounded-xl border border-[#DCE6F3] bg-white p-4"><img src={qrPreview.image} alt="Finished goods QR code" className="aspect-square w-full max-w-60 object-contain" /></div>
                  <dl className="grid grid-cols-2 gap-4 rounded-xl border border-[#DCE6F3] bg-white p-4 [&>div]:min-w-0 [&_dt]:text-[10px] [&_dt]:font-bold [&_dt]:uppercase [&_dt]:tracking-wide [&_dt]:text-[#526580] [&_dd]:mt-1 [&_dd]:break-words [&_dd]:text-xs [&_dd]:font-semibold [&_dd]:text-[#101D3A]">
                    <div><dt>Product</dt><dd>{String(qrPreview.row.product || "—").replace(/\s*\([^)]*\)\s*$/, "")}</dd></div>
                    <div><dt>Product code</dt><dd className="font-mono">{qrPreview.row.code || qrPreview.row.product_code || "—"}</dd></div>
                    <div><dt>Assembly order</dt><dd className="font-mono">{qrPreview.row.order_number || qrPreview.row.order || "—"}</dd></div>
                    <div><dt>Quantity</dt><dd>{String(qrPreview.row.quantity || "—").replace(/(\d+)\.0+(?=\s|$)/, "$1")}</dd></div>
                    <div className="col-span-2"><dt>Unit serial number</dt><dd className="font-mono">{qrPreview.row.serial_number || qrPreview.value.split("|").find((part) => part.startsWith("SN-")) || "—"}</dd></div>
                  </dl>
                  <details className="rounded-xl border border-[#DCE6F3] bg-white p-3"><summary className="cursor-pointer text-xs font-semibold text-[#526580]">View full QR data</summary><code className="mt-3 block max-h-32 overflow-y-auto whitespace-pre-wrap break-all font-mono text-[11px] leading-5 text-[#526580]">{qrPreview.value}</code></details>
                </div>
                <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-[#DCE6F3] bg-white px-5 py-4 sm:px-6">
                  <Button variant="outline" className="rounded-xl border-[#DCE6F3] text-xs font-semibold text-[#101D3A]" onClick={() => void navigator.clipboard.writeText(qrPreview.value).then(() => toast.success("Finished-goods QR copied")).catch(() => toast.error("Unable to copy QR"))}><Clipboard className="size-4" />Copy QR</Button>
                  <Button className="rounded-xl bg-[#0866FF] text-xs font-bold text-white hover:bg-[#0054D6]" onClick={() => void downloadFinishedGoodsQr(qrPreview.row)}><Download className="size-4" />Download PNG</Button>
                </div>
                </>
              )}
            </DialogContent>
          </Dialog>
        </>
      )}
    </AppShell>
  );
}

