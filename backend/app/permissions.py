"""Role-based access rules. Mirrored in frontend/src/lib/permissions.ts."""
ROLES = ["admin", "manager", "sales", "project_lead", "support", "finance", "staff", "viewer"]
ENTITIES = ["clients", "enquiries", "quotations", "projects", "activities", "tickets"]

# Business areas each specialist role looks after: they can create and edit any record there.
AREAS = {
    "sales": {"clients", "enquiries", "quotations", "activities"},
    "project_lead": {"projects", "activities", "tickets"},
    "support": {"tickets", "activities"},
    "finance": {"quotations"},
}
EXPORT_ROLES = {"admin", "manager", "finance"}


def can(user, action: str, entity: str, record=None) -> bool:
    role = user.role
    if role == "admin":
        return True
    if entity == "users":
        return action == "read"  # only the administrator manages accounts
    if action == "read":
        return True
    if action == "export":
        return role in EXPORT_ROLES
    if role == "manager":
        return True
    if role == "viewer":
        return False
    if action == "delete":
        return False  # only admin and manager delete
    if role in AREAS and entity in AREAS[role]:
        return action in ("create", "update")
    # staff (and specialists outside their area): create, and edit only their own records
    if action == "create":
        return True
    if action == "update" and record is not None:
        return user.id in {getattr(record, f, None) for f in ("created_by", "assigned_to", "owner_id")}
    return False


# ---------------- approval rules ----------------
DEFAULT_SETTINGS = {
    "approvals_required": True,      # non-admin changes go to an approver first
    "approve_changes": ["manager"],  # roles that may approve everyday (not important) requests
    "approve_signups": [],           # roles the admin has allowed to approve or deny new sign-ups
}
SIGNUP_ROLES_FOR_DELEGATES = ["sales", "project_lead", "support", "finance", "staff", "viewer"]


def needs_approval(user, settings) -> bool:
    return user.role != "admin" and bool(settings.get("approvals_required", True))


def is_important(user, action: str, entity: str, data: dict | None, record=None) -> bool:
    """Important requests can only be decided by the administrator."""
    if action == "delete" or user.role == "manager":
        return True
    if entity == "quotations" and data and data.get("status") in ("Accepted", "Rejected"):
        return record is None or getattr(record, "status", None) != data.get("status")
    return False


def can_decide(user, req, settings) -> bool:
    if user.role == "admin":
        return True
    if req.important or req.requested_by == user.id:
        return False
    return user.role in settings.get("approve_changes", [])


def can_approve_signups(user, settings) -> bool:
    return user.role == "admin" or user.role in settings.get("approve_signups", [])
