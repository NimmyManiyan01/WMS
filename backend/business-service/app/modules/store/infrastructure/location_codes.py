from collections.abc import Iterable
import re


def bin_segment_for_location(zone_code: str, bin_code: str) -> str:
    """Return the bin's local identifier, without a duplicated zone prefix."""
    zone = (zone_code or "").strip().upper()
    bin_value = (bin_code or "").strip().upper()
    prefix = f"{zone}-" if zone else ""
    segment = bin_value[len(prefix):] if prefix and bin_value.startswith(prefix) else bin_value
    return normalize_bin_code(segment)


def normalize_bin_code(bin_code: str | None) -> str:
    """Return a zone-local bin label, e.g. ``BIN-ZONE-A-001`` -> ``BIN-001``."""
    value = (bin_code or "").strip().upper()
    match = re.fullmatch(r"BIN-(?:.*-)?(\d+)", value)
    return f"BIN-{int(match.group(1)):03d}" if match else value


def build_location_code(store_code: str, zone_code: str, bin_code: str) -> str:
    """Build a location identifier as LOC-store-zone-bin-local-code."""
    store = (store_code or "STORE").strip().upper()
    zone = (zone_code or "ZONE").strip().upper()
    bin_segment = bin_segment_for_location(zone, bin_code)
    return f"LOC-{store}-{zone}-{bin_segment}"


def build_legacy_location_code(store_code: str, zone_code: str, bin_code: str) -> str:
    """Build the former location identifier so old printed QR labels still resolve."""
    store = (store_code or "STORE").strip().upper()
    zone = (zone_code or "ZONE").strip().upper()
    bin_value = (bin_code or "BIN").strip().upper()
    return f"LOC-{store}-{zone}-{bin_value}"


def normalize_location_code(location_code: str | None) -> str | None:
    """Collapse a duplicated adjacent zone/bin path in older LOC identifiers."""
    if not location_code:
        return location_code
    value = location_code.strip().upper()
    if not value.startswith("LOC-"):
        return value

    parts = value.split("-")
    # Only collapse repeated segments immediately before BIN-###. This avoids
    # removing legitimate overlap between store and zone codes such as
    # STR-001 / STR-001-Z01.
    if len(parts) >= 5 and parts[-2] == "BIN":
        prefix_end = len(parts) - 2
        for width in range((prefix_end - 1) // 2, 0, -1):
            start = prefix_end - (2 * width)
            if start >= 1 and parts[start : start + width] == parts[start + width : prefix_end]:
                del parts[start + width : prefix_end]
                break
    return "-".join(parts)


def next_bin_code(existing_codes: Iterable[str | None]) -> str:
    """Generate a zone-local BIN-### code, including when older codes are prefixed by zone."""
    highest = 0
    for code in existing_codes:
        if not code:
            continue
        match = re.search(r"(\d+)$", code.strip())
        if match:
            highest = max(highest, int(match.group(1)))
    return f"BIN-{highest + 1:03d}"
