import os

# MySQL example: mysql+pymysql://hx:hxpass@localhost:3306/humanxlab
DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./humanxlab.db")
SECRET_KEY = os.getenv("SECRET_KEY", "change-me-in-production-please")
TOKEN_HOURS = int(os.getenv("TOKEN_HOURS", "8"))
# Built website (Next.js static export). If this folder exists, the API also serves the website.
WEB_DIR = os.getenv("WEB_DIR", "./web")
UPLOAD_DIR = os.getenv("UPLOAD_DIR", "./uploads")
CORS_ORIGINS = [o.strip() for o in os.getenv("CORS_ORIGINS", "http://localhost:3000").split(",") if o.strip()]
# If true, people who sign up themselves wait for an admin to approve them.
MAX_FAILED_LOGINS = int(os.getenv("MAX_FAILED_LOGINS", "5"))
LOCK_MINUTES = int(os.getenv("LOCK_MINUTES", "15"))
# New people may request an account; it stays pending until the admin (or a role the admin allows) approves it.
ALLOW_SIGNUP = os.getenv("ALLOW_SIGNUP", "true").lower() == "true"
# Forgot-password emails. Without SMTP_HOST the request goes to the administrator instead.
SMTP_HOST = os.getenv("SMTP_HOST", "")
SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
SMTP_USER = os.getenv("SMTP_USER", "")
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD", "")
SMTP_FROM = os.getenv("SMTP_FROM", "no-reply@humanxlab.example")
APP_URL = os.getenv("APP_URL", "http://localhost:3000")
REQUIRE_APPROVAL = os.getenv("REQUIRE_APPROVAL", "true").lower() == "true"
