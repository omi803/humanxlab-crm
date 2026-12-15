#!/bin/sh
# Human x Lab CRM - run on your own Mac/Linux laptop (needs Python 3.11+ only)
cd "$(dirname "$0")/backend"
[ -d .venv ] || { python3 -m venv .venv && . .venv/bin/activate && pip install -r requirements.txt; }
. .venv/bin/activate
python seed.py
echo "Open http://localhost:8000  (admin@humanxlab.fahad / Admin@12345)"
python -m uvicorn app.main:app --port 8000
