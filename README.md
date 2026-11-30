# AuraAttend — Smart Classroom Attendance Monitoring System (v2 End-to-End)

A full-stack, real-time AI classroom attendance platform built with:
- **AI Vision Worker (`ai_worker/`)**: Python + OpenCV + FFmpeg + YOLO11n / InsightFace SCRFD + IoU Multi-Face Tracker + Passive Anti-Spoofing (MiniFASNet / texture fallback) + ArcFace (`buffalo_l` 512-D embeddings) + Built-in Live MJPEG Stream, Diagnostics & Enrollment Server (port `8090`) + Redis deduplication & heartbeats.
- **Backend API (`backend/`)**: FastAPI + WebSockets + PostgreSQL 16 + `pgvector` + Redis + `fpdf2` PDF Report Generator + AES-256 biometric encryption + Dual Local JWT / Supabase Auth with strict role enforcement (`admin`, `teacher`, `student`).
- **Frontend Portal (`frontend/`)**: Sleek obsidian dark-mode React + Vite + Tailwind CSS + Recharts portal featuring an institutional Home Page, Designation-Validated Login, Persistent Top-Right Sign Out, Role-Isolated Dashboards, Live AI Camera Feed + Diagnostics + Biometric Enrollment, Monthly PDF Preview & Download, Student Attendance Enquiries, and Superior Admin Governance.

## Quick Start (Upgrading from v1 or Fresh Setup)

1. Extract this ZIP and create `.env`:
   ```powershell
   cd smart-classroom-attendance
   Copy-Item .env.example .env
   ```
2. Reset any old v1 database volume so the v2 schema (`attendance_enquiries`, extended teacher/student profile fields, clean seed data) initializes cleanly:
   ```powershell
   docker compose down -v
   docker compose up -d --build postgres redis backend frontend
   ```
3. Start the local AI webcam worker (using your Python 3.11 virtual environment):
   ```powershell
   cd ai_worker
   .\mini\Scripts\Activate.ps1
   $env:BACKEND_API_URL="http://localhost:8000"
   $env:REDIS_URL="redis://localhost:6379/0"
   $env:CAMERA_SOURCES="CAM_101=0"
   python worker.py
   ```
4. Open **`http://localhost:5173`** in your browser.

## Default Accounts (Password: `password123`)
Select the matching designation in the Login dropdown:
- **Administrator:** `admin@campus.edu`
- **Teacher / Faculty:** `ananya.sharma@campus.edu` or `rohit.menon@campus.edu`
- **Student:** `aarav.patel@campus.edu`, `meera.nair@campus.edu`, `kabir.verma@campus.edu`, or `sneha.reddy@campus.edu`
