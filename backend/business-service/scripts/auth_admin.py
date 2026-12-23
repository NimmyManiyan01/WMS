"""Explicit offline administration; never run automatically at startup.

Run from the service directory: python -m scripts.auth_admin create-admin
Passwords are read from the terminal and are never arguments or log output.
"""
import argparse
import asyncio
from getpass import getpass
import uuid

from sqlalchemy import select

from app.database.session import AsyncSessionFactory
from app.modules.store.infrastructure.persistence.models import StoreManagerUserModel, StoreModel
from app.modules.procurement.infrastructure.persistence.models import SupplierUserModel
from app.security.passwords import hash_password
from app.security.sessions import revoke_account_sessions


async def run(args):
    username = input("Account username: ").strip().lower()
    while True:
        password = getpass("New password (7-128 characters): ")
        if not 7 <= len(password) <= 128:
            print("Passwords must contain between 7 and 128 characters. Please try again.")
            continue
        if password != getpass("Confirm password: "):
            print("Passwords did not match. Please try again.")
            continue
        encoded = hash_password(password)
        break
    async with AsyncSessionFactory() as db:
        model = SupplierUserModel if args.kind == "supplier" else StoreManagerUserModel
        account = await db.scalar(select(model).where(model.username == username))
        if args.action == "create-admin":
            if args.kind != "staff" or account:
                raise SystemExit("Choose an unused staff username")
            account = StoreManagerUserModel(id=uuid.uuid4(), username=username,
                full_name=input("Full name: ").strip(), email=input("Email: ").strip(),
                employee_id=input("Employee ID: ").strip(), store_id=None,
                role="ADMIN", applications=["WMS"], status="ACTIVE", account_source="ADMIN",
                password_hash=encoded)
            db.add(account)
        else:
            if not account:
                raise SystemExit("Account does not exist")
            account.password_hash = encoded
            if args.kind == "supplier":
                account.must_change_password = False
            await revoke_account_sessions(db, account.id, args.kind)
        await db.commit()
    print("Account updated; existing sessions are invalidated.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["create-admin", "reset-password"])
    parser.add_argument("--kind", choices=["staff", "supplier"], default="staff")
    asyncio.run(run(parser.parse_args()))
