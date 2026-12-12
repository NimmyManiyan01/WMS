"""Real database session fixtures for warehouse regression tests.

These helpers create test-only accounts in the disposable test database. They
do not override dependencies or teach the application to trust role headers.
"""
import secrets
import uuid

from sqlalchemy import select, func, or_

from app.database.session import AsyncSessionFactory
from app.modules.store.infrastructure.persistence.models import StoreManagerUserModel, StoreModel
from app.modules.procurement.infrastructure.persistence.models import SupplierUserModel
from app.security.passwords import hash_password
from app.security.permissions import canonical_role
from app.security.sessions import issue_session

_cache = {}


async def verify_database_authentication(headers, role):
    """Check both the stored session and the unmodified HTTP auth dependency."""
    from httpx import ASGITransport, AsyncClient
    from app.main import app
    from app.security.models import AuthSession
    from app.security.sessions import digest

    token = headers["Authorization"].removeprefix("Bearer ")
    async with AsyncSessionFactory() as db:
        record = await db.get(AuthSession, digest(token))
        assert record is not None and record.revoked_at is None
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        response = await client.get("/api/v1/auth/me", headers=headers)
        assert response.status_code == 200, response.text
        assert canonical_role(role) in response.json()["roles"]
        invalid = await client.get("/api/v1/auth/me", headers={"Authorization": "Bearer invalid-session"})
        assert invalid.status_code == 401
    return headers


async def verified_session_headers(role, **kwargs):
    return await verify_database_authentication(await database_session_headers(role, **kwargs), role)


async def verified_supplier_headers(supplier_id, **kwargs):
    return await verify_database_authentication(await supplier_session_headers(supplier_id, **kwargs), "SUPPLIER")


async def database_session_headers(role, *, username=None, employee_id=None, store_id=None):
    """Provision a disposable account and return its real DB-backed session."""
    role = canonical_role(role)
    username = username or "test-" + secrets.token_hex(8)
    employee_id = employee_id or "TEST-" + secrets.token_hex(8)
    async with AsyncSessionFactory() as db:
        account = await db.scalar(select(StoreManagerUserModel).where(
            or_(StoreManagerUserModel.username == username,
                StoreManagerUserModel.employee_id == employee_id)).limit(1))
        if account is None:
            account = StoreManagerUserModel(id=uuid.uuid4(), store_id=uuid.UUID(str(store_id)) if store_id else None,
                employee_id=employee_id, username=username, full_name="Isolated test account",
                email=secrets.token_hex(8) + "@example.invalid", role=role, applications=["WMS"],
                password_hash=hash_password(secrets.token_urlsafe(32)), status="ACTIVE")
            db.add(account)
            await db.flush()
        else:
            account.role = role
            if store_id:
                account.store_id = uuid.UUID(str(store_id))
        token, _ = await issue_session(db, account, "staff")
        await db.commit()
    return {"Authorization": "Bearer " + token}


async def supplier_session_headers(supplier_id, *, username=None):
    """Create a supplier-scoped account and real DB-backed test session."""
    username = username or "test-supplier-" + secrets.token_hex(8)
    async with AsyncSessionFactory() as db:
        account = await db.scalar(select(SupplierUserModel).where(
            or_(SupplierUserModel.username == username,
                SupplierUserModel.supplier_id == uuid.UUID(str(supplier_id)))).limit(1))
        if account is None:
            account = SupplierUserModel(id=uuid.uuid4(), supplier_id=uuid.UUID(str(supplier_id)),
                username=username, password_hash=hash_password(secrets.token_urlsafe(32)))
            db.add(account)
            await db.flush()
        account.must_change_password = False
        token, _ = await issue_session(db, account, "supplier")
        await db.commit()
    return {"Authorization": "Bearer " + token}


async def secure_headers(claims=None):
    claims = dict(claims or {})
    normalized = {str(k).lower(): v for k, v in claims.items()}
    authorization = normalized.get("authorization", "")
    if authorization and not any(value in authorization for value in ("mock", "local_dev")) and not any(key.lower().startswith("x-user") for key in claims):
        return claims
    roles = normalized.get("x-user-roles") or normalized.get("x-user-role")
    if not roles and authorization:
        token = authorization.lower()
        for fragment, role in [("store-keeper", "STORE_KEEPER"), ("store-manager", "STORE_MANAGER"),
            ("warehouse", "WAREHOUSE"), ("procurement", "PROCUREMENT"), ("finance", "FINANCE"),
            ("assembly", "ASSEMBLY_MANAGER"), ("approval-manager", "MANAGER"), ("manager", "MANAGER"),
            ("gate", "GATE_SECURITY"), ("dispatch", "DISPATCH"), ("grn", "GRN"), ("admin", "ADMIN")]:
            if fragment in token:
                roles = role
                break
    roles = [canonical_role(role) for role in str(roles or "").split(",") if role.strip()]
    if not roles:
        # A role-less placeholder is never promoted to an administrator.
        # The generic legacy mock was used by old gate/warehouse tests; map it
        # to the least-privileged plausible operational role.
        if authorization.lower().strip() == "bearer mock-jwt-token":
            roles = ["GATE_SECURITY"]
        else:
            return claims
    role = "ADMIN" if "ADMIN" in roles else roles[0]
    key = (role, tuple(sorted((str(k), str(v)) for k, v in claims.items())))
    if key in _cache:
        return {"Authorization": "Bearer " + _cache[key]}
    employee = normalized.get("x-employee-id") or normalized.get("x-user-id") or normalized.get("x-user-subject")
    username = normalized.get("x-user-name") or normalized.get("x-user-username")
    async with AsyncSessionFactory() as db:
        account = None
        identifiers = [str(value).lower() for value in (username, employee) if value]
        if identifiers:
            account = await db.scalar(select(StoreManagerUserModel).where(or_(
                func.lower(StoreManagerUserModel.username).in_(identifiers),
                func.lower(StoreManagerUserModel.employee_id).in_(identifiers))).limit(1))
        store_id = normalized.get("x-store-id") or normalized.get("x-user-store-id")
        store_code = normalized.get("x-store-code") or normalized.get("x-user-store-code")
        has_explicit_store_scope = bool(store_id or store_code)
        if not store_code and "store-manager-elec" in authorization:
            store_code = "STR-001"
        store = None
        if store_id:
            try:
                store = await db.get(StoreModel, uuid.UUID(str(store_id)))
            except ValueError:
                store_code = store_id
        if not store and store_code:
            store = await db.scalar(select(StoreModel).where(StoreModel.store_code == store_code))
        if not store and account and account.store_id:
            store = await db.get(StoreModel, account.store_id)
        if role in {"STORE_MANAGER", "STORE_KEEPER"} and not store and not has_explicit_store_scope:
            store = await db.scalar(select(StoreModel).order_by(StoreModel.store_code).limit(1))
        if not account:
            unique = secrets.token_hex(8)
            account = StoreManagerUserModel(id=uuid.uuid4(), store_id=store.id if store else None,
                employee_id=str(employee or "TEST-" + unique), username=str(username or "test-" + unique),
                full_name="Isolated regression account", email=unique + "@example.invalid",
                role=role, applications=["WMS"], password_hash=hash_password(secrets.token_urlsafe(24)), status="ACTIVE")
            db.add(account)
            await db.flush()
        else:
            account.role = role
            if store:
                account.store_id = store.id
        token, _ = await issue_session(db, account, "staff")
        await db.commit()
    _cache[key] = token
    return {"Authorization": "Bearer " + token}
