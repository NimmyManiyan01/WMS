"""Retry an existing rendered RFQ email without creating RFQs, users or links.

Run: python -m scripts.retry_existing_rfq_email RFQ-NUMBER [--retry]
"""
import argparse
import asyncio
import sys

from dotenv import dotenv_values
from sqlalchemy import text

from app.common.email_utils import normalize_smtp_password, send_email
from app.config.settings import SERVICE_ROOT, get_settings
from app.database.session import engine


async def main(number: str, retry: bool):
    settings = get_settings()
    disk = dotenv_values(SERVICE_ROOT / ".env")
    print(f"SMTP host={settings.email_host} port={settings.email_port} sender={settings.email_host_user}")
    print("Loaded sender matches .env:", settings.email_host_user == disk.get("EMAIL_HOST_USER"))
    print("Loaded password matches .env:", normalize_smtp_password(settings.email_host_password) == normalize_smtp_password(disk.get("EMAIL_HOST_PASSWORD")))
    async with engine.connect() as connection:
        rows = (await connection.execute(text("""
            SELECT r.id, r.rfq_number, r.status, s.supplier_name,
                   c.primary_email, c.secondary_email, u.username
            FROM rfq r
            JOIN rfq_supplier_link l ON l.rfq_id = r.id
            JOIN supplier s ON s.id = l.supplier_id
            LEFT JOIN supplier_contact c ON c.supplier_id = s.id
            LEFT JOIN supplier_user u ON u.supplier_id = s.id
            WHERE r.rfq_number = :number
        """), {"number": number})).mappings().all()
        before = (await connection.execute(text("SELECT count(*) FROM rfq_supplier_link"))).scalar_one()
    if not rows:
        raise RuntimeError("Existing RFQ or supplier association not found")
    seen = set()
    failed = False
    for row in rows:
        recipient = (row["primary_email"] or row["secondary_email"] or "").strip().lower()
        print(f"DB RFQ={row['rfq_number']} status={row['status']} supplier={row['supplier_name']} recipient={recipient}")
        if not recipient or recipient in seen:
            continue
        seen.add(recipient)
        if not retry:
            continue
        if row["status"] != "OPEN":
            raise RuntimeError("Retry requires an existing OPEN RFQ")
        email_dir = (SERVICE_ROOT / "media_uploads" / "emails").resolve()
        path = (email_dir / f"rfq_{row['rfq_number']}_{row['username']}.html").resolve()
        if path.parent != email_dir or not path.is_file():
            raise RuntimeError("Existing rendered invitation not found; no new invitation was created")
        saved = path.read_text(encoding="utf-8")
        if "link-removed" in saved:
            raise RuntimeError("Saved copies no longer contain the link; send the RFQ again from the application")
        try:
            accepted = await send_email(recipient, f"Request for Quotation - {row['rfq_number']}", "Please see the existing RFQ invitation in the HTML message.", saved)
            print("SMTP acceptance:", accepted is True, "(inbox delivery is not independently verified)")
            failed = failed or accepted is not True
        except Exception as error:
            failed = True
            print(f"ACTUAL DELIVERY FAILURE: {type(error).__name__}: {error}")
    async with engine.connect() as connection:
        after = (await connection.execute(text("SELECT count(*) FROM rfq_supplier_link"))).scalar_one()
    print(f"RFQ-supplier associations before={before} after={after}; no database writes performed")
    await engine.dispose()
    return 1 if failed else 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("rfq_number")
    parser.add_argument("--retry", action="store_true")
    args = parser.parse_args()
    sys.exit(asyncio.run(main(args.rfq_number, args.retry)))
