"""Random expiring sessions. Only token digests reach storage."""
import hashlib
import secrets
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import select, update

from app.config.settings import get_settings
from app.modules.store.infrastructure.persistence.models import StoreManagerUserModel, StoreModel
from app.modules.procurement.infrastructure.persistence.models import SupplierUserModel, SupplierModel
from app.security.models import AuthSession


def digest(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def utc(value: datetime) -> datetime:
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value


async def issue_session(db, account, kind: str, remember: bool = False):
    now = datetime.now(timezone.utc)
    settings = get_settings()
    seconds = settings.auth_remember_seconds if remember else settings.auth_session_seconds
    token = secrets.token_urlsafe(48)
    record = AuthSession(token_hash=digest(token), account_id=account.id,
                         account_kind=kind, credential_hash=digest(account.password_hash),
                         created_at=now, expires_at=now + timedelta(seconds=seconds))
    db.add(record)
    await db.flush()
    return token, record


async def issue_supplier_link_session(db, supplier_id: uuid.UUID):
    """Create an expiring supplier identity session without a supplier user account."""
    now = datetime.now(timezone.utc)
    token = secrets.token_urlsafe(48)
    record = AuthSession(
        token_hash=digest(token),
        account_id=supplier_id,
        account_kind="supplier_link",
        credential_hash=digest(f"supplier-link:{supplier_id}"),
        created_at=now,
        expires_at=now + timedelta(seconds=get_settings().auth_session_seconds),
    )
    db.add(record)
    await db.flush()
    return token, record


async def revoke_account_sessions(db, account_id: uuid.UUID, kind: str):
    await db.execute(update(AuthSession).where(AuthSession.account_id == account_id,
        AuthSession.account_kind == kind, AuthSession.revoked_at.is_(None))
        .values(revoked_at=datetime.now(timezone.utc)))


async def revoke_supplier_sessions(db, supplier_id: uuid.UUID):
    """Revoke every account session belonging to a supplier being suspended."""
    account_ids = (await db.scalars(select(SupplierUserModel.id).where(
        SupplierUserModel.supplier_id == supplier_id))).all()
    for account_id in account_ids:
        await revoke_account_sessions(db, account_id, "supplier")
    staff_ids = (await db.scalars(select(StoreManagerUserModel.id).where(
        StoreManagerUserModel.supplier_id == supplier_id))).all()
    for account_id in staff_ids:
        await revoke_account_sessions(db, account_id, "staff")
    await db.execute(update(AuthSession).where(
        AuthSession.account_id == supplier_id,
        AuthSession.account_kind == "supplier_link",
        AuthSession.revoked_at.is_(None),
    ).values(revoked_at=datetime.now(timezone.utc)))


async def staff_account_active(db, account) -> bool:
    """Active staff; supplier-role staff also need an active supplier company."""
    if account.status.upper() != "ACTIVE":
        return False
    if account.supplier_id is None:
        return True
    supplier = await db.get(SupplierModel, account.supplier_id)
    return bool(supplier and supplier.status.upper() == "ACTIVE")


async def resolve_session(db, token: str):
    if not token or len(token) > 256:
        raise HTTPException(401, "Authentication required")
    record = await db.get(AuthSession, digest(token))
    if not record or record.revoked_at or utc(record.expires_at) <= datetime.now(timezone.utc):
        raise HTTPException(401, "Session expired or revoked")
    if record.account_kind == "supplier_link":
        supplier = await db.get(SupplierModel, record.account_id)
        expected_hash = digest(f"supplier-link:{record.account_id}")
        if (not supplier or supplier.status.upper() != "ACTIVE"
                or not secrets.compare_digest(record.credential_hash, expected_hash)):
            raise HTTPException(401, "Account unavailable")
        return supplier, record
    model = StoreManagerUserModel if record.account_kind == "staff" else SupplierUserModel
    account = await db.get(model, record.account_id)
    if not account or not secrets.compare_digest(record.credential_hash, digest(account.password_hash)):
        raise HTTPException(401, "Session revoked")
    if record.account_kind == "staff":
        if not await staff_account_active(db, account):
            raise HTTPException(401, "Account unavailable")
    else:
        supplier = await db.get(SupplierModel, account.supplier_id)
        if not supplier or supplier.status.upper() != "ACTIVE":
            raise HTTPException(401, "Account unavailable")
    return account, record


async def account_identity(db, account, kind):
    from app.security.permissions import canonical_role, permissions_for
    if kind == "supplier_link":
        return dict(
            subject=str(account.id),
            username=account.supplier_name,
            roles=["SUPPLIER"],
            permissions=[],
            raw_claims={
                "supplier_id": str(account.id),
                "account_kind": kind,
                "magic_link_session": True,
                "must_change_password": False,
            },
        )
    if kind == "supplier":
        return dict(subject=str(account.id), username=account.username, roles=["SUPPLIER"],
                    permissions=[], raw_claims={"supplier_id": str(account.supplier_id),
                    "account_kind": kind, "must_change_password": account.must_change_password or not account.password_hash.startswith("$argon2id$")})
    role = canonical_role(account.role)
    claims = {"account_kind": kind, "employee_id": account.employee_id,
              "full_name": account.full_name, "store_id": str(account.store_id) if account.store_id else None,
              "assembly_unit_code": account.assembly_unit_code, "applications": account.applications,
              "page_permissions": account.page_permissions or {}, "account_source": account.account_source}
    if account.supplier_id:
        claims["supplier_id"] = str(account.supplier_id)
    if claims["page_permissions"]:
        from app.security.modules import PAGE_ALIASES
        claims["page_aliases"] = {page: list(PAGE_ALIASES[page]) for page in claims["page_permissions"]
                                  if page in PAGE_ALIASES}
    if account.store_id:
        store = await db.get(StoreModel, account.store_id)
        if store:
            claims["store_code"] = store.store_code
    return dict(subject=str(account.id), username=account.username, roles=[role],
                permissions=sorted(permissions_for(role)), raw_claims=claims)
