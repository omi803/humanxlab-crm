import csv, io, os, re, uuid
from datetime import datetime
from pydantic import ValidationError
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File
from fastapi.responses import StreamingResponse, JSONResponse
from sqlalchemy import select, func
from sqlalchemy.orm import Session
from .config import UPLOAD_DIR
from .db import get_db
from .deps import current_user
from .models import User, Client, Enquiry, Quotation, Project, Activity, Ticket, ChangeRequest
from .permissions import can, needs_approval, is_important
from .settings_store import get_settings
from . import schemas as S

router = APIRouter(prefix="/api")

REG = {
    "clients": (Client, S.ClientIn, S.ClientOut),
    "enquiries": (Enquiry, S.EnquiryIn, S.EnquiryOut),
    "quotations": (Quotation, S.QuotationIn, S.QuotationOut),
    "projects": (Project, S.ProjectIn, S.ProjectOut),
    "activities": (Activity, S.ActivityIn, S.ActivityOut),
    "tickets": (Ticket, S.TicketIn, S.TicketOut),
}


def _next_reference(db: Session) -> str:
    year = datetime.now().year
    n = db.scalar(select(func.count(Quotation.id))) + 1
    while True:
        ref = f"Q-{year}-{n:03d}"
        if not db.scalar(select(Quotation.id).where(Quotation.reference == ref)):
            return ref
        n += 1


def _validated(name, In, current: dict, body: dict) -> dict:
    try:
        return In.model_validate({**current, **{k: v for k, v in body.items() if k in In.model_fields}}).model_dump(mode="json")
    except ValidationError as e:
        raise HTTPException(422, e.errors(include_url=False, include_context=False, include_input=False))


def _summary(name: str, action: str, data: dict | None, rec=None) -> str:
    label = {"clients": "client", "enquiries": "enquiry", "quotations": "quotation", "projects": "project",
             "activities": "follow-up", "tickets": "support request"}[name]
    title = ""
    for k in ("organisation", "title", "name", "subject", "reference"):
        v = (data or {}).get(k) or (getattr(rec, k, None) if rec is not None else None)
        if v:
            title = str(v)
            break
    verb = {"create": "Add", "update": "Change", "delete": "Delete"}[action]
    return f"{verb} {label}: {title}"[:250]


def _request(db, user, name, action, data, rec=None):
    req = ChangeRequest(entity=name, record_id=rec.id if rec is not None else None, action=action, data=data,
                        summary=_summary(name, action, data, rec), important=is_important(user, action, name, data, rec),
                        requested_by=user.id)
    db.add(req)
    db.commit()
    db.refresh(req)
    return JSONResponse(status_code=202, content={"pending": True, "request_id": req.id, "important": req.important,
                                                  "message": "Sent for approval"})


def apply_change(db: Session, req: ChangeRequest):
    """Carry out an approved request."""
    Model, In, _ = REG[req.entity]
    data = dict(req.data or {})
    if req.action == "create":
        if req.entity == "quotations" and not data.get("reference"):
            data["reference"] = _next_reference(db)
        clean = In.model_validate(data).model_dump()
        db.add(Model(**clean, created_by=req.requested_by))
        return
    rec = db.get(Model, req.record_id)
    if not rec:
        raise HTTPException(409, "That record no longer exists")
    if req.action == "delete":
        db.delete(rec)
        return
    current = In.model_validate({k: getattr(rec, k) for k in In.model_fields}).model_dump()
    merged = In.model_validate({**current, **data}).model_dump()
    for k, v in merged.items():
        setattr(rec, k, v)


def _make_routes(name: str, Model, In, Out_):
    @router.get(f"/{name}", response_model=list[Out_], name=f"list_{name}", tags=[name])
    def list_(q: str | None = None, user: User = Depends(current_user), db: Session = Depends(get_db)):
        rows = db.scalars(select(Model).order_by(Model.updated_at.desc())).all()
        if q:
            ql = q.lower()
            rows = [r for r in rows if any(ql in str(v).lower() for k, v in vars(r).items() if not k.startswith("_") and v)]
        return rows

    @router.get(f"/{name}/{{rid}}", response_model=Out_, name=f"get_{name}", tags=[name])
    def get_(rid: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
        r = db.get(Model, rid)
        if not r:
            raise HTTPException(404, "Not found")
        return r

    @router.post(f"/{name}", response_model=Out_, status_code=201, name=f"create_{name}", tags=[name])
    def create_(body: In, user: User = Depends(current_user), db: Session = Depends(get_db)):
        if not can(user, "create", name):
            raise HTTPException(403, "Your role cannot create this")
        if needs_approval(user, get_settings(db)):
            return _request(db, user, name, "create", body.model_dump(mode="json"))
        data = body.model_dump()
        if name == "quotations" and not data.get("reference"):
            data["reference"] = _next_reference(db)
        if name == "projects" and data.get("milestones") is not None:
            data["milestones"] = [dict(m) for m in data["milestones"]]
        r = Model(**data, created_by=user.id)
        db.add(r)
        db.commit()
        db.refresh(r)
        return r

    @router.patch(f"/{name}/{{rid}}", response_model=Out_, name=f"update_{name}", tags=[name])
    def update_(rid: int, body: dict, user: User = Depends(current_user), db: Session = Depends(get_db)):
        r = db.get(Model, rid)
        if not r:
            raise HTTPException(404, "Not found")
        if not can(user, "update", name, r):
            raise HTTPException(403, "Your role cannot change this record")
        current = In.model_validate({k: getattr(r, k) for k in In.model_fields}).model_dump(mode="json")
        merged = _validated(name, In, current, body)
        if needs_approval(user, get_settings(db)):
            changed = {k: v for k, v in merged.items() if v != current.get(k)}
            if not changed:
                return r
            return _request(db, user, name, "update", changed, r)
        for k, v in In.model_validate(merged).model_dump().items():
            setattr(r, k, v)
        db.commit()
        db.refresh(r)
        return r

    @router.delete(f"/{name}/{{rid}}", name=f"delete_{name}", tags=[name])
    def delete_(rid: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
        r = db.get(Model, rid)
        if not r:
            raise HTTPException(404, "Not found")
        if not can(user, "delete", name, r):
            raise HTTPException(403, "Your role cannot delete records")
        if needs_approval(user, get_settings(db)):
            return _request(db, user, name, "delete", None, r)
        db.delete(r)
        db.commit()
        return {"ok": True}

    @router.get(f"/export/{name}.csv", name=f"export_{name}", tags=["reports"])
    def export_(user: User = Depends(current_user), db: Session = Depends(get_db)):
        if not can(user, "export", name):
            raise HTTPException(403, "Your role cannot export")
        rows = db.scalars(select(Model)).all()
        cols = list(Out_.model_fields)
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow(cols)
        for r in rows:
            w.writerow([getattr(r, c, "") if getattr(r, c, None) is not None else "" for c in cols])
        return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv",
                                 headers={"Content-Disposition": f'attachment; filename="{name}.csv"'})


for _n, (_m, _i, _o) in REG.items():
    _make_routes(_n, _m, _i, _o)


@router.post("/uploads", tags=["quotations"])
async def upload(file: UploadFile = File(...), user: User = Depends(current_user)):
    if not can(user, "create", "quotations"):
        raise HTTPException(403, "Your role cannot upload files")
    data = await file.read()
    if len(data) > 15 * 1024 * 1024:
        raise HTTPException(413, "File is larger than 15 MB")
    safe = re.sub(r"[^A-Za-z0-9._-]", "_", file.filename or "file")[-80:]
    os.makedirs(UPLOAD_DIR, exist_ok=True)
    stored = f"{uuid.uuid4().hex[:12]}_{safe}"
    with open(os.path.join(UPLOAD_DIR, stored), "wb") as f:
        f.write(data)
    return {"name": file.filename, "url": f"/files/{stored}"}
