"""Repair dispatch creation defaults without modifying existing records."""
import asyncio
from app.database.session import engine
from app.modules.dispatch.infrastructure.persistence.schema import ensure_dispatch_gate_defaults


async def main():
    async with engine.begin() as connection:
        await ensure_dispatch_gate_defaults(connection)
    await engine.dispose()
    print("Gate-exit defaults set to false; existing records unchanged.")


if __name__ == "__main__":
    asyncio.run(main())
