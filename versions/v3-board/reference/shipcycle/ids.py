"""Identifiers: internal IDs are prefix + ULID; trace IDs are 32 hex chars (OTel-compatible)."""
import os
import time

_CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"


def ulid() -> str:
    """26-char ULID: 48-bit ms timestamp + 80 random bits, Crockford base32."""
    value = (int(time.time() * 1000) << 80) | int.from_bytes(os.urandom(10), "big")
    out = []
    for _ in range(26):
        out.append(_CROCKFORD[value & 31])
        value >>= 5
    return "".join(reversed(out))


def new_id(prefix: str) -> str:
    """e.g. new_id('run') -> 'run_01JF...'."""
    return f"{prefix}_{ulid()}"


def new_trace_id() -> str:
    return os.urandom(16).hex()
