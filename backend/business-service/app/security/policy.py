"""A default-deny policy applied to every application HTTP route.

Route-local checks remain in force for state transitions and store ownership.
Supplier resource checks here run even on older endpoints without dependencies.
"""
import uuid

from fastapi import HTTPException, Request
from fastapi.security import HTTPBearer
from sqlalchemy import func, or_, select

from app.database.session import AsyncSessionFactory, read_only_request
from app.security.dependencies import get_current_user

PUBLIC = {"/health", "/health/ready", "/api/v1/auth/login",
          "/api/v1/procurement/auth/supplier-login", "/api/v1/procurement/auth/magic-login",
          "/api/v1/procurement/auth/verify-magic-token"}
SUPPLIER_ENDPOINTS = {
    "list_rfqs", "get_rfq", "decline_rfq_invitation", "submit_quotation", "list_quotations",
    "get_quotation", "update_quotation", "upload_quotation_document", "list_purchase_orders",
    "get_purchase_order", "get_purchase_order_by_number", "download_purchase_order_pdf",
    "acknowledge_purchase_order", "create_asn", "list_asns", "get_asn", "resubmit_asn",
    "get_next_asn_number", "list_quality_issues", "list_claims", "respond", "ship_replacement",
    "list_supplier_replacement_requests", "get_supplier_replacement_request",
    "accept_supplier_replacement_request", "request_supplier_replacement_extension",
    "dispute_supplier_replacement_request", "get_user_navigation",
    "list_notifications", "mark_notification_read", "mark_all_notifications_read",
}
PASSWORDLESS_SUPPLIER_PORTAL_ENDPOINTS = {
    "list_notifications", "mark_notification_read", "mark_all_notifications_read",
    "list_rfqs", "get_rfq", "decline_rfq_invitation", "list_quotations",
    "get_quotation", "submit_quotation", "update_quotation",
    "upload_quotation_document",
}


def required_permission(path, method, name):
    read = method in {"GET", "HEAD"}
    operation = "read" if read else "write"
    if "/admin/" in path:
        return "*"
    if "/managers" in path:
        return "store:read" if method in {"GET", "HEAD"} else "store:write"
    if "manager-options" in path:
        return "store:read"
    if name in {"get_user_navigation", "list_notifications", "mark_notification_read", "mark_all_notifications_read"}:
        return "authenticated"
    if path.startswith("/api/v1/procurement"):
        if "/finance-approvals" in path or name in {"approve_purchase_order", "reject_purchase_order"}:
            return "finance:read" if read else "finance:approve"
        if name in {"update_material_request_status", "update_supplier_status"}:
            return "procurement:approve"
        if "/finished-goods" in path:
            return "procurement:" + operation
        if "/material-requests" in path:
            if name == "create_material_request":
                return "material_request:create"
            return "material_request:read" if read else "procurement:write"
        return "procurement:" + operation
    if path.startswith("/api/v1/suppliers"):
        return "supplier:" + operation
    if path.startswith("/api/v1/materials"):
        return "material:" + operation
    if path.startswith("/api/v1/assembly-requisitions"):
        if name == "get_assembly_requisition" and read:
            return "storage:read"
        if name in {
            "create_material_for_assembly_requisition_item",
            "link_material_for_assembly_requisition_item",
            "reserve_assembly_requisition_stock",
            "create_material_request_for_shortage",
            "assign_store_to_assembly_requisition",
        }:
            # These operations are explicitly restricted to warehouse
            # personnel by their route handlers. Use the role's existing
            # storage-write capability rather than granting global assembly
            # permissions.
            return "storage:write"
        return "assembly:read" if read else "assembly:write"
    if path.startswith("/api/v1/assembly"):
        # These legacy GET handlers create production records/notifications.
        # Warehouse tracking must never acquire those execution side effects.
        if name in {"assembly_reports", "assembly_module_overview", "assembly_dashboard"}:
            return "assembly:write"
        return "assembly:" + operation
    if path.startswith(("/api/v1/stores", "/api/v1/zones", "/api/v1/bins")):
        if method == "POST" and name in {"lookup_bin_by_scan", "lookup_zone_by_scan"}:
            return "store:read"
        return "store:" + operation
    if path.startswith("/api/v1/dispatch/"):
        if name == "report_gate_mismatch":
            return "gate:exit"
        return "dispatch:read" if read else "dispatch:write"
    if path.startswith(("/api/dispatches", "/api/drivers", "/api/vehicles")):
        if name == "dispatch_order":
            return "gate:exit"
        return "dispatch:" + operation
    if path.startswith("/api/receiving"):
        return "receiving:" + operation
    if path.startswith("/api/storage/pickup-tasks"):
        return "storage:read" if read else "pickup:execute"
    if path.startswith("/api/storage/putaway-tasks"):
        if name == "assign_storage_location":
            return "storage:write"
        return "storage:read" if read else "putaway:execute"
    if path.startswith("/api/storage/inventory"):
        return "inventory:" + operation
    if path.startswith("/api/quarantine"):
        return "quarantine:" + operation
    if path.startswith("/api/returns"):
        return "returns:" + operation
    if path.startswith(("/api/gate", "/api/dashboard", "/api/v1/warehouse")):
        if name in {"forward_quality_issue_to_supplier", "create_supplier_damage_claim"}:
            return "procurement:write"
        if name in {"create_dock", "update_dock", "update_dock_status", "allocate_dock", "reassign_dock"}:
            return "store:write"
        return "gate:" + ("read" if read else "verify")
    if path.startswith("/api/damage-claims"):
        if name in {"gate_entry", "return_exit"}:
            return "gate:verify"
        if name == "list_claims":
            return "procurement:read"
        if name == "close_claim":
            return "procurement:write"
        if name == "create_return":
            return "returns:write"
        return "quarantine:" + operation
    if path.startswith("/media/"):
        return "authenticated"
    return "*"  # New/unknown endpoints must receive an explicit policy.


def enforce_page_access(request, user):
    """Apply the administrator's per-page choices to accounts that have them.

    Accounts without saved page permissions (created before page access existed, or
    provisioned by a warehouse) keep the access of their role.
    """
    from app.security.modules import NONE, READ, endpoint_access
    page_permissions = user.raw_claims.get("page_permissions") or {}
    if not page_permissions or "*" in user.permissions:
        return
    route = request.scope["route"]
    method = "GET" if request.method == "HEAD" else request.method
    # Own notifications/navigation, and search whose results are filtered by page.
    if route.name == "global_search" or required_permission(route.path, method, route.name) == "authenticated":
        return
    access = endpoint_access(page_permissions, f"{method} {route.path}")
    if access == NONE:
        raise HTTPException(403, "Your page access does not allow this action")
    if access == READ:
        read_only_request.set(True)


async def supplier_access(request, user):
    from app.modules.procurement.infrastructure.persistence.models import (
        PurchaseOrderModel, QuotationModel, AsnModel, RfqModel, SupplierModel)
    name = request.scope["route"].name
    if name not in SUPPLIER_ENDPOINTS:
        raise HTTPException(403, "Supplier access denied")
    sid = user.raw_claims.get("supplier_id")
    if not sid:
        raise HTTPException(403, "Supplier identity required")
    params = dict(request.path_params)
    body = {}
    if request.headers.get("content-type", "").startswith("application/json"):
        body = await request.json()
        if not isinstance(body, dict):
            body = {}
    for key in ("supplier_id", "supplierId"):
        supplied = body.get(key) or request.query_params.get(key)
        if supplied and str(supplied) != sid:
            raise HTTPException(403, "Supplier ownership required")
    async with AsyncSessionFactory() as db:
        # A reference to someone else's uploaded URL must not grant ownership
        # when it is attached to a new quotation or ASN.
        from app.security.models import AuthUpload
        from app.security.media import protected_media
        async def documents(value):
            if isinstance(value, dict):
                for key, item in value.items():
                    if key in {"file_url", "storage_path", "file_path"} and isinstance(item, str):
                        if not item.startswith("/media/"):
                            raise HTTPException(403, "Use a document uploaded to this portal")
                        upload = await db.get(AuthUpload, item)
                        if not upload or str(upload.supplier_id) != sid:
                            await protected_media(item.removeprefix("/media/"), request, user)
                    else:
                        await documents(item)
            elif isinstance(value, list):
                for item in value:
                    await documents(item)
        await documents(body)
        async def own(model, value, column=None):
            if not value:
                return
            if column is None:
                try:
                    entity = await db.get(model, uuid.UUID(str(value)))
                except ValueError:
                    raise HTTPException(404, "Resource not found")
            else:
                entity = await db.scalar(select(model).where(column == str(value)))
            owner = str(entity.supplier_id) if entity else None
            if entity and model is AsnModel and entity.supplier_id is None and entity.po_id:
                try:
                    po = await db.get(PurchaseOrderModel, uuid.UUID(entity.po_id))
                    owner = str(po.supplier_id) if po else None
                except ValueError:
                    owner = None
            if not entity or owner != sid:
                raise HTTPException(404, "Resource not found")
        path = request.url.path
        identifier = params.get("id")
        if "/purchase-orders" in path:
            await own(PurchaseOrderModel, identifier or params.get("po_number"),
                      PurchaseOrderModel.po_number if params.get("po_number") else None)
        if "/quotations" in path and identifier:
            await own(QuotationModel, identifier)
        if "/asns" in path and identifier:
            await own(AsnModel, identifier)
        for key in ("po_id", "purchase_order_id"):
            if body.get(key):
                await own(PurchaseOrderModel, body[key])
        if body.get("po_number"):
            await own(PurchaseOrderModel, body["po_number"], PurchaseOrderModel.po_number)
        rfq_id = identifier if "/rfqs/" in path else body.get("rfq_id") or request.query_params.get("rfq_id")
        if rfq_id:
            try:
                clause = or_(RfqModel.id == uuid.UUID(str(rfq_id)), RfqModel.rfq_number == str(rfq_id))
            except ValueError:
                clause = RfqModel.rfq_number == str(rfq_id)
            invitation = await db.scalar(select(RfqModel.id).where(clause,
                RfqModel.suppliers.any(SupplierModel.id == uuid.UUID(sid))))
            if not invitation:
                raise HTTPException(404, "Resource not found")


async def store_scope(request, user):
    """Reject explicit cross-store targets; route handlers also scope their queries."""
    from app.modules.store.infrastructure.persistence.models import StoreModel
    allowed_id = str(user.raw_claims.get("store_id") or "")
    allowed_code = str(user.raw_claims.get("store_code") or "")
    if not allowed_id:
        raise HTTPException(403, "Store assignment required")
    targets = [request.path_params.get("store_id")]
    if request.url.path.startswith("/api/v1/stores/"):
        targets.append(request.path_params.get("id_or_code"))
    for key in ("store_id", "destination_store_id", "assigned_store_id", "store_code"):
        targets.append(request.query_params.get(key))
    if request.headers.get("content-type", "").startswith("application/json"):
        data = await request.json()
        if isinstance(data, dict):
            targets.extend(data.get(key) for key in ("store_id", "destination_store_id", "assigned_store_id", "store_code"))
    for target in filter(None, targets):
        if str(target).lower() not in {allowed_id.lower(), allowed_code.lower()}:
            raise HTTPException(403, "Store ownership required")
    # Check route resource IDs independently of any identifiers supplied in the body.
    from app.modules.store.infrastructure.persistence.models import StoreZoneModel, StoreBinModel
    from app.modules.gate.infrastructure.persistence.models import DockAssignmentModel
    from app.modules.receiving.infrastructure.persistence.models import GrnModel, GrnLineModel
    from app.modules.storage.infrastructure.persistence.models import PutawayTaskModel, PickupTaskModel
    params = request.path_params
    async with AsyncSessionFactory() as db:
        async def assigned(model, identifier, attr, code_attr=None):
            if not identifier:
                return
            row = None
            try:
                row = await db.get(model, uuid.UUID(str(identifier)))
            except ValueError:
                if code_attr:
                    row = await db.scalar(select(model).where(func.upper(getattr(model, code_attr)) == str(identifier).upper()))
                else:
                    raise HTTPException(404, "Resource not found")
            if not row or str(getattr(row, attr)) != allowed_id:
                raise HTTPException(403, "Store ownership required")
        await assigned(StoreZoneModel, params.get("zone_id"), "store_id", "zone_code")
        await assigned(StoreBinModel, params.get("bin_id"), "store_id", "bin_code")
        if "/putaway-tasks" in request.url.path:
            await assigned(PutawayTaskModel, params.get("task_id"), "destination_store_id")
        if "/pickup-tasks" in request.url.path:
            await assigned(PickupTaskModel, params.get("id"), "store_id")
        entry_id = params.get("entry_id")
        grn_id = params.get("grn_id")
        if params.get("grn_line_id"):
            line = await db.get(GrnLineModel, uuid.UUID(params["grn_line_id"]))
            grn_id = line.grn_id if line else None
            if not line:
                raise HTTPException(404, "Resource not found")
        if grn_id:
            grn = await db.get(GrnModel, uuid.UUID(str(grn_id)))
            if not grn or not grn.gate_entry_id:
                raise HTTPException(403, "Store ownership required")
            entry_id = grn.gate_entry_id
        if entry_id:
            store = await db.scalar(select(DockAssignmentModel.assigned_store_id).where(
                DockAssignmentModel.gate_entry_id == uuid.UUID(str(entry_id))))
            if str(store) != allowed_id:
                raise HTTPException(403, "Store ownership required")


async def enforce_access(request: Request):
    path = request.url.path
    read_only_request.set(False)
    if path in PUBLIC:
        return
    credentials = await HTTPBearer(auto_error=False)(request)
    user = await get_current_user(request, credentials)
    # Password-change-required supplier accounts may only inspect/logout/change.
    passwordless_supplier_portal = (
        "SUPPLIER" in user.roles
        and request.scope["route"].name in PASSWORDLESS_SUPPLIER_PORTAL_ENDPOINTS
    )
    if user.raw_claims.get("must_change_password") and not passwordless_supplier_portal and path not in {
        "/api/v1/auth/me", "/api/v1/auth/logout", "/api/v1/auth/change-password",
        "/api/v1/procurement/auth/change-password"}:
        raise HTTPException(403, "Password change required")
    if path.startswith("/api/v1/auth/") or path == "/api/v1/procurement/auth/change-password" or path.startswith("/media/"):
        return
    enforce_page_access(request, user)
    if "SUPPLIER" in user.roles:
        await supplier_access(request, user)
        return
    permission = required_permission(path, request.method, request.scope["route"].name)
    if "DISPATCH" in user.roles and request.method == "GET" and request.scope["route"].name in {
        "list_stores", "list_inventory_location_balances",
    }:
        # Two read-only FG data dependencies, not global store/storage privileges.
        permission = "dispatch:stock:read"
    if "*" not in user.permissions and permission != "authenticated" and permission not in user.permissions:
        raise HTTPException(403, "Permission denied")
    if set(user.roles) & {"STORE_MANAGER", "STORE_KEEPER"}:
        if request.scope["route"].name == "list_inventory_transactions":
            raise HTTPException(403, "Use the store-scoped inventory ledger")
        await store_scope(request, user)
