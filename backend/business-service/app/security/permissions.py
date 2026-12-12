"""Explicit roles and permissions. Unknown database roles receive no privileges."""
ALIASES = {
    "SUPER_ADMIN": "ADMIN", "SUPERUSER": "ADMIN", "ADMIN_OFFICER": "ADMIN",
    "PROCUREMENT_MANAGER": "PROCUREMENT", "PROCUREMENT_OFFICER": "PROCUREMENT",
    "WAREHOUSE_MANAGER": "WAREHOUSE", "STORE_OPERATOR": "STORE_KEEPER",
    "GATE_OPERATOR": "GATE_SECURITY", "GRN_MANAGER": "GRN", "RECEIVING": "GRN",
    "OPERATIONS_MANAGER": "GRN", "DISPATCH_MANAGER": "DISPATCH",
    "DISPATCH_OFFICER": "DISPATCH", "DISPATCH_OPERATOR": "DISPATCH",
    "APPROVAL_MANAGER": "MANAGER", "ASSEMBLY": "ASSEMBLY_MANAGER",
}


def canonical_role(role: str) -> str:
    role = role.strip().upper().replace(" ", "_").replace("-", "_")
    return ALIASES.get(role, role)


ROLE_PERMISSIONS = {
    "ADMIN": {"*"},
    "PROCUREMENT": {"returns:write", "material_request:read", "material_request:create", "procurement:read", "procurement:create", "procurement:write", "material:read", "material:write", "supplier:read", "supplier:write", "dispatch:read"},
    "FINANCE": {"material_request:read", "procurement:read", "finance:read", "finance:approve", "material:read", "supplier:read"},
    "MANAGER": {"material_request:read", "procurement:read", "procurement:approve", "material:read", "supplier:read"},
    "WAREHOUSE": {"assembly:read", "material_request:read", "material_request:create", "gate:read", "gate:write", "gate:verify", "gate:approve", "gate:entry:read", "gate:entry:create", "gate:entry:verify", "receiving:read", "receiving:write", "storage:read", "storage:write", "store:read", "store:write", "pickup:execute", "inventory:read", "inventory:write", "dispatch:read", "quarantine:read", "quarantine:write", "procurement:read", "material:read", "returns:read", "returns:write"},
    "GATE_SECURITY": {"gate:read", "gate:write", "gate:verify", "gate:entry:read", "gate:entry:create", "gate:entry:verify", "gate:exit", "dispatch:read", "procurement:read", "material:read"},
    "GRN": {"gate:read", "gate:verify", "receiving:read", "receiving:write", "procurement:read", "material:read", "storage:read", "quarantine:read", "quarantine:write"},
    "STORE_MANAGER": {"store:read", "store:write", "storage:read", "storage:write", "putaway:execute", "pickup:execute", "inventory:read", "inventory:write", "material:read", "gate:read", "gate:verify", "receiving:read", "receiving:write"},
    "STORE_KEEPER": {"store:read", "storage:read", "putaway:execute", "pickup:execute", "inventory:read", "material:read", "gate:read", "gate:verify", "receiving:read"},
    "ASSEMBLY_MANAGER": {"assembly:read", "assembly:write", "material_request:create", "material_request:read", "material:read", "storage:read", "inventory:read"},
    "DISPATCH": {"dispatch:read", "dispatch:write", "dispatch:execute", "dispatch:stock:read", "gate:read", "procurement:read", "inventory:read"},
    "QUALITY": {"gate:read", "gate:verify", "receiving:read", "quarantine:read", "quarantine:write"},
    "SUPPLIER": set(),
}


def permissions_for(role):
    return ROLE_PERMISSIONS.get(canonical_role(role), set())
