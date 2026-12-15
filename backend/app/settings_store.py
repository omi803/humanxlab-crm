from sqlalchemy.orm import Session
from .models import Setting
from .permissions import DEFAULT_SETTINGS


def get_settings(db: Session) -> dict:
    row = db.get(Setting, "access")
    return {**DEFAULT_SETTINGS, **(row.value if row and row.value else {})}


def save_settings(db: Session, value: dict) -> dict:
    merged = {**get_settings(db), **{k: v for k, v in value.items() if k in DEFAULT_SETTINGS}}
    row = db.get(Setting, "access")
    if row:
        row.value = merged
    else:
        db.add(Setting(key="access", value=merged))
    db.commit()
    return merged
