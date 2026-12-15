import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from .config import CORS_ORIGINS, UPLOAD_DIR, WEB_DIR
from .db import Base, engine
from . import models  # noqa: F401  (registers tables)
from .routes_auth import router as auth_router
from .routes_records import router as records_router
from .routes_approvals import router as approvals_router

app = FastAPI(title="Human x Lab CRM API", version="1.0.0",
              description="Client relationship and project management system: clients, enquiries, quotations, projects, follow-ups and support, with role-based access.")
app.add_middleware(CORSMiddleware, allow_origins=CORS_ORIGINS, allow_credentials=True,
                   allow_methods=["*"], allow_headers=["*"])


@app.on_event("startup")
def startup():
    Base.metadata.create_all(bind=engine)


app.include_router(auth_router, tags=["auth & users"])
app.include_router(records_router)
app.include_router(approvals_router)
os.makedirs(UPLOAD_DIR, exist_ok=True)
app.mount("/files", StaticFiles(directory=UPLOAD_DIR), name="files")


@app.get("/api/health")
def health():
    return {"ok": True}


@app.middleware("http")
async def security_headers(request, call_next):
    resp = await call_next(request)
    resp.headers.setdefault("X-Content-Type-Options", "nosniff")
    resp.headers.setdefault("X-Frame-Options", "DENY")
    resp.headers.setdefault("Referrer-Policy", "same-origin")
    return resp


# One website: serve the built Next.js pages from the same address as the API
if os.path.isdir(WEB_DIR):
    app.mount("/", StaticFiles(directory=WEB_DIR, html=True), name="web")
