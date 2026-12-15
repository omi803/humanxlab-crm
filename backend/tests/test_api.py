import os, sys, subprocess
os.environ.setdefault("DATABASE_URL", "sqlite:///./test.db")
os.environ["UPLOAD_DIR"] = "./test_uploads"
import pytest
from fastapi.testclient import TestClient

ROOT = os.path.dirname(os.path.dirname(__file__))


@pytest.fixture(scope="module")
def client():
    subprocess.run([sys.executable, "seed.py", "--reset"], cwd=ROOT, check=True, env=os.environ.copy())
    from app.main import app
    with TestClient(app) as c:
        yield c


def login(c, email, pw):
    r = c.post("/api/auth/login", json={"email": email, "password": pw})
    assert r.status_code == 200, r.text
    return {"Authorization": "Bearer " + r.json()["token"]}


def test_login_and_me(client):
    h = login(client, "admin@humanxlab.fahad", "Admin@12345")
    assert client.get("/api/auth/me", headers=h).json()["role"] == "admin"
    assert client.post("/api/auth/login", json={"email": "admin@humanxlab.fahad", "password": "nope"}).status_code == 401
    assert client.get("/api/clients").status_code == 401


def set_approvals(c, on: bool, **extra):
    h = login(c, "admin@humanxlab.fahad", "Admin@12345")
    assert c.put("/api/settings", json={"approvals_required": on, **extra}, headers=h).status_code == 200


def test_admin_creates_accounts(client):
    h = login(client, "admin@humanxlab.fahad", "Admin@12345")
    u = client.post("/api/users", json={"name": "New Person", "email": "new@x.com", "password": "Strong@Pass1", "role": "sales"}, headers=h).json()
    uid = u["id"]
    assert u["must_change_password"] is True
    h2 = login(client, "new@x.com", "Strong@Pass1")
    assert client.get("/api/auth/me", headers=h2).json()["role"] == "sales"
    # own password change
    assert client.post("/api/auth/password", json={"current_password": "Strong@Pass1", "new_password": "Changed@Pass2"}, headers=h2).status_code == 200
    h3 = login(client, "new@x.com", "Changed@Pass2")
    assert client.get("/api/auth/me", headers=h3).json()["must_change_password"] is False
    # admin removes them
    assert client.delete(f"/api/users/{uid}", headers=h).status_code == 200


def test_role_rules(client):
    set_approvals(client, False)
    staff = login(client, "staff@humanxlab.demo", "Staff@12345")
    viewer = login(client, "viewer@humanxlab.demo", "Viewer@12345")
    mgr = login(client, "manager@humanxlab.demo", "Manager@12345")
    # only admin manages users
    for h in (staff, viewer, mgr):
        assert client.post("/api/users", json={"name": "X Y", "email": "xy@x.com", "password": "Strong@Pass1"}, headers=h).status_code == 403
    # viewer is read only
    assert client.get("/api/clients", headers=viewer).status_code == 200
    assert client.post("/api/clients", json={"organisation": "V"}, headers=viewer).status_code == 403
    # staff creates and edits own, not others, cannot delete
    c = client.post("/api/clients", json={"organisation": "Staff Co"}, headers=staff).json()
    assert client.patch(f"/api/clients/{c['id']}", json={"phone": "1"}, headers=staff).status_code == 200
    others = [x for x in client.get("/api/clients", headers=staff).json() if x["organisation"] == "Greenleaf Dental Group"][0]
    assert client.patch(f"/api/clients/{others['id']}", json={"phone": "1"}, headers=staff).status_code == 403
    assert client.delete(f"/api/clients/{c['id']}", headers=staff).status_code == 403
    assert client.get("/api/export/clients.csv", headers=staff).status_code == 403
    # manager can delete and export
    assert client.get("/api/export/clients.csv", headers=mgr).text.startswith("id,")
    assert client.delete(f"/api/clients/{c['id']}", headers=mgr).status_code == 200


def test_quotation_reference_and_stage(client):
    set_approvals(client, False)
    h = login(client, "manager@humanxlab.demo", "Manager@12345")
    q = client.post("/api/quotations", json={"amount": 100}, headers=h).json()
    assert q["reference"].startswith("Q-")
    e = client.post("/api/enquiries", json={"title": "T"}, headers=h).json()
    assert client.patch(f"/api/enquiries/{e['id']}", json={"stage": "Won"}, headers=h).json()["stage"] == "Won"
    assert client.patch(f"/api/enquiries/{e['id']}", json={"stage": "Bogus"}, headers=h).status_code == 422


def test_last_admin_protected(client):
    h = login(client, "admin@humanxlab.fahad", "Admin@12345")
    me = client.get("/api/auth/me", headers=h).json()
    assert client.patch(f"/api/users/{me['id']}", json={"role": "staff"}, headers=h).status_code == 400


def test_weak_password_rejected(client):
    h = login(client, "admin@humanxlab.fahad", "Admin@12345")
    for pw in ["Sh@1a", "alllowercase@1", "NoSpecial123", "NoNumber@abc"]:
        r = client.post("/api/users", json={"name": "Weak Pw", "email": "weak@x.com", "password": pw}, headers=h)
        assert r.status_code == 422, pw
    assert client.post("/api/users", json={"name": "Ok Pw", "email": "ok8@x.com", "password": "Short@1A"}, headers=h).status_code == 201


def test_specialist_roles(client):
    set_approvals(client, False)
    sales = login(client, "sales@humanxlab.demo", "Sales@12345")
    fin = login(client, "finance@humanxlab.demo", "Finance@12345")
    sup = login(client, "support@humanxlab.demo", "Support@12345")
    q = client.get("/api/quotations", headers=fin).json()[0]
    assert client.patch(f"/api/quotations/{q['id']}", json={"status": "Accepted"}, headers=fin).status_code == 200
    assert client.get("/api/export/quotations.csv", headers=fin).status_code == 200
    assert client.patch(f"/api/quotations/{q['id']}", json={"notes": "x"}, headers=sales).status_code == 200
    assert client.delete(f"/api/quotations/{q['id']}", headers=sales).status_code == 403
    t = client.get("/api/tickets", headers=sup).json()[0]
    assert client.patch(f"/api/tickets/{t['id']}", json={"status": "Resolved"}, headers=sup).status_code == 200
    p = client.get("/api/projects", headers=sup).json()[0]
    assert client.patch(f"/api/projects/{p['id']}", json={"progress": 5}, headers=sup).status_code == 403


def test_lockout_after_failed_logins(client):
    for i in range(5):
        code = client.post("/api/auth/login", json={"email": "tom@humanxlab.demo", "password": "Wrong@123"}).status_code
        assert code == (423 if i == 4 else 401)
    r = client.post("/api/auth/login", json={"email": "tom@humanxlab.demo", "password": "Staff@12345"})
    assert r.status_code == 423 and "locked" in r.json()["detail"]
    adm = login(client, "admin@humanxlab.fahad", "Admin@12345")
    tom = [u for u in client.get("/api/users", headers=adm).json() if u["email"] == "tom@humanxlab.demo"][0]
    assert tom["account_locked"] is True
    assert client.post(f"/api/users/{tom['id']}/unlock", headers=adm).status_code == 200
    login(client, "tom@humanxlab.demo", "Staff@12345")


def test_demo_list_and_forgot(client):
    emails = [d["email"] for d in client.get("/api/auth/demo-accounts").json()]
    assert "viewer@humanxlab.demo" in emails
    v = login(client, "viewer@humanxlab.demo", "Viewer@12345")
    assert client.post("/api/auth/password", json={"current_password": "Viewer@12345", "new_password": "Viewer@Own99"}, headers=v).status_code == 200
    assert "viewer@humanxlab.demo" not in [d["email"] for d in client.get("/api/auth/demo-accounts").json()]
    assert client.post("/api/auth/forgot", json={"email": "viewer@humanxlab.demo"}).json()["mode"] == "admin"
    assert client.post("/api/auth/forgot", json={"email": "nobody@x.com"}).json()["mode"] == "admin"
    adm = login(client, "admin@humanxlab.fahad", "Admin@12345")
    vu = [u for u in client.get("/api/users", headers=adm).json() if u["email"] == "viewer@humanxlab.demo"][0]
    assert vu["reset_requested_at"] is not None
    # token reset flow
    from app.routes_auth import _reset_token
    from app.db import SessionLocal
    from app.models import User
    db = SessionLocal(); tok = _reset_token(db.get(User, int(vu["id"]))); db.close()
    assert client.post("/api/auth/reset", json={"token": tok, "new_password": "Viewer@Reset1"}).status_code == 200
    assert client.post("/api/auth/reset", json={"token": tok, "new_password": "Viewer@Reset2"}).status_code == 400
    login(client, "viewer@humanxlab.demo", "Viewer@Reset1")



def test_signup_request_and_delegation(client):
    r = client.post("/api/auth/register", json={"name": "Asha New", "email": "asha@x.com", "password": "Asha@2026x"})
    assert r.json()["pending"] is True
    assert client.post("/api/auth/login", json={"email": "asha@x.com", "password": "Asha@2026x"}).status_code == 403
    mgr = login(client, "manager@humanxlab.demo", "Manager@12345")
    uid = [u for u in client.get("/api/users", headers=login(client, "admin@humanxlab.fahad", "Admin@12345")).json() if u["email"] == "asha@x.com"][0]["id"]
    assert client.post(f"/api/users/{uid}/signup", json={"approve": True, "role": "sales"}, headers=mgr).status_code == 403
    set_approvals(client, True, approve_signups=["manager"])  # admin lets managers approve sign-ups
    assert client.post(f"/api/users/{uid}/signup", json={"approve": True, "role": "manager"}, headers=mgr).status_code == 403
    assert client.post(f"/api/users/{uid}/signup", json={"approve": True, "role": "sales"}, headers=mgr).status_code == 200
    login(client, "asha@x.com", "Asha@2026x")
    set_approvals(client, True, approve_signups=[])


def test_changes_need_approval(client):
    set_approvals(client, True, approve_changes=["manager"])
    staff = login(client, "staff@humanxlab.demo", "Staff@12345")
    mgr = login(client, "manager@humanxlab.demo", "Manager@12345")
    adm = login(client, "admin@humanxlab.fahad", "Admin@12345")
    r = client.post("/api/clients", json={"organisation": "Pending Co"}, headers=staff)
    assert r.status_code == 202
    assert not any(c["organisation"] == "Pending Co" for c in client.get("/api/clients", headers=staff).json())
    req = [x for x in client.get("/api/requests", headers=mgr).json() if "Pending Co" in x["summary"]][0]
    assert req["can_decide"] is True and req["important"] is False
    assert client.post(f"/api/requests/{req['id']}/decision", json={"approve": True}, headers=mgr).status_code == 200
    assert any(c["organisation"] == "Pending Co" for c in client.get("/api/clients", headers=staff).json())
    # manager's own delete is important: only admin decides
    cid = [c for c in client.get("/api/clients", headers=mgr).json() if c["organisation"] == "Pending Co"][0]["id"]
    assert client.delete(f"/api/clients/{cid}", headers=mgr).status_code == 202
    req = [x for x in client.get("/api/requests", headers=adm).json() if x["action"] == "delete" and x["status"] == "pending"][0]
    assert req["important"] is True
    assert client.post(f"/api/requests/{req['id']}/decision", json={"approve": True}, headers=mgr).status_code == 403
    assert client.post(f"/api/requests/{req['id']}/decision", json={"approve": True}, headers=adm).status_code == 200
    assert not any(c["organisation"] == "Pending Co" for c in client.get("/api/clients", headers=adm).json())
    # admin acts directly
    assert client.post("/api/clients", json={"organisation": "Direct Co"}, headers=adm).status_code == 201
