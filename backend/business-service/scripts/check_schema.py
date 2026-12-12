"""Read-only comparison between the migrated database and ORM column coverage."""
import asyncio
from sqlalchemy import inspect
from sqlalchemy.ext.asyncio import create_async_engine

from app.config.settings import get_settings
from app.main import create_app
from app.database.base import Base


async def main():
    engine = create_async_engine(get_settings().database_url)
    try:
        async with engine.connect() as connection:
            def compare(conn):
                inspector = inspect(conn)
                tables = set(inspector.get_table_names())
                missing = []
                for table in Base.metadata.tables.values():
                    if table.name not in tables:
                        missing.append(table.name)
                    else:
                        columns = {column["name"] for column in inspector.get_columns(table.name)}
                        missing.extend(table.name + "." + column.name for column in table.columns if column.name not in columns)
                return missing
            missing = await connection.run_sync(compare)
            if missing:
                raise RuntimeError("Missing schema: " + ", ".join(missing))
            print(f"Schema coverage verified for {len(Base.metadata.tables)} tables.")
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
