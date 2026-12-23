"""Python-only staff/supplier authentication with revocable database sessions."""
import secrets
from datetime import datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from starlette.concurrency import run_in_threadpool

from app.config.settings import get_settings
from app.database.session import AsyncSessionFactory
from app.modules.store.infrastructure.persistence.models import StoreManagerUserModel
from app.modules.procurement.infrastructure.persistence.models import SupplierUserModel, SupplierModel
from app.security.dependencies import CurrentUser, get_current_user
from app.security.identity import check_origin
from app.security.models import AuthLoginAttempt, AuthSession
from app.security.passwords import hash_password, needs_upgrade, upgrade_password, verify_password
from app.security.sessions import (
    account_identity, digest, issue_session, revoke_account_sessions, staff_account_active)

router = APIRouter(prefix="/api/v1/auth", tags=["authentication"])


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=128)
    password: str = Field(min_length=1, max_length=128)
    account_kind: Literal["staff", "supplier", "auto"] = "auto"
    client: Literal["browser", "mobile"] = "browser"
    remember_me: bool = False


class PasswordChange(BaseModel):
    old_password: str = Field(default="", max_length=128)
    new_password: str = Field(min_length=7, max_length=128)


async def limit_login(db, identity: str):
    cutoff = datetime.now(timezone.utc) - timedelta(minutes=15)
    key = digest(identity.strip().lower())
    count = await db.scalar(select(func.count()).select_from(AuthLoginAttempt).where(
        AuthLoginAttempt.identity_hash == key, AuthLoginAttempt.created_at > cutoff))
    if count >= get_settings().auth_login_limit:
        raise HTTPException(429, "Too many authentication attempts; try again later", headers={"Retry-After": "900"})
    db.add(AuthLoginAttempt(identity_hash=key))
    # Persist attempts even when the subsequent credential check is rejected.
    await db.commit()


async def session_response(db, account, kind, request: Request, response: Response,
                           *, mobile=False, remember=False):
    token, record = await issue_session(db, account, kind, remember)
    identity = await account_identity(db, account, kind)
    settings = get_settings()
    response.headers["Cache-Control"] = "no-store"
    if not mobile:
        check_origin(request)
        response.set_cookie(settings.auth_cookie_name, token, httponly=True,
            secure=settings.auth_cookie_secure, samesite="strict", path="/",
            max_age=int((record.expires_at - datetime.now(timezone.utc)).total_seconds()) if remember else None)
    await db.commit()
    claims = identity["raw_claims"]
    return {"token": token if mobile else "cookie-session", "token_type": "bearer" if mobile else "cookie",
            "username": identity["username"], "roles": identity["roles"],
            "expires_at": record.expires_at.isoformat(), "supplierId": claims.get("supplier_id"),
            "supplier_id": claims.get("supplier_id"), "mustChangePassword": claims.get("must_change_password", False),
            "must_change_password": claims.get("must_change_password", False),
            **{k: claims.get(k) for k in ("store_id", "store_code", "employee_id", "full_name", "applications", "page_permissions", "page_aliases", "account_source")}}


@router.post("/login")
async def login(payload: LoginRequest, request: Request, response: Response):
    if payload.client == "browser":
        check_origin(request)
    async with AsyncSessionFactory() as db:
        await limit_login(db, payload.username)
        username = payload.username.strip().lower()
        matches = []
        if payload.account_kind in {"staff", "auto"}:
            rows = (await db.execute(select(StoreManagerUserModel).where(
                or_(func.lower(StoreManagerUserModel.username) == username,
                    func.lower(StoreManagerUserModel.employee_id) == username)))).scalars().all()
            matches += [(row, "staff") for row in rows]
        if payload.account_kind in {"supplier", "auto"}:
            rows = (await db.execute(select(SupplierUserModel).where(
                func.lower(SupplierUserModel.username) == username))).scalars().all()
            matches += [(row, "supplier") for row in rows]
        account, kind = matches[0] if len(matches) == 1 else (None, None)
        # Perform an Argon2 operation for unknown users too, reducing enumeration.
        if account is None:
            await run_in_threadpool(upgrade_password, secrets.token_urlsafe(32))
            raise HTTPException(401, "Invalid username or password")
        valid = await run_in_threadpool(verify_password, payload.password, account.password_hash)
        active = await staff_account_active(db, account) if kind == "staff" else False
        if kind == "supplier":
            supplier = await db.get(SupplierModel, account.supplier_id)
            active = bool(supplier and supplier.status.upper() == "ACTIVE")
        if not valid or not active:
            raise HTTPException(401, "Invalid username or password")
        if needs_upgrade(account.password_hash):
            account.password_hash = await run_in_threadpool(upgrade_password, payload.password)
        if kind == "staff":
            account.last_login = datetime.now(timezone.utc)
        return await session_response(db, account, kind, request, response,
            mobile=payload.client == "mobile", remember=payload.remember_me)


@router.get("/me")
async def me(response: Response, user: CurrentUser = Depends(get_current_user)):
    response.headers["Cache-Control"] = "no-store"
    return {"username": user.username, "roles": user.roles, "supplierId": user.raw_claims.get("supplier_id"), **user.raw_claims}


@router.post("/logout", status_code=204)
async def logout(request: Request, response: Response, user: CurrentUser = Depends(get_current_user)):
    async with AsyncSessionFactory() as db:
        record = await db.get(AuthSession, request.state.session_hash)
        record.revoked_at = datetime.now(timezone.utc)
        await db.commit()
    response.delete_cookie(get_settings().auth_cookie_name, path="/", secure=get_settings().auth_cookie_secure, httponly=True, samesite="strict")


@router.post("/change-password")
async def change_password(payload: PasswordChange, user: CurrentUser = Depends(get_current_user)):
    async with AsyncSessionFactory() as db:
        kind = user.raw_claims["account_kind"]
        model = StoreManagerUserModel if kind == "staff" else SupplierUserModel
        import uuid
        account = await db.get(model, uuid.UUID(user.subject))
        initial_supplier_password = kind == "supplier" and (account.must_change_password or not account.password_hash.startswith("$argon2id$"))
        if not initial_supplier_password and not await run_in_threadpool(verify_password, payload.old_password, account.password_hash):
            raise HTTPException(401, "Invalid current password")
        account.password_hash = await run_in_threadpool(hash_password, payload.new_password)
        if kind == "supplier":
            account.must_change_password = False
        await revoke_account_sessions(db, account.id, kind)
        await db.commit()
    return {"success": True, "reauthenticate": True}
