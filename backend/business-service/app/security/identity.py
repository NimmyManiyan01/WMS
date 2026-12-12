"""Identity is derived exclusively from a validated database session."""
from dataclasses import dataclass

from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.config.settings import get_settings
from app.database.session import AsyncSessionFactory
from app.security.sessions import account_identity, resolve_session

_bearer_scheme = HTTPBearer(auto_error=False)


@dataclass(frozen=True)
class CurrentUser:
    subject: str
    username: str
    roles: list[str]
    permissions: list[str]
    raw_claims: dict


def check_origin(request: Request):
    settings = get_settings()
    allowed = {settings.public_app_url.rstrip('/'), *settings.cors_allow_origins}
    if request.headers.get("origin", "").rstrip('/') not in allowed:
        raise HTTPException(403, "Untrusted request origin")


async def get_current_user(request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme)) -> CurrentUser:
    if getattr(request.state, "current_user", None):
        return request.state.current_user
    token = credentials.credentials if credentials else request.cookies.get(get_settings().auth_cookie_name)
    if not token:
        raise HTTPException(401, "Authentication required", headers={"WWW-Authenticate": "Bearer"})
    if not credentials and request.method not in {"GET", "HEAD", "OPTIONS"}:
        check_origin(request)
    async with AsyncSessionFactory() as db:
        account, record = await resolve_session(db, token)
        user = CurrentUser(**await account_identity(db, account, record.account_kind))
    request.state.current_user = user
    request.state.session_hash = record.token_hash
    return user


def require_permission(*permissions: str):
    async def checker(user: CurrentUser = Depends(get_current_user)):
        if "*" not in user.permissions and not any(p in user.permissions for p in permissions):
            raise HTTPException(403, "Permission denied")
        return user
    return checker
