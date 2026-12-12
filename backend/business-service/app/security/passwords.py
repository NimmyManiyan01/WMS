"""Argon2id passwords. Legacy unsalted hashes require an explicit password reset."""

from argon2 import PasswordHasher, Type
from argon2.exceptions import InvalidHashError, VerificationError

_hasher = PasswordHasher(time_cost=3, memory_cost=65536, parallelism=1, type=Type.ID)


def hash_password(password: str) -> str:
    if not 12 <= len(password) <= 128:
        raise ValueError("Passwords must contain between 12 and 128 characters")
    return _hasher.hash(password)


def verify_password(password: str, encoded: str) -> bool:
    if not password or len(password) > 128:
        return False
    if not (encoded or "").startswith("$argon2id$"):
        return False
    try:
        return _hasher.verify(encoded, password)
    except (VerificationError, InvalidHashError):
        return False


def needs_upgrade(encoded: str) -> bool:
    return not encoded.startswith("$argon2id$") or _hasher.check_needs_rehash(encoded)


def upgrade_password(password: str) -> str:
    # Used for work-factor rehashes and unknown-user timing equalization.
    return _hasher.hash(password)
