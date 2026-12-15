@echo off
REM Human x Lab CRM - run on your own Windows laptop (needs Python 3.11+ only)
cd /d "%~dp0backend"
if not exist .venv (
  echo First run: setting up, please wait...
  python -m venv .venv
  call .venv\Scripts\activate.bat
  pip install -r requirements.txt
) else (
  call .venv\Scripts\activate.bat
)
python seed.py
echo.
echo  Open http://localhost:8000 in your browser
echo  Admin: admin@humanxlab.fahad / Admin@12345
echo  Press Ctrl+C to stop.
echo.
start "" http://localhost:8000
python -m uvicorn app.main:app --port 8000
