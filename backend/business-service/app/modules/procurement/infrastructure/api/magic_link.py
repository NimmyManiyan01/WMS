"""Compatibility exports for database-backed one-use invitations."""
from app.security.links import (create_quotation_short_link, create_po_short_link, resolve_magic_token_or_code, consume_magic_link, MAGIC_LINK_DEFAULT_VALIDITY_SECONDS)
