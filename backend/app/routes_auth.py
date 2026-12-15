from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select, func
from sqlalchemy.orm import Session
from datetime import timedelta
import smtplib
from email.message import EmailMessage
import jwt
from .config import ALLOW_SIGNUP, REQUIRE_APPROVAL, SECRET_KEY, SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, SMTP_FROM, APP_URL, MAX_FAILED_LOGINS, LOCK_MINUTES
from .db import get_db
from .deps import current_user, admin_only
from .models import User
from .schemas import (ForgotIn, ResetIn, LoginIn, RegisterIn, TokenOut, UserOut, UserCreate, UserUpdate,
                      ProfileUpdate, PasswordChange, PasswordReset)
from .security import hash_password, verify_password, make_token

router = APIRouter(prefix="/api")


def _email(e: str) -> str:
    return e.strip().lower()


@router.post("/auth/login", response_model=TokenOut)
def login(body: LoginIn, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == _email(body.email)))
    LOCKED = "This account is locked after 5 wrong passwords. Ask the administrator to unlock it."
    if user and user.account_locked:
        raise HTTPException(423, LOCKED)
    if not user or not verify_password(body.password, user.password_hash):
        if user:
            user.failed_logins = (user.failed_logins or 0) + 1
            if user.failed_logins >= MAX_FAILED_LOGINS:
                user.failed_logins = 0
                user.account_locked = True
                db.commit()
                raise HTTPException(423, LOCKED)
            db.commit()
            left = MAX_FAILED_LOGINS - user.failed_logins
            raise HTTPException(401, f"Wrong email or password. {left} tr{'y' if left == 1 else 'ies'} left before the account is locked")
        raise HTTPException(401, "Wrong email or password")
    user.failed_logins = 0
    if user.status == "pending":
        raise HTTPException(403, "Your account is waiting for an administrator to approve it")
    if user.status == "disabled":
        raise HTTPException(403, "Your account has been disabled. Contact an administrator")
    user.last_login = datetime.now(timezone.utc).replace(tzinfo=None)
    db.commit()
    return {"token": make_token(user.id), "user": user}


@router.post("/auth/register")
def register(body: RegisterIn, db: Session = Depends(get_db)):
    email = _email(body.email)
    if db.scalar(select(User).where(User.email == email)):
        raise HTTPException(409, "An account with this email already exists")
    first = db.scalar(select(func.count(User.id))) == 0
    if not first and not ALLOW_SIGNUP:
        raise HTTPException(403, "Accounts are created by the administrator. Please contact them.")
    user = User(name=body.name.strip(), email=email, phone=body.phone, password_hash=hash_password(body.password),
                role="admin" if first else "staff",
                status="active" if first or not REQUIRE_APPROVAL else "pending")
    db.add(user)
    db.commit()
    return {"pending": user.status == "pending", "role": user.role}


@router.get("/auth/me", response_model=UserOut)
def me(user: User = Depends(current_user)):
    return user


@router.patch("/auth/me", response_model=UserOut)
def update_me(body: ProfileUpdate, user: User = Depends(current_user), db: Session = Depends(get_db)):
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(user, k, v)
    db.merge(user)
    db.commit()
    return user


@router.post("/auth/password")
def change_password(body: PasswordChange, user: User = Depends(current_user), db: Session = Depends(get_db)):
    u = db.get(User, user.id)
    if not verify_password(body.current_password, u.password_hash):
        raise HTTPException(400, "Current password is wrong")
    u.password_hash = hash_password(body.new_password)
    u.must_change_password = False
    u.is_demo = False
    db.commit()
    return {"ok": True}


@router.get("/auth/demo-accounts")
def demo_accounts(db: Session = Depends(get_db)):
    """Sample sign-ins shown under the sign-in form until each one's password is changed."""
    rows = db.scalars(select(User).where(User.is_demo == True, User.status == "active")).all()  # noqa: E712
    return [{"email": u.email, "role": u.role} for u in rows]


def _reset_token(u: User) -> str:
    exp = datetime.now(timezone.utc) + timedelta(minutes=30)
    return jwt.encode({"sub": str(u.id), "purpose": "reset", "ph": u.password_hash[-16:], "exp": exp}, SECRET_KEY, algorithm="HS256")


@router.post("/auth/forgot")
def forgot(body: ForgotIn, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == _email(body.email)))
    mode = "email" if SMTP_HOST else "admin"
    if user and user.status == "active":
        if SMTP_HOST:
            link = f"{APP_URL.rstrip('/')}/?reset={_reset_token(user)}"
            msg = EmailMessage()
            msg["Subject"], msg["From"], msg["To"] = "Reset your Human x Lab password", SMTP_FROM, user.email
            msg.set_content(f"Hello {user.name},\n\nUse this link within 30 minutes to choose a new password:\n{link}\n\nIf you did not ask for this, ignore this email.")
            try:
                with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=15) as smtp:
                    smtp.starttls()
                    if SMTP_USER:
                        smtp.login(SMTP_USER, SMTP_PASSWORD)
                    smtp.send_message(msg)
            except Exception:
                user.reset_requested_at = datetime.now(timezone.utc).replace(tzinfo=None)
                db.commit()
                return {"mode": "admin"}
        else:
            user.reset_requested_at = datetime.now(timezone.utc).replace(tzinfo=None)
            db.commit()
    return {"mode": mode}  # same answer whether or not the email exists


@router.post("/auth/reset")
def reset_with_token(body: ResetIn, db: Session = Depends(get_db)):
    try:
        data = jwt.decode(body.token, SECRET_KEY, algorithms=["HS256"])
    except Exception:
        raise HTTPException(400, "This reset link has expired or is not valid")
    user = db.get(User, int(data.get("sub", 0)))
    if data.get("purpose") != "reset" or not user or user.password_hash[-16:] != data.get("ph"):
        raise HTTPException(400, "This reset link has already been used or is not valid")
    user.password_hash = hash_password(body.new_password)
    user.account_locked, user.failed_logins, user.reset_requested_at, user.is_demo = False, 0, None, False
    db.commit()
    return {"ok": True}


@router.get("/auth/signup-open")
def signup_open(db: Session = Depends(get_db)):
    return {"open": ALLOW_SIGNUP, "hasUsers": db.scalar(select(func.count(User.id))) > 0}


# ---------- user management ----------
@router.get("/users", response_model=list[UserOut])
def list_users(user: User = Depends(current_user), db: Session = Depends(get_db)):
    q = select(User).order_by(User.name)
    if user.role != "admin":
        from .permissions import can_approve_signups
        from .settings_store import get_settings
        ok = ["active", "pending"] if can_approve_signups(user, get_settings(db)) else ["active"]
        q = q.where(User.status.in_(ok))
    return db.scalars(q).all()


@router.post("/users", response_model=UserOut, status_code=201)
def create_user(body: UserCreate, _: User = Depends(admin_only), db: Session = Depends(get_db)):
    email = _email(body.email)
    if db.scalar(select(User).where(User.email == email)):
        raise HTTPException(409, "An account with this email already exists")
    u = User(name=body.name.strip(), email=email, phone=body.phone, role=body.role, status=body.status,
             password_hash=hash_password(body.password), must_change_password=True)  # shown as a reminder, not forced
    db.add(u)
    db.commit()
    return u


def _guard_last_admin(db: Session, target: User, new_role=None, new_status=None, deleting=False):
    if target.role != "admin":
        return
    losing = deleting or (new_role and new_role != "admin") or (new_status and new_status != "active")
    if losing:
        n = db.scalar(select(func.count(User.id)).where(User.role == "admin", User.status == "active"))
        if n <= 1:
            raise HTTPException(400, "Keep at least one active administrator")


@router.patch("/users/{uid}", response_model=UserOut)
def update_user(uid: int, body: UserUpdate, _: User = Depends(admin_only), db: Session = Depends(get_db)):
    u = db.get(User, uid)
    if not u:
        raise HTTPException(404, "User not found")
    data = body.model_dump(exclude_unset=True)
    _guard_last_admin(db, u, data.get("role"), data.get("status"))
    if "email" in data:
        data["email"] = _email(data["email"])
        other = db.scalar(select(User).where(User.email == data["email"], User.id != uid))
        if other:
            raise HTTPException(409, "Another account uses this email")
    for k, v in data.items():
        setattr(u, k, v)
    db.commit()
    return u


@router.post("/users/{uid}/password")
def reset_password(uid: int, body: PasswordReset, _: User = Depends(admin_only), db: Session = Depends(get_db)):
    u = db.get(User, uid)
    if not u:
        raise HTTPException(404, "User not found")
    u.password_hash = hash_password(body.new_password)
    u.must_change_password = True
    u.failed_logins = 0
    u.account_locked = False
    u.reset_requested_at = None
    u.is_demo = False
    db.commit()
    return {"ok": True}


@router.post("/users/{uid}/unlock")
def unlock_user(uid: int, _: User = Depends(admin_only), db: Session = Depends(get_db)):
    u = db.get(User, uid)
    if not u:
        raise HTTPException(404, "User not found")
    u.account_locked, u.failed_logins = False, 0
    db.commit()
    return {"ok": True}


@router.delete("/users/{uid}")
def delete_user(uid: int, me: User = Depends(admin_only), db: Session = Depends(get_db)):
    u = db.get(User, uid)
    if not u:
        raise HTTPException(404, "User not found")
    if u.id == me.id:
        raise HTTPException(400, "You cannot remove your own account")
    _guard_last_admin(db, u, deleting=True)
    db.delete(u)
    db.commit()
    return {"ok": True}
