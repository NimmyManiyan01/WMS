import hashlib
import secrets
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete, select, update

from app.database.session import AsyncSessionFactory
from app.main import create_app
from app.modules.store.infrastructure.persistence.models import StoreModel, StoreManagerUserModel
from app.modules.procurement.infrastructure.persistence.models import SupplierModel, SupplierUserModel, PurchaseOrderModel
from app.security.models import AuthSession
from app.security.passwords import hash_password, verify_password
from app.security.sessions import digest, issue_session


@pytest.fixture
async def accounts():
    password = secrets.token_urlsafe(24)
    async with AsyncSessionFactory() as db:
        store = StoreModel(id=uuid.uuid4(), store_code="AUTH-TEST", store_name="Isolated test store", status="ACTIVE")
        db.add(store)
        await db.flush()
        staff = StoreManagerUserModel(id=uuid.uuid4(), store_id=store.id,
            employee_id="AUTH-TEST", username="auth.staff", full_name="Authentication Test",
            email="auth@example.invalid", role="WAREHOUSE_MANAGER", applications=["WMS"],
            password_hash=hash_password(password), status="ACTIVE")
        db.add(staff)
        await db.commit()
        return staff.id, password, store.id


@pytest.fixture
async def client():
    async with AsyncClient(transport=ASGITransport(app=create_app()), base_url="http://test",
                           headers={"Origin": "http://test"}) as client:
        yield client


async def signin(http_client, password, **kwargs):
    return await http_client.post("/api/v1/auth/login", json={"username": "auth.staff", "password": password, **kwargs})


async def test_real_cookie_session_and_logout(client, accounts):
    account_id, password, _ = accounts
    response = await signin(client, password)
    assert response.status_code == 200
    assert response.json()["token"] == "cookie-session"
    assert "httponly" in response.headers["set-cookie"].lower()
    assert "samesite=strict" in response.headers["set-cookie"].lower()
    token = client.cookies.get("warehub_session")
    async with AsyncSessionFactory() as db:
        record = await db.get(AuthSession, digest(token))
        assert record and record.token_hash != token
    assert (await client.get("/api/v1/auth/me")).json()["roles"] == ["WAREHOUSE"]
    assert (await client.post("/api/v1/auth/logout")).status_code == 204
    assert (await client.get("/api/v1/auth/me")).status_code == 401
    assert (await client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})).status_code == 401


async def test_bypasses_and_unknown_credentials_fail(client, accounts):
    assert (await client.get("/api/v1/stores", headers={"X-User-Roles": "ADMIN"})).status_code == 401
    for token in ("mock-jwt-admin-token", "supplier-mock-token-forged", "local_dev_mock_token", "invalid"):
        assert (await client.get("/api/v1/stores", headers={"Authorization": f"Bearer {token}"})).status_code == 401
    assert (await signin(client, "incorrect-password")).status_code == 401
    assert (await client.post("/api/v1/procurement/auth/dev-login", json={})).status_code == 404


async def test_expiry_password_revocation_and_status(client, accounts):
    account_id, password, _ = accounts
    response = await signin(client, password, client="mobile")
    token = response.json()["token"]
    headers = {"Authorization": f"Bearer {token}"}
    async with AsyncSessionFactory() as db:
        record = await db.get(AuthSession, digest(token))
        record.expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
        await db.commit()
    assert (await client.get("/api/v1/auth/me", headers=headers)).status_code == 401
    await signin(client, password)
    response = await client.post("/api/v1/auth/change-password", json={"old_password": password, "new_password": secrets.token_urlsafe(24)})
    assert response.status_code == 200
    assert (await client.get("/api/v1/auth/me")).status_code == 401


async def test_rbac_origin_and_header_forgery(client, accounts):
    _, password, _ = accounts
    await signin(client, password)
    assert (await client.get("/api/v1/procurement/admin/users", headers={"X-User-Roles": "ADMIN"})).status_code == 403
    assert (await client.post("/api/v1/auth/logout", headers={"Origin": "https://attacker.invalid"})).status_code == 403
    assert (await client.get("/api/v1/auth/me")).status_code == 200
    assert (await client.post("/api/v1/auth/login", headers={"Origin": "https://attacker.invalid"}, json={"username": "auth.staff", "password": password})).status_code == 403


async def test_legacy_hash_requires_reset_without_record_loss(client, accounts):
    account_id, password, store_id = accounts
    async with AsyncSessionFactory() as db:
        staff = await db.get(StoreManagerUserModel, account_id)
        staff.password_hash = hashlib.sha256(password.encode()).hexdigest()
        await db.commit()
    assert (await signin(client, password)).status_code == 401
    async with AsyncSessionFactory() as db:
        staff = await db.get(StoreManagerUserModel, account_id)
        assert staff.store_id == store_id
        staff.password_hash = hash_password(password)
        await db.commit()
    assert (await signin(client, password)).status_code == 200
    async with AsyncSessionFactory() as db:
        staff = await db.get(StoreManagerUserModel, account_id)
        assert staff.password_hash.startswith("$argon2id$")
        assert staff.store_id == store_id and verify_password(password, staff.password_hash)
        staff.status = "INACTIVE"
        await db.commit()
    assert (await client.get("/api/v1/auth/me")).status_code == 401


async def test_password_policy_and_salt():
    password = secrets.token_urlsafe(24)
    one, two = hash_password(password), hash_password(password)
    assert one != two and one.startswith("$argon2id$")
    assert verify_password(password, one) and not verify_password("incorrect-password", one)
    with pytest.raises(ValueError):
        hash_password("short")


@pytest.fixture
async def supplier_accounts():
    password = secrets.token_urlsafe(24)
    ids = []
    async with AsyncSessionFactory() as db:
        for index in range(2):
            supplier = SupplierModel(id=uuid.uuid4(), supplier_name=f"Supplier {index}",
                registered_company_name=f"Supplier test {index}", vendor_type="Manufacturer",
                industry="Testing", gstin=f"TEST-{index}", status="Active")
            db.add(supplier)
            await db.flush()
            account = SupplierUserModel(id=uuid.uuid4(), supplier_id=supplier.id,
                username=f"auth.supplier.{index}", password_hash=hash_password(password), must_change_password=False)
            po = PurchaseOrderModel(id=uuid.uuid4(), po_number=f"PO-AUTH-{index}",
                supplier_id=supplier.id, supplier_name=supplier.supplier_name, warehouse_id="TEST", status="SENT")
            db.add_all([account, po])
            ids.append((supplier.id, account.id, po.id))
        await db.commit()
    return ids, password


async def test_supplier_isolation_and_ownership(client, supplier_accounts):
    ids, password = supplier_accounts
    own_supplier, account, own_po = ids[0]
    other_supplier, _, other_po = ids[1]
    login = await client.post("/api/v1/auth/login", json={"username": "auth.supplier.0", "password": password})
    assert login.status_code == 200
    assert login.json()["roles"] == ["SUPPLIER"]
    response = await client.get("/api/v1/procurement/purchase-orders")
    assert response.status_code == 200, response.text
    assert {item["id"] for item in response.json()} == {str(own_po)}
    assert (await client.get(f"/api/v1/procurement/purchase-orders/{other_po}")).status_code == 404
    assert (await client.post(f"/api/v1/procurement/purchase-orders/{other_po}/acknowledge", json={})).status_code == 404
    assert (await client.get(f"/api/v1/procurement/purchase-orders?supplier_id={other_supplier}")).status_code == 403
    assert (await client.get("/api/v1/procurement/admin/users")).status_code == 403
    assert (await client.get("/api/v1/stores")).status_code == 403
    assert (await client.post("/api/v1/procurement/quotations", json={"supplier_id": str(other_supplier)})).status_code == 403
    assert (await client.post(f"/api/v1/procurement/purchase-orders/{own_po}/acknowledge", json={})).status_code == 200


async def test_supplier_block_and_unblock_revoke_existing_sessions(client, supplier_accounts, accounts):
    ids, password = supplier_accounts
    _, staff_password, _ = accounts
    supplier_id, _, _ = ids[0]
    supplier_login = await client.post("/api/v1/auth/login", json={
        "username": "auth.supplier.0", "password": password, "client": "mobile"})
    token = supplier_login.json()["token"]
    async with AsyncSessionFactory() as db:
        staff = await db.scalar(select(StoreManagerUserModel).where(StoreManagerUserModel.username == "auth.staff"))
        staff.role = "PROCUREMENT"
        await db.commit()
    await signin(client, staff_password)
    headers = {"Authorization": f"Bearer {token}"}
    assert (await client.post(f"/api/v1/procurement/suppliers/{supplier_id}/block")).status_code == 200
    assert (await client.post(f"/api/v1/procurement/suppliers/{supplier_id}/unblock")).status_code == 200
    assert (await client.get("/api/v1/auth/me", headers=headers)).status_code == 401


async def test_staff_admin_suspension_and_password_reset_revoke_sessions(client, accounts):
    _, admin_password, store_id = accounts
    target_password = secrets.token_urlsafe(24)
    async with AsyncSessionFactory() as db:
        admin = await db.scalar(select(StoreManagerUserModel).where(StoreManagerUserModel.username == "auth.staff"))
        admin.role = "ADMIN"
        target = StoreManagerUserModel(id=uuid.uuid4(), store_id=store_id,
            employee_id="AUTH-TARGET", username="auth.target", full_name="Target Test",
            email="target@example.invalid", role="WAREHOUSE_MANAGER", applications=["WMS"],
            password_hash=hash_password(target_password), status="ACTIVE")
        db.add(target)
        target_id = target.id
        await db.commit()
    target_client = AsyncClient(transport=ASGITransport(app=create_app()), base_url="http://test",
        headers={"Origin": "http://test"})
    try:
        target_login = await target_client.post("/api/v1/auth/login", json={
            "username": "auth.target", "password": target_password, "client": "mobile"})
        token = target_login.json()["token"]
        assert (await signin(client, admin_password)).status_code == 200
        path = f"/api/v1/procurement/admin/users/{target_id}"
        assert (await client.patch(path, json={"status": "INACTIVE"})).status_code == 200
        assert (await client.patch(path, json={"status": "ACTIVE"})).status_code == 200
        bearer = {"Authorization": f"Bearer {token}"}
        assert (await target_client.get("/api/v1/auth/me", headers=bearer)).status_code == 401

        target_login = await target_client.post("/api/v1/auth/login", json={
            "username": "auth.target", "password": target_password, "client": "mobile"})
        token = target_login.json()["token"]
        replacement = secrets.token_urlsafe(24)
        assert (await client.patch(path, json={"password": replacement})).status_code == 200
        assert (await target_client.get("/api/v1/auth/me",
            headers={"Authorization": f"Bearer {token}"})).status_code == 401
    finally:
        await target_client.aclose()


async def test_one_use_invitation_needs_no_password_and_stays_scoped(client, supplier_accounts):
    from app.security.links import create_quotation_short_link
    from app.modules.procurement.infrastructure.persistence.models import QuotationMagicLinkModel
    ids, password = supplier_accounts
    supplier, account_id, _ = ids[0]
    other = ids[1][0]
    async with AsyncSessionFactory() as db:
        account = await db.get(SupplierUserModel, account_id)
        account.must_change_password = True
        token, _ = await create_quotation_short_link(db, str(supplier), account.username, None, "test@example.invalid")
        await db.commit()
        row = await db.get(QuotationMagicLinkModel, digest(token)[:32])
        assert row.token != token and row.token == digest(token)
    login = "/api/v1/procurement/auth/magic-login"
    response = await client.post(login, json={"token": token})
    assert response.status_code == 200, response.text
    assert not response.json()["mustChangePassword"]
    assert response.json()["supplier_id"] == str(supplier)
    # The link works once and only opens the invited company's records.
    assert (await client.post(login, json={"token": token})).status_code == 410
    orders = "/api/v1/procurement/purchase-orders"
    assert (await client.get(orders, params={"supplier_id": str(supplier)})).status_code == 200
    assert (await client.get(orders, params={"supplier_id": str(other)})).status_code == 403
    assert (await client.get("/api/v1/procurement/suppliers")).status_code == 403
    # Blocking the supplier ends the link session at once.
    async with AsyncSessionFactory() as db:
        (await db.get(SupplierModel, supplier)).status = "Blocked"
        await db.commit()
    assert (await client.get(orders, params={"supplier_id": str(supplier)})).status_code == 401


async def test_supplier_with_temporary_password_must_replace_it(client, supplier_accounts):
    ids, password = supplier_accounts
    async with AsyncSessionFactory() as db:
        (await db.get(SupplierUserModel, ids[0][1])).must_change_password = True
        await db.commit()
    login = {"username": "auth.supplier.0", "password": password}
    response = await client.post("/api/v1/auth/login", json=login)
    assert response.status_code == 200 and response.json()["mustChangePassword"]
    own = {"supplier_id": str(ids[0][0])}
    for path in ("purchase-orders", "rfqs", "quotations", "asns", "notifications"):
        blocked = await client.get(f"/api/v1/procurement/{path}", params=own)
        assert (blocked.status_code, blocked.json()["detail"]) == (403, "Password change required"), path
    new_password = secrets.token_urlsafe(24)
    changed = await client.post("/api/v1/auth/change-password",
        json={"current_password": password, "new_password": new_password})
    assert changed.status_code == 200, changed.text
    assert (await client.get("/api/v1/auth/me")).status_code == 401
    response = await client.post("/api/v1/auth/login", json={**login, "password": new_password})
    assert response.status_code == 200 and not response.json()["mustChangePassword"]


async def _supplier_link(supplier_id, **kwargs):
    from app.security.links import create_quotation_short_link
    async with AsyncSessionFactory() as db:
        token, _ = await create_quotation_short_link(db, str(supplier_id), "Supplier", None, "test@example.invalid", **kwargs)
        await db.commit()
    return token


async def test_supplier_link_token_strength_and_lifetime(supplier_accounts):
    from app.modules.procurement.infrastructure.persistence.models import QuotationMagicLinkModel
    supplier = supplier_accounts[0][0][0]
    tokens = [await _supplier_link(supplier) for _ in range(20)]
    assert len(set(tokens)) == 20 and all(len(token) == 32 for token in tokens)  # 192 random bits
    async with AsyncSessionFactory() as db:
        rows = (await db.scalars(select(QuotationMagicLinkModel))).all()
        assert {row.expires_at - row.created_at for row in rows} == {24 * 3600}
        assert not {row.token for row in rows} & set(tokens)  # Only digests are stored.


async def test_invalid_expired_and_revoked_supplier_links_are_rejected(client, supplier_accounts):
    supplier = supplier_accounts[0][0][0]
    login = "/api/v1/procurement/auth/magic-login"
    valid = await _supplier_link(supplier)
    tampered = ("A" if valid[0] != "A" else "B") + valid[1:]
    for token in (await _supplier_link(supplier, validity_seconds=0), tampered, secrets.token_urlsafe(24), "short", ""):
        assert (await client.post(login, json={"token": token})).status_code == 410
    assert not client.cookies.get("warehub_session")
    # Blocking the supplier also disables links that were sent but not opened.
    async with AsyncSessionFactory() as db:
        (await db.get(SupplierModel, supplier)).status = "Blocked"
        await db.commit()
    assert (await client.post(login, json={"token": valid})).status_code == 401
    assert (await client.get("/api/v1/auth/me")).status_code == 401


async def test_supplier_link_has_one_winner_when_opened_at_once(supplier_accounts):
    import asyncio
    from fastapi import HTTPException
    from app.security.links import consume_magic_link
    token = await _supplier_link(supplier_accounts[0][0][0])

    async def use():
        async with AsyncSessionFactory() as db:
            try:
                await consume_magic_link(db, token)
                await asyncio.sleep(0.05)  # Hold the row so the others really compete for it.
                await db.commit()
                return 200
            except HTTPException as error:
                return error.status_code

    assert sorted(await asyncio.gather(*(use() for _ in range(8)))) == [200] + [410] * 7


async def test_supplier_link_session_cannot_reach_other_suppliers(client, supplier_accounts):
    from datetime import date
    from app.modules.procurement.infrastructure.persistence.models import RfqModel
    ids, _ = supplier_accounts
    own, other = ids[0], ids[1]
    async with AsyncSessionFactory() as db:
        rfq = RfqModel(id=uuid.uuid4(), rfq_number="RFQ-OTHER", status="OPEN", warehouse="TEST",
            rfq_date=date.today(), required_delivery_date=date.today(), procurement_officer="test")
        rfq.suppliers.append(await db.get(SupplierModel, other[0]))
        db.add(rfq)
        await db.commit()
        rfq_id = rfq.id
    opened = await client.post("/api/v1/procurement/auth/magic-login", json={"token": await _supplier_link(own[0])})
    assert opened.status_code == 200
    base = "/api/v1/procurement"
    assert (await client.get(f"{base}/purchase-orders/{own[2]}")).status_code == 200
    assert (await client.get(f"{base}/purchase-orders/{other[2]}")).status_code == 404
    assert (await client.get(f"{base}/rfqs/{rfq_id}")).status_code == 404
    for path in ("purchase-orders", "rfqs", "quotations", "asns"):
        response = await client.get(f"{base}/{path}", params={"supplier_id": str(other[0])})
        assert response.status_code == 403, path
        listed = await client.get(f"{base}/{path}")
        assert str(other[0]) not in listed.text and "RFQ-OTHER" not in listed.text, path
    for path in ("/api/v1/stores", "/api/v1/procurement/suppliers", "/api/v1/procurement/material-requests"):
        assert (await client.get(path)).status_code == 403, path


async def test_sent_rfq_link_opens_supplier_dashboard(client, supplier_accounts, tmp_path, monkeypatch, caplog):
    """Send an RFQ, open the emailed link, and load everything the dashboard requests."""
    import re
    from datetime import date
    from app.modules.procurement.infrastructure.api import router as procurement
    from app.modules.procurement.infrastructure.persistence.models import RfqModel, SupplierContactModel
    from tests.auth_support import database_session_headers
    monkeypatch.chdir(tmp_path)  # The email preview is written below the working directory.
    caplog.set_level("DEBUG")
    mails = []

    async def fake_send(to_email, subject, body, html_body=None, *args, **kwargs):
        mails.append((to_email, body))
        return True

    monkeypatch.setattr(procurement, "send_email", fake_send)
    supplier_id = supplier_accounts[0][0][0]
    async with AsyncSessionFactory() as db:
        supplier = await db.get(SupplierModel, supplier_id)
        supplier.supplier_code = "SUP/00:1"  # Not usable as a file name without cleaning.
        db.add(SupplierContactModel(supplier_id=supplier_id, primary_contact_name="Contact",
            primary_email="invited@example.invalid", phone="9876543210"))
        rfq = RfqModel(id=uuid.uuid4(), rfq_number="RFQ-AUTH-1", status="OPEN", warehouse="TEST",
            rfq_date=date.today(), required_delivery_date=date.today(), procurement_officer="test")
        rfq.suppliers.append(supplier)
        db.add(rfq)
        await db.commit()
        rfq_id = str(rfq.id)
    sent = await client.post(f"/api/v1/procurement/rfqs/{rfq_id}/send",
        headers=await database_session_headers("PROCUREMENT"))
    assert sent.status_code == 200, sent.text
    assert (sent.json()["sent"], sent.json()["failed"]) == (1, 0)
    assert [to for to, _ in mails] == ["invited@example.invalid"]
    assert len(list((tmp_path / "media_uploads" / "emails").glob("*.html"))) == 1

    token = re.search(r"/q/(\S+)", mails[0][1]).group(1)
    opened = await client.post("/api/v1/procurement/auth/magic-login", json={"token": token})
    assert opened.status_code == 200, opened.text
    assert not opened.json()["mustChangePassword"] and opened.json()["rfq_id"] == rfq_id
    # The usable link exists only in the email, not in logs or the saved copy.
    saved = next((tmp_path / "media_uploads" / "emails").glob("*.html")).read_text(encoding="utf-8")
    assert token not in saved and "link-removed" in saved
    assert token not in caplog.text and client.cookies.get("warehub_session") not in caplog.text
    base, own = "/api/v1/procurement", {"supplier_id": str(supplier_id)}
    for path, params in ((f"{base}/rfqs", own), (f"{base}/quotations", own), (f"{base}/asns", own),
                         (f"{base}/purchase-orders", own), ("/api/gate-entries/quality/issues", {}),
                         (f"{base}/supplier/replacement-requests", {})):
        response = await client.get(path, params=params)
        assert response.status_code == 200, (path, response.text)


async def test_rate_limit_and_short_password_rejection(client, accounts):
    _, password, _ = accounts
    for _ in range(10):
        assert (await signin(client, "incorrect-password")).status_code == 401
    assert (await signin(client, password)).status_code == 429


async def test_all_business_routes_require_authentication(client):
    from app.security.policy import PUBLIC
    app = create_app()
    checked = 0
    for route in app.routes:
        if not route.path.startswith(("/api/", "/media/")) or route.path in PUBLIC:
            continue
        path = route.path
        import re
        path = re.sub(r"\{[^}]+\}", str(uuid.uuid4()), path)
        method = next(iter(route.methods - {"HEAD", "OPTIONS"}))
        response = await client.request(method, path, json={})
        assert response.status_code == 401, (route.path, response.status_code)
        checked += 1
    assert checked > 300


def test_role_policy_covers_every_protected_route():
    """Every live route must map to a known permission held by an explicit role."""
    from app.security.permissions import ROLE_PERMISSIONS
    from app.security.policy import PUBLIC, required_permission

    app = create_app()
    known_permissions = set().union(*ROLE_PERMISSIONS.values()) | {"authenticated"}
    checked = 0
    for route in app.routes:
        if not route.path.startswith(("/api/", "/media/")) or route.path in PUBLIC:
            continue
        checked += 1
        methods = route.methods - {"HEAD", "OPTIONS"}
        assert methods, route.path
        for method in methods:
            permission = required_permission(route.path, method, route.name)
            assert permission in known_permissions, (route.path, method, route.name, permission)
            if permission not in {"*", "authenticated"}:
                assert any(permission in permissions for permissions in ROLE_PERMISSIONS.values()), (
                    route.path, method, route.name, permission)
    assert checked > 300


def test_module_role_boundaries_are_explicit():
    from app.security.permissions import ROLE_PERMISSIONS
    from app.security.policy import required_permission

    cases = [
        ("/api/v1/procurement/purchase-orders", "GET", "list_purchase_orders", "procurement:read", "PROCUREMENT", "ASSEMBLY_MANAGER"),
        ("/api/v1/procurement/finance-approvals", "GET", "list_finance_approvals", "finance:read", "FINANCE", "ASSEMBLY_MANAGER"),
        ("/api/v1/materials", "GET", "list_materials", "material:read", "PROCUREMENT", "QUALITY"),
        ("/api/v1/assembly/orders", "GET", "list_assembly_orders", "assembly:read", "ASSEMBLY_MANAGER", "FINANCE"),
        ("/api/dispatches", "GET", "list_dispatches", "dispatch:read", "DISPATCH", "QUALITY"),
        ("/api/receiving/grn", "GET", "list_grn", "receiving:read", "GRN", "FINANCE"),
        ("/api/storage/putaway-tasks", "GET", "list_putaway_tasks", "storage:read", "STORE_KEEPER", "FINANCE"),
        ("/api/quarantine", "GET", "list_quarantine", "quarantine:read", "QUALITY", "FINANCE"),
        ("/api/returns", "GET", "list_returns", "returns:read", "WAREHOUSE", "FINANCE"),
        ("/api/gate-entries", "GET", "list_gate_entries", "gate:read", "GATE_SECURITY", "ASSEMBLY_MANAGER"),
        ("/api/v1/warehouse/docks", "GET", "list_docks", "gate:read", "WAREHOUSE", "FINANCE"),
        ("/api/v1/stores", "GET", "list_stores", "store:read", "STORE_MANAGER", "FINANCE"),
        ("/api/v1/assembly-requisitions", "GET", "list_requisitions", "assembly:read", "ASSEMBLY_MANAGER", "GATE_SECURITY"),
    ]
    for path, method, name, expected, allowed_role, denied_role in cases:
        permission = required_permission(path, method, name)
        assert permission == expected, (path, permission)
        assert permission in ROLE_PERMISSIONS[allowed_role], (path, allowed_role)
        assert permission not in ROLE_PERMISSIONS[denied_role], (path, denied_role)


async def test_store_scope_cannot_be_overridden(client, accounts):
    account_id, password, store = accounts
    async with AsyncSessionFactory() as db:
        staff = await db.get(StoreManagerUserModel, account_id)
        staff.role = "STORE_MANAGER"
        other = StoreModel(id=uuid.uuid4(), store_code="AUTH-OTHER", store_name="Other isolated store", status="ACTIVE")
        db.add(other)
        await db.commit()
        other_id = other.id
    await signin(client, password)
    response = await client.get("/api/v1/stores/hierarchy/all")
    assert response.status_code == 200
    assert {item["id"] for item in response.json()} == {str(store)}
    assert (await client.get(f"/api/v1/stores/{other_id}", headers={"X-Store-Id": str(other_id), "X-User-Roles": "ADMIN"})).status_code == 403


async def test_supplier_notifications_are_private(client, supplier_accounts):
    from app.modules.procurement.infrastructure.persistence.models import NotificationModel
    ids, password = supplier_accounts
    async with AsyncSessionFactory() as db:
        own = NotificationModel(id=uuid.uuid4(), user_role="SUPPLIER", title="Own", message="Own", recipient_supplier_id=ids[0][0])
        other = NotificationModel(id=uuid.uuid4(), user_role="SUPPLIER", title="Other", message="Other", recipient_supplier_id=ids[1][0])
        old = NotificationModel(id=uuid.uuid4(), user_role="SUPPLIER", title="Unscoped", message="Unscoped")
        db.add_all([own, other, old])
        await db.commit()
        own_id, other_id = own.id, other.id
    await client.post("/api/v1/auth/login", json={"username": "auth.supplier.0", "password": password})
    response = await client.get("/api/v1/procurement/notifications?role=SUPPLIER")
    assert response.status_code == 200
    assert {item["id"] for item in response.json()} == {str(own_id)}
    await client.post(f"/api/v1/procurement/notifications/{other_id}/read")
    async with AsyncSessionFactory() as db:
        assert not (await db.get(NotificationModel, other_id)).is_read


async def test_admin_provisions_staff_without_store_and_enforces_page_access(client, accounts):
    account_id, password, store_id = accounts
    async with AsyncSessionFactory() as db:
        admin = await db.get(StoreManagerUserModel, account_id)
        admin.role = "ADMIN"
        admin.store_id = None
        await db.flush()
        await db.execute(update(StoreManagerUserModel).where(StoreManagerUserModel.id == account_id).values(store_id=None))
        await db.execute(delete(StoreModel).where(StoreModel.id == store_id))
        await db.commit()
    async with AsyncClient(transport=ASGITransport(app=create_app()), base_url="http://test",
                           headers={"Origin": "http://test"}) as admin_client:
        assert (await signin(admin_client, password)).status_code == 200
        await _exercise_storeless_staff_permissions(client, admin_client)


async def _exercise_storeless_staff_permissions(client, admin_client):
    new_password = secrets.token_urlsafe(24)
    created = await admin_client.post("/api/v1/procurement/admin/users", json={
        "username": "new.staff", "full_name": "Provisioned Test", "email": "provisioned@example.invalid",
        "password": new_password, "role": "WAREHOUSE_MANAGER",
        "page_permissions": {"/inventory": "READ"}})
    assert created.status_code == 201, created.text
    assert "password_hash" not in created.json()
    duplicate_username = await admin_client.post("/api/v1/procurement/admin/users", json={
        "username": "new.staff", "full_name": "Duplicate User", "email": "different@example.invalid",
        "password": secrets.token_urlsafe(24), "role": "WAREHOUSE_MANAGER"})
    assert duplicate_username.status_code == 409
    duplicate_email = await admin_client.post("/api/v1/procurement/admin/users", json={
        "username": "different.user", "full_name": "Duplicate Email", "email": "provisioned@example.invalid",
        "password": secrets.token_urlsafe(24), "role": "WAREHOUSE_MANAGER"})
    assert duplicate_email.status_code == 409
    async with AsyncSessionFactory() as db:
        assert (await db.get(StoreManagerUserModel, uuid.UUID(created.json()["id"]))).store_id is None
    saved = created.json()["page_permissions"]
    assert saved["/inventory"] == "READ"
    assert {access for page, access in saved.items() if page != "/inventory"} == {"NONE"}
    await client.post("/api/v1/auth/logout")
    login = await client.post("/api/v1/auth/login", json={"username": "new.staff", "password": new_password})
    assert login.status_code == 200 and login.json()["roles"] == ["WAREHOUSE"]
    assert login.json()["page_permissions"] == saved
    assert (await client.get("/api/storage/inventory/stats")).status_code == 200
    assert (await client.post("/api/storage/inventory/takeaway", json={})).status_code == 403
    assert (await client.post("/api/v1/procurement/admin/users", json={})).status_code == 403
    changed = await admin_client.patch(f"/api/v1/procurement/admin/users/{created.json()['id']}", json={
        "page_permissions": {"/inventory": "WRITE"}})
    assert changed.status_code == 200, changed.text
    assert (await client.get("/api/v1/auth/me")).status_code == 401  # Permission changes revoke sessions.
    relogin = await client.post("/api/v1/auth/login", json={"username": "new.staff", "password": new_password})
    assert relogin.status_code == 200
    assert (await client.post("/api/storage/inventory/takeaway", json={})).status_code == 422
    assert (await client.delete("/api/v1/stores/not-a-store")).status_code == 403
    no_access = await admin_client.patch(f"/api/v1/procurement/admin/users/{created.json()['id']}", json={
        "page_permissions": {"/inventory": "NONE"}})
    assert no_access.status_code == 200
    assert (await client.get("/api/storage/inventory/stats")).status_code == 401
    relogin = await client.post("/api/v1/auth/login", json={"username": "new.staff", "password": new_password})
    assert relogin.status_code == 200
    assert (await client.get("/api/storage/inventory/stats")).status_code == 403
    disabled = await admin_client.patch(f"/api/v1/procurement/admin/users/{created.json()['id']}", json={"status": "INACTIVE"})
    assert disabled.status_code == 200, disabled.text
    assert (await client.get("/api/v1/auth/me")).status_code == 401
    rejected = await client.post("/api/v1/auth/login", json={"username": "new.staff", "password": new_password})
    assert rejected.status_code == 401


async def test_staff_page_access_does_not_cross_roles(client, accounts):
    account_id, password, _ = accounts
    async with AsyncSessionFactory() as db:
        admin = await db.get(StoreManagerUserModel, account_id)
        admin.role = "ADMIN"
        await db.commit()
    async with AsyncClient(transport=ASGITransport(app=create_app()), base_url="http://test",
                           headers={"Origin": "http://test"}) as admin_client:
        assert (await signin(admin_client, password)).status_code == 200
        staff_password = secrets.token_urlsafe(24)
        account = {"username": "gate.staff", "full_name": "Gate Staff", "email": "gate.staff@example.invalid",
                   "password": staff_password, "role": "GATE_SECURITY"}
        rejected = await admin_client.post("/api/v1/procurement/admin/users", json={
            **account, "page_permissions": {"/gate-entry": "WRITE", "/inventory": "WRITE"}})
        assert rejected.status_code == 422
        created = await admin_client.post("/api/v1/procurement/admin/users", json={
            **account, "page_permissions": {"/gate-entry": "WRITE"}})
        assert created.status_code == 201, created.text
        await client.post("/api/v1/auth/login", json={"username": "gate.staff", "password": staff_password})
        assert (await client.get("/api/storage/inventory/stats")).status_code == 403


async def test_private_upload_ownership(client, supplier_accounts, tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    ids, password = supplier_accounts
    await client.post("/api/v1/auth/login", json={"username": "auth.supplier.0", "password": password})
    uploaded = await client.post("/api/v1/procurement/quotations/documents",
        files={"file": ("evidence.pdf", b"%PDF-1.4\nprivate test evidence", "application/pdf")})
    assert uploaded.status_code == 200, uploaded.text
    path = uploaded.json()["file_url"]
    assert (await client.get(path)).status_code == 200
    await client.post("/api/v1/auth/logout")
    await client.post("/api/v1/auth/login", json={"username": "auth.supplier.1", "password": password})
    assert (await client.get(path)).status_code == 404
    response = await client.post("/api/v1/procurement/quotations", json={"documents": [{"file_url": path}]})
    assert response.status_code == 404
    assert (await client.post("/api/v1/procurement/quotations/documents",
        files={"file": ("script.html", b"<script>invalid</script>", "text/html")})).status_code == 400


def test_production_configuration_rejects_insecure_settings():
    from app.config.settings import Settings
    with pytest.raises(ValueError):
        Settings(_env_file=None, environment="production", public_app_url="http://unsafe.invalid", cors_allow_origins=[])
    with pytest.raises(ValueError):
        Settings(_env_file=None, environment="production", public_app_url="https://warehouse.invalid", cors_allow_origins=["*"])
