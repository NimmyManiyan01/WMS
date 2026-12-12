"""One-use supplier invitation links persisted as digests, without signing keys."""
import secrets
import time

from fastapi import HTTPException
from sqlalchemy import delete, select

from app.modules.procurement.infrastructure.persistence.models import QuotationMagicLinkModel
from app.security.sessions import digest

MAGIC_LINK_DEFAULT_VALIDITY_SECONDS = 86400


async def _create(session, supplier_id, username, email, *, rfq_id=None, po_id=None, validity_seconds=86400):
    token = secrets.token_urlsafe(24)  # 192 bits, 32 URL-safe characters
    now = int(time.time())
    session.add(QuotationMagicLinkModel(code=digest(token)[:32], token=digest(token),
        supplier_id=str(supplier_id), username=username, email=email,
        rfq_id=str(rfq_id) if rfq_id else None, po_id=str(po_id) if po_id else None,
        link_type="PO" if po_id else "RFQ", created_at=now, expires_at=now + validity_seconds))
    await session.flush()
    return token, token


async def create_quotation_short_link(session, supplier_id, username, rfq_id, email, validity_seconds=86400):
    return await _create(session, supplier_id, username, email, rfq_id=rfq_id, validity_seconds=validity_seconds)


async def create_po_short_link(session, supplier_id, username, po_id, email, validity_seconds=86400):
    return await _create(session, supplier_id, username, email, po_id=po_id, validity_seconds=validity_seconds)


def _payload(record):
    return {"sub": record.username, "supplier_id": record.supplier_id,
        "rfq_id": record.rfq_id, "po_id": record.po_id, "link_type": record.link_type,
        "email": record.email, "iat": record.created_at, "exp": record.expires_at}


async def resolve_magic_token_or_code(session, token):
    if not token or len(token) != 32:
        return False, None, "Invalid or expired invitation"
    record = await session.get(QuotationMagicLinkModel, digest(token)[:32])
    if not record or not secrets.compare_digest(record.token or "", digest(token)) or record.expires_at <= int(time.time()):
        return False, None, "Invalid or expired invitation"
    return True, _payload(record), None


async def consume_magic_link(session, token):
    if not token or len(token) != 32:
        raise HTTPException(410, "Invalid or expired invitation")
    # DELETE ... RETURNING is atomic: concurrent requests cannot reuse the link.
    result = await session.execute(delete(QuotationMagicLinkModel).where(
        QuotationMagicLinkModel.code == digest(token)[:32],
        QuotationMagicLinkModel.token == digest(token),
        QuotationMagicLinkModel.expires_at > int(time.time())).returning(QuotationMagicLinkModel))
    record = result.scalar_one_or_none()
    if not record:
        raise HTTPException(410, "Invalid, expired or already used invitation")
    return _payload(record)
