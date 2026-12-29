"""Procurement creates a supplier; only a manager can approve it."""
import uuid

import pytest
from httpx import ASGITransport, AsyncClient

from app.main import create_app
from tests.auth_support import database_session_headers

BASE = "/api/v1/procurement/suppliers"


def supplier_payload():
    tag = uuid.uuid4().hex[:4].upper()
    return {
        "supplier_name": f"Approval Test {tag}", "registered_company_name": f"Approval Test {tag} Pvt Ltd",
        "vendor_type": "Manufacturer", "category": ["Electrical"], "industry": "Manufacturing",
        "gstin": f"29ABCDE{uuid.uuid4().int % 10000:04d}F1Z5", "payment_terms": "Net 30", "credit_period_days": 30,
        "address": {"registered_address": "1 Test Road", "city": "Bengaluru", "state": "Karnataka",
                    "country": "India", "pincode": "560001"},
        "contact": {"primary_contact_name": "Test Person", "primary_email": f"t{tag.lower()}@example.test",
                    "phone": f"9{uuid.uuid4().int % 10**9:09d}"},
        "bank_info": {"bank_name": "Test Bank", "account_number": str(uuid.uuid4().int)[:12], "account_holder_name": "Test",
                      "ifsc": "SBIN0001234", "branch": "Main"},
        "documents": [
            {"document_type": kind, "file_name": "file.pdf", "file_type": "application/pdf", "file_size": 1000,
             "storage_path": f"/media/suppliers/{uuid.uuid4().hex}.pdf", "upload_id": str(uuid.uuid4())}
            for kind in ("GST Certificate", "Cancelled Cheque")],
    }


@pytest.mark.asyncio
async def test_only_a_manager_can_approve_a_new_supplier():
    buyer = await database_session_headers("PROCUREMENT")
    manager = await database_session_headers("MANAGER")
    async with AsyncClient(transport=ASGITransport(app=create_app()), base_url="http://test") as http:
        created = await http.post(BASE, json=supplier_payload(), headers=buyer)
        assert created.status_code == 201, created.text
        body = created.json()
        assert body["status"] == "Pending Approval"
        url = f"{BASE}/{body['supplierId']}"

        # Procurement cannot approve the supplier it created.
        assert (await http.post(f"{url}/status", json={"status": "Active"}, headers=buyer)).status_code == 403
        assert (await http.get(url, headers=buyer)).json()["status"] == "Pending Approval"

        pending = (await http.get(BASE, headers=manager)).json()
        assert body["supplierId"] in {row["supplierId"] for row in pending}
        approved = await http.post(f"{url}/status", json={"status": "Active"}, headers=manager)
        assert approved.status_code == 200, approved.text
        assert (await http.get(url, headers=buyer)).json()["status"] == "Active"

        # A manager can also reject.
        created = await http.post(BASE, json=supplier_payload(), headers=buyer)
        assert created.status_code == 201, created.text
        second = created.json()
        rejected = await http.post(f"{BASE}/{second['supplierId']}/status",
            json={"status": "Blocked", "remarks": "Not suitable"}, headers=manager)
        assert rejected.status_code == 200 and rejected.json()["status"] == "Blocked"
