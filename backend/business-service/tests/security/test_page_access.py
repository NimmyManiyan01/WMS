"""Page Access: registry integrity and enforcement for every business role."""
import asyncio
import re
import secrets
import uuid
from datetime import date
from decimal import Decimal
from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select

from app.database.session import AsyncSessionFactory
from app.main import app
from app.modules.assembly.infrastructure.persistence.models import AssemblyOrderModel
from app.modules.procurement.infrastructure.persistence.models import FinishedGoodsRequestModel, SupplierModel
from app.modules.store.infrastructure.persistence.models import AdminAuditLogModel, StoreManagerUserModel, StoreModel
from app.security.modules import BUSINESS_ROLES, MODULES, PAGE_ALIASES, PAGE_API, role_allows, role_pages
from tests.auth_support import database_session_headers

USERS = "/api/v1/procurement/admin/users"
PAGE_DENIED = "Your page access does not allow this action"
ROLES = [role for role, _ in BUSINESS_ROLES]
FRONTEND = Path(__file__).resolve().parents[4] / "frontend" / "src"


@pytest.fixture
async def http():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        yield client


@pytest.fixture
async def admin():
    return await database_session_headers("ADMIN")


async def make_supplier(name="Linked Supplier"):
    name = f"{name} {secrets.token_hex(4)}"
    async with AsyncSessionFactory() as db:
        supplier = SupplierModel(supplier_name=name, registered_company_name=name, vendor_type="Manufacturer",
            category=["Electrical"], industry="Power", gstin=secrets.token_hex(7).upper(),
            supplier_code=secrets.token_hex(4), main_materials=[], status="Active")
        db.add(supplier)
        await db.commit()
        return str(supplier.id)


async def create(http, admin, role, permissions, **extra):
    password = secrets.token_urlsafe(18)
    name = "staff." + secrets.token_hex(5)
    response = await http.post(USERS, headers=admin, json={
        "username": name, "full_name": "Page Access Test", "email": name + "@example.invalid",
        "password": password, "role": role, "shift_name": "GENERAL", "page_permissions": permissions, **extra})
    return response, name, password


async def login(http, name, password):
    response = await http.post("/api/v1/auth/login", json={"username": name, "password": password, "client": "mobile"})
    assert response.status_code == 200, response.text
    return {"Authorization": "Bearer " + response.json()["token"]}, response.json()


async def call(http, headers, endpoint):
    method, path = endpoint.split(" ", 1)
    path = re.sub(r"\{[^}]+\}", lambda _: str(uuid.uuid4()), path)
    return await http.request(method, path, headers=headers, **({} if method == "GET" else {"json": {}}))


async def call_all(http, headers, endpoints):
    """Call many endpoints a few at a time; returns {endpoint: response}."""
    limit = asyncio.Semaphore(6)

    async def one(endpoint):
        async with limit:
            return endpoint, await call(http, headers, endpoint)
    return dict(await asyncio.gather(*(one(endpoint) for endpoint in sorted(set(endpoints)))))


def denied_by_page(response):
    return response.status_code == 403 and response.json().get("detail") == PAGE_DENIED


# --- registry -------------------------------------------------------------------------------

def test_registry_matches_frontend_routes_and_backend_endpoints():
    if not FRONTEND.is_dir():
        pytest.skip("frontend sources are not part of this checkout")
    routes = set()
    for file in (FRONTEND / "routes").glob("*.tsx"):
        routes |= {path.rstrip("/") or "/" for path in
                   re.findall(r'createFileRoute\("([^"]+)"\)', file.read_text(encoding="utf-8"))}
    live = {f"{method} {route.path}" for route in app.routes for method in (getattr(route, "methods", None) or ())}
    pages = {item["to"] for module in MODULES.values() for item in module["items"]}
    assert pages == set(PAGE_API)
    assert pages <= routes, pages - routes
    for page, policy in PAGE_API.items():
        assert policy["read"], page
        assert set(policy["read"]) | set(policy["edit"]) <= live, page
        assert not set(policy["read"]) & set(policy["edit"]), page
    assert set(PAGE_ALIASES) <= pages


def test_sidebar_pages_are_offered_for_their_role():
    if not FRONTEND.is_dir():
        pytest.skip("frontend sources are not part of this checkout")
    shell = (FRONTEND / "components/wms/app-shell.tsx").read_text(encoding="utf-8")
    navs = {"procurementNav": "PROCUREMENT", "assemblyNav": "ASSEMBLY_MANAGER", "warehouseNav": "WAREHOUSE",
            "managerNav": "MANAGER", "supplierNav": "SUPPLIER", "financeNav": "FINANCE",
            "gateSecurityNav": "GATE_SECURITY", "grnNav": "GRN", "dispatchNav": "DISPATCH"}
    # Finance links whose route guard and backend permissions reject the Finance role.
    unavailable = {"FINANCE": {"/reports", "/admin/audit"}}
    for nav, role in navs.items():
        block = re.search(rf"const {nav} = \[(.*?)\n\];", shell, re.S).group(1)
        links = {link.split("?")[0] for link in re.findall(r'to:\s*"([^"]+)"', block)}
        assert links - unavailable.get(role, set()) <= {page["path"] for page in role_pages(role)}, role


async def test_admin_receives_eight_roles_with_pages(http, admin):
    roles = (await http.get("/api/v1/procurement/admin/roles", headers=admin)).json()
    assert [role["label"] for role in roles] == ["Procurement", "Assembly", "Warehouse", "Manager",
        "Finance", "Gate Entry", "GRN / Quality Inspection", "Dispatch"]
    for role in roles:
        assert role["pages"]
        assert len({page["path"] for page in role["pages"]}) == len(role["pages"])
        assert all(page["default"] == ("WRITE" if page["can_edit"] else "READ") for page in role["pages"])


# --- every role: No Access, Read Only and Edit --------------------------------------------------

@pytest.mark.parametrize("role", ROLES)
async def test_role_page_access_is_enforced(http, admin, role):
    async with AsyncSessionFactory() as db:
        assert not await db.scalar(select(func.count()).select_from(StoreModel))  # No store setup needed.
    pages = role_pages(role)

    # Defaults are saved individually, and the account works.
    chosen = {page["path"]: page["default"] for page in pages}
    created, name, password = await create(http, admin, role, chosen)
    assert created.status_code == 201, created.text
    async with AsyncSessionFactory() as db:
        row = await db.scalar(select(StoreManagerUserModel).where(StoreManagerUserModel.username == name))
        assert (row.role, row.page_permissions, row.store_id) == (role, chosen, None)
    headers, session = await login(http, name, password)
    assert session["roles"] == [role] and session["page_permissions"] == chosen
    allowed = [endpoint for page in pages for endpoint in
               (*PAGE_API[page["path"]]["read"], *PAGE_API[page["path"]]["edit"]) if role_allows(role, endpoint)]
    assert allowed
    for endpoint, response in (await call_all(http, headers, allowed)).items():
        assert not denied_by_page(response), endpoint
        assert not (response.status_code == 403 and response.json()["detail"] == "Permission denied"), endpoint

    # Accounts, permissions and unrelated modules stay closed to every business role.
    for method, path in (("GET", USERS), ("POST", USERS), ("PATCH", f"{USERS}/{row.id}"),
                         ("GET", "/api/v1/procurement/admin/roles"), ("GET", "/api/v1/procurement/admin/audit-logs")):
        assert (await http.request(method, path, headers=headers, json={})).status_code == 403, path
    foreign = next(p for r in ROLES for p in role_pages(r) if p["path"] not in chosen)
    assert (await create(http, admin, role, {foreign["path"]: "READ"}))[0].status_code == 422

    # Read Only: each page alone can be viewed, and none of its edit operations run.
    created, name, password = await create(http, admin, role, {page["path"]: "READ" for page in pages})
    assert created.status_code == 201, created.text
    headers, _ = await login(http, name, password)
    readable = {e for page in pages for e in PAGE_API[page["path"]]["read"]}
    editable = {e for page in pages for e in PAGE_API[page["path"]]["edit"]}
    assert not readable & editable
    for endpoint, response in (await call_all(http, headers, readable | editable)).items():
        assert denied_by_page(response) == (endpoint in editable), endpoint

    # Nothing selected: every page is closed, including direct API calls.
    created, name, password = await create(http, admin, role, {})
    assert set(created.json()["page_permissions"].values()) == {"NONE"}
    headers, _ = await login(http, name, password)
    for endpoint, response in (await call_all(http, headers, readable | editable)).items():
        assert denied_by_page(response), endpoint
    navigation = await http.get("/api/v1/procurement/user/navigation", headers=headers)
    assert navigation.json()["navigation"] == []


async def test_access_is_separate_for_pages_sharing_a_role_permission(http, admin):
    """Edit on RFQs must not allow purchase order changes, although both need procurement:write."""
    _, name, password = await create(http, admin, "PROCUREMENT",
        {"/procurement/rfqs": "WRITE", "/procurement/purchase-orders": "READ"})
    headers, _ = await login(http, name, password)
    base = "/api/v1/procurement"
    assert (await http.post(f"{base}/rfqs", headers=headers, json={})).status_code == 422
    assert (await http.get(f"{base}/purchase-orders", headers=headers)).status_code == 200
    assert denied_by_page(await call(http, headers, f"POST {base}/purchase-orders/{{id}}/send-to-supplier"))
    assert denied_by_page(await call(http, headers, f"GET {base}/asns"))


@pytest.mark.parametrize("role", ROLES)
async def test_admin_can_assign_edit_to_every_page_without_widening_the_role(http, admin, role):
    chosen = {page["path"]: "WRITE" for page in role_pages(role)}
    created, name, password = await create(http, admin, role, chosen)
    assert created.status_code == 201, created.text
    assert created.json()["page_permissions"] == chosen
    headers, _ = await login(http, name, password)
    beyond_role = {e for page in chosen for e in PAGE_API[page]["edit"] if not role_allows(role, e)}
    for endpoint, response in (await call_all(http, headers, beyond_role)).items():
        assert response.status_code == 403, endpoint


async def test_invalid_choices_are_rejected(http, admin):
    for role, permissions in (("GRN", {"/grn": "BOTH"}),
                              ("GRN", {"/made-up": "READ"}), ("ADMIN", {}), ("STORE_KEEPER", {}), ("NOPE", {})):
        assert (await create(http, admin, role, permissions))[0].status_code == 422, (role, permissions)
    assert (await http.post(USERS, json={})).status_code == 401


async def test_read_only_requests_never_persist(http, admin):
    """The assembly dashboard creates missing orders while loading; a Read Only viewer must not."""
    async with AsyncSessionFactory() as db:
        db.add(FinishedGoodsRequestModel(request_number="FGR-READONLY", finished_goods_name="Pump",
            quantity=Decimal("2"), required_date=date.today(), requested_by="test", status="SENT_TO_ASSEMBLY"))
        await db.commit()

    async def orders():
        async with AsyncSessionFactory() as db:
            return await db.scalar(select(func.count()).select_from(AssemblyOrderModel))

    for access, expected in (("READ", 0), ("WRITE", 1)):
        _, name, password = await create(http, admin, "ASSEMBLY_MANAGER", {"/assembly-dashboard": access})
        headers, _ = await login(http, name, password)
        response = await http.get("/api/v1/assembly/dashboard", headers=headers)
        assert response.status_code == 200, response.text
        if access == "WRITE":  # The first status change on the page persists normally.
            legacy = await database_session_headers("ASSEMBLY_MANAGER")
            assert (await http.get("/api/v1/assembly/dashboard", headers=legacy)).status_code == 200
        assert await orders() == expected


async def test_changing_access_and_role_revokes_sessions_and_is_audited(http, admin):
    created, name, password = await create(http, admin, "WAREHOUSE", {"/inventory": "WRITE", "/grn": "WRITE"})
    url = f"{USERS}/{created.json()['id']}"
    headers, _ = await login(http, name, password)
    # Saving unchanged access keeps the user signed in.
    same = {"full_name": "Renamed", "role": "WAREHOUSE", "page_permissions": created.json()["page_permissions"]}
    assert (await http.patch(url, headers=admin, json=same)).status_code == 200
    assert (await http.get("/api/v1/auth/me", headers=headers)).status_code == 200
    moved = await http.patch(url, headers=admin, json={"role": "GRN"})
    assert moved.json()["page_permissions"] == {"/grn": "WRITE", "/warehouse/quarantine": "NONE"}
    assert (await http.get("/api/v1/auth/me", headers=headers)).status_code == 401
    assert (await http.patch(url, headers=admin, json={"role": "ADMIN"})).status_code == 422
    async with AsyncSessionFactory() as db:
        actions = (await db.scalars(select(AdminAuditLogModel.action).where(
            AdminAuditLogModel.target_name == name))).all()
    assert sorted(actions) == ["USER_CREATED", "USER_UPDATED", "USER_UPDATED"]


async def test_existing_accounts_without_page_access_keep_their_role(http, admin):
    headers = await database_session_headers("WAREHOUSE", username="legacy.staff")
    assert (await http.get("/api/storage/inventory/stats", headers=headers)).status_code == 200
    assert (await http.get("/api/gate-entries/docks", headers=headers)).status_code == 200
    row = next(u for u in (await http.get(USERS, headers=admin)).json() if u["username"] == "legacy.staff")
    renamed = await http.patch(f"{USERS}/{row['id']}", headers=admin, json={"full_name": "Still Working"})
    assert renamed.status_code == 200 and renamed.json()["page_permissions"] == {}
    assert (await http.get("/api/storage/inventory/stats", headers=headers)).status_code == 200


# --- supplier accounts and account administration ------------------------------------------------

async def test_supplier_role_cannot_be_assigned_to_staff(http, admin):
    company = await make_supplier()
    assert (await create(http, admin, "SUPPLIER", {}, supplier_id=company))[0].status_code == 422
    created, _, _ = await create(http, admin, "FINANCE", {})
    assert (await http.patch(f"{USERS}/{created.json()['id']}", headers=admin,
        json={"role": "SUPPLIER", "supplier_id": company})).status_code == 422


async def test_existing_supplier_account_is_bound_to_one_company(http, admin):
    """The role is no longer offered, but accounts that already have it stay isolated."""
    own, other = await make_supplier("Own"), await make_supplier("Other")
    created, name, password = await create(http, admin, "FINANCE", {})
    assert created.status_code == 201, created.text
    async with AsyncSessionFactory() as db:
        account = await db.get(StoreManagerUserModel, uuid.UUID(created.json()["id"]))
        account.role, account.supplier_id = "SUPPLIER", uuid.UUID(own)
        account.page_permissions = {"/supplier-dashboard": "READ", "/submit-quotation": "WRITE"}
        await db.commit()
    headers, session = await login(http, name, password)
    assert session["supplier_id"] == own
    asns = "/api/v1/procurement/asns"
    assert (await http.get(asns, headers=headers)).status_code == 200
    assert (await http.get(asns, params={"supplier_id": other}, headers=headers)).status_code == 403
    assert denied_by_page(await http.post(asns, headers=headers, json={}))
    blocked = await http.post(f"/api/v1/procurement/suppliers/{own}/block", headers=admin, json={"reason": "Test"})
    assert blocked.status_code == 200, blocked.text
    assert (await http.get(asns, headers=headers)).status_code == 401
    assert (await http.post("/api/v1/auth/login", json={"username": name, "password": password,
        "client": "mobile"})).status_code == 401


async def test_login_names_are_unique_across_accounts(http, admin):
    first, name, _ = await create(http, admin, "FINANCE", {})
    second, other, _ = await create(http, admin, "FINANCE", {})
    clash = {"username": name, "email": other + "@example.invalid"}  # Two different existing accounts.
    assert (await create(http, admin, "FINANCE", {}, **clash))[0].status_code == 409
    assert (await http.patch(f"{USERS}/{second.json()['id']}", headers=admin,
        json={"username": name})).status_code == 409


async def test_warehouse_creates_only_store_staff_and_cannot_take_over_accounts(http, admin):
    """Store personnel endpoints accepted any account and any role."""
    warehouse = await database_session_headers("WAREHOUSE")
    await database_session_headers("ADMIN", username="target.admin", employee_id="ADM-1")
    async with AsyncSessionFactory() as db:
        store = StoreModel(id=uuid.uuid4(), store_code="ST-1", store_name="Store", status="ACTIVE")
        db.add(store)
        await db.commit()
    managers = "/api/v1/stores/managers"
    account = {"full_name": "New Admin", "employee_id": "EVIL-1", "username": "evil.admin",
               "email": "evil@example.invalid", "password": "long-enough-password", "store_id": str(store.id)}
    assert (await http.post(managers, headers=warehouse, json={**account, "role": "ADMIN"})).status_code == 422
    procurement = await database_session_headers("PROCUREMENT")
    assert (await http.post(managers, headers=procurement, json=account)).status_code == 403
    assert (await http.post(managers, headers=admin, json={**account, "role": "ADMIN"})).status_code == 422
    for change in ({"password": "long-enough-password"}, {"role": "Store Manager"}, {"full_name": "Hijacked"}):
        assert (await http.put(f"{managers}/ADM-1", headers=warehouse, json=change)).status_code == 403
    assert (await http.patch(f"{managers}/ADM-1/status", headers=warehouse,
        json={"status": "INACTIVE"})).status_code == 403
    # Warehouse managers create store managers and assign them to a store.
    created = await http.post(managers, headers=warehouse, json=account)
    assert created.status_code == 201, created.text
    _, session = await login(http, account["username"], account["password"])
    assert session["roles"] == ["STORE_MANAGER"] and session["store_code"] == "ST-1"
    assert (await http.put(f"{managers}/EVIL-1", headers=warehouse,
        json={"store_id": "ST-1"})).status_code == 200
