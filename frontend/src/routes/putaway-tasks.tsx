import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import jsQR from "jsqr";
import QRCode from "qrcode";
import {
  ArrowRight,
  Boxes,
  Camera,
  CheckCircle2,
  ChevronRight,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileUp,
  Filter,
  Grid3X3,
  HelpCircle,
  Info,
  Layers,
  LayoutList,
  Loader2,
  MapPin,
  Package,
  PackageCheck,
  QrCode,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Truck,
  Upload,
  UserCheck,
  Warehouse,
  X,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { AppShell, StatusBadge } from "@/components/wms/app-shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { api } from "@/lib/api-client";
import { getUserInfo } from "@/lib/auth-utils";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/putaway-tasks")({
  head: () => ({
    meta: [
      { title: "Putaway Execution & Tracking Â· Warehub 360 degree" },
      {
        name: "description",
        content:
          "QR-driven warehouse Putaway execution and live task monitoring. Scan GRN material QR and destination Bin QR to execute full and partial putaways seamlessly.",
      },
    ],
  }),
  component: WarehousePutawayTasksPage,
});

type Task = {
  id: string;
  task_number: string;
  grn_id: string;
  grn_number: string;
  handling_unit_id?: string;
  batch_number?: string;
  item_code: string;
  material_name: string;
  material_qr?: string;
  barcode_value?: string;
  quantity: number;
  putaway_quantity?: number;
  uom: string;
  warehouse_id: string;
  source_location: string;
  gate_entry_number?: string;
  gate_entry_id?: string;
  truck_number?: string;
  vehicle_number?: string;
  asn_number?: string;
  po_number?: string;
  assigned_dock?: string;
  assigned_dock_code?: string;
  assigned_store_manager?: string;
  assigned_store_manager_name?: string;
  assigned_store_manager_username?: string;
  assigned_store_manager_id?: string;
  assigned_store_id?: string;
  assigned_store_code?: string;
  assigned_store_name?: string;
  destination_store_id?: string;
  destination_zone_id?: string;
  destination_zone?: string;
  destination_rack?: string;
  destination_bin?: string;
  destination_bin_id?: string | null;
  destination_bin_code?: string;
  destination_location_id?: string;
  location_assigned_by?: string;
  location_assigned_at?: string;
  assigned_to?: string;
  assigned_by?: string;
  assigned_at?: string;
  started_by?: string;
  started_at?: string;
  completed_by?: string;
  completed_at?: string;
  status: string;
  is_finished_goods?: boolean;
  created_by: string;
  created_at: string;
};

type Store = {
  id: string;
  store_code: string;
  store_name: string;
  warehouse_id: string;
  status: string;
};

type GrnResolvedData = {
  valid: boolean;
  material_code: string;
  material_name: string;
  material_description: string;
  material_variant: string;
  material_category: string;
  grn_number: string;
  grn_id: string;
  po_number: string;
  asn_number: string;
  batch_lot_number: string;
  received_quantity: number;
  already_put_away_quantity: number;
  available_quantity: number;
  uom: string;
  supplier_name: string;
  warehouse_id: string;
  store_id?: string;
  store_name?: string;
  store_code?: string;
  gate_entry_number?: string;
  truck_number?: string;
  dock_code?: string;
  assigned_store_manager?: string;
  material_status?: string;
  current_location?: string;
  putaway_task_id?: string;
  handling_unit_id?: string;
  qr_code: string;
};

type BinResolvedData = {
  valid: boolean;
  bin_id: string;
  bin_code: string;
  bin_name: string;
  zone_id?: string;
  zone_code?: string;
  zone_name?: string;
  rack?: string;
  shelf?: string;
  store_id?: string;
  store_code?: string;
  store_name?: string;
  warehouse_id?: string;
  capacity: number;
  occupied_quantity: number;
  available_capacity: number;
  occupancy_percentage: number;
  status: string;
};

type StorageLocation = {
  id: string;
  location_code: string;
  warehouse_id: string;
  store_id?: string;
  zone_id?: string;
  bin_id?: string;
  zone: string;
  rack: string;
  bin: string;
  capacity: number;
  occupied_quantity: number;
  available_capacity: number;
  utilization_percent: number;
  active: boolean;
};

function normalizeMaterialQrForLookup(rawValue: string): string {
  const value = rawValue.trim();
  if (!value || value.startsWith("{")) return value;

  const fieldNames =
    "QR Code|PO Number|GRN Number|Material Code|Item Code|Material Name|Batch Number|Batch|Size|Color|Warehouse|Grade|UOM|QA Status|Inspection Status|Batch Quantity";
  const extract = (...labels: string[]) => {
    const labelPattern = labels.map((label) => label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
    return value.match(
      new RegExp(
        `(?:^|[\\s|])(?:${labelPattern})\\s*:\\s*(.*?)(?=(?:\\s|\\|)+(?:${fieldNames})\\s*:|$)`,
        "i",
      ),
    )?.[1]?.trim();
  };

  return extract("Batch Number", "Batch") || extract("Material Code", "Item Code") || value;
}

// Reusable QR / Barcode Scanner component with Camera, File Upload, and Direct Input
function QrScanWidget({
  title,
  placeholder,
  onResolvedCode,
  isResolving,
}: {
  title: string;
  placeholder: string;
  onResolvedCode: (code: string) => void;
  isResolving: boolean;
}) {
  const [scanMode, setScanMode] = useState<"camera" | "upload" | "manual">("camera");
  const [manualCode, setManualCode] = useState("");
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const animFrameIdRef = useRef<number | null>(null);

  const stopCamera = useCallback(() => {
    if (animFrameIdRef.current) {
      cancelAnimationFrame(animFrameIdRef.current);
      animFrameIdRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  const scanFrame = useCallback(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || video.readyState !== video.HAVE_ENOUGH_DATA) {
      animFrameIdRef.current = requestAnimationFrame(scanFrame);
      return;
    }

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (ctx) {
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(imageData.data, imageData.width, imageData.height, {
        inversionAttempts: "dontInvert",
      });

      if (code && code.data && code.data.trim()) {
        const foundCode = code.data.trim();
        stopCamera();
        onResolvedCode(foundCode);
        return;
      }
    }

    animFrameIdRef.current = requestAnimationFrame(scanFrame);
  }, [onResolvedCode, stopCamera]);

  const startCamera = useCallback(async () => {
    setCameraError(null);
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error("Camera API is not supported in this browser environment.");
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        setCameraActive(true);
        animFrameIdRef.current = requestAnimationFrame(scanFrame);
      }
    } catch (err) {
      setCameraError(err instanceof Error ? err.message : "Unable to access device camera.");
      setCameraActive(false);
    }
  }, [scanFrame]);

  useEffect(() => {
    if (scanMode === "camera") {
      void startCamera();
    } else {
      stopCamera();
    }
    return () => {
      stopCamera();
    };
  }, [scanMode, startCamera, stopCamera]);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.drawImage(img, 0, 0);
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const code = jsQR(imageData.data, imageData.width, imageData.height);
          if (code && code.data) {
            toast.success("QR Code detected from image!");
            onResolvedCode(code.data.trim());
          } else {
            toast.error(
              "No valid QR code found in uploaded image. Please try another image or use manual entry.",
            );
          }
        }
      };
      img.src = event.target?.result as string;
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  return (
    <div className="space-y-3 rounded-2xl border bg-card p-4 shadow-sm">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="size-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center font-bold">
            <QrCode className="size-4" />
          </div>
          <div>
            <h4 className="text-xs font-bold text-foreground">{title}</h4>
            <p className="text-[11px] text-muted-foreground">
              Scan with camera, upload image, or paste QR
            </p>
          </div>
        </div>

        {/* Mode Switcher */}
        <div className="flex rounded-lg border bg-muted/30 p-0.5 text-xs font-medium">
          <button
            type="button"
            onClick={() => setScanMode("camera")}
            className={cn(
              "flex items-center gap-1 px-2.5 py-1 rounded-md transition-all",
              scanMode === "camera"
                ? "bg-background text-foreground shadow-xs font-semibold"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Camera className="size-3" /> Camera
          </button>
          <button
            type="button"
            onClick={() => setScanMode("upload")}
            className={cn(
              "flex items-center gap-1 px-2.5 py-1 rounded-md transition-all",
              scanMode === "upload"
                ? "bg-background text-foreground shadow-xs font-semibold"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Upload className="size-3" /> Upload
          </button>
          <button
            type="button"
            onClick={() => setScanMode("manual")}
            className={cn(
              "flex items-center gap-1 px-2.5 py-1 rounded-md transition-all",
              scanMode === "manual"
                ? "bg-background text-foreground shadow-xs font-semibold"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <QrCode className="size-3" /> Text / Code
          </button>
        </div>
      </div>

      {/* Mode 1: Camera Video Scanner */}
      {scanMode === "camera" && (
        <div className="relative overflow-hidden rounded-xl border bg-black/90 aspect-video max-h-56 flex flex-col items-center justify-center">
          <video ref={videoRef} className="w-full h-full object-cover" playsInline muted />
          <canvas ref={canvasRef} className="hidden" />

          {/* Scanner Overlay Box */}
          <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
            <div className="size-40 rounded-xl border-2 border-primary/80 border-dashed animate-pulse flex items-center justify-center bg-primary/5">
              <span className="text-[10px] text-white/80 bg-black/60 px-2 py-0.5 rounded font-mono">
                Align QR Code Here
              </span>
            </div>
          </div>

          {cameraError && (
            <div className="absolute inset-0 bg-background/95 p-4 flex flex-col items-center justify-center text-center space-y-2">
              <Camera className="size-8 text-amber-500" />
              <p className="text-xs font-semibold text-foreground">
                Camera Access Restricted or Unavailable
              </p>
              <p className="text-[11px] text-muted-foreground max-w-xs">{cameraError}</p>
              <Button
                size="sm"
                variant="outline"
                className="text-xs h-7 rounded-lg"
                onClick={() => setScanMode("upload")}
              >
                <Upload className="size-3 mr-1" /> Use Upload or Manual Entry
              </Button>
            </div>
          )}

          {isResolving && (
            <div className="absolute inset-0 bg-background/80 backdrop-blur-xs flex items-center justify-center gap-2">
              <Loader2 className="size-5 animate-spin text-primary" />
              <span className="text-xs font-semibold text-foreground">Resolving QR Code...</span>
            </div>
          )}
        </div>
      )}

      {/* Mode 2: File / Image Upload */}
      {scanMode === "upload" && (
        <div className="rounded-xl border border-dashed p-6 text-center hover:bg-muted/10 transition-colors">
          <label className="cursor-pointer flex flex-col items-center space-y-2">
            <div className="size-10 rounded-full bg-primary/10 text-primary flex items-center justify-center">
              <FileUp className="size-5" />
            </div>
            <div>
              <p className="text-xs font-semibold text-foreground">Click to upload QR code image</p>
              <p className="text-[10px] text-muted-foreground">
                Supports PNG, JPG, JPEG, WebP screenshots & photos
              </p>
            </div>
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleFileUpload}
              disabled={isResolving}
            />
          </label>
        </div>
      )}

      {/* Mode 3: Manual Text Input / Barcode Scanner */}
      {scanMode === "manual" && (
        <div className="flex gap-2">
          <Input
            placeholder={placeholder}
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && manualCode.trim()) {
                e.preventDefault();
                onResolvedCode(manualCode.trim());
              }
            }}
            className="text-xs h-9 rounded-xl font-mono"
            disabled={isResolving}
          />
          <Button
            type="button"
            size="sm"
            className="h-9 px-4 rounded-xl text-xs font-semibold shrink-0"
            onClick={() => manualCode.trim() && onResolvedCode(manualCode.trim())}
            disabled={!manualCode.trim() || isResolving}
          >
            {isResolving ? <Loader2 className="size-3.5 animate-spin" /> : "Verify QR"}
          </Button>
        </div>
      )}
    </div>
  );
}

function CompactQrInput({
  label,
  placeholder,
  value,
  onValueChange,
  onScan,
  disabled = false,
  showInfo = false,
  onViewQr,
  shortBinValue = false,
}: {
  label: string;
  placeholder: string;
  value: string;
  onValueChange: (value: string) => void;
  onScan: (value: string) => void;
  disabled?: boolean;
  showInfo?: boolean;
  onViewQr?: () => void;
  shortBinValue?: boolean;
}) {
  let displayValue = value;
  if (shortBinValue && value.trim().startsWith("{")) {
    try {
      const payload = JSON.parse(value);
      if (typeof payload.bin_code === "string" && payload.bin_code.trim()) {
        displayValue = payload.bin_code.trim();
      }
    } catch {
      // Keep incomplete or manually entered QR data editable.
    }
  }
  // Show only the serial number of a finished-goods QR. The full code is still
  // what gets validated, and it is shown while the box is being edited.
  const [isEditing, setIsEditing] = useState(false);
  if (!isEditing && value.toUpperCase().startsWith("FG-QR|")) {
    displayValue = value.split("|")[2]?.trim() || value;
  }
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const cameraCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const onScanRef = useRef(onScan);
  const onValueChangeRef = useRef(onValueChange);
  onScanRef.current = onScan;
  onValueChangeRef.current = onValueChange;

  const openCamera = async () => {
    setCameraError(null);
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Live camera access is unavailable. Use Upload QR Image instead.");
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      setCameraStream(stream);
    } catch (error) {
      setCameraError(error instanceof Error ? error.message : "Unable to access the camera.");
    }
  };

  useEffect(() => {
    if (!cameraStream) return;
    const video = cameraVideoRef.current;
    const canvas = cameraCanvasRef.current;
    if (!video || !canvas) return;

    let animationFrame = 0;
    let stopped = false;
    video.srcObject = cameraStream;

    const scanFrame = () => {
      if (stopped) return;
      if (video.readyState >= HTMLMediaElement.HAVE_ENOUGH_DATA && video.videoWidth > 0) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (context) {
          context.drawImage(video, 0, 0, canvas.width, canvas.height);
          const image = context.getImageData(0, 0, canvas.width, canvas.height);
          const result = jsQR(image.data, image.width, image.height, { inversionAttempts: "dontInvert" });
          if (result?.data.trim()) {
            const code = result.data.trim();
            setCameraStream(null);
            setCameraError(null);
            onValueChangeRef.current(code);
            onScanRef.current(code);
            return;
          }
        }
      }
      animationFrame = requestAnimationFrame(scanFrame);
    };

    void video.play().then(() => {
      animationFrame = requestAnimationFrame(scanFrame);
    }).catch(() => {
      setCameraError("Could not start the camera preview. Check browser camera permissions and try again.");
      setCameraStream(null);
    });

    return () => {
      stopped = true;
      cancelAnimationFrame(animationFrame);
      cameraStream.getTracks().forEach((track) => track.stop());
      if (video.srcObject === cameraStream) video.srcObject = null;
    };
  }, [cameraStream]);

  const decodeImage = (file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const image = new Image();
      image.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext("2d");
        if (!context) return;
        context.drawImage(image, 0, 0);
        const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
        const result = jsQR(imageData.data, imageData.width, imageData.height);
        if (!result?.data) {
          toast.error("No QR code was detected in that image.");
          return;
        }
        const code = result.data.trim();
        onValueChange(code);
        onScan(code);
      };
      image.src = event.target?.result as string;
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="space-y-2.5 rounded-2xl border border-[#DCE6F3] bg-white p-4 shadow-sm">
      <div className="flex items-center gap-2">
        <label className="text-sm font-bold text-[#101D3A]">{label}</label>
        {showInfo && <Info className="size-4 text-[#526580]" />}
      </div>
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
        <Input
          value={displayValue}
          title={value}
          onFocus={() => setIsEditing(true)}
          onBlur={() => setIsEditing(false)}
          onChange={(event) => onValueChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && value.trim()) {
              event.preventDefault();
              onScan(value.trim());
            }
          }}
          placeholder={placeholder}
          disabled={disabled}
          className="h-11 min-w-0 rounded-xl border-[#DCE6F3] bg-[#F8FAFD] px-4 text-sm font-semibold text-[#101D3A] placeholder:text-[#8FA3BF] focus-visible:ring-2 focus-visible:ring-[#0866FF]/20"
        />
        <Button
          type="button"
          variant="outline"
          className="h-11 gap-2 rounded-xl border-[#B8D2FF] bg-[#EEF4FF] px-4 text-sm font-bold text-[#0B2A55] transition-colors hover:bg-[#E2EDFF]"
          disabled={disabled}
          onClick={() => {
            if (cameraStream) {
              setCameraStream(null);
              setCameraError(null);
            } else {
              void openCamera();
            }
          }}
        >
          <Camera className="size-5" /> {cameraStream ? "Stop Camera" : "Scan with Camera"}
        </Button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className={cn(
          "inline-flex h-10 cursor-pointer items-center rounded-xl border border-[#B8D2FF] bg-white px-4 text-sm font-bold text-[#0866FF] transition-colors hover:bg-blue-50",
          disabled && "pointer-events-none opacity-50",
        )}>
          Upload QR Image
          <input
            type="file"
            accept="image/*"
            className="hidden"
            disabled={disabled}
            onChange={(event) => {
              decodeImage(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
        </label>
        <div className="ml-auto flex items-center gap-2">
          {onViewQr && (
            <Button type="button" variant="outline" className="h-10 rounded-xl border-[#B8D2FF] bg-white px-4 text-sm font-bold text-[#0B2A55] hover:bg-blue-50" onClick={onViewQr}>
              View QR
            </Button>
          )}
          <Button
            type="button"
            className="h-10 rounded-xl bg-[#0866FF] px-5 text-sm font-bold text-white shadow-sm hover:bg-[#0757D9]"
            disabled={disabled || !value.trim()}
            onClick={() => onScan(value.trim())}
          >
            <CheckCircle2 className="size-4" /> Validate QR
          </Button>
        </div>
      </div>
      {cameraStream && (
        <div className="relative overflow-hidden rounded-xl border border-[#DCE6F3] bg-black">
          <video ref={cameraVideoRef} className="max-h-64 w-full object-cover" playsInline muted />
          <canvas ref={cameraCanvasRef} className="hidden" />
          <div className="pointer-events-none absolute inset-0 grid place-items-center">
            <div className="size-44 max-w-[65%] rounded-xl border-2 border-dashed border-white/90 shadow-[0_0_0_999px_rgba(11,42,85,0.2)]" />
          </div>
          <p className="absolute inset-x-0 bottom-0 bg-[#0B2A55]/75 px-3 py-2 text-center text-xs font-semibold text-white">Point the camera at the QR code</p>
        </div>
      )}
      {cameraError && <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">{cameraError}</p>}
    </div>
  );
}

function WarehousePutawayTasksPage() {
  const userInfo = getUserInfo();
  const userRoles = useMemo(() => (userInfo?.roles || []).map((r) => r.toUpperCase()), [userInfo]);
  const isStoreUser = userRoles.includes("STORE_MANAGER") || userRoles.includes("STORE_KEEPER");
  const isWarehouseManager =
    userRoles.includes("WAREHOUSE_MANAGER") || userRoles.includes("WAREHOUSE");
  const isTrackingOnly = isWarehouseManager && !isStoreUser;

  const [tasks, setTasks] = useState<Task[]>([]);
  const [stores, setStores] = useState<Store[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState(() => {
    if (typeof window === "undefined") return "ALL";
    return new URLSearchParams(window.location.search).get("status") || "ALL";
  });
  const [storeFilter, setStoreFilter] = useState("ALL");
  const [viewMode, setViewMode] = useState<"table" | "cards">("table");
  const [selectedTaskDetails, setSelectedTaskDetails] = useState<Task | null>(null);
  const [selectedGrnTasks, setSelectedGrnTasks] = useState<Task[] | null>(null);
  const [executionTask, setExecutionTask] = useState<Task | null>(null);
  const [assignRackTasks, setAssignRackTasks] = useState<Task[] | null>(null);
  const [storageLocations, setStorageLocations] = useState<StorageLocation[]>([]);
  const [selectedLocationId, setSelectedLocationId] = useState("");
  const [loadingLocations, setLoadingLocations] = useState(false);
  const [assigningRack, setAssigningRack] = useState(false);

  // Putaway Execution Modal State
  const [isPutawayModalOpen, setIsPutawayModalOpen] = useState(false);
  const [putawayStep, setPutawayStep] = useState<1 | 2 | 3>(1);
  const [isResolvingGrn, setIsResolvingGrn] = useState(false);
  const [isResolvingBin, setIsResolvingBin] = useState(false);
  const [isExecuting, setIsExecuting] = useState(false);

  const [grnData, setGrnData] = useState<GrnResolvedData | null>(null);
  const [binData, setBinData] = useState<BinResolvedData | null>(null);
  const [putawayQuantity, setPutawayQuantity] = useState<string>("");
  const [materialScanValue, setMaterialScanValue] = useState("");
  const [binScanValue, setBinScanValue] = useState("");
  const [executionResult, setExecutionResult] = useState<any | null>(null);
  const [selectedBinQr, setSelectedBinQr] = useState<{
    binCode: string;
    dataUrl: string;
  } | null>(null);
  const [materialQrPreview, setMaterialQrPreview] = useState<{ value: string; dataUrl: string } | null>(null);

  const load = useCallback(async (): Promise<void> => {
    setLoading(true);
    try {
      const [nextTasks, storeHierarchy] = await Promise.all([
        api.getPutawayTasks(),
        api.getStoreHierarchy().catch(() => []),
      ]);
      setTasks(nextTasks);
      setStores(storeHierarchy);
    } catch (error) {
      toast.error("Unable to load putaway tasks", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const copyToClipboard = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    toast.success(`Copied ${label}`, { description: text });
  };

  const getStoreName = (storeId?: string): string | null => {
    if (!storeId) return null;
    const store = stores.find((s) => s.id === storeId);
    return store ? `${store.store_name} (${store.store_code})` : storeId;
  };

  const handleOpenPutawayForTask = (task: Task) => {
    if (isTrackingOnly) {
      toast.info(
        "Warehouse Managers track putaway tasks. Physical putaway is performed by assigned Store Managers.",
      );
      return;
    }
    setExecutionTask(task);
    setSelectedGrnTasks(null);
    setIsPutawayModalOpen(true);
    setPutawayStep(1);
    setGrnData(null);
    setBinData(null);
    setPutawayQuantity(
      String(Math.max(0, Number(task.quantity || 0) - Number(task.putaway_quantity || 0))),
    );
    const materialQr =
      task.material_qr || task.barcode_value || task.batch_number || task.item_code;
    setMaterialScanValue(materialQr || "");
    setBinScanValue("");
    setExecutionResult(null);
    if (materialQr) {
      void handleResolveGrnQr(materialQr);
    } else {
      toast.error("This task has no material QR, batch number, or material code to validate.");
    }
  };

  const handleOpenPutawayModal = () => {
    if (isTrackingOnly) {
      toast.info(
        "Warehouse Managers track putaway tasks. Physical putaway is performed by assigned Store Managers.",
      );
      return;
    }
    setIsPutawayModalOpen(true);
    setExecutionTask(null);
    setPutawayStep(1);
    setGrnData(null);
    setBinData(null);
    setPutawayQuantity("");
    setMaterialScanValue("");
    setBinScanValue("");
    setExecutionResult(null);
  };

  const handleResolveGrnQr = async (qrCode: string) => {
    setIsResolvingGrn(true);
    try {
      const lookupCode = normalizeMaterialQrForLookup(qrCode);
      const res = await api.resolveGrnQr(lookupCode);
      if (res && res.valid) {
        setMaterialScanValue(qrCode);
        setGrnData(res);
        setPutawayQuantity(String(res.available_quantity));
        setPutawayStep(2);
        toast.success(`GRN Material Identified: ${res.material_name} (${res.material_code})`, {
          description: `GRN: ${res.grn_number} Â· Available: ${res.available_quantity} ${res.uom}`,
        });
      } else {
        throw new Error("Invalid response received from QR resolution");
      }
    } catch (err: any) {
      toast.error("GRN Material QR Validation Failed", {
        description:
          err?.message || "Could not find a valid GRN material corresponding to this QR code.",
      });
    } finally {
      setIsResolvingGrn(false);
    }
  };

  const handleResolveBinQr = async (binScan: string) => {
    setIsResolvingBin(true);
    try {
      const res = await api.resolveBinQr(binScan, grnData?.store_id);
      if (res && res.valid) {
        setBinScanValue(binScan);
        setBinData(res);
        setPutawayStep(3);
        toast.success(`Destination Bin Identified: ${res.bin_code}`, {
          description: `Zone: ${res.zone_code} Â· Available Capacity: ${res.available_capacity}`,
        });
      } else {
        throw new Error("Invalid response received from Bin resolution");
      }
    } catch (err: any) {
      toast.error("Destination Bin QR Validation Failed", {
        description:
          err?.message ||
          "Could not resolve destination Bin. Ensure it is active and belongs to the correct store.",
      });
    } finally {
      setIsResolvingBin(false);
    }
  };

  const handleViewAssignedBinQr = async () => {
    const binCode =
      executionTask?.destination_bin_code ||
      executionTask?.destination_bin ||
      executionTask?.destination_rack;
    if (!binCode) {
      toast.info("No assigned BIN is recorded for this batch.");
      return;
    }
    try {
      const dataUrl = await QRCode.toDataURL(
        JSON.stringify({
          type: "STORE_BIN",
          bin_id: executionTask?.destination_bin_id || undefined,
          bin_code: binCode,
        }),
        { width: 480, margin: 2, errorCorrectionLevel: "M" },
      );
      setSelectedBinQr({ binCode, dataUrl });
    } catch (error) {
      toast.error("Unable to generate the assigned BIN QR", {
        description: error instanceof Error ? error.message : undefined,
      });
    }
  };

  const handleViewMaterialQr = async () => {
    const value = executionTask?.material_qr || executionTask?.barcode_value || executionTask?.batch_number || executionTask?.item_code;
    if (!value) {
      toast.info("No material QR is recorded for this task.");
      return;
    }
    try {
      const dataUrl = await QRCode.toDataURL(value, { width: 480, margin: 4, errorCorrectionLevel: "M" });
      setMaterialQrPreview({ value, dataUrl });
    } catch {
      toast.error("Unable to display the material QR.");
    }
  };

  const handleConfirmPutaway = async () => {
    if (!grnData || !binData) {
      toast.error("Missing GRN Material QR or Bin QR details");
      return;
    }

    const qty = parseFloat(putawayQuantity);
    if (isNaN(qty) || qty <= 0) {
      toast.error("Please enter a valid positive putaway quantity");
      return;
    }

    if (qty > grnData.available_quantity) {
      toast.error(
        `Quantity exceeds available putaway balance (${grnData.available_quantity} ${grnData.uom})`,
      );
      return;
    }

    if (qty > binData.available_capacity) {
      toast.error(
        `Target Bin '${binData.bin_code}' has insufficient capacity (Available: ${binData.available_capacity})`,
      );
      return;
    }

    setIsExecuting(true);
    try {
      const result = await api.executePutaway({
        task_id: grnData.putaway_task_id,
        grn_qr_code: grnData.qr_code,
        bin_qr_code: binData.bin_id || binData.bin_code,
        quantity: qty,
      });

      setExecutionResult(result);
      toast.success("Putaway Successfully Executed!", {
        description: `${qty} ${grnData.uom} stored in ${binData.bin_code} (Status: ${result.putaway_status})`,
      });
      void load();
    } catch (err: any) {
      toast.error("Putaway Execution Failed", {
        description: err?.message || "An unexpected error occurred while confirming putaway.",
      });
    } finally {
      setIsExecuting(false);
    }
  };

  const filteredTasks = useMemo(() => {
    return tasks.filter((task) => {
      // Status filtering
      let matchesStatus = true;
      if (statusFilter !== "ALL") {
        const s = (task.status || "").toUpperCase();
        if (statusFilter === "PENDING") {
          matchesStatus = s === "OPEN" || s === "PENDING";
        } else if (statusFilter === "READY_FOR_PUTAWAY") {
          matchesStatus =
            s === "PUTAWAY_PENDING" || s === "ASSIGNED_TO_STORE" || s === "READY_FOR_PUTAWAY";
        } else if (statusFilter === "IN_PROGRESS") {
          matchesStatus = s === "PUTAWAY_IN_PROGRESS" || s === "IN_PROGRESS";
        } else if (statusFilter === "COMPLETED") {
          matchesStatus = s === "PUTAWAY_COMPLETED" || s === "COMPLETED";
        } else if (statusFilter === "FAILED_CANCELLED") {
          matchesStatus = s === "CANCELLED" || s === "FAILED";
        }
      }

      // Store filtering
      let matchesStore = true;
      if (storeFilter !== "ALL") {
        matchesStore =
          task.destination_store_id === storeFilter || task.assigned_store_id === storeFilter;
      }

      // Search query
      const q = search.trim().toLowerCase();
      const matchesSearch =
        !q ||
        task.task_number.toLowerCase().includes(q) ||
        (task.grn_number && task.grn_number.toLowerCase().includes(q)) ||
        (task.item_code && task.item_code.toLowerCase().includes(q)) ||
        (task.material_name && task.material_name.toLowerCase().includes(q)) ||
        (task.gate_entry_number && task.gate_entry_number.toLowerCase().includes(q)) ||
        (task.vehicle_number && task.vehicle_number.toLowerCase().includes(q)) ||
        (task.truck_number && task.truck_number.toLowerCase().includes(q)) ||
        (task.asn_number && task.asn_number.toLowerCase().includes(q)) ||
        (task.po_number && task.po_number.toLowerCase().includes(q)) ||
        (task.assigned_dock && task.assigned_dock.toLowerCase().includes(q)) ||
        (task.assigned_store_manager_name &&
          task.assigned_store_manager_name.toLowerCase().includes(q)) ||
        (task.assigned_store_manager_username &&
          task.assigned_store_manager_username.toLowerCase().includes(q)) ||
        (task.assigned_to && task.assigned_to.toLowerCase().includes(q)) ||
        (task.material_qr && task.material_qr.toLowerCase().includes(q));

      return matchesStatus && matchesStore && matchesSearch;
    });
  }, [tasks, search, statusFilter, storeFilter]);

  const groupedTasks = useMemo(() => {
    const groups = new Map<string, Task[]>();
    filteredTasks.forEach((task) => {
      const key = task.grn_number || task.task_number;
      groups.set(key, [...(groups.get(key) || []), task]);
    });
    return Array.from(groups.entries()).map(([grnNumber, groupTasks]) => {
      const remaining = groupTasks.reduce((sum, task) => {
        const completed = ["PUTAWAY_COMPLETED", "COMPLETED", "STORED", "CANCELLED"].includes(
          (task.status || "").toUpperCase(),
        );
        return (
          sum +
          (completed
            ? 0
            : Math.max(0, Number(task.quantity || 0) - Number(task.putaway_quantity || 0)))
        );
      }, 0);
      const completed = remaining === 0;
      const assignedRack = groupTasks.find(
        (task) => task.destination_bin_code || task.destination_bin || task.destination_rack,
      );
      return {
        grnNumber,
        tasks: groupTasks,
        materialNames: Array.from(new Set(groupTasks.map((task) => task.material_name))),
        remaining,
        uom: groupTasks[0]?.uom || "",
        completed,
        allAssigned: groupTasks.every(
          (task) =>
            ["PUTAWAY_COMPLETED", "COMPLETED", "STORED", "CANCELLED"].includes(
              (task.status || "").toUpperCase(),
            ) || Boolean(task.destination_location_id || task.destination_bin_code),
        ),
        assignedRack:
          assignedRack?.destination_bin_code ||
          assignedRack?.destination_bin ||
          assignedRack?.destination_rack ||
          "Not assigned",
      };
    });
  }, [filteredTasks]);

  const openAssignRack = async (groupTasks: Task[]) => {
    if (isTrackingOnly) {
      toast.info(
        "Warehouse users can track putaway tasks, but rack assignment and physical putaway are performed by Store Managers.",
      );
      return;
    }
    const unfinished = groupTasks.filter(
      (task) =>
        !["PUTAWAY_COMPLETED", "COMPLETED", "STORED", "CANCELLED"].includes(
          (task.status || "").toUpperCase(),
        ),
    );
    setAssignRackTasks(unfinished);
    setSelectedLocationId("");
    setLoadingLocations(true);
    try {
      const [locations, hierarchy] = await Promise.all([
        api.getStorageLocations(unfinished[0]?.warehouse_id).catch(() => []),
        api.getStoreHierarchy().catch(() => []),
      ]);
      const hierarchyRacks: StorageLocation[] = (hierarchy || []).flatMap((store: any) =>
        (store.zones || []).flatMap((zone: any) =>
          (zone.bins || [])
            .filter((bin: any) => ["ACTIVE", "AVAILABLE"].includes((bin.status || "ACTIVE").toUpperCase()))
            .map((bin: any) => ({
              id: bin.id,
              location_code: bin.bin_code,
              warehouse_id: store.warehouse_id || unfinished[0]?.warehouse_id,
              store_id: store.id,
              zone_id: zone.id,
              bin_id: bin.id,
              zone: zone.zone_code,
              rack: bin.rack || bin.bin_code,
              bin: bin.bin_code,
              capacity: Number(bin.capacity || 0),
              occupied_quantity: Number(bin.occupied_quantity || 0),
              available_capacity: Number(
                bin.available_capacity ?? Number(bin.capacity || 0) - Number(bin.occupied_quantity || 0),
              ),
              utilization_percent: Number(bin.occupancy_percentage || 0),
              active: true,
            })),
        ),
      );
      setStorageLocations(
        hierarchyRacks.length
          ? hierarchyRacks
          : (locations || []).filter((location: StorageLocation) => location.active),
      );
    } catch (error) {
      toast.error("Unable to load available racks", {
        description: error instanceof Error ? error.message : undefined,
      });
      setStorageLocations([]);
    } finally {
      setLoadingLocations(false);
    }
  };

  const handleAssignRack = async () => {
    if (isTrackingOnly) return;
    if (!assignRackTasks?.length || !selectedLocationId) return;
    setAssigningRack(true);
    try {
      const location = storageLocations.find((item) => item.id === selectedLocationId);
      if (!location) throw new Error("Selected rack is no longer available.");
      await Promise.all(
        assignRackTasks.map((task) =>
          location.bin_id
            ? api.assignPutawayLocation(
                task.id,
                undefined,
                location.store_id,
                location.zone_id,
                location.bin_id,
              )
            : api.assignPutawayLocation(task.id, location.id),
        ),
      );
      toast.success("Rack assigned successfully", {
        description: `${assignRackTasks.length} unfinished batch${assignRackTasks.length === 1 ? "" : "es"} updated.`,
      });
      setAssignRackTasks(null);
      await load();
    } catch (error) {
      toast.error("Unable to assign rack", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setAssigningRack(false);
    }
  };

  const metrics = useMemo(() => {
    const total = tasks.length;
    const pending = tasks.filter((t) => t.status === "OPEN" || t.status === "PENDING").length;
    const ready = tasks.filter(
      (t) =>
        t.status === "PUTAWAY_PENDING" ||
        t.status === "ASSIGNED_TO_STORE" ||
        t.status === "READY_FOR_PUTAWAY",
    ).length;
    const inProgress = tasks.filter(
      (t) => t.status === "PUTAWAY_IN_PROGRESS" || t.status === "IN_PROGRESS",
    ).length;
    const completed = tasks.filter(
      (t) => t.status === "PUTAWAY_COMPLETED" || t.status === "COMPLETED",
    ).length;
    const failedCancelled = tasks.filter(
      (t) => t.status === "CANCELLED" || t.status === "FAILED",
    ).length;
    return { total, pending, ready, inProgress, completed, failedCancelled };
  }, [tasks]);

  return (
    <AppShell
      title={
        isTrackingOnly
          ? "Putaway Tasks Tracking & Monitoring"
          : "Putaway Execution & Live Monitoring"
      }
      subtitle={
        isTrackingOnly
          ? "Live task monitoring and progress tracking across all stores and docks. Physical putaway is performed by assigned Store Managers."
          : "QR-Driven Putaway Execution: Scan GRN Material QR and Destination Bin QR to store received inventory."
      }
      actions={
        <div className="flex items-center gap-2">
          {/* Actionable Putaway execution button only for Store Managers */}
          {!isTrackingOnly && (
            <Button
              onClick={handleOpenPutawayModal}
              className="rounded-xl gap-1.5 shadow-sm font-bold bg-primary text-primary-foreground hover:bg-primary/90 text-xs h-9"
            >
              <QrCode className="size-4" /> Scan / Upload GRN Material QR
            </Button>
          )}

          <div className="flex items-center rounded-xl border border-white/25 bg-white/10 p-0.5">
            <button
              onClick={() => setViewMode("table")}
              className={cn(
                "flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all",
                viewMode === "table"
                  ? "bg-background text-foreground shadow-sm"
                  : "text-blue-100 hover:bg-white/10 hover:text-white",
              )}
            >
              <LayoutList className="size-3.5" /> Table
            </button>
            <button
              onClick={() => setViewMode("cards")}
              className={cn(
                "flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all",
                viewMode === "cards"
                  ? "bg-background text-foreground shadow-sm"
                  : "text-blue-100 hover:bg-white/10 hover:text-white",
              )}
            >
              <Grid3X3 className="size-3.5" /> Cards
            </button>
          </div>
          <Button variant="outline" className="h-9 rounded-xl border-white/30 bg-white text-xs text-[#0B2A55] hover:bg-blue-50" onClick={() => void load()}>
            <RefreshCw className={cn("size-3.5", loading && "animate-spin")} /> Refresh
          </Button>
        </div>
      }
    >
      {/* KPI Metrics Banner */}
      <div className="grid auto-rows-fr grid-cols-2 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="h-full rounded-xl border bg-card p-3.5 shadow-sm">
          <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
            <Boxes className="size-3.5 text-primary" /> Total Tasks
          </p>
          <p className="text-2xl font-black text-foreground mt-1">{metrics.total}</p>
        </Card>
        <Card className="h-full rounded-xl border border-amber-500/20 bg-amber-500/5 p-3.5 shadow-sm">
          <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
            <Clock className="size-3.5" /> Ready for Putaway
          </p>
          <p className="text-2xl font-black text-amber-700 dark:text-amber-400 mt-1">
            {metrics.ready + metrics.pending}
          </p>
        </Card>
        <Card className="h-full rounded-xl border border-purple-500/20 bg-purple-500/5 p-3.5 shadow-sm">
          <p className="text-[11px] font-semibold text-purple-700 dark:text-purple-400 uppercase tracking-wider flex items-center gap-1.5">
            <Loader2 className="size-3.5 animate-spin" /> In Progress
          </p>
          <p className="text-2xl font-black text-purple-700 dark:text-purple-400 mt-1">
            {metrics.inProgress}
          </p>
        </Card>
        <Card className="h-full rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3.5 shadow-sm">
          <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 uppercase tracking-wider flex items-center gap-1.5">
            <CheckCircle2 className="size-3.5" /> Completed
          </p>
          <p className="text-2xl font-black text-emerald-700 dark:text-emerald-400 mt-1">
            {metrics.completed}
          </p>
        </Card>
      </div>
      {/* Search and Filters Bar */}
      <div className="my-4 flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" />
          <Input
            placeholder="Search by Task #, Gate Entry, Truck, ASN, PO, GRN, Material, Store Manager, Dock..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 text-xs rounded-xl h-9.5"
          />
        </div>
        <div className="flex flex-wrap items-center justify-end gap-3">
          {/* Status Filter */}
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
              <Filter className="size-3.5" /> Status:
            </span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-9.5 rounded-xl border bg-background px-3 text-xs font-medium focus:outline-none focus:ring-1 focus:ring-primary"
            >
              <option value="ALL">All Statuses</option>
              <option value="READY_FOR_PUTAWAY">Ready for Putaway</option>
              <option value="IN_PROGRESS">In Progress</option>
              <option value="COMPLETED">Completed</option>
              <option value="PENDING">Pending</option>
              {metrics.failedCancelled > 0 && (
                <option value="FAILED_CANCELLED">Failed / Cancelled</option>
              )}
            </select>
          </div>

          {/* Store Filter */}
          {stores.length > 0 && (
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                <Warehouse className="size-3.5" /> Store:
              </span>
              <select
                value={storeFilter}
                onChange={(e) => setStoreFilter(e.target.value)}
                className="h-9.5 rounded-xl border bg-background px-3 text-xs font-medium focus:outline-none focus:ring-1 focus:ring-primary"
              >
                <option value="ALL">All Stores</option>
                {stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.store_name} ({s.store_code})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      {/* Main Task Content */}
      <Card className="overflow-hidden rounded-3xl border border-slate-300 bg-slate-50 shadow-sm">
        <div className="p-5 sm:p-6">
          <h2 className="mb-5 border-b border-slate-200 pb-4 text-lg font-black uppercase tracking-wide text-slate-950 sm:text-xl">
            {isTrackingOnly
              ? "Putaway Tracking Queue"
              : "Putaway Work Queue (Assign Storage Locations & Confirm)"}
          </h2>

          {loading ? (
            <div className="grid h-48 place-items-center">
              <Loader2 className="size-7 animate-spin text-primary" />
            </div>
          ) : groupedTasks.length === 0 ? (
            <div className="grid h-48 place-items-center rounded-2xl border border-dashed text-sm font-semibold text-muted-foreground">
              No putaway tasks match the selected filters.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[980px] border-collapse text-left text-sm">
                <thead>
                  <tr className="bg-[#0d568d] text-white [&>th]:!text-white">
                    <th className="whitespace-nowrap border border-blue-200 px-4 py-4 text-sm font-extrabold tracking-wide !text-white">GRN / TASK NO</th>
                    <th className="whitespace-nowrap border border-blue-200 px-4 py-4 text-sm font-extrabold tracking-wide !text-white">MATERIAL</th>
                    <th className="whitespace-nowrap border border-blue-200 px-4 py-4 text-center text-sm font-extrabold tracking-wide !text-white">BATCH</th>
                    <th className="whitespace-nowrap border border-blue-200 px-4 py-4 text-center text-sm font-extrabold tracking-wide !text-white">REMAINING QTY</th>
                    <th className="whitespace-nowrap border border-blue-200 px-4 py-4 text-center text-sm font-extrabold tracking-wide !text-white">ASSIGNED RACK</th>
                    <th className="whitespace-nowrap border border-blue-200 px-4 py-4 text-center text-sm font-extrabold tracking-wide !text-white">
                      <span className="flex items-center justify-center gap-2">STATUS <Info className="size-4" /></span>
                    </th>
                    <th className="whitespace-nowrap border border-blue-200 px-4 py-4 text-center text-sm font-extrabold tracking-wide !text-white">ACTIONS</th>
                  </tr>
                </thead>
                <tbody>
                  {groupedTasks.map((group) => (
                    <tr key={group.grnNumber} className="bg-[#eef5ff] text-slate-950">
                      <td className="border border-blue-200 px-4 py-4 font-black">{group.grnNumber}</td>
                      <td className="border border-blue-200 px-4 py-4 font-bold">
                        {group.materialNames.join(", ")}
                      </td>
                      <td className="border border-blue-200 px-4 py-4 text-center">
                        <Badge className="rounded-xl bg-slate-200 px-3 py-1.5 font-mono text-slate-950 hover:bg-slate-200">
                          {group.tasks.length} {group.tasks.length === 1 ? "batch" : "batches"}
                        </Badge>
                      </td>
                      <td className="border border-blue-200 px-4 py-4 text-center font-black">
                        {group.remaining.toLocaleString()} {group.uom}
                      </td>
                      <td className="border border-blue-200 px-4 py-4 text-center">
                        <Badge variant="outline" className="rounded-full border-green-700 bg-green-50 px-3 py-1 font-mono font-bold text-green-950">
                          {group.assignedRack}
                        </Badge>
                      </td>
                      <td className="border border-blue-200 px-4 py-4 text-center">
                        <Badge className={cn(
                          "rounded-full px-3 py-1 font-extrabold",
                          group.completed
                            ? "bg-green-800 text-white hover:bg-green-800"
                            : "border border-amber-700 bg-amber-50 text-amber-900 hover:bg-amber-50",
                        )}>
                          {group.completed ? "COMPLETED" : "PENDING"}
                        </Badge>
                      </td>
                      <td className="border border-blue-200 px-4 py-3 text-center">
                        <div className="flex flex-col items-stretch gap-2">
                          {!isTrackingOnly && !group.completed && (
                            <Button
                              variant="outline"
                              className="h-10 rounded-xl bg-slate-100 font-extrabold text-slate-950"
                              onClick={() =>
                                group.allAssigned
                                  ? setSelectedGrnTasks(group.tasks)
                                  : void openAssignRack(group.tasks)
                              }
                            >
                              {group.allAssigned ? "Scan QR" : "Assign Rack"}
                            </Button>
                          )}
                          <Button
                            variant="outline"
                            className="h-10 rounded-xl bg-slate-100 font-extrabold text-slate-950"
                            onClick={() => { const firstTask = group.tasks[0]; if (firstTask) setSelectedTaskDetails(firstTask); }}
                          >
                            View Details
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <p className="mt-4 text-base font-extrabold text-slate-950">
            Showing {groupedTasks.length} of {groupedTasks.length} tasks
          </p>
        </div>
      </Card>

      {false && (
      <>
      {loading ? (
        <div className="grid h-64 place-items-center">
          <Loader2 className="size-7 animate-spin text-primary" />
          <p className="text-xs text-muted-foreground mt-2 font-medium">Loading putaway tasks...</p>
        </div>
      ) : filteredTasks.length === 0 ? (
        <Card className="grid h-64 place-items-center rounded-2xl text-sm text-muted-foreground border-dashed">
          <div className="text-center space-y-2">
            <Boxes className="mx-auto size-10 text-muted-foreground/50" />
            <p className="font-semibold text-foreground">No putaway tasks found</p>
            <p className="text-xs text-muted-foreground max-w-sm">
              {search || statusFilter !== "ALL" || storeFilter !== "ALL"
                ? "Try adjusting your search query or filter options."
                : "Putaway tasks will appear here automatically once Gate Entry, Dock Allocation, and GRN are processed."}
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={handleOpenPutawayModal}
              className="rounded-xl text-xs mt-2"
            >
              <QrCode className="size-3.5 mr-1" /> Scan Any GRN Material QR Directly
            </Button>
          </div>
        </Card>
      ) : viewMode === "table" ? (
        /* TABLE VIEW */
        <Card className="rounded-2xl border shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b bg-muted/40 font-semibold text-muted-foreground uppercase tracking-wider text-[11px]">
                  <th className="py-3.5 px-4">Putaway Task ID</th>
                  <th className="py-3.5 px-4">Gate Entry / Truck</th>
                  <th className="py-3.5 px-4">ASN / PO / GRN</th>
                  <th className="py-3.5 px-4">Material & Qty</th>
                  <th className="py-3.5 px-4">Material QR</th>
                  <th className="py-3.5 px-4">Assigned Dock</th>
                  <th className="py-3.5 px-4">Assigned Store Manager</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredTasks.map((task) => {
                  const assignedSm =
                    task.assigned_store_manager_name ||
                    task.assigned_store_manager_username ||
                    task.assigned_to;

                  const truckDisplay = task.truck_number || task.vehicle_number;
                  const gateEntryDisplay = task.gate_entry_number;
                  const dockDisplay =
                    task.assigned_dock || task.assigned_dock_code || task.source_location;
                  const qrDisplay = task.material_qr || task.barcode_value;

                  const isCompleted = ["PUTAWAY_COMPLETED", "CANCELLED"].includes((task.status || "").toUpperCase());

                  return (
                    <tr
                      key={task.id}
                      className="hover:bg-muted/25 transition-colors cursor-pointer"
                      onClick={() => setSelectedTaskDetails(task)}
                    >
                      {/* Task ID */}
                      <td className="py-3.5 px-4 font-mono font-bold text-primary whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span>{task.task_number}</span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              copyToClipboard(task.task_number, "Task ID");
                            }}
                            className="text-muted-foreground hover:text-foreground transition-colors p-0.5 rounded"
                            title="Copy Task ID"
                          >
                            <Copy className="size-3" />
                          </button>
                        </div>
                      </td>

                      {/* Gate Entry & Truck */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-1 text-foreground font-semibold">
                            <Truck className="size-3 text-blue-500" />
                            <span>{truckDisplay || "â€”"}</span>
                          </div>
                          <div className="text-[10px] font-mono text-muted-foreground">
                            {gateEntryDisplay || "â€”"}
                          </div>
                        </div>
                      </td>

                      {/* ASN / PO / GRN */}
                      <td className="py-3.5 px-4 whitespace-nowrap font-mono text-[11px]">
                        <div className="space-y-0.5">
                          <div className="font-bold text-foreground">
                            {task.is_finished_goods
                              ? "Assembly Finished Goods"
                              : task.grn_number || "â€”"}
                          </div>
                          <div className="text-[10px] text-muted-foreground">
                            {task.is_finished_goods
                              ? `Source: ${task.source_location || "â€”"}`
                              : `PO: ${task.po_number || "â€”"} Â· ASN: ${task.asn_number || "â€”"}`}
                          </div>
                        </div>
                      </td>

                      {/* Material & Qty */}
                      <td className="py-3.5 px-4">
                        <div className="space-y-0.5 min-w-[140px]">
                          <p className="font-bold text-foreground text-xs">{task.material_name}</p>
                          <div className="flex items-center gap-1.5 text-[11px]">
                            <code className="text-[10px] px-1.5 py-0.2 bg-muted rounded font-mono">
                              {task.item_code}
                            </code>
                            <span className="font-bold text-primary">
                              {(task.putaway_quantity ?? task.quantity).toLocaleString()} {task.uom}
                            </span>
                          </div>
                        </div>
                      </td>

                      {/* Material QR */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <Badge
                          variant="secondary"
                          className="font-mono text-[11px] gap-1 px-2 py-0.5 bg-muted/60 hover:bg-muted font-normal cursor-pointer"
                          onClick={(e) => {
                            e.stopPropagation();
                            copyToClipboard(qrDisplay ?? "", "Material QR");
                          }}
                        >
                          <QrCode className="size-3 text-primary" />
                          <span className="truncate max-w-[110px]" title={qrDisplay}>
                            {qrDisplay || "QR not recorded"}
                          </span>
                        </Badge>
                      </td>

                      {/* Assigned Dock */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <Badge
                          variant="outline"
                          className="font-mono text-[11px] gap-1 bg-background"
                        >
                          <MapPin className="size-3 text-blue-500" />
                          {dockDisplay || "â€”"}
                        </Badge>
                      </td>

                      {/* Assigned Store Manager (READ-ONLY) */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <div className="size-6 rounded-full bg-primary/10 text-primary flex items-center justify-center font-bold text-[10px]">
                            {(assignedSm || "â€”").charAt(0).toUpperCase()}
                          </div>
                          <div>
                            <p className="font-semibold text-foreground text-xs">
                              {assignedSm || "â€”"}
                            </p>
                            <p className="text-[10px] text-muted-foreground">
                              {task.assigned_store_name ||
                                getStoreName(task.destination_store_id) ||
                                "â€”"}
                            </p>
                          </div>
                        </div>
                      </td>

                      {/* Status */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <StatusBadge status={task.status} />
                      </td>

                      {/* Actions */}
                      <td className="py-3.5 px-4 whitespace-nowrap text-right">
                        <div
                          className="flex items-center justify-end gap-1.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {!isTrackingOnly && !isCompleted && (
                            <Button
                              size="sm"
                              className="h-7 px-2.5 rounded-lg text-xs gap-1 font-bold bg-primary text-primary-foreground hover:bg-primary/90"
                              onClick={() => handleOpenPutawayForTask(task)}
                            >
                              <QrCode className="size-3" /> Put Away
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="sm"
                            className="size-7 p-0 rounded-lg"
                            onClick={() => setSelectedTaskDetails(task)}
                            title="View Full Task Details"
                          >
                            <Eye className="size-3.5 text-muted-foreground hover:text-foreground" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        /* CARDS VIEW */
        <div className="grid gap-4 lg:grid-cols-2">
          {filteredTasks.map((task) => {
            const assignedSm =
              task.assigned_store_manager_name ||
              task.assigned_store_manager_username ||
              task.assigned_to;
            const dockDisplay =
              task.assigned_dock || task.assigned_dock_code || task.source_location;
            const qrDisplay = task.material_qr || task.barcode_value;
            const truckDisplay = task.truck_number || task.vehicle_number;
            const isCompleted = ["PUTAWAY_COMPLETED", "CANCELLED"].includes((task.status || "").toUpperCase());

            return (
              <Card
                key={task.id}
                className="rounded-2xl p-5 shadow-sm border hover:border-primary/40 transition-all cursor-pointer space-y-4"
                onClick={() => setSelectedTaskDetails(task)}
              >
                {/* Header */}
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        Putaway Task
                      </p>
                      <Badge variant="outline" className="font-mono text-[10px] py-0 px-1.5">
                        {dockDisplay || "â€”"}
                      </Badge>
                    </div>
                    <h2 className="font-mono text-base font-bold text-primary mt-0.5">
                      {task.task_number}
                    </h2>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={task.status} />
                    {!isTrackingOnly && !isCompleted && (
                      <Button
                        size="sm"
                        className="h-7 px-2.5 rounded-lg text-xs gap-1 font-bold bg-primary text-primary-foreground hover:bg-primary/90"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOpenPutawayForTask(task);
                        }}
                      >
                        <QrCode className="size-3" /> Put Away
                      </Button>
                    )}
                  </div>
                </div>

                {/* Material Info */}
                <div className="rounded-xl border bg-muted/20 p-3 flex items-center justify-between">
                  <div className="space-y-0.5">
                    <p className="font-bold text-foreground text-sm">{task.material_name}</p>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-mono text-muted-foreground">{task.item_code}</span>
                      <span className="text-muted-foreground">Â·</span>
                      <span className="font-mono text-primary font-semibold">
                        {task.is_finished_goods
                          ? "Assembly Finished Goods"
                          : `GRN: ${task.grn_number || "â€”"}`}
                      </span>
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="text-xs text-muted-foreground uppercase font-semibold">
                      Qty Remaining
                    </span>
                    <p className="text-lg font-black text-primary font-mono">
                      {task.quantity.toLocaleString()} {task.uom}
                    </p>
                  </div>
                </div>

                {/* Details Grid */}
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg border p-2 space-y-1">
                    <p className="text-[10px] text-muted-foreground uppercase font-bold flex items-center gap-1">
                      <Truck className="size-3 text-blue-500" /> Vehicle / Gate Entry
                    </p>
                    <p className="font-semibold text-foreground truncate">{truckDisplay || "â€”"}</p>
                    <p className="text-[10px] font-mono text-muted-foreground">
                      {task.gate_entry_number || "â€”"}
                    </p>
                  </div>
                  <div className="rounded-lg border p-2 space-y-1">
                    <p className="text-[10px] text-muted-foreground uppercase font-bold flex items-center gap-1">
                      <UserCheck className="size-3 text-emerald-600" /> Store Manager
                    </p>
                    <p className="font-semibold text-foreground truncate">{assignedSm || "â€”"}</p>
                    <p className="text-[10px] text-muted-foreground truncate">
                      {task.assigned_store_name || getStoreName(task.destination_store_id) || "â€”"}
                    </p>
                  </div>
                </div>

                {/* Footer with Material QR */}
                <div className="pt-2 border-t flex items-center justify-between text-xs text-muted-foreground">
                  <div className="flex items-center gap-1.5">
                    <QrCode className="size-3.5 text-primary" />
                    <code className="font-mono text-[11px] bg-muted px-1.5 py-0.5 rounded text-foreground truncate max-w-[180px]">
                      {qrDisplay || "QR not recorded"}
                    </code>
                  </div>
                  <span className="text-[10px]">
                    Created: {new Date(task.created_at).toLocaleDateString()}
                  </span>
                </div>
              </Card>
            );
          })}
        </div>
      )}
      </>
      )}

      <Dialog open={!isTrackingOnly && !!assignRackTasks} onOpenChange={(open) => !open && !assigningRack && setAssignRackTasks(null)}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-x-hidden overflow-y-auto rounded-3xl border-[#DCE6F3] bg-[#F5F8FF] p-0 sm:rounded-3xl [&>button:last-child]:text-white [&>button:last-child]:opacity-90">
          <DialogHeader className="border-b border-white/15 bg-[#0B2A55] px-7 py-5 pr-14 text-left">
            <DialogTitle className="text-xl font-extrabold tracking-tight text-white sm:text-2xl">Assign Rack</DialogTitle>
            <DialogDescription className="text-sm font-medium text-blue-100/85">
              Select an available storage rack for all unfinished batches in {assignRackTasks?.[0]?.grn_number}.
            </DialogDescription>
          </DialogHeader>

          {(() => {
            const required = (assignRackTasks || []).reduce(
              (sum, task) =>
                sum +
                Math.max(0, Number(task.quantity || 0) - Number(task.putaway_quantity || 0)),
              0,
            );
            const eligibleLocations = storageLocations.filter(
              (location) => Number(location.available_capacity || 0) >= required,
            );
            return (
              <div className="space-y-5 p-6 sm:p-7">
                <div className="grid grid-cols-1 gap-4 rounded-2xl border border-[#DCE6F3] bg-white p-4 shadow-sm sm:grid-cols-3">
                  <div>
                    <p className="text-xs font-semibold text-[#526580]">GRN Number</p>
                    <p className="mt-0.5 font-mono text-sm font-bold text-[#101D3A]">{assignRackTasks?.[0]?.grn_number}</p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-[#526580]">Unfinished Batches</p>
                    <p className="mt-0.5 text-lg font-extrabold tabular-nums text-[#101D3A]">{assignRackTasks?.length || 0}</p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-[#526580]">Required Capacity</p>
                    <p className="mt-0.5 text-lg font-extrabold tabular-nums text-[#101D3A]">{required.toLocaleString()} {assignRackTasks?.[0]?.uom}</p>
                  </div>
                </div>

                {loadingLocations ? (
                  <div className="grid h-40 place-items-center">
                    <Loader2 className="size-7 animate-spin text-[#0866FF]" />
                  </div>
                ) : eligibleLocations.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-[#DCE6F3] bg-white p-8 text-center text-sm font-medium text-[#526580]">
                    No active rack has enough available capacity for this GRN.
                  </div>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {eligibleLocations.map((location) => {
                      const selected = selectedLocationId === location.id;
                      return (
                        <button
                          type="button"
                          key={location.id}
                          onClick={() => setSelectedLocationId(location.id)}
                          className={cn(
                            "rounded-2xl border p-4 text-left transition-all",
                            selected
                              ? "border-[#0866FF] bg-gradient-to-br from-blue-50 to-white shadow-sm ring-2 ring-[#0866FF]/10"
                              : "border-[#DCE6F3] bg-white hover:border-[#B8D2FF] hover:shadow-sm",
                          )}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <p className="font-mono text-sm font-extrabold text-[#101D3A]">{location.rack || location.bin}</p>
                              <p className="mt-1 font-mono text-xs font-medium text-[#526580]">{location.zone} / {location.bin}</p>
                            </div>
                            {selected && <CheckCircle2 className="size-5 text-[#0866FF]" />}
                          </div>
                          <div className="mt-4 flex justify-between text-xs font-semibold text-[#526580]">
                            <span>Available Capacity</span>
                            <span>{Number(location.available_capacity).toLocaleString()}</span>
                          </div>
                          <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full rounded-full bg-[#0866FF]"
                              style={{ width: `${Math.min(100, Number(location.utilization_percent || 0))}%` }}
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="flex justify-end gap-3 border-t border-[#DCE6F3] pt-4">
                  <Button variant="outline" className="h-10 rounded-xl border-[#DCE6F3] bg-white px-5 text-sm font-bold text-[#101D3A] hover:bg-blue-50" onClick={() => setAssignRackTasks(null)} disabled={assigningRack}>
                    Cancel
                  </Button>
                  <Button className="h-10 rounded-xl bg-[#0866FF] px-5 text-sm font-bold text-white shadow-sm hover:bg-[#0757D9]" onClick={() => void handleAssignRack()} disabled={!selectedLocationId || assigningRack}>
                    {assigningRack && <Loader2 className="size-4 animate-spin" />}
                    Assign Rack
                  </Button>
                </div>
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>

      <Dialog open={!isTrackingOnly && !!selectedGrnTasks} onOpenChange={(open) => !open && setSelectedGrnTasks(null)}>
        <DialogContent className="max-h-[90vh] max-w-5xl overflow-hidden rounded-2xl border-[#DCE6F3] bg-[#F5F8FF] p-0 [&>button]:right-5 [&>button]:top-5 [&>button]:text-white/80 [&>button:hover]:text-white">
          <DialogHeader className="shrink-0 bg-[#0B2A55] px-6 py-5 pr-14 text-left text-white sm:px-8">
            <DialogTitle className="text-xl font-extrabold tracking-tight text-white sm:text-2xl">
              Scan QR / Select Assigned Batch
            </DialogTitle>
            <DialogDescription className="mt-1 font-mono text-sm font-semibold text-blue-100 sm:text-base">
              {selectedGrnTasks?.[0]?.grn_number}
            </DialogDescription>
          </DialogHeader>

          {selectedGrnTasks && (() => {
            const unfinished = selectedGrnTasks.filter(
              (task) => !["PUTAWAY_COMPLETED", "COMPLETED", "STORED", "CANCELLED"].includes((task.status || "").toUpperCase()),
            );
            const remaining = unfinished.reduce(
              (sum, task) =>
                sum +
                Math.max(0, Number(task.quantity || 0) - Number(task.putaway_quantity || 0)),
              0,
            );
            return (
              <div className="max-h-[calc(90vh-5.5rem)] space-y-4 overflow-y-auto p-5 sm:p-7">
                <div className="grid grid-cols-2 gap-3 rounded-2xl border border-[#DCE6F3] bg-white p-4 shadow-sm md:grid-cols-4 md:gap-5">
                  <div className="min-w-0"><p className="text-[11px] font-bold uppercase tracking-wide text-[#526580]">GRN Number</p><p className="mt-1 break-all font-mono text-sm font-bold text-[#101D3A]">{selectedGrnTasks[0]?.grn_number ?? "—"}</p></div>
                  <div><p className="text-[11px] font-bold uppercase tracking-wide text-[#526580]">Materials</p><p className="mt-1 text-base font-black text-[#101D3A]">{new Set(selectedGrnTasks.map((task) => task.item_code)).size}</p></div>
                  <div><p className="text-[11px] font-bold uppercase tracking-wide text-[#526580]">Batches</p><p className="mt-1 text-base font-black text-[#101D3A]">{unfinished.length}</p></div>
                  <div><p className="text-[11px] font-bold uppercase tracking-wide text-[#526580]">Remaining to Put Away</p><p className="mt-1 text-base font-black text-[#101D3A]">{remaining.toLocaleString()} {selectedGrnTasks[0]?.uom ?? ""}</p></div>
                </div>

                <p className="text-sm font-medium leading-6 text-[#526580]">
                  Only assigned, unfinished batches are shown. Select a batch to scan its material and rack QR and confirm putaway.
                </p>

                <div className="overflow-x-auto rounded-2xl border border-[#DCE6F3] bg-white shadow-sm">
                  <table className="w-full min-w-[720px] border-collapse text-left text-sm">
                    <thead className="bg-[#0d568d] text-white">
                      <tr>
                        <th className="border-r border-white/20 px-4 py-3 font-bold">Material / Batch</th>
                        <th className="border-r border-white/20 px-4 py-3 font-bold">Remaining to Put Away</th>
                        <th className="border-r border-white/20 px-4 py-3 font-bold">Assigned Rack</th>
                        <th className="px-4 py-3 text-right font-bold">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {unfinished.map((task) => (
                        <tr key={task.id} className="bg-[#F8FAFD] text-[#101D3A]">
                          <td className="border-r border-t border-[#DCE6F3] px-4 py-3">
                            <p className="font-bold">{task.material_name}</p>
                            <p className="mt-1 font-mono text-xs font-semibold text-[#526580]">{task.batch_number || task.handling_unit_id || task.task_number}</p>
                          </td>
                          <td className="border-r border-t border-[#DCE6F3] px-4 py-3 font-bold">
                            {Math.max(0, Number(task.quantity || 0) - Number(task.putaway_quantity || 0)).toLocaleString()} {task.uom}
                          </td>
                          <td className="border-r border-t border-[#DCE6F3] px-4 py-3">
                            <Badge variant="outline" className="rounded-full border-[#DCE6F3] bg-[#EEF4FF] px-3 py-1 font-mono text-xs font-semibold text-[#0B2A55]">
                              {task.destination_bin_code || task.destination_bin || task.destination_rack || "Not assigned"}
                            </Badge>
                          </td>
                          <td className="border-t border-[#DCE6F3] px-4 py-3 text-right">
                            <Button variant="outline" className="h-9 min-w-28 rounded-xl border-[#DCE6F3] bg-white text-sm font-bold text-[#101D3A] shadow-sm hover:bg-blue-50" onClick={() => handleOpenPutawayForTask(task)}>
                              Scan QR
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>

      <Dialog open={!!selectedBinQr} onOpenChange={(open) => !open && setSelectedBinQr(null)}>
        <DialogContent className="max-w-lg rounded-3xl border-slate-300 bg-slate-50 p-7">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-2xl font-black text-slate-900">
              <QrCode className="size-6 text-[#0d568d]" /> Assigned BIN QR
            </DialogTitle>
            <DialogDescription className="text-base font-bold text-slate-700">
              Scan this QR to select BIN {selectedBinQr?.binCode} for the current putaway task.
            </DialogDescription>
          </DialogHeader>

          {selectedBinQr && (
            <div className="space-y-5 pt-2">
              <div className="rounded-2xl border border-slate-300 bg-white p-5 shadow-sm">
                <img
                  src={selectedBinQr.dataUrl}
                  alt={`QR code for BIN ${selectedBinQr.binCode}`}
                  className="mx-auto aspect-square w-full max-w-[360px] object-contain"
                />
                <p className="mt-3 text-center font-mono text-lg font-black text-slate-950">
                  {selectedBinQr.binCode}
                </p>
              </div>

              <Button
                type="button"
                className="h-12 w-full rounded-xl bg-[#0d568d] text-base font-extrabold text-white hover:bg-[#0a4776]"
                onClick={() => {
                  const link = document.createElement("a");
                  link.href = selectedBinQr.dataUrl;
                  link.download = `BIN-${selectedBinQr.binCode.replace(/[^a-z0-9._-]+/gi, "-")}-QR.png`;
                  document.body.appendChild(link);
                  link.click();
                  window.setTimeout(() => link.remove(), 1000);
                }}
              >
                <Download className="size-5" /> Download BIN QR
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!materialQrPreview} onOpenChange={(open) => !open && setMaterialQrPreview(null)}>
        <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden rounded-2xl border-[#DCE6F3] bg-white p-0 shadow-2xl sm:max-w-md [&>button]:right-5 [&>button]:top-5 [&>button]:text-white">
          <DialogHeader className="shrink-0 bg-[#0B2A55] px-6 py-5 pr-14 text-left">
            <DialogTitle className="flex items-center gap-3 text-lg font-extrabold text-white"><QrCode className="size-5" /> Material QR Code</DialogTitle>
            <DialogDescription className="mt-2 text-xs text-blue-100/80">Existing material QR for this putaway task. Previewing does not validate or confirm putaway.</DialogDescription>
          </DialogHeader>
          {materialQrPreview && <>
            <div className="min-h-0 space-y-4 overflow-y-auto bg-[#F8FAFD] p-6 text-center">
              <div className="rounded-xl border border-[#DCE6F3] bg-white p-4"><img src={materialQrPreview.dataUrl} alt="Material QR code" className="mx-auto aspect-square w-full max-w-64 object-contain" /></div>
              <p className="text-sm font-bold text-[#101D3A]">{executionTask?.material_name || executionTask?.item_code}</p>
              <p className="break-all rounded-xl border border-[#DCE6F3] bg-white p-3 font-mono text-xs text-[#0866FF]">{materialQrPreview.value}</p>
            </div>
            <div className="flex shrink-0 justify-end gap-2 border-t border-[#DCE6F3] bg-white px-6 py-4">
              <Button variant="outline" className="rounded-xl" onClick={() => setMaterialQrPreview(null)}>Close</Button>
              <Button className="rounded-xl bg-[#0866FF] font-bold text-white hover:bg-[#0054D6]" asChild><a href={materialQrPreview.dataUrl} download={`Material-${(executionTask?.item_code || "QR").replace(/[^a-z0-9._-]+/gi, "-")}-QR.png`}><Download className="size-4" /> Download PNG</a></Button>
            </div>
          </>}
        </DialogContent>
      </Dialog>

      {/* ========================================================================= */}
      {/* 3-STEP QR PUTAWAY EXECUTION MODAL (PRIMARY REQUIREMENT)                  */}
      {/* ========================================================================= */}
      <Dialog
        open={!isTrackingOnly && isPutawayModalOpen}
        onOpenChange={(open) => !isExecuting && setIsPutawayModalOpen(open)}
      >
        <DialogContent className="max-h-[90vh] max-w-4xl overflow-x-hidden overflow-y-auto rounded-2xl border-[#DCE6F3] bg-[#F5F8FF] p-5 [&>button:last-child]:text-white [&>button:last-child]:opacity-90 [&>button:last-child]:hover:opacity-100 sm:p-6">
          <DialogHeader className="-mx-5 -mt-5 mb-1 rounded-t-2xl border-b border-white/15 bg-[#0B2A55] px-5 py-4 sm:-mx-6 sm:-mt-6 sm:px-6">
            <div className="flex items-center">
              <div className="flex items-center gap-3">
                <div className="flex size-10 items-center justify-center rounded-xl border border-white/20 bg-white/10 text-white">
                  <QrCode className="size-5" />
                </div>
                <div>
                  <DialogTitle className="text-xl font-extrabold tracking-tight text-white sm:text-2xl">Scan Material &amp; BIN</DialogTitle>
                  <DialogDescription className="mt-1 text-sm font-medium text-blue-100/85">
                    Scan the existing material QR first, then scan the assigned BIN QR.
                  </DialogDescription>
                </div>
              </div>
            </div>
          </DialogHeader>

          {executionTask && (
            <div className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-2xl border border-[#DCE6F3] bg-white p-4 text-[#101D3A] shadow-sm sm:grid-cols-3">
              <div className="col-span-2 text-base font-black sm:col-span-3">{executionTask.material_name}</div>
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-[#526580]">GRN</p>
                <p className="font-mono text-sm font-black">{executionTask.grn_number}</p>
              </div>
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-[#526580]">Pending quantity</p>
                <p className="text-sm font-black">
                  {Math.max(0, Number(executionTask.quantity || 0) - Number(executionTask.putaway_quantity || 0)).toLocaleString()} {executionTask.uom}
                </p>
              </div>
              <div className="col-span-2 sm:col-span-1">
                <p className="text-xs font-bold uppercase tracking-wide text-[#526580]">Batch</p>
                <p className="break-all font-mono text-sm font-black">
                  {executionTask.batch_number || executionTask.handling_unit_id || executionTask.task_number}
                </p>
              </div>
            </div>
          )}

          {/* Internal progress state; hidden to match the streamlined scanner reference. */}
          <div className="hidden grid-cols-3 gap-2 border-y py-3">
            <div
              className={cn(
                "flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer",
                putawayStep === 1
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : grnData
                    ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                    : "bg-muted/40 text-muted-foreground",
              )}
              onClick={() => !isExecuting && setPutawayStep(1)}
            >
              <span className="size-5 rounded-full border border-current flex items-center justify-center text-[10px] font-bold shrink-0">
                {grnData ? "âœ“" : "1"}
              </span>
              <span className="truncate">1. GRN Material QR</span>
            </div>

            <div
              className={cn(
                "flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer",
                putawayStep === 2
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : binData
                    ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                    : "bg-muted/40 text-muted-foreground",
                !grnData && "opacity-50 pointer-events-none",
              )}
              onClick={() => grnData && !isExecuting && setPutawayStep(2)}
            >
              <span className="size-5 rounded-full border border-current flex items-center justify-center text-[10px] font-bold shrink-0">
                {binData ? "âœ“" : "2"}
              </span>
              <span className="truncate">2. Destination Bin QR</span>
            </div>

            <div
              className={cn(
                "flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer",
                putawayStep === 3
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : executionResult
                    ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                    : "bg-muted/40 text-muted-foreground",
                (!grnData || !binData) && "opacity-50 pointer-events-none",
              )}
              onClick={() => grnData && binData && !isExecuting && setPutawayStep(3)}
            >
              <span className="size-5 rounded-full border border-current flex items-center justify-center text-[10px] font-bold shrink-0">
                {executionResult ? "âœ“" : "3"}
              </span>
              <span className="truncate">3. Confirm Quantity</span>
            </div>
          </div>

          {/* SUCCESS BANNER WHEN COMPLETED */}
          {executionResult ? (
            <div className="space-y-5 py-6 text-center">
              <CheckCircle2 className="mx-auto size-14 text-emerald-600" />
              <div>
                <h3 className="text-xl font-black text-slate-900">Putaway Confirmed</h3>
                <p className="mt-1 text-base text-slate-600">{executionResult.message}</p>
              </div>
              <Button className="h-11 rounded-xl px-6 font-extrabold" onClick={() => setIsPutawayModalOpen(false)}>
                Close
              </Button>
            </div>
          ) : (
            <div className="space-y-4 py-2">
              <CompactQrInput
                label="Material QR"
                placeholder="Scan material QR"
                value={materialScanValue}
                onValueChange={setMaterialScanValue}
                onScan={(value) => void handleResolveGrnQr(value)}
                disabled={isResolvingGrn || isExecuting}
                onViewQr={() => void handleViewMaterialQr()}
                showInfo
              />

              <CompactQrInput
                label="BIN QR"
                shortBinValue
                placeholder="Scan BIN QR"
                value={binScanValue}
                onValueChange={setBinScanValue}
                onScan={(value) => void handleResolveBinQr(value)}
                disabled={!grnData || isResolvingBin || isExecuting}
                onViewQr={() => void handleViewAssignedBinQr()}
              />
              {!grnData && (
                <p className="-mt-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800">
                  {isResolvingGrn
                    ? "Validating the material QR before enabling BIN scanningâ€¦"
                    : "Validate the Material QR first to enable BIN camera and image upload."}
                </p>
              )}

              <div className="space-y-2 rounded-2xl border border-[#DCE6F3] bg-white p-4 shadow-sm">
                <label className="text-sm font-bold text-[#101D3A]">
                  Stored quantity ({grnData?.uom || executionTask?.uom || "PCS"})
                </label>
                <Input
                  type="number"
                  min="0.0001"
                  step="any"
                  value={putawayQuantity}
                  onChange={(event) => setPutawayQuantity(event.target.value)}
                  disabled={!grnData || isExecuting}
                  className="h-11 rounded-xl border-[#DCE6F3] bg-[#F8FAFD] px-4 text-sm font-semibold text-[#101D3A] focus-visible:ring-2 focus-visible:ring-[#0866FF]/20"
                />
                <p className="text-sm font-semibold text-[#526580]">
                  Rack space available: {binData ? Number(binData.available_capacity).toLocaleString() : "â€”"} {grnData?.uom || executionTask?.uom || "PCS"}.
                </p>
              </div>

              <div className="flex justify-end gap-3 border-t border-[#DCE6F3] pt-4">
                <Button type="button" variant="outline" className="h-11 rounded-xl border-[#DCE6F3] bg-white px-6 text-sm font-bold text-[#101D3A] hover:bg-blue-50" onClick={() => setIsPutawayModalOpen(false)} disabled={isExecuting}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  className="h-11 rounded-xl bg-[#0866FF] px-6 text-sm font-bold text-white shadow-sm hover:bg-[#0757D9]"
                  onClick={() => void handleConfirmPutaway()}
                  disabled={!grnData || !binData || !putawayQuantity || Number(putawayQuantity) <= 0 || isExecuting}
                >
                  {isExecuting && <Loader2 className="size-4 animate-spin" />}
                  Confirm Putaway
                </Button>
              </div>
            </div>
          )}

          {false && (
          <>
          {executionResult ? (
            <div className="space-y-4 py-4 text-center">
              <div className="mx-auto size-14 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                <CheckCircle2 className="size-8" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-black text-foreground">
                  Putaway Transaction Confirmed
                </h3>
                <p className="text-xs text-muted-foreground">{executionResult.message}</p>
              </div>

              <div className="rounded-2xl border bg-muted/20 p-4 max-w-md mx-auto grid grid-cols-2 gap-3 text-xs text-left">
                <div>
                  <span className="text-muted-foreground text-[10px] uppercase font-bold">
                    Material
                  </span>
                  <p className="font-bold text-foreground">
                    {executionResult.material_name} ({executionResult.material_code})
                  </p>
                </div>
                <div>
                  <span className="text-muted-foreground text-[10px] uppercase font-bold">
                    Destination Bin
                  </span>
                  <p className="font-bold font-mono text-primary">{executionResult.bin_code}</p>
                </div>
                <div>
                  <span className="text-muted-foreground text-[10px] uppercase font-bold">
                    Putaway Quantity
                  </span>
                  <p className="font-bold text-foreground">
                    {executionResult.putaway_quantity} {grnData?.uom}
                  </p>
                </div>
                <div>
                  <span className="text-muted-foreground text-[10px] uppercase font-bold">
                    Remaining Available
                  </span>
                  <p className="font-bold text-foreground">
                    {executionResult.remaining_available_quantity} {grnData?.uom}
                  </p>
                </div>
                <div className="col-span-2 pt-2 border-t flex items-center justify-between">
                  <span className="text-muted-foreground font-semibold">Putaway Status:</span>
                  <Badge
                    variant={
                      executionResult.putaway_status === "COMPLETED" ? "default" : "secondary"
                    }
                    className="font-bold"
                  >
                    {executionResult.putaway_status}
                  </Badge>
                </div>
              </div>

              <div className="flex justify-center gap-2 pt-2">
                <Button
                  variant="outline"
                  className="rounded-xl text-xs"
                  onClick={() => {
                    setExecutionResult(null);
                    setGrnData(null);
                    setBinData(null);
                    setPutawayStep(1);
                  }}
                >
                  <QrCode className="size-3.5 mr-1" /> Put Away Another QR
                </Button>
                <Button
                  className="rounded-xl text-xs font-bold"
                  onClick={() => setIsPutawayModalOpen(false)}
                >
                  Close & Done
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-4 py-2">
              {/* STEP 1: SCAN / UPLOAD GRN MATERIAL QR */}
              {putawayStep === 1 && (
                <div className="space-y-4">
                  <QrScanWidget
                    title="Scan / Upload GRN Material QR Code"
                    placeholder="e.g. QR-MAT-RAW-001, HU-2026-0001, or paste full QR payload"
                    onResolvedCode={(code) => void handleResolveGrnQr(code)}
                    isResolving={isResolvingGrn}
                  />

                  {/* If GRN already resolved, show full Read-Only details */}
                  {grnData && (
                    <div className="rounded-2xl border bg-emerald-500/5 border-emerald-500/25 p-4 space-y-3">
                      <div className="flex items-center justify-between border-b pb-2">
                        <div className="flex items-center gap-2">
                          <CheckCircle2 className="size-4 text-emerald-600" />
                          <span className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                            GRN Material Identified (Read-Only)
                          </span>
                        </div>
                        <Badge variant="outline" className="font-mono text-[10px] bg-background">
                          {grnData?.grn_number}
                        </Badge>
                      </div>

                      {/* Autofilled Fields Grid */}
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                        <div>
                          <span className="text-[10px] text-muted-foreground uppercase font-bold">
                            Material Code
                          </span>
                          <p className="font-mono font-bold text-foreground">
                            {grnData?.material_code}
                          </p>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted-foreground uppercase font-bold">
                            Material Name
                          </span>
                          <p className="font-bold text-foreground truncate">
                            {grnData?.material_name}
                          </p>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted-foreground uppercase font-bold">
                            Category & Variant
                          </span>
                          <p className="text-foreground truncate">
                            {grnData?.material_category} Â· {grnData?.material_variant}
                          </p>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted-foreground uppercase font-bold">
                            PO / ASN Number
                          </span>
                          <p className="font-mono text-foreground">
                            {grnData?.po_number} / {grnData?.asn_number}
                          </p>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted-foreground uppercase font-bold">
                            Batch / Lot #
                          </span>
                          <p className="font-mono text-foreground">{grnData?.batch_lot_number}</p>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted-foreground uppercase font-bold">
                            Supplier
                          </span>
                          <p className="text-foreground truncate">{grnData?.supplier_name}</p>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted-foreground uppercase font-bold">
                            Gate Entry & Truck
                          </span>
                          <p className="text-foreground">
                            {grnData?.gate_entry_number} ({grnData?.truck_number})
                          </p>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted-foreground uppercase font-bold">
                            Assigned Dock
                          </span>
                          <p className="font-mono text-foreground">{grnData?.dock_code}</p>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted-foreground uppercase font-bold">
                            Assigned Store Manager
                          </span>
                          <p className="font-bold text-foreground">
                            {grnData?.assigned_store_manager}
                          </p>
                        </div>
                      </div>

                      {/* Quantity Summary Card */}
                      <div className="rounded-xl border bg-background p-3 grid grid-cols-3 gap-2 text-center font-mono">
                        <div>
                          <span className="text-[10px] text-muted-foreground uppercase font-sans">
                            Received Qty
                          </span>
                          <p className="font-bold text-foreground text-sm mt-0.5">
                            {grnData?.received_quantity} {grnData?.uom}
                          </p>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted-foreground uppercase font-sans">
                            Already Put Away
                          </span>
                          <p className="font-bold text-muted-foreground text-sm mt-0.5">
                            {grnData?.already_put_away_quantity} {grnData?.uom}
                          </p>
                        </div>
                        <div>
                          <span className="text-[10px] text-primary uppercase font-sans font-bold">
                            Available for Putaway
                          </span>
                          <p className="font-black text-primary text-base mt-0.5">
                            {grnData?.available_quantity} {grnData?.uom}
                          </p>
                        </div>
                      </div>

                      <div className="flex justify-end pt-1">
                        <Button
                          size="sm"
                          className="rounded-xl text-xs gap-1 font-bold"
                          onClick={() => setPutawayStep(2)}
                        >
                          Proceed to Scan Bin QR <ChevronRight className="size-3.5" />
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* STEP 2: SCAN / UPLOAD DESTINATION BIN QR */}
              {putawayStep === 2 && grnData && (
                <div className="space-y-4">
                  {/* Summary of Selected Material */}
                  {grnData && (
                    <div className="rounded-xl border bg-muted/20 p-3 flex items-center justify-between text-xs">
                      <div>
                        <span className="text-[10px] text-muted-foreground uppercase font-bold">
                          Received Stock
                        </span>
                        <p className="font-bold text-foreground">
                          {grnData?.material_name} ({grnData?.material_code})
                        </p>
                        <p className="text-[10px] text-muted-foreground">
                          GRN: {grnData?.grn_number} Â· Available:{" "}
                          <b className="text-primary">
                            {grnData?.available_quantity} {grnData?.uom}
                          </b>
                        </p>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-xs h-7"
                        onClick={() => setPutawayStep(1)}
                      >
                        Change Material QR
                      </Button>
                    </div>
                  )}

                  <QrScanWidget
                    title="Scan / Upload Destination Bin QR Code"
                    placeholder="e.g. BIN-RAW-001, BIN-ELEC-A1, or paste Bin QR payload"
                    onResolvedCode={(code) => void handleResolveBinQr(code)}
                    isResolving={isResolvingBin}
                  />

                  {/* If Bin already resolved, show Bin Card */}
                  {binData && (
                    <div className="rounded-2xl border bg-blue-500/5 border-blue-500/25 p-4 space-y-3">
                      <div className="flex items-center justify-between border-b pb-2">
                        <div className="flex items-center gap-2">
                          <CheckCircle2 className="size-4 text-blue-600" />
                          <span className="text-xs font-bold text-blue-900 dark:text-blue-300">
                            Destination Bin Identified (Read-Only)
                          </span>
                        </div>
                        <Badge variant="default" className="font-mono text-[10px]">
                          {binData?.bin_code}
                        </Badge>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                        <div>
                          <span className="text-[10px] text-muted-foreground uppercase font-bold">
                            Bin Code
                          </span>
                          <p className="font-mono font-bold text-foreground">{binData?.bin_code}</p>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted-foreground uppercase font-bold">
                            Zone / Rack
                          </span>
                          <p className="font-semibold text-foreground">
                            {binData?.zone_code} Â· {binData?.rack}
                          </p>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted-foreground uppercase font-bold">
                            Store
                          </span>
                          <p className="text-foreground">
                            {binData?.store_name} ({binData?.store_code})
                          </p>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted-foreground uppercase font-bold">
                            Bin Status
                          </span>
                          <p className="font-bold text-emerald-600 dark:text-emerald-400">
                            {binData?.status}
                          </p>
                        </div>
                      </div>

                      {/* Capacity Bar */}
                      <div className="rounded-xl border bg-background p-3 space-y-1.5">
                        <div className="flex justify-between text-xs font-semibold">
                          <span className="text-muted-foreground">Bin Occupancy</span>
                          <span className="font-mono text-primary font-bold">
                            {binData?.occupied_quantity} / {binData?.capacity} (
                            {binData?.occupancy_percentage}%)
                          </span>
                        </div>
                        <div className="h-2 w-full bg-muted rounded-full overflow-hidden">
                          <div
                            className={cn(
                              "h-full transition-all",
                              (binData?.occupancy_percentage ?? 0) > 90
                                ? "bg-red-500"
                                : (binData?.occupancy_percentage ?? 0) > 70
                                  ? "bg-amber-500"
                                  : "bg-emerald-500",
                            )}
                            style={{ width: `${Math.min(100, binData?.occupancy_percentage ?? 0)}%` }}
                          />
                        </div>
                        <div className="flex justify-between text-[10px] text-muted-foreground">
                          <span>
                            Available Capacity: <b>{binData?.available_capacity} units</b>
                          </span>
                          <span>Max Capacity: {binData?.capacity} units</span>
                        </div>
                      </div>

                      <div className="flex justify-between pt-1">
                        <Button
                          variant="outline"
                          size="sm"
                          className="rounded-xl text-xs"
                          onClick={() => setPutawayStep(1)}
                        >
                          Back to Step 1
                        </Button>
                        <Button
                          size="sm"
                          className="rounded-xl text-xs font-bold gap-1"
                          onClick={() => setPutawayStep(3)}
                        >
                          Proceed to Quantity Confirmation <ChevronRight className="size-3.5" />
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* STEP 3: QUANTITY HANDLING & CONFIRMATION */}
              {putawayStep === 3 && grnData && binData && (
                <div className="space-y-4">
                  {/* Summary Comparison Header */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-xl border bg-muted/20 p-3 text-xs space-y-1">
                      <span className="text-[10px] text-muted-foreground uppercase font-bold flex items-center gap-1">
                        <Package className="size-3 text-primary" /> Material Source
                      </span>
                      <p className="font-bold text-foreground">{grnData?.material_name}</p>
                      <p className="font-mono text-muted-foreground text-[11px]">
                        {grnData?.material_code} Â· GRN: {grnData?.grn_number}
                      </p>
                      <p className="text-[11px]">
                        Available:{" "}
                        <b className="text-primary">
                          {grnData?.available_quantity} {grnData?.uom}
                        </b>
                      </p>
                    </div>

                    <div className="rounded-xl border bg-muted/20 p-3 text-xs space-y-1">
                      <span className="text-[10px] text-muted-foreground uppercase font-bold flex items-center gap-1">
                        <MapPin className="size-3 text-blue-500" /> Target Location
                      </span>
                      <p className="font-bold font-mono text-foreground">Bin: {binData?.bin_code}</p>
                      <p className="text-muted-foreground text-[11px]">
                        Zone: {binData?.zone_code} Â· Rack: {binData?.rack}
                      </p>
                      <p className="text-[11px]">
                        Bin Available Cap:{" "}
                        <b className="text-blue-600">{binData?.available_capacity} units</b>
                      </p>
                    </div>
                  </div>

                  {/* Quantity Input Card */}
                  <Card className="rounded-2xl p-4 border bg-card space-y-3">
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-foreground">
                        Quantity to Put Away ({grnData?.uom})
                      </label>
                      <div className="flex items-center gap-2">
                        <Input
                          type="number"
                          step="any"
                          min="0.0001"
                          max={grnData?.available_quantity}
                          value={putawayQuantity}
                          onChange={(e) => setPutawayQuantity(e.target.value)}
                          className="h-10 text-sm font-mono font-bold rounded-xl"
                          placeholder={`Enter quantity (max: ${grnData?.available_quantity})`}
                          disabled={isExecuting}
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-10 px-3 rounded-xl text-xs font-bold shrink-0"
                          onClick={() => setPutawayQuantity(String(grnData?.available_quantity))}
                        >
                          Max All ({grnData?.available_quantity})
                        </Button>
                      </div>
                    </div>

                    {/* Partial Putaway Simulation Breakdown */}
                    {(() => {
                      const qty = parseFloat(putawayQuantity) || 0;
                      const availableQuantity = grnData?.available_quantity ?? 0;
                      const rem = Math.max(0, availableQuantity - qty);
                      const isComplete = qty >= availableQuantity;

                      return (
                        <div className="rounded-xl border bg-muted/15 p-3 space-y-2 text-xs">
                          <div className="flex justify-between">
                            <span className="text-muted-foreground">Received Total:</span>
                            <span className="font-mono font-semibold">
                              {grnData?.received_quantity} {grnData?.uom}
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-muted-foreground">Already Put Away:</span>
                            <span className="font-mono font-semibold">
                              {grnData?.already_put_away_quantity} {grnData?.uom}
                            </span>
                          </div>
                          <div className="flex justify-between text-primary font-bold">
                            <span>This Putaway Transaction:</span>
                            <span className="font-mono">
                              +{qty} {grnData?.uom}
                            </span>
                          </div>
                          <div className="pt-2 border-t flex justify-between items-center">
                            <span className="font-semibold text-foreground">
                              Post-Transaction Outcome:
                            </span>
                            <Badge
                              variant={isComplete ? "default" : "secondary"}
                              className="font-bold"
                            >
                              {isComplete
                                ? "Status: Completed (0 Remaining)"
                                : `Status: Partially Completed (${rem} ${grnData?.uom} Remaining)`}
                            </Badge>
                          </div>
                        </div>
                      );
                    })()}
                  </Card>

                  {/* Actions */}
                  <div className="flex justify-between pt-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className="rounded-xl text-xs"
                      onClick={() => setPutawayStep(2)}
                      disabled={isExecuting}
                    >
                      Back to Bin Selection
                    </Button>
                    <Button
                      className="rounded-xl text-xs font-bold gap-1.5 px-5 bg-primary text-primary-foreground hover:bg-primary/90"
                      onClick={handleConfirmPutaway}
                      disabled={isExecuting || !putawayQuantity || parseFloat(putawayQuantity) <= 0}
                    >
                      {isExecuting ? (
                        <>
                          <Loader2 className="size-3.5 animate-spin" /> Confirming Putaway...
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="size-3.5" /> Confirm Putaway
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
          </>
          )}
        </DialogContent>
      </Dialog>

      {/* ========================================================================= */}
      {/* TASK DETAILS DIALOG (READ-ONLY AUDIT VIEW)                               */}
      {/* ========================================================================= */}
      <Dialog open={!!selectedTaskDetails} onOpenChange={() => setSelectedTaskDetails(null)}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-hidden rounded-2xl p-0 [&>button]:right-5 [&>button]:top-5 [&>button]:text-white/80 [&>button:hover]:text-white">
          <DialogHeader className="shrink-0 bg-gradient-to-r from-[#0B2A55] via-[#123C70] to-[#1769E0] px-5 py-5 pr-12 text-left text-white sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <div className="grid size-10 shrink-0 place-items-center rounded-xl border border-white/20 bg-white/10 text-white">
                <Package className="size-5" />
              </div>
              <div className="min-w-0 flex-1">
                <DialogTitle className="break-all text-base font-bold text-white">
                  Task #{selectedTaskDetails?.task_number}
                </DialogTitle>
                <DialogDescription className="mt-1 text-xs text-blue-100">
                  Putaway lifecycle details, material trace, and dock-allocated Store Manager.
                </DialogDescription>
              </div>
              {selectedTaskDetails && <StatusBadge status={selectedTaskDetails.status} />}
            </div>
          </DialogHeader>

          {selectedTaskDetails && (
            <div className="max-h-[calc(90vh-5.5rem)] space-y-4 overflow-y-auto bg-[#F4F7FC] p-4 sm:p-6">
              {/* Material Details Card */}
              <div className="space-y-3 rounded-2xl border border-[#DCE6F3] bg-white p-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#DCE6F3] pb-3">
                  <div className="space-y-0.5">
                    <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
                      Material Specification
                    </p>
                    <h3 className="text-sm font-bold text-foreground">
                      {selectedTaskDetails.material_name}
                    </h3>
                  </div>
                  <div className="text-right font-mono">
                    <span className="text-[10px] text-muted-foreground uppercase font-sans">
                      Remaining Qty
                    </span>
                    <p className="text-lg font-black text-primary">
                      {(
                        selectedTaskDetails.putaway_quantity ?? selectedTaskDetails.quantity
                      ).toLocaleString()}{" "}
                      {selectedTaskDetails.uom}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
                  <div>
                    <span className="text-[10px] text-muted-foreground uppercase font-bold">
                      Item Code
                    </span>
                    <p className="font-mono font-bold text-foreground">
                      {selectedTaskDetails.item_code}
                    </p>
                  </div>
                  <div>
                    <span className="text-[10px] text-muted-foreground uppercase font-bold">
                      Warehouse
                    </span>
                    <p className="font-semibold text-foreground">
                      {selectedTaskDetails.warehouse_id}
                    </p>
                  </div>
                  <div>
                    <span className="text-[10px] text-muted-foreground uppercase font-bold">
                      Unit of Measure
                    </span>
                    <p className="text-foreground">{selectedTaskDetails.uom}</p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#DCE6F3] pt-3 text-xs">
                  <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                    <QrCode className="size-3.5 text-primary" /> Material QR Code:
                  </span>
                  <div className="flex items-center gap-1.5">
                    <code className="font-mono text-xs px-2 py-0.5 rounded bg-muted">
                      {selectedTaskDetails.material_qr ||
                        selectedTaskDetails.barcode_value ||
                        "QR not recorded"}
                    </code>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="size-7 p-0"
                      onClick={() =>
                        copyToClipboard(
                          selectedTaskDetails.material_qr ||
                            selectedTaskDetails.barcode_value ||
                            "QR not recorded",
                          "QR Code",
                        )
                      }
                    >
                      <Copy className="size-3" />
                    </Button>
                  </div>
                </div>
              </div>

              {/* Logistics & Assignment Traceability */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {/* Dock & Transport */}
                <div className="space-y-3 rounded-xl border border-[#DCE6F3] bg-white p-4 text-xs">
                  <p className="flex items-center gap-2 border-b border-[#DCE6F3] pb-2 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                    <Truck className="size-3.5 text-blue-500" /> Inbound Logistics
                  </p>
                  <div className="space-y-2 pt-1">
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                      <span className="text-muted-foreground">Assigned Dock:</span>
                      <span className="font-mono font-bold text-foreground">
                        {selectedTaskDetails.assigned_dock ||
                          selectedTaskDetails.source_location ||
                          "â€”"}
                      </span>
                    </div>
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                      <span className="text-muted-foreground">Truck Number:</span>
                      <span className="font-semibold text-foreground">
                        {selectedTaskDetails.truck_number ||
                          selectedTaskDetails.vehicle_number ||
                          "â€”"}
                      </span>
                    </div>
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                      <span className="text-muted-foreground">Gate Entry #:</span>
                      <span className="font-mono text-foreground">
                        {selectedTaskDetails.gate_entry_number || "â€”"}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Store Manager & Store */}
                <div className="space-y-3 rounded-xl border border-[#DCE6F3] bg-white p-4 text-xs">
                  <p className="flex items-center gap-2 border-b border-[#DCE6F3] pb-2 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                    <UserCheck className="size-3.5 text-emerald-600" /> Store Manager (Read-Only)
                  </p>
                  <div className="space-y-2 pt-1">
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                      <span className="text-muted-foreground">Assigned Store Manager:</span>
                      <span className="font-bold text-foreground">
                        {selectedTaskDetails.assigned_store_manager_name ||
                          selectedTaskDetails.assigned_store_manager_username ||
                          selectedTaskDetails.assigned_to ||
                          "Allocated via Dock"}
                      </span>
                    </div>
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                      <span className="text-muted-foreground">Destination Store:</span>
                      <span className="font-semibold text-foreground">
                        {selectedTaskDetails.assigned_store_name ||
                          getStoreName(selectedTaskDetails.destination_store_id) ||
                          "Store"}
                      </span>
                    </div>
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                      <span className="text-muted-foreground">Target Zone / Bin:</span>
                      <span className="font-mono text-foreground">
                        {selectedTaskDetails.destination_bin_code ||
                          selectedTaskDetails.destination_bin ||
                          selectedTaskDetails.destination_zone ||
                          "Assigned at scan"}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Document References */}
              <div className="grid grid-cols-1 gap-2 rounded-xl border border-[#DCE6F3] bg-white p-3 text-center font-mono text-xs sm:grid-cols-3">
                <div>
                  <p className="text-[10px] text-muted-foreground uppercase font-sans">
                    GRN Number
                  </p>
                  <p className="font-bold text-foreground mt-0.5">
                    {selectedTaskDetails.grn_number}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] text-muted-foreground uppercase font-sans">
                    ASN Number
                  </p>
                  <p className="font-bold text-foreground mt-0.5">
                    {selectedTaskDetails.asn_number || "â€”"}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] text-muted-foreground uppercase font-sans">PO Number</p>
                  <p className="font-bold text-foreground mt-0.5">
                    {selectedTaskDetails.po_number || "â€”"}
                  </p>
                </div>
              </div>

              {/* Execution Audit Timeline */}
              <div className="space-y-3 rounded-xl border border-[#DCE6F3] bg-white p-4 text-xs">
                <p className="flex items-center gap-2 border-b border-[#DCE6F3] pb-2 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  <Clock className="size-3.5 text-primary" /> Execution Audit Trail
                </p>
                <div className="grid grid-cols-1 gap-3 pt-1 text-[11px] sm:grid-cols-2">
                  <div>
                    <span className="text-muted-foreground">Task Created:</span>
                    <p className="font-medium text-foreground">
                      {new Date(selectedTaskDetails.created_at).toLocaleString()}
                    </p>
                    <p className="text-[10px] text-muted-foreground">
                      Created by: {selectedTaskDetails.created_by}
                    </p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Execution Status:</span>
                    {selectedTaskDetails.completed_at ? (
                      <div>
                        <p className="font-semibold text-emerald-600 dark:text-emerald-400">
                          Completed: {new Date(selectedTaskDetails.completed_at).toLocaleString()}
                        </p>
                        {selectedTaskDetails.completed_by && (
                          <p className="text-[10px] text-muted-foreground">
                            Confirmed by: {selectedTaskDetails.completed_by}
                          </p>
                        )}
                      </div>
                    ) : selectedTaskDetails.started_at ? (
                      <div>
                        <p className="font-semibold text-purple-600 dark:text-purple-400">
                          Started: {new Date(selectedTaskDetails.started_at).toLocaleString()}
                        </p>
                        {selectedTaskDetails.started_by && (
                          <p className="text-[10px] text-muted-foreground">
                            Operator: {selectedTaskDetails.started_by}
                          </p>
                        )}
                      </div>
                    ) : (
                      <p className="font-medium text-amber-600 dark:text-amber-400">
                        Awaiting QR scan & confirmation
                      </p>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex justify-end pt-1">
                <Button
                  variant="outline"
                  className="rounded-xl text-xs"
                  onClick={() => setSelectedTaskDetails(null)}
                >
                  Close
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}
