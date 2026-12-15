"""Create tables and load demo users and sample records.
Usage: python seed.py            (skips if users already exist)
       python seed.py --reset    (drops all tables first)"""
import json, sys
from datetime import date, timedelta
from pathlib import Path
from app.db import Base, engine, SessionLocal
from app.models import User, Client, Enquiry, Quotation, Project, Activity, Ticket
from app.security import hash_password

DATA = json.loads((Path(__file__).parent / "sample.json").read_text())


def rel(v):
    if isinstance(v, str) and v[:1] in "+-" and v[1:].isdigit():
        return date.today() + timedelta(days=int(v))
    return v


def main():
    if "--reset" in sys.argv:
        Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    if db.query(User).count():
        print("Users already exist; skipping seed (use --reset to start over).")
        return
    U, C = {}, {}
    for u in DATA["users"]:
        U[u["key"]] = User(name=u["name"], email=u["email"], phone=u.get("phone"), role=u["role"],
                           status="active", is_demo=True, password_hash=hash_password(u["password"]))
        db.add(U[u["key"]])
    db.flush()
    for c in DATA["clients"]:
        o = Client(**{k: v for k, v in c.items() if k not in ("key", "owner")}, owner_id=U[c["owner"]].id,
                   created_by=U[c["owner"]].id)
        db.add(o); C[c["key"]] = o
    db.flush()

    def common(r):
        d = {k: rel(v) for k, v in r.items() if k not in ("client", "assigned")}
        d["client_id"] = C[r["client"]].id
        d["assigned_to"] = U[r["assigned"]].id
        d["created_by"] = U[r["assigned"]].id
        return d

    for e in DATA["enquiries"]:
        db.add(Enquiry(**common(e)))
    for q in DATA["quotations"]:
        db.add(Quotation(**common(q)))
    for p in DATA["projects"]:
        d = common(p)
        d["milestones"] = [{**m, "due": str(rel(m["due"]))} for m in p["milestones"]]
        db.add(Project(**d))
    for a in DATA["activities"]:
        db.add(Activity(**common(a)))
    for t in DATA["tickets"]:
        db.add(Ticket(**common(t)))
    db.commit()
    print("Seeded demo data. Sign in as admin@humanxlab.fahad / Admin@12345")


if __name__ == "__main__":
    main()
