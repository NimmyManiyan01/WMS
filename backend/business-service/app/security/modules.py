"""Application module registry: which pages exist, who they belong to and what they call.

This is the single source for the sidebar API, the Page Access table shown when an
administrator creates staff, and the server-side enforcement of those choices.

* ``MODULES`` lists the pages of every role. Each ``to`` is a real frontend route that the
  route guards open for that role (checked by tests/security/test_page_registry.py).
* ``PAGE_API`` lists the endpoints each page uses. "read" endpoints are available with Read
  Only or Edit; "edit" endpoints only with Edit. Role permissions still apply on top, so Edit
  never grants an operation that the role itself does not hold. An endpoint that is not
  listed for a page is unavailable to page-restricted accounts (default deny).
"""
from functools import lru_cache

NONE, READ, WRITE = "NONE", "READ", "WRITE"

# The roles offered when creating staff: (identifier used everywhere in the backend, label).
BUSINESS_ROLES = (
    ("PROCUREMENT", "Procurement"),
    ("ASSEMBLY_MANAGER", "Assembly"),
    ("WAREHOUSE", "Warehouse"),
    ("MANAGER", "Manager"),
    ("SUPPLIER", "Supplier"),
    ("FINANCE", "Finance"),
    ("GATE_SECURITY", "Gate Entry"),
    ("GRN", "GRN / Quality Inspection"),
    ("DISPATCH", "Dispatch"),
)


def _item(label, to, icon="LayoutDashboard"):
    return {"label": label, "to": to, "icon": icon}


MODULES = {
    "PROCUREMENT": {"module_label": "Procurement Portal", "items": [
        _item("Dashboard", "/procurement-dashboard"),
        _item("Material Requests", "/procurement/material-requests", "ClipboardList"),
        _item("Suppliers", "/master-data", "Building2"),
        _item("RFQs", "/procurement/rfqs", "FileQuestion"),
        _item("Quotations", "/procurement/quotations", "FileBadge"),
        _item("Purchase Orders", "/procurement/purchase-orders", "FileText"),
        _item("ASNs", "/procurement/asns", "Truck"),
        _item("Finished Goods Requests", "/procurement/finished-goods", "Boxes"),
        _item("Dispatch", "/dispatch", "Truck"),
        _item("Damage Claims", "/damage-claims", "ShieldAlert"),
        _item("Procurement Reports", "/procurement/reports", "BarChart3"),
    ]},
    "ASSEMBLY_MANAGER": {"module_label": "Assembly Portal", "items": [
        _item("Dashboard", "/assembly-dashboard"),
        _item("Finished Goods Requests", "/assembly/finished-goods-requests", "PackageCheck"),
        _item("Material Requests", "/assembly/requests", "ClipboardList"),
        _item("Shortage Material Requests", "/assembly-material-requests", "ClipboardList"),
        _item("Material Requirements", "/assembly-material-requirements", "ClipboardList"),
        _item("Material Reservations", "/assembly-material-reservations", "Boxes"),
        _item("Material/Pickup Status", "/assembly-material-issues", "PackageCheck"),
        _item("Material Consumption", "/assembly-material-consumption", "Boxes"),
        _item("Assembly Orders", "/assembly-orders", "Factory"),
        _item("Work Orders", "/assembly-work-orders", "ClipboardList"),
        _item("Production", "/assembly-progress", "ListOrdered"),
        _item("Quality Inspection", "/assembly-quality-inspection", "ShieldCheck"),
        _item("Rework", "/assembly-rework", "AlertTriangle"),
        _item("Scrap & Wastage", "/assembly-scrap-wastage", "AlertTriangle"),
        _item("Finished Goods", "/assembly-finished-goods", "Boxes"),
        _item("Genealogy", "/assembly-genealogy", "GitFork"),
        _item("Assembly Reports", "/assembly-reports", "BarChart3"),
    ]},
    "WAREHOUSE": {"module_label": "Warehouse Operations", "items": [
        _item("Dashboard", "/warehouse-dashboard"),
        _item("Assembly Requisitions", "/warehouse/assembly-requisitions", "ClipboardList"),
        _item("Assembly Tracking & Material Issues", "/warehouse/assembly-orders", "ClipboardList"),
        _item("Material Master", "/warehouse/materials", "Database"),
        _item("Material Requests", "/warehouse/material-requests", "ClipboardList"),
        _item("Store Master", "/warehouse/stores", "Building2"),
        _item("Finished Goods Store", "/warehouse/finished-goods-store", "PackageCheck"),
        _item("Finished Goods Requests", "/warehouse/finished-goods-requests", "Boxes"),
        _item("Dock Management", "/dock-management", "Warehouse"),
        _item("Inbound Arrivals", "/vehicle-queue", "Truck"),
        _item("Vehicle Exit", "/vehicle-exit", "LogOut"),
        _item("GRN", "/grn", "FileCheck2"),
        _item("Inventory", "/inventory", "Boxes"),
        _item("Putaway Tracking", "/putaway-tasks", "PackageCheck"),
        _item("Damage & Quarantine", "/warehouse/quarantine", "ShieldAlert"),
        _item("Damage Claims", "/damage-claims", "ShieldAlert"),
        _item("Finished Goods Dispatch", "/warehouse/dispatch-tracking", "Truck"),
        _item("Dispatch", "/dispatch", "Truck"),
        _item("Reports", "/reports", "BarChart3"),
    ]},
    "MANAGER": {"module_label": "Approval Manager", "items": [
        _item("Dashboard", "/manager-dashboard"),
        _item("Material Requests", "/procurement/material-requests", "ClipboardList"),
        _item("Suppliers", "/master-data", "Building2"),
    ]},
    "SUPPLIER": {"module_label": "Supplier Portal", "items": [
        _item("Dashboard", "/supplier-dashboard"),
        _item("Quotation Portal", "/submit-quotation", "FileBadge"),
        _item("ASNs", "/supplier/asns/new", "Truck"),
        _item("Quality Issues", "/supplier/quality-issues", "AlertTriangle"),
        _item("Damage Claims", "/damage-claims", "FileCheck2"),
    ]},
    "FINANCE": {"module_label": "Finance Portal", "items": [
        _item("Dashboard", "/finance-dashboard"),
        _item("Pending Approvals", "/finance/approvals", "FileCheck2"),
        _item("Procurement Reports", "/procurement/reports", "BarChart3"),
    ]},
    "GATE_SECURITY": {"module_label": "Gate Security Portal", "items": [
        _item("Dashboard", "/gate-dashboard"),
        _item("Gate Entry", "/gate-entry", "DoorOpen"),
        _item("Inbound Arrivals", "/vehicle-queue", "Truck"),
        _item("Outbound Arrivals", "/vehicle-exit", "Truck"),
        _item("Gate Exit", "/dispatch-gate-exit", "LogOut"),
        _item("Gate Out", "/dispatch-gate-out", "LogOut"),
        _item("Unscheduled Arrivals", "/unscheduled-arrivals", "FileQuestion"),
        _item("Replacement Claims", "/damage-claims", "AlertTriangle"),
    ]},
    "GRN": {"module_label": "GRN Operations", "items": [
        _item("GRN Operations", "/grn", "FileCheck2"),
        _item("Damage & Quarantine", "/warehouse/quarantine", "ShieldAlert"),
    ]},
    "DISPATCH": {"module_label": "Dispatch Operations", "items": [
        _item("Dashboard", "/dispatch"),
        _item("Dispatch Orders", "/dispatch-orders", "ClipboardList"),
        _item("Picking & Packing", "/dispatch-picking-packing", "PackageCheck"),
        _item("Loading", "/dispatch-loading", "PackageCheck"),
        _item("Transport Allocation", "/dispatch-transport-allocation", "Truck"),
        _item("Drivers", "/dispatch-drivers", "Users"),
        _item("Vehicles", "/dispatch-vehicles", "Truck"),
        _item("Vehicle Exit", "/vehicle-exit", "LogOut"),
        _item("In Transit", "/dispatch-transit", "Truck"),
        _item("Proof of Delivery", "/dispatch-pod", "FileCheck2"),
        _item("Exceptions", "/dispatch-exceptions", "AlertTriangle"),
        _item("Reports", "/dispatch-reports", "BarChart3"),
    ]},
    # Not offered for new staff, but still used by existing and store-provisioned accounts.
    "STORE_MANAGER": {"module_label": "Store Management", "items": [
        _item("My Store", "/my-store", "Store"),
        _item("Material Master", "/warehouse/materials", "Database"),
        _item("Inventory", "/inventory", "Boxes"),
        _item("Putaway Tasks", "/putaway-tasks", "PackageCheck"),
    ]},
    "STORE_KEEPER": {"module_label": "Store Management", "items": [
        _item("My Store", "/my-store", "Store"),
        _item("Inventory", "/inventory", "Boxes"),
        _item("Putaway Tasks", "/putaway-tasks", "PackageCheck"),
    ]},
    "QUALITY": {"module_label": "Quality", "items": [
        _item("Damage & Quarantine", "/warehouse/quarantine", "ShieldAlert"),
    ]},
}

# Detail and redirect routes that are part of a page rather than pages of their own.
PAGE_ALIASES = {
    "/master-data": ("/new-supplier", "/supplier"),
    "/procurement/rfqs": ("/procurement/new-rfq",),
    "/procurement/purchase-orders": ("/purchase-order",),
    "/supplier-dashboard": ("/purchase-order", "/po"),
    "/submit-quotation": ("/q",),
    "/supplier/asns/new": ("/supplier/asns",),
    "/assembly-dashboard": ("/assembly-workforce",),
    "/dock-management": ("/receiving", "/dock-master"),
}

_P = "/api/v1/procurement"
_A = "/api/v1/assembly"
_AO = _A + "/orders/{order_id}"
_R = "/api/v1/assembly-requisitions"
_G = "/api/gate-entries"
_W = "/api/v1/warehouse"
_GRN = "/api/receiving/grn"
_PT = "/api/storage/putaway-tasks"
_PK = "/api/storage/pickup-tasks"
_INV = "/api/storage/inventory"
_S = "/api/v1/stores"
_Z = "/api/v1/zones"
_B = "/api/v1/bins"
_M = "/api/v1/materials"
_D = "/api/dispatches"
_DI = _D + "/{dispatch_id}"
_DC = "/api/damage-claims"
_DS = _DC + "/replacement-shipments/{shipment_id}"

_ARRIVALS = f"GET {_P}/arrival-notifications"
_MATERIAL_READS = (f"GET {_M}", f"GET {_M}/{{id}}", f"GET {_M}/uoms", f"GET {_M}/categories")
_MR_READS = (f"GET {_P}/material-requests", f"GET {_P}/material-requests/{{id}}")
_PO_READS = (f"GET {_P}/purchase-orders", f"GET {_P}/purchase-orders/{{id}}",
             f"GET {_P}/purchase-orders/by-number/{{po_number}}", f"GET {_P}/purchase-orders/{{id}}/pdf")
_DISPATCH_READS = (f"GET {_D}", f"GET {_DI}", "GET /api/v1/dispatch/{dispatch_id}")
_FLEET_READS = ("GET /api/drivers", "GET /api/vehicles")
_FG_REQUESTS = (f"GET {_P}/finished-goods-requests", f"GET {_P}/finished-goods-requests/{{request_id}}")
_GENEALOGY = (f"GET {_A}/genealogy/{{identifier}}", f"GET {_A}/orders/{{identifier}}/genealogy",
              f"GET {_A}/finished-goods/{{identifier}}/genealogy")
_ASSEMBLY_SECTION = {"read": (f"GET {_A}/overview/{{section}}", *_GENEALOGY), "edit": ()}
_MATERIAL_REQUESTS = {
    "read": (*_MR_READS, *_MATERIAL_READS, f"GET {_P}/material-requests/next-number",
             f"GET {_PT}/locations", f"GET {_P}/suppliers"),
    "edit": (f"POST {_P}/material-requests", f"PUT {_P}/material-requests/{{id}}",
             f"POST {_P}/material-requests/{{id}}/status"),
}
_GATE_EXIT = {"read": (f"GET {_D}/ready-for-gate-exit", *_DISPATCH_READS, *_FLEET_READS),
              "edit": (f"POST {_DI}/dispatch",)}
_ZONE_BIN_READS = (
    f"GET {_S}", f"GET {_S}/{{id_or_code}}", f"GET {_S}/hierarchy/all", f"GET {_S}/{{id_or_code}}/zones",
    f"GET {_S}/{{id_or_code}}/bins", f"GET {_S}/{{id_or_code}}/zones/next-code",
    f"GET {_S}/{{id_or_code}}/zones/{{zone_id}}/qr", f"GET {_Z}/{{zone_id}}", f"GET {_Z}/{{zone_id}}/bins",
    f"GET {_Z}/{{zone_id}}/bins/next-code", f"GET {_Z}/{{zone_id}}/qr", f"GET {_B}/{{bin_id}}",
    f"GET {_B}/{{bin_id}}/qr", f"GET {_B}/{{bin_id}}/materials",
    # POST only because the scanned code travels in the body; these look up and never change data.
    f"POST {_Z}/scan-lookup", f"POST {_B}/scan-lookup",
)
_ZONE_BIN_EDITS = (
    f"POST {_S}/{{id_or_code}}/zones", f"POST {_S}/{{id_or_code}}/bins", f"POST {_Z}/{{zone_id}}/bins",
    f"PATCH {_Z}/{{zone_id}}", f"PUT {_Z}/{{zone_id}}", f"DELETE {_Z}/{{zone_id}}", f"PATCH {_Z}/{{zone_id}}/status",
    f"PATCH {_B}/{{bin_id}}", f"PUT {_B}/{{bin_id}}", f"DELETE {_B}/{{bin_id}}", f"PATCH {_B}/{{bin_id}}/status",
)
_PUTAWAY_READS = (f"GET {_PT}", f"GET {_PT}/{{task_id}}", f"GET {_PT}/locations",
                  f"GET {_PT}/inventory-locations", f"GET {_PT}/handling-units/{{scan_value}}")
_PUTAWAY_EDITS = (
    f"POST {_PT}/{{task_id}}/start", f"POST {_PT}/{{task_id}}/complete", f"POST {_PT}/execute-putaway",
    f"PUT {_PT}/{{task_id}}/location", f"POST {_PT}/resolve-grn-qr", f"POST {_PT}/resolve-bin-qr",
    f"POST {_PT}/resolve-finished-goods-qr",
)
_PICKUP_READS = (f"GET {_PK}", f"GET {_PK}/{{id}}")
_PICKUP_EDITS = (f"POST {_PK}/{{id}}/start", f"POST {_PK}/{{id}}/complete")

PAGE_API = {
    # --- Procurement ------------------------------------------------------------------------
    "/procurement-dashboard": {"read": (
        f"GET {_P}/stats", f"GET {_P}/suppliers", *_MR_READS, *_PO_READS, f"GET {_P}/rfqs",
        f"GET {_P}/quotations", f"GET {_P}/asns", _ARRIVALS), "edit": ()},
    "/procurement/material-requests": {
        "read": (*_MR_READS, *_MATERIAL_READS, f"GET {_P}/suppliers", f"GET {_P}/rfqs", f"GET {_P}/material-stock"),
        "edit": (f"PUT {_P}/material-requests/{{id}}", f"POST {_P}/material-requests/{{id}}/process",
                 f"POST {_P}/material-requests/{{id}}/items/{{item_id}}/create-material",
                 f"POST {_P}/material-requests/{{id}}/status")},
    "/master-data": {
        "read": (f"GET {_P}/suppliers", f"GET {_P}/suppliers/{{id}}", f"GET {_P}/suppliers/check-existence",
                 f"GET {_P}/vendor-types", f"GET {_P}/supplier-categories", f"GET {_P}/raw-materials",
                 f"GET {_P}/stats", *_MR_READS, *_PO_READS),
        "edit": (f"POST {_P}/suppliers", f"PUT {_P}/suppliers/{{id}}", f"POST {_P}/suppliers/{{id}}/status",
                 f"POST {_P}/suppliers/{{id}}/block", f"POST {_P}/suppliers/{{id}}/unblock",
                 f"POST {_P}/suppliers/documents", f"POST {_P}/vendor-types", f"POST {_P}/supplier-categories",
                 f"POST {_P}/raw-materials")},
    "/procurement/rfqs": {
        "read": (f"GET {_P}/rfqs", f"GET {_P}/rfqs/{{id}}", f"GET {_P}/suppliers", f"GET {_P}/supplier-categories",
                 *_MR_READS),
        "edit": (f"POST {_P}/rfqs", f"PUT {_P}/rfqs/{{id}}", f"POST {_P}/rfqs/{{id}}/send",
                 f"POST {_P}/rfqs/{{id}}/cancel")},
    "/procurement/quotations": {
        "read": (f"GET {_P}/quotations", f"GET {_P}/quotations/{{id}}", f"GET {_P}/rfqs", f"GET {_P}/rfqs/{{id}}"),
        "edit": (f"POST {_P}/rfqs/{{rfq_id}}/select-supplier", f"POST {_P}/quotations/{{id}}/reject")},
    "/procurement/purchase-orders": {
        "read": _PO_READS,
        "edit": (f"POST {_P}/purchase-orders/{{id}}/send-to-supplier", f"POST {_P}/purchase-orders/{{id}}/amend",
                 f"POST {_P}/purchase-orders/{{id}}/resubmit")},
    "/procurement/asns": {
        "read": (f"GET {_P}/asns", f"GET {_P}/asns/{{id}}", _ARRIVALS),
        "edit": (f"PUT {_P}/asns/{{id}}", f"POST {_P}/arrival-notifications/{{notification_id}}/read",
                 f"POST {_P}/arrival-notifications/read-all")},
    "/procurement/finished-goods": {
        "read": (*_FG_REQUESTS, f"GET {_P}/finished-goods-uoms", *_MATERIAL_READS),
        "edit": (f"POST {_P}/finished-goods-requests", f"POST {_P}/finished-goods-requests/upload-bom",
                 f"POST {_P}/finished-goods-uoms", f"DELETE {_P}/finished-goods-uoms/{{option_id}}")},
    "/procurement/reports": {"read": (
        f"GET {_P}/suppliers", *_PO_READS, f"GET {_P}/rfqs", f"GET {_P}/quotations", *_MR_READS,
        f"GET {_P}/asns"), "edit": ()},
    "/manager-dashboard": {
        "read": (*_MR_READS, f"GET {_P}/suppliers", f"GET {_P}/suppliers/{{id}}"),
        "edit": (f"POST {_P}/material-requests/{{id}}/status", f"POST {_P}/suppliers/{{id}}/status")},
    # --- Supplier portal (record ownership is additionally enforced by supplier_access) -------
    "/supplier-dashboard": {
        "read": (f"GET {_P}/rfqs", f"GET {_P}/rfqs/{{id}}", f"GET {_P}/quotations", f"GET {_P}/asns", *_PO_READS,
                 f"GET {_G}/quality/issues", f"GET {_P}/supplier/replacement-requests",
                 f"GET {_P}/supplier/replacement-requests/{{request_id}}"),
        "edit": (f"POST {_P}/purchase-orders/{{id}}/acknowledge",
                 f"POST {_P}/supplier/replacement-requests/{{request_id}}/accept",
                 f"POST {_P}/supplier/replacement-requests/{{request_id}}/extension-request",
                 f"POST {_P}/supplier/replacement-requests/{{request_id}}/dispute")},
    "/submit-quotation": {
        "read": (f"GET {_P}/rfqs", f"GET {_P}/rfqs/{{id}}", f"GET {_P}/quotations", f"GET {_P}/quotations/{{id}}"),
        "edit": (f"POST {_P}/quotations", f"PUT {_P}/quotations/{{id}}", f"POST {_P}/quotations/documents",
                 f"POST {_P}/rfqs/{{id}}/decline")},
    "/supplier/asns/new": {
        "read": (f"GET {_P}/asns", f"GET {_P}/asns/{{id}}", f"GET {_P}/asns/next-number", *_PO_READS,
                 f"GET {_P}/supplier/replacement-requests/{{request_id}}"),
        "edit": (f"POST {_P}/asns", f"PUT {_P}/asns/{{id}}")},
    "/supplier/quality-issues": {"read": (f"GET {_G}/quality/issues",), "edit": ()},
    "/damage-claims": {
        "read": (f"GET {_DC}", "GET /api/returns/{return_id}"),
        "edit": (f"POST {_DC}/{{claim_id}}/respond", f"POST {_DC}/{{claim_id}}/replacement-shipments",
                 f"POST {_DS}/gate-entry", f"POST {_DS}/receive", f"POST {_DS}/inspect", f"POST {_DS}/putaway",
                 f"POST {_DS}/post-inventory", f"POST {_DC}/{{claim_id}}/returns",
                 f"POST {_DC}/returns/{{return_id}}/gate-exit", f"POST {_DC}/{{claim_id}}/close",
                 "POST /api/returns", f"POST {_G}/quality/damage-reports/{{report_id}}/claims",
                 f"POST {_G}/quality/issues/{{entry_id}}/forward")},
    # --- Finance ----------------------------------------------------------------------------
    "/finance-dashboard": {"read": _PO_READS, "edit": ()},
    "/finance/approvals": {
        "read": (f"GET {_P}/finance-approvals", *_PO_READS),
        "edit": (f"POST {_P}/purchase-orders/{{id}}/approve", f"POST {_P}/purchase-orders/{{id}}/reject")},
    # --- Gate -------------------------------------------------------------------------------
    "/gate-dashboard": {"read": ("GET /api/dashboard/stats", _ARRIVALS),
                        "edit": (f"POST {_G}/{{entry_id}}/vehicle-exited",)},
    "/gate-entry": {
        "read": (f"GET {_G}", f"GET {_G}/{{entry_id}}", f"GET {_G}/{{entry_id}}/pass",
                 f"GET {_G}/qr/{{gate_entry_number}}", *_PO_READS, f"GET {_P}/asns", f"GET {_P}/asns/{{id}}",
                 "GET /api/gate/purchase-orders/{po_number}", f"GET {_W}/dock-allocation-requests/pending"),
        "edit": (f"POST {_G}", f"POST {_G}/scan-ocr", f"POST {_G}/{{entry_id}}/verify",
                 f"POST {_G}/{{entry_id}}/assign-dock", f"POST {_G}/{{entry_id}}/vehicle-exited",
                 f"POST {_G}/qr/{{gate_entry_number}}/approve", "POST /api/gate/ocr/preview",
                 "POST /api/gate/ocr/scan", "POST /api/gate/anpr-ocr-preview", "POST /api/gate/po-ocr-preview")},
    "/vehicle-queue": {
        "read": (f"GET {_G}/inbound-arrivals", f"GET {_G}/{{entry_id}}", f"GET {_W}/docks", _ARRIVALS),
        "edit": (f"POST {_G}/{{entry_id}}/assign-dock", f"POST {_G}/{{entry_id}}/start-dock-movement",
                 f"POST {_G}/{{entry_id}}/dock-check-in", f"POST {_G}/{{entry_id}}/vehicle-exited")},
    "/vehicle-exit": {
        "read": (*_DISPATCH_READS, f"GET {_D}/ready-for-gate-exit"),
        "edit": (f"POST {_DI}/dispatch", "POST /api/v1/dispatch/{dispatch_id}/report-mismatch",
                 "POST /api/v1/dispatch/{dispatch_id}/resolve-mismatch")},
    "/dispatch-gate-exit": _GATE_EXIT,
    "/dispatch-gate-out": _GATE_EXIT,
    "/unscheduled-arrivals": {
        "read": (f"GET {_G}", f"GET {_G}/{{entry_id}}", f"GET {_G}/{{entry_id}}/pass"),
        "edit": (f"POST {_G}/unscheduled", f"POST {_G}/scan-ocr")},
    # --- GRN / quality ----------------------------------------------------------------------
    "/grn": {
        "read": (f"GET {_GRN}", f"GET {_GRN}/context", f"GET {_GRN}/qr-lookup", f"GET {_GRN}/{{grn_id}}",
                 *_MATERIAL_READS, *_PO_READS, f"GET {_W}/docks", f"GET {_W}/dock-allocation-requests/pending",
                 f"GET {_G}/grn-drafts", _ARRIVALS),
        "edit": (f"POST {_GRN}", f"POST {_GRN}/header", f"PUT {_GRN}/{{grn_id}}/lines",
                 f"POST {_GRN}/lines/{{grn_line_id}}/damage-evidence", f"POST {_GRN}/{{grn_id}}/quality",
                 f"POST {_GRN}/lines/{{grn_line_id}}/batches", f"POST {_GRN}/lines/{{grn_line_id}}/damage-batches",
                 f"POST {_GRN}/{{grn_id}}/damage-qrs", f"POST {_GRN}/{{grn_id}}/notify-vendor-damage",
                 f"POST {_GRN}/{{grn_id}}/documents", f"POST {_GRN}/{{grn_id}}/complete",
                 f"PATCH {_GRN}/{{grn_id}}/step", f"POST {_G}/grns/{{grn_id}}/post")},
    "/warehouse/quarantine": {
        "read": ("GET /api/quarantine", "GET /api/quarantine/{quarantine_id}"),
        "edit": ("POST /api/quarantine/{quarantine_id}/review",)},
    # --- Warehouse and stores -----------------------------------------------------------------
    "/warehouse-dashboard": {"read": (f"GET {_INV}/dashboard-metrics", *_MATERIAL_READS, *_DISPATCH_READS,
                                      _ARRIVALS), "edit": ()},
    "/warehouse/assembly-requisitions": {
        "read": (f"GET {_R}", f"GET {_R}/{{id}}", f"GET {_R}/reservations/all",
                 f"GET {_R}/reservations/by-store/{{store_id}}", f"GET {_S}", f"GET {_S}/hierarchy/all",
                 *_MATERIAL_READS, f"GET {_M}/next-code"),
        "edit": (f"POST {_R}/{{id}}/items/{{item_id}}/create-material",
                 f"POST {_R}/{{id}}/items/{{item_id}}/link-material", f"POST {_R}/{{id}}/reserve-stock",
                 f"POST {_R}/{{id}}/create-material-request", f"POST {_R}/{{id}}/assign-store")},
    "/warehouse/assembly-orders": {
        "read": (f"GET {_A}/orders", f"GET {_AO}", *_PICKUP_READS, *_GENEALOGY), "edit": _PICKUP_EDITS},
    "/warehouse/materials": {
        "read": (*_MATERIAL_READS, f"GET {_M}/next-code", f"GET {_M}/{{id}}/next-variant-code"),
        "edit": (f"POST {_M}", f"PUT {_M}/{{id}}", f"PATCH {_M}/{{id}}/status", f"POST {_M}/{{id}}/variants",
                 f"PUT {_M}/{{id}}/variants/{{variant_id}}", f"PATCH {_M}/{{id}}/variants/{{variant_id}}/status",
                 f"DELETE {_M}/{{id}}/variants/{{variant_id}}")},
    "/warehouse/material-requests": _MATERIAL_REQUESTS,
    "/warehouse/stores": {
        "read": (*_ZONE_BIN_READS, f"GET {_S}/managers", f"GET {_S}/manager-options", f"GET {_S}/next-code",
                 f"GET {_S}/{{store_id}}/dashboard-metrics", f"GET {_S}/{{store_id}}/assembly-reservations"),
        "edit": (*_ZONE_BIN_EDITS, f"POST {_S}", f"PUT {_S}/{{id_or_code}}", f"PATCH {_S}/{{id_or_code}}",
                 f"PATCH {_S}/{{id_or_code}}/status", f"DELETE {_S}/{{id_or_code}}", f"POST {_S}/managers",
                 f"PUT {_S}/managers/{{manager_id}}", f"PATCH {_S}/managers/{{manager_id}}",
                 f"PATCH {_S}/managers/{{manager_id}}/status")},
    "/warehouse/finished-goods-store": {
        "read": (*_ZONE_BIN_READS, *_PUTAWAY_READS, *_PICKUP_READS),
        "edit": (*_ZONE_BIN_EDITS, f"POST {_S}", f"POST {_PT}/resolve-finished-goods-qr",
                 f"POST {_PT}/{{task_id}}/start", f"POST {_PT}/{{task_id}}/complete")},
    "/warehouse/finished-goods-requests": {"read": _FG_REQUESTS, "edit": ()},
    "/warehouse/dispatch-tracking": {
        "read": (*_DISPATCH_READS, f"GET {_D}/ready-for-gate-exit", f"GET {_D}/kpis"), "edit": ()},
    "/dock-management": {
        "read": (f"GET {_W}/docks", f"GET {_W}/docks/{{dock_id}}", f"GET {_W}/docks/availability",
                 f"GET {_W}/dock-types", f"GET {_W}/dock-allocation-requests",
                 f"GET {_W}/dock-allocation-requests/pending", f"GET {_W}/dock-history", f"GET {_S}",
                 f"GET {_S}/me", f"GET {_S}/managers", _ARRIVALS),
        "edit": (f"POST {_W}/docks", f"PUT {_W}/docks/{{dock_id}}", f"PATCH {_W}/docks/{{dock_id}}/status",
                 f"POST {_W}/dock-allocations", f"PATCH {_W}/dock-allocations/{{id}}/reassign",
                 f"POST {_W}/dock-allocations/{{id}}/start-receiving", f"POST {_W}/dock-allocations/{{id}}/complete",
                 f"POST {_W}/dock-allocations/{{id}}/release", f"POST {_W}/dock-allocations/{{id}}/cancel")},
    "/inventory": {"read": (f"GET {_INV}/warehouse-summary", f"GET {_INV}/ledger", f"GET {_INV}/stats",
                            f"GET {_INV}/movement-history", f"GET {_S}"),
                   "edit": (f"POST {_INV}/takeaway",)},
    "/putaway-tasks": {"read": (*_PUTAWAY_READS, f"GET {_S}/hierarchy/all"), "edit": _PUTAWAY_EDITS},
    "/reports": {"read": (f"GET {_S}", f"GET {_INV}/warehouse-summary", f"GET {_INV}/ledger", f"GET {_PT}",
                          "GET /api/quarantine"), "edit": ()},
    "/my-store": {
        "read": (*_ZONE_BIN_READS, *_PUTAWAY_READS, *_PICKUP_READS, f"GET {_S}/me",
                 f"GET {_S}/me/dashboard-metrics", f"GET {_S}/me/assembly-reservations",
                 f"GET {_S}/{{store_id}}/dashboard-metrics", f"GET {_S}/{{store_id}}/assembly-reservations",
                 f"GET {_W}/docks", f"GET {_INV}/movement-history"),
        "edit": (*_ZONE_BIN_EDITS, *_PUTAWAY_EDITS, *_PICKUP_EDITS, f"POST {_INV}/takeaway",
                 f"POST {_W}/dock-allocations/{{id}}/release")},
    # --- Assembly ---------------------------------------------------------------------------
    "/assembly-dashboard": {
        "read": (f"GET {_A}/dashboard", f"GET {_A}/reports", f"GET {_A}/overview/{{section}}", f"GET {_R}",
                 f"GET {_A}/finished-goods"),
        "edit": (f"PATCH {_AO}/status",)},
    "/assembly/finished-goods-requests": {
        "read": (f"GET {_A}/finished-goods-requests", f"GET {_A}/finished-goods-requests/{{request_id}}",
                 f"GET {_A}/bom", f"GET {_A}/bom/by-product", f"GET {_A}/bom/{{bom_id}}", *_MATERIAL_READS),
        "edit": (f"POST {_A}/bom", f"PUT {_A}/bom/{{bom_id}}", f"POST {_R}")},
    "/assembly/requests": {"read": (f"GET {_R}", f"GET {_R}/{{id}}", *_MATERIAL_READS), "edit": (f"POST {_R}",)},
    "/assembly-material-requests": _MATERIAL_REQUESTS,
    "/assembly-material-requirements": _ASSEMBLY_SECTION,
    "/assembly-material-reservations": _ASSEMBLY_SECTION,
    "/assembly-material-issues": _ASSEMBLY_SECTION,
    "/assembly-material-consumption": _ASSEMBLY_SECTION,
    "/assembly-work-orders": _ASSEMBLY_SECTION,
    "/assembly-progress": _ASSEMBLY_SECTION,
    "/assembly-quality-inspection": _ASSEMBLY_SECTION,
    "/assembly-rework": _ASSEMBLY_SECTION,
    "/assembly-scrap-wastage": _ASSEMBLY_SECTION,
    "/assembly-finished-goods": _ASSEMBLY_SECTION,
    "/assembly-genealogy": {"read": (f"GET {_A}/finished-goods", *_GENEALOGY), "edit": ()},
    "/assembly-reports": {"read": (f"GET {_A}/reports",), "edit": ()},
    "/assembly-orders": {
        "read": (f"GET {_A}/orders", f"GET {_AO}", f"GET {_A}/teams", f"GET {_AO}/requirements",
                 f"GET {_AO}/material-issue", f"GET {_AO}/consumption", f"GET {_AO}/scrap",
                 f"GET {_AO}/quality-inspection", f"GET {_AO}/rework", *_GENEALOGY),
        "edit": (f"PATCH {_AO}", f"PATCH {_AO}/status", f"POST {_AO}/material-request",
                 f"PUT {_AO}/consumption", f"POST {_AO}/scrap", f"PATCH {_AO}/scrap/{{scrap_id}}/approve",
                 f"PUT {_AO}/quality-inspection", f"POST {_AO}/rework", f"PATCH {_AO}/rework/{{rework_id}}",
                 f"PATCH {_AO}/steps/{{step_id}}", f"PATCH {_AO}/progress", f"POST {_A}/teams",
                 f"PATCH {_A}/teams/{{team_id}}")},
    # --- Dispatch ---------------------------------------------------------------------------
    "/dispatch": {"read": (*_DISPATCH_READS, *_FG_REQUESTS),
                  "edit": (f"POST {_P}/finished-goods-requests/{{request_id}}/ready-to-dispatch",)},
    "/dispatch-orders": {
        "read": (*_DISPATCH_READS, *_FG_REQUESTS, f"GET {_PT}/inventory-locations", f"GET {_S}"),
        "edit": (f"POST {_D}", f"PATCH {_DI}", f"POST {_DI}/reserve-stock", f"POST {_DI}/picking",
                 f"POST {_DI}/cancel")},
    "/dispatch-picking-packing": {
        "read": _DISPATCH_READS,
        "edit": (f"POST {_DI}/reserve-stock", f"POST {_DI}/picking", f"POST {_DI}/pick-items", f"POST {_DI}/pack",
                 f"POST {_DI}/pack-items", f"POST {_DI}/loading/start", f"POST {_DI}/loading/verify",
                 f"POST {_DI}/verify")},
    "/dispatch-loading": {"read": _DISPATCH_READS, "edit": (
        f"POST {_DI}/loading/start", f"POST {_DI}/loading/verify", f"POST {_DI}/verify")},
    "/dispatch-transport-allocation": {
        "read": (*_DISPATCH_READS, *_FLEET_READS),
        "edit": (f"POST {_DI}/driver", f"POST {_DI}/vehicle", f"POST {_DI}/route",
                 "DELETE /api/drivers/{driver_id}", "DELETE /api/vehicles/{vehicle_id}")},
    "/dispatch-drivers": {"read": ("GET /api/drivers",), "edit": (
        "POST /api/drivers", "PUT /api/drivers/{driver_id}", "DELETE /api/drivers/{driver_id}")},
    "/dispatch-vehicles": {"read": ("GET /api/vehicles",), "edit": (
        "POST /api/vehicles", "PUT /api/vehicles/{vehicle_id}", "DELETE /api/vehicles/{vehicle_id}")},
    "/dispatch-transit": {"read": (*_DISPATCH_READS, *_FLEET_READS),
                          "edit": (f"POST {_DI}/transit", f"POST {_DI}/deliver")},
    "/dispatch-pod": {"read": _DISPATCH_READS, "edit": (f"POST {_DI}/deliver", f"POST {_DI}/close")},
    "/dispatch-exceptions": {"read": _DISPATCH_READS, "edit": (f"POST {_DI}/return",)},
    "/dispatch-reports": {"read": (f"GET {_D}/kpis",), "edit": ()},
}


@lru_cache(maxsize=None)
def _route_names() -> dict[str, str]:
    """Endpoint key -> handler name, taken from the running application."""
    from app.main import app
    return {f"{method} {route.path}": route.name for route in app.routes
            for method in (getattr(route, "methods", None) or ())}


def role_allows(role: str, endpoint: str) -> bool:
    """Whether the role itself may call the endpoint, before page access is considered."""
    from app.security.permissions import permissions_for
    from app.security.policy import SUPPLIER_ENDPOINTS, required_permission
    name = _route_names()[endpoint]
    if role == "SUPPLIER":
        return name in SUPPLIER_ENDPOINTS
    method, path = endpoint.split(" ", 1)
    return required_permission(path, method, name) in permissions_for(role)


@lru_cache(maxsize=None)
def _role_pages(role: str) -> tuple:
    pages = []
    for item in MODULES.get(role, {}).get("items", ()):
        can_edit = any(role_allows(role, endpoint) for endpoint in PAGE_API[item["to"]]["edit"])
        # These Procurement pages are read-focused, but admins can still assign
        # the page-level Edit access level for consistent account configuration.
        # Actual API writes remain limited to the role's endpoint permissions.
        if role == "PROCUREMENT" and item["to"] in {"/procurement-dashboard", "/procurement/reports"}:
            can_edit = True
        pages.append((item["to"], item["label"], can_edit))
    return tuple(pages)


def role_pages(role: str) -> list[dict]:
    """Pages of a role with the default access an administrator starts from.

    ``can_edit`` tells whether the role has anything to change on the page and only picks the
    default. Administrators may assign either level to any page; role permissions still apply.
    """
    return [{"path": path, "label": label, "can_edit": can_edit, "default": WRITE if can_edit else READ}
            for path, label, can_edit in _role_pages(role)]


def normalize_page_permissions(role: str, requested: dict[str, str]) -> dict[str, str]:
    """Return an explicit entry for every page of the role; anything not selected is No Access."""
    pages = [page["path"] for page in role_pages(role)]
    unknown = sorted(set(requested) - set(pages))
    if unknown:
        raise ValueError(f"Pages not available for this role: {', '.join(unknown)}")
    for path, access in requested.items():
        if access not in {NONE, READ, WRITE}:
            raise ValueError("Page permissions must be NONE, READ, or WRITE")
    return {path: requested.get(path, NONE) for path in pages}


def endpoint_access(page_permissions: dict[str, str], endpoint: str) -> str:
    """Strongest access that the granted pages give to one endpoint."""
    access = NONE
    for path, level in page_permissions.items():
        policy = PAGE_API.get(path)
        if not policy:
            continue
        if level == WRITE and endpoint in policy["edit"]:
            return WRITE
        if level in {READ, WRITE} and endpoint in policy["read"]:
            access = READ
    return access


def can_open(page_permissions: dict[str, str], path: str) -> bool:
    """Whether a frontend location is inside one of the granted pages."""
    return any(level in {READ, WRITE} and (path == base or path.startswith(base + "/"))
               for page, level in page_permissions.items()
               for base in (page, *PAGE_ALIASES.get(page, ())))
