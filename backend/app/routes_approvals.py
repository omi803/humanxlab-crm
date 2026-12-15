from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session
from .db import get_db
from .deps import current_user, admin_only
from .models import User, ChangeRequest
from .permissions import can_decide, can_approve_signups, SIGNUP_ROLES_FOR_DELEGATES, DEFAULT_SETTINGS, ROLES
from .routes_records import apply_change
from .settings_store import get_settings, save_settings

router = APIRouter(prefix="/api", tags=["approvals"])


def _out(r: ChangeRequest, user, settings):
    return {"id": str(r.id), "entity": r.entity, "record_id": str(r.record_id) if r.record_id else None, "action": r.action,
            "data": r.data, "summary": r.summary, "important": r.important, "status": r.status,
            "requested_by": str(r.requested_by) if r.requested_by else None,
            "decided_by": str(r.decided_by) if r.decided_by else None,
            "decided_at": r.decided_at.isoformat() if r.decided_at else None, "note": r.note,
            "created_at": r.created_at.isoformat(), "can_decide": r.status == "pending" and can_decide(user, r, settings)}


@router.get("/requests")
def list_requests(user: User = Depends(current_user), db: Session = Depends(get_db)):
    st = get_settings(db)
    rows = db.scalars(select(ChangeRequest).order_by(ChangeRequest.created_at.desc()).limit(500)).all()
    sees_all = user.role == "admin" or user.role in st.get("approve_changes", [])
    return [_out(r, user, st) for r in rows if sees_all or r.requested_by == user.id]


class Decision(BaseModel):
    approve: bool
    note: str | None = None


@router.post("/requests/{rid}/decision")
def decide(rid: int, body: Decision, user: User = Depends(current_user), db: Session = Depends(get_db)):
    st = get_settings(db)
    r = db.get(ChangeRequest, rid)
    if not r or r.status != "pending":
        raise HTTPException(404, "This request is no longer waiting")
    if not can_decide(user, r, st):
        raise HTTPException(403, "Only the administrator can decide this request" if r.important else "You cannot decide this request")
    if body.approve:
        apply_change(db, r)
    r.status = "approved" if body.approve else "rejected"
    r.decided_by, r.note = user.id, body.note
    r.decided_at = datetime.now(timezone.utc).replace(tzinfo=None)
    db.commit()
    return _out(r, user, st)


@router.get("/settings")
def read_settings(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return get_settings(db)


@router.put("/settings")
def write_settings(body: dict, _: User = Depends(admin_only), db: Session = Depends(get_db)):
    for k in ("approve_changes", "approve_signups"):
        if k in body:
            body[k] = [r for r in body[k] if r in ROLES and r != "admin"]
    return save_settings(db, body)


class SignupDecision(BaseModel):
    approve: bool
    role: str = "staff"


@router.post("/users/{uid}/signup")
def decide_signup(uid: int, body: SignupDecision, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if not can_approve_signups(user, get_settings(db)):
        raise HTTPException(403, "Only the administrator can approve or deny sign-ups")
    u = db.get(User, uid)
    if not u or u.status != "pending":
        raise HTTPException(404, "This sign-up is no longer waiting")
    if not body.approve:
        db.delete(u)
        db.commit()
        return {"ok": True, "denied": True}
    allowed = ROLES if user.role == "admin" else SIGNUP_ROLES_FOR_DELEGATES
    if body.role not in allowed:
        raise HTTPException(403, "Only the administrator can give that role")
    u.role, u.status = body.role, "active"
    db.commit()
    return {"ok": True}
