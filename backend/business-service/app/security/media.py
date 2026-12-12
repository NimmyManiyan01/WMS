"""Serve documents through authenticated ownership checks, never a public mount."""
from pathlib import Path
import uuid

from fastapi import Depends, HTTPException, Request
from fastapi.responses import FileResponse
from sqlalchemy import select, or_

from app.database.session import AsyncSessionFactory
from app.security.dependencies import CurrentUser, get_current_user


async def protected_media(path: str, request: Request, user: CurrentUser = Depends(get_current_user)):
    root = Path("media_uploads").resolve()
    target = (root / path).resolve()
    if not target.is_relative_to(root) or not target.is_file() or target.suffix.lower() in {".html", ".htm", ".txt", ".log", ".svg", ".js"}:
        raise HTTPException(404, "Document not found")
    if "SUPPLIER" in user.roles:
        from app.modules.procurement.infrastructure.persistence.models import (
            SupplierDocumentModel, QuotationDocumentModel, QuotationModel,
            AsnDocumentModel, AsnModel, PurchaseOrderModel)
        from app.modules.receiving.infrastructure.persistence.models import GrnDocumentModel, GrnModel, GrnLineModel, GrnDamageEvidenceModel
        sid = uuid.UUID(user.raw_claims["supplier_id"])
        url = "/media/" + path
        async with AsyncSessionFactory() as db:
            from app.security.models import AuthUpload
            uploaded = await db.get(AuthUpload, url)
            if uploaded and uploaded.supplier_id == sid:
                return FileResponse(target, headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"},
                                    filename=target.name, content_disposition_type="attachment")
            statements = [
                select(SupplierDocumentModel.id).where(SupplierDocumentModel.supplier_id == sid,
                    SupplierDocumentModel.storage_path.in_([url, str(target), "media_uploads/" + path])),
                select(QuotationDocumentModel.id).join(QuotationModel).where(
                    QuotationModel.supplier_id == sid, QuotationDocumentModel.file_url == url),
                select(AsnDocumentModel.id).join(AsnModel).where(
                    AsnModel.supplier_id == sid, AsnDocumentModel.file_url == url),
                select(GrnDocumentModel.id).join(GrnModel).join(PurchaseOrderModel,
                    or_(GrnModel.po_id == PurchaseOrderModel.id, GrnModel.po_number == PurchaseOrderModel.po_number)).where(
                    PurchaseOrderModel.supplier_id == sid, GrnDocumentModel.file_path.in_([url, "media_uploads/" + path, str(target)])),
                select(GrnDamageEvidenceModel.id).join(GrnLineModel).join(GrnModel, GrnLineModel.grn_id == GrnModel.id).join(PurchaseOrderModel,
                    or_(GrnModel.po_id == PurchaseOrderModel.id, GrnModel.po_number == PurchaseOrderModel.po_number)).where(
                    PurchaseOrderModel.supplier_id == sid, GrnDamageEvidenceModel.file_path.in_([url, "media_uploads/" + path, str(target)])),
            ]
            permitted = False
            for statement in statements:
                if await db.scalar(statement.limit(1)):
                    permitted = True
                    break
            if not permitted:
                raise HTTPException(404, "Document not found")
    elif set(user.roles) & {"STORE_MANAGER", "STORE_KEEPER"}:
        from app.modules.receiving.infrastructure.persistence.models import GrnDocumentModel, GrnModel, GrnLineModel, GrnDamageEvidenceModel
        from app.modules.gate.infrastructure.persistence.models import DockAssignmentModel
        sid = uuid.UUID(user.raw_claims["store_id"])
        paths = ["/media/" + path, "media_uploads/" + path, str(target)]
        async with AsyncSessionFactory() as db:
            statements = [
                select(GrnDocumentModel.id).join(GrnModel).join(DockAssignmentModel,
                    GrnModel.gate_entry_id == DockAssignmentModel.gate_entry_id).where(
                    DockAssignmentModel.assigned_store_id == sid, GrnDocumentModel.file_path.in_(paths)),
                select(GrnDamageEvidenceModel.id).join(GrnLineModel).join(GrnModel,
                    GrnLineModel.grn_id == GrnModel.id).join(DockAssignmentModel,
                    GrnModel.gate_entry_id == DockAssignmentModel.gate_entry_id).where(
                    DockAssignmentModel.assigned_store_id == sid, GrnDamageEvidenceModel.file_path.in_(paths)),
            ]
            if not any([await db.scalar(statement.limit(1)) for statement in statements]):
                raise HTTPException(404, "Document not found")
    elif not ({"*", "receiving:read", "procurement:read", "assembly:read"} & set(user.permissions)):
        raise HTTPException(403, "Document access denied")
    return FileResponse(target, headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"},
                        filename=target.name, content_disposition_type="attachment")
