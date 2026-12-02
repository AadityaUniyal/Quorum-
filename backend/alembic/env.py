"""
Alembic environment configuration.

Loads the database URL from application settings (environment variables)
and configures SQLAlchemy metadata for auto-generating migrations.
"""

import os
from logging.config import fileConfig

from alembic import context
from app.config import settings
from app.database import Base, _resolve_db_url

# Import ALL models (app/models/__init__.py registers every table) so autogenerate sees them
import app.models  # noqa: F401
from sqlalchemy import create_engine, pool

# Alembic Config object
config = context.config

# Override sqlalchemy.url with DIRECT_DATABASE_URL if set (specifically for direct migration connections on Neon), otherwise use DATABASE_URL.
# Normalized the same way as the app engine (driver, sslmode, Neon channel_binding stripping).
db_url, connect_args = _resolve_db_url(os.environ.get("DIRECT_DATABASE_URL") or settings.DATABASE_URL)
config.set_main_option("sqlalchemy.url", db_url.replace("%", "%%"))

# Set up logging from alembic.ini
if config.config_file_name is not None:
    fileConfig(config.config_file_name)

# Target metadata for autogenerate
target_metadata = Base.metadata


def run_migrations_offline() -> None:
    """Run migrations in 'offline' mode.

    Generates SQL script without connecting to the database.
    """
    url = config.get_main_option("sqlalchemy.url")
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
    )

    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    """Run migrations in 'online' mode.

    Creates an engine and connects to the database to apply migrations.
    """
    connectable = create_engine(db_url, connect_args=connect_args, poolclass=pool.NullPool)

    with connectable.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            compare_type=True,
        )

        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
