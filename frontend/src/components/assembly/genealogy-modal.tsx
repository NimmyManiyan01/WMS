import { useEffect, useState } from "react";
import {
  Boxes,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Clock,
  ExternalLink,
  FileCheck2,
  FileText,
  Fingerprint,
  GitCommit,
  GitFork,
  Layers,
  Loader2,
  MapPin,
  Package,
  PackageCheck,
  QrCode as QrCodeIcon,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Store,
  Tag,
  Truck,
  User,
  Users,
} from "lucide-react";
import QRCode from "qrcode";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { api } from "@/lib/api-client";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

interface GenealogyModalProps {
  identifier: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function GenealogyModal({ identifier, open, onOpenChange }: GenealogyModalProps) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [unitQrDataUrls, setUnitQrDataUrls] = useState<Record<string, string>>({});
  const [expandedMaterial, setExpandedMaterial] = useState<string | null>(null);

  useEffect(() => {
    if (!identifier || !open) {
      setData(null);
      setUnitQrDataUrls({});
      return;
    }

    const fetchGenealogy = async () => {
      setLoading(true);
      try {
        const res = await api.getGenealogy(identifier);
        setData(res);

        const units = res?.finished_good?.units || [];
        const qrEntries = await Promise.all(units.map(async (unit: any, index: number) => {
          const key = String(unit.id || unit.serial_number || index);
          const value = unit.qr_code || `FG-QR|${res?.finished_good?.product_code}|${unit.serial_number}|ORD:${res?.assembly_order?.order_number}|QTY:1`;
          const dataUrl = await QRCode.toDataURL(value, {
            width: 144,
            margin: 1,
            color: { dark: "#0f172a", light: "#ffffff" },
          });
          return [key, dataUrl] as const;
        }));
        setUnitQrDataUrls(Object.fromEntries(qrEntries));
      } catch (err: any) {
        toast.error("Failed to load finished good genealogy", {
          description: err instanceof Error ? err.message : undefined,
        });
      } finally {
        setLoading(false);
      }
    };

    void fetchGenealogy();
  }, [identifier, open]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden rounded-2xl border-[#DCE6F3] bg-white p-0 shadow-2xl sm:max-w-4xl [&>button]:right-5 [&>button]:top-5 [&>button]:text-white [&>button]:opacity-80 [&>button:hover]:bg-white/10">
        <DialogHeader className="shrink-0 bg-[#0B2A55] px-5 py-5 pr-14 text-left sm:px-6 sm:pr-14">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-white/20 bg-white/10 text-blue-100">
                <GitFork className="size-6" />
              </div>
              <div>
                <DialogTitle className="text-lg font-extrabold tracking-tight text-white">
                  Product Genealogy & Traceability Chain
                </DialogTitle>
                <DialogDescription className="mt-2 text-xs leading-5 text-blue-100/80">
                  Complete end-to-end audit trace from raw material receiving through assembly to Finished Goods Store
                </DialogDescription>
              </div>
            </div>
          </div>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto bg-[#F8FAFD] px-4 py-5 sm:px-6">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-20 gap-3">
            <Loader2 className="size-10 animate-spin text-primary" />
            <p className="text-sm font-medium text-muted-foreground">
              Tracing production and material genealogy...
            </p>
          </div>
        ) : !data ? (
          <div className="py-16 text-center text-muted-foreground">
            <p>No genealogy data available for this item.</p>
          </div>
        ) : (
          <div className="space-y-5 [&_.grid>div]:min-w-0 [&_.grid_p]:break-words">
            {/* Step 1: Finished Good Summary Card */}
            <div className="relative rounded-xl border border-[#DCE6F3] bg-white p-4 sm:p-5">
              <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
                <div className="w-full min-w-0 space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge className="border-blue-100 bg-[#EBF3FF] text-[#0866FF] hover:bg-blue-100">
                      Finished Good Product
                    </Badge>
                    <Badge variant="outline" className="font-mono text-xs">
                      {data.finished_good?.product_code}
                    </Badge>
                    <Badge
                      className={cn(
                        data.finished_good?.status === "AVAILABLE"
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-amber-100 text-amber-800",
                      )}
                    >
                      {data.finished_good?.status}
                    </Badge>
                  </div>
                  <h3 className="text-xl font-extrabold tracking-tight text-[#101D3A]">
                    {data.finished_good?.product_name}
                  </h3>
                  <div className="grid grid-cols-1 gap-4 border-t border-[#DCE6F3] pt-4 text-xs sm:grid-cols-3 [&_span]:text-[10px] [&_span]:font-bold [&_span]:uppercase [&_span]:tracking-wide [&_span]:text-[#526580] [&_p]:mt-1">
                    <div>
                      <span className="text-muted-foreground">Serial Number:</span>
                      <p className="font-mono font-bold text-foreground">
                        {data.finished_good?.serial_number || "—"}
                      </p>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Destination Store:</span>
                      <p className="font-semibold text-foreground">
                        {data.finished_good?.store_name} ({data.finished_good?.store_code})
                      </p>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Storage Location:</span>
                      <p className="font-mono font-semibold text-foreground">
                        {data.finished_good?.location_code || "Not assigned"}
                      </p>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Quantity:</span>
                      <p className="font-bold text-foreground">
                        {data.finished_good?.quantity} {data.finished_good?.uom}
                      </p>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Completed At:</span>
                      <p className="text-foreground">
                        {data.assembly_order?.completed_at
                          ? new Date(data.assembly_order.completed_at).toLocaleString()
                          : "—"}
                      </p>
                    </div>
                  </div>
                </div>

              </div>
            </div>

            {data.finished_good?.units?.length > 0 && (
              <Card className="gap-0 rounded-xl border-[#DCE6F3] bg-white p-4 shadow-xs">
                <div className="mb-3">
                  <h4 className="font-bold text-foreground">Individual Finished Good Unit QRs</h4>
                  <p className="text-xs text-muted-foreground">Each QR identifies one unit and carries its product and material trace.</p>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  {data.finished_good.units.map((unit: any, index: number) => {
                    const key = String(unit.id || unit.serial_number || index);
                    return (
                      <div key={key} className="flex min-w-0 items-start gap-3 rounded-xl border border-[#DCE6F3] bg-[#F8FAFD] p-3">
                        {unitQrDataUrls[key] && (
                          <img src={unitQrDataUrls[key]} alt={`Unit ${unit.serial_number || index + 1} QR code`} className="size-24 shrink-0 rounded-lg border bg-white p-1" />
                        )}
                        <div className="min-w-0 space-y-1">
                          <p className="text-sm font-bold">Unit {index + 1}</p>
                          <p className="break-all font-mono text-[11px] leading-5 text-[#0866FF]">{unit.serial_number || "Serial pending"}</p>
                          <div className="mt-1 space-y-0.5 text-[11px] text-muted-foreground">
                            {(unit.materials?.length ? unit.materials : data.consumed_materials || []).map((material: any, materialIndex: number) => (
                              <p key={`${material.material_code || material.material_name}-${materialIndex}`} className="truncate">
                                {material.material_name || material.material_code} · {material.quantity ?? material.expected_per_unit ?? material.actual_consumed ?? 0} {material.uom || "PCS"}
                              </p>
                            ))}
                          </div>
                          {unitQrDataUrls[key] && <a className="inline-block text-xs font-semibold text-primary underline-offset-4 hover:underline" href={unitQrDataUrls[key]} download={`${unit.serial_number || `FG-unit-${index + 1}`}-QR.png`}>Download QR</a>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </Card>
            )}

            {/* Traceability Flow Line */}
            <div className="relative space-y-5 pl-6 before:absolute before:bottom-3 before:left-3 before:top-3 before:w-0.5 before:bg-blue-200 sm:pl-8 sm:before:left-4 [&_.shadow-sm]:rounded-xl [&_.shadow-sm]:border-[#DCE6F3] [&_.shadow-sm]:bg-white">

              {/* NODE 2: Quality Inspection */}
              {data.quality_inspection && (
                <div className="relative">
                  <div className="absolute -left-6 sm:-left-8 top-1.5 flex size-6 sm:size-7 items-center justify-center rounded-full bg-[#0866FF] text-white ring-4 ring-[#F8FAFD]">
                    <ClipboardCheck className="size-3.5" />
                  </div>
                  <Card className="rounded-2xl border bg-card p-4 shadow-sm">
                    <div className="flex items-center justify-between pb-2 border-b">
                      <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        Final Quality Inspection & Verification
                      </span>
                      <Badge className="bg-emerald-100 text-emerald-800">
                        {data.quality_inspection.status}
                      </Badge>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 text-xs">
                      <div>
                        <span className="text-muted-foreground">Passed Units:</span>
                        <p className="font-bold text-emerald-700">
                          {data.quality_inspection.passed_quantity}
                        </p>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Failed Units:</span>
                        <p className="font-bold text-red-600">
                          {data.quality_inspection.failed_quantity}
                        </p>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Inspected By:</span>
                        <p className="font-semibold">{data.quality_inspection.inspected_by || "QC Inspector"}</p>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Inspection Date:</span>
                        <p>
                          {data.quality_inspection.inspected_at
                            ? new Date(data.quality_inspection.inspected_at).toLocaleDateString()
                            : "—"}
                        </p>
                      </div>
                    </div>
                    {data.quality_inspection.notes && (
                      <p className="mt-2 text-xs text-muted-foreground italic bg-muted/40 p-2 rounded-lg">
                        Notes: {data.quality_inspection.notes}
                      </p>
                    )}
                  </Card>
                </div>
              )}

              {/* NODE 3: Consumed Raw Materials & Batches */}
              <div className="relative">
                <div className="absolute -left-6 sm:-left-8 top-1.5 flex size-6 sm:size-7 items-center justify-center rounded-full bg-[#0866FF] text-white ring-4 ring-[#F8FAFD]">
                  <Boxes className="size-3.5" />
                </div>
                <Card className="rounded-2xl border bg-card p-4 shadow-sm">
                  <div className="flex items-center justify-between pb-2 border-b">
                    <div>
                      <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        Consumed Raw Materials & Inbound Lot Traceability
                      </span>
                      <p className="text-xs text-muted-foreground">
                        Source batch numbers, store bins, and receiving GRNs
                      </p>
                    </div>
                    <Badge variant="outline">
                      {data.consumed_materials?.length || 0} Components
                    </Badge>
                  </div>

                  <div className="divide-y pt-2">
                    {(data.consumed_materials || []).map((mat: any, idx: number) => {
                      const isExpanded = expandedMaterial === mat.material_code || idx === 0;
                      return (
                        <div key={mat.material_code} className="py-3 first:pt-2 last:pb-0">
                          <div
                            className="flex items-center justify-between cursor-pointer hover:bg-muted/30 p-2 rounded-xl transition"
                            onClick={() =>
                              setExpandedMaterial(
                                expandedMaterial === mat.material_code ? null : mat.material_code,
                              )
                            }
                          >
                            <div className="flex items-center gap-3">
                              <div className="flex size-7 items-center justify-center rounded-lg bg-amber-100 text-amber-800 font-bold text-xs">
                                {idx + 1}
                              </div>
                              <div>
                                <p className="font-bold text-sm text-foreground">
                                  {mat.material_name}
                                </p>
                                <p className="font-mono text-xs text-muted-foreground">
                                  {mat.material_code} · {mat.actual_consumed} {mat.uom} Consumed
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              {mat.batches?.length > 0 && (
                                <Badge variant="secondary" className="font-mono text-[10px]">
                                  {mat.batches[0]}
                                </Badge>
                              )}
                              <ChevronDown
                                className={cn(
                                  "size-4 text-muted-foreground transition-transform",
                                  isExpanded ? "rotate-180" : "",
                                )}
                              />
                            </div>
                          </div>

                          {isExpanded && (
                            <div className="mt-2 ml-10 rounded-xl border bg-muted/20 p-3 space-y-3 text-xs">
                              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                                <div>
                                  <span className="text-muted-foreground">Batch / Lot Numbers:</span>
                                  <p className="font-mono font-bold text-foreground">
                                    {mat.batches?.join(", ") || "LOT-PRIMARY"}
                                  </p>
                                </div>
                                <div>
                                  <span className="text-muted-foreground">Source Locations / Bins:</span>
                                  <p className="font-mono text-foreground">
                                    {mat.source_locations?.join(", ") || "Raw Material Bay"}
                                  </p>
                                </div>
                                <div>
                                  <span className="text-muted-foreground">Standard Per Unit:</span>
                                  <p className="font-semibold text-foreground">
                                    {mat.expected_per_unit} {mat.uom}
                                  </p>
                                </div>
                              </div>

                              {/* Inbound GRN & QC info */}
                              {mat.grn_info && (
                                <div className="rounded-lg border border-blue-200/60 bg-blue-50/40 p-2.5 dark:bg-blue-950/20">
                                  <div className="flex items-center gap-2 text-[11px] font-bold text-blue-800 dark:text-blue-300">
                                    <Truck className="size-3.5" /> Inbound Receiving & Supplier Origin
                                  </div>
                                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mt-1.5 text-xs">
                                    <div>
                                      <span className="text-muted-foreground">GRN Number:</span>
                                      <p className="font-mono font-bold text-foreground">
                                        {mat.grn_info.grn_number}
                                      </p>
                                    </div>
                                    <div>
                                      <span className="text-muted-foreground">Supplier Name:</span>
                                      <p className="font-semibold text-foreground truncate">
                                        {mat.grn_info.supplier_name}
                                      </p>
                                    </div>
                                    <div>
                                      <span className="text-muted-foreground">Inbound QC:</span>
                                      <Badge className="bg-emerald-100 text-emerald-800 text-[10px]">
                                        {mat.grn_info.qc_status}
                                      </Badge>
                                    </div>
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </Card>
              </div>

            </div>
          </div>
        )}

        </div>
        <div className="flex shrink-0 items-center justify-end border-t border-[#DCE6F3] bg-white px-6 py-4">
          <Button className="rounded-xl bg-[#0866FF] px-6 text-xs font-bold text-white hover:bg-[#0054D6]" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
