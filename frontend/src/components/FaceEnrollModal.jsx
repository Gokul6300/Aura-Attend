import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  X, ScanFace, Camera, SwitchCamera, CheckCircle2, AlertCircle, Smartphone, Monitor
} from 'lucide-react';
import { apiRequest, AI_WORKER_BASE } from '../lib/api';

function detectMobileDefault() {
  if (typeof window === 'undefined') return false;
  return window.innerWidth < 768 || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
}

const POSE_OPTIONS = [
  { value: 'frontal', label: 'Frontal (Straight)' },
  { value: 'left', label: 'Slight Left' },
  { value: 'right', label: 'Slight Right' },
  { value: 'glasses', label: 'With Glasses / Alternate' },
];

export default function FaceEnrollModal({
  open,
  onClose,
  students = [],
  cameraId = 'CAM_101',
  onEnrolled,
}) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const [mode, setMode] = useState(() => (detectMobileDefault() ? 'mobile' : 'desktop'));
  const [facingMode, setFacingMode] = useState('environment');
  const [cameraReady, setCameraReady] = useState(false);
  const [studentId, setStudentId] = useState('');
  const [poseLabel, setPoseLabel] = useState('frontal');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [desktopFrameUrl, setDesktopFrameUrl] = useState(null);

  // Select first student by default whenever list loads
  useEffect(() => {
    if (open && students.length > 0 && !students.some((s) => s.id === studentId)) {
      setStudentId(students[0].id);
    }
  }, [open, students, studentId]);

  const stopPhoneCamera = useCallback(() => {
    setCameraReady(false);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startPhoneCamera = useCallback(async (targetFacing) => {
    setFeedback(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setFeedback({ ok: false, text: 'Camera access requires HTTPS (open via your Vercel https:// URL).' });
      return;
    }

    stopPhoneCamera();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: targetFacing },
          width: { ideal: 640 },
          height: { ideal: 480 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraReady(true);
    } catch (err) {
      setFeedback({
        ok: false,
        text:
          err?.name === 'NotAllowedError'
            ? 'Camera permission denied. Allow camera access in your browser settings.'
            : `Unable to open phone camera: ${err?.message || 'Unknown error'}`,
      });
    }
  }, [stopPhoneCamera]);

  // Manage phone camera lifecycle
  useEffect(() => {
    if (!open) {
      stopPhoneCamera();
      setFeedback(null);
      return;
    }
    if (mode === 'mobile') {
      startPhoneCamera(facingMode);
    } else {
      stopPhoneCamera();
    }
    return () => stopPhoneCamera();
  }, [open, mode, facingMode, startPhoneCamera, stopPhoneCamera]);

  // Manage desktop CCTV snapshot preview
  useEffect(() => {
    if (!open || mode !== 'desktop') {
      setDesktopFrameUrl(null);
      return;
    }
    let cancelled = false;
    let prevUrl = null;
    let timer = null;

    const pullFrame = async () => {
      try {
        const res = await fetch(`${AI_WORKER_BASE}/snapshot/${cameraId}?t=${Date.now()}`, { cache: 'no-store' });
        if (!cancelled && res.ok) {
          const blob = await res.blob();
          if (cancelled) return;
          const nextUrl = URL.createObjectURL(blob);
          setDesktopFrameUrl(nextUrl);
          if (prevUrl) URL.revokeObjectURL(prevUrl);
          prevUrl = nextUrl;
        }
      } catch {}
      if (!cancelled) timer = setTimeout(pullFrame, 200);
    };

    pullFrame();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      if (prevUrl) URL.revokeObjectURL(prevUrl);
    };
  }, [open, mode, cameraId]);

  if (!open) return null;

  const handleCaptureAndEnroll = async () => {
    if (!studentId) {
      setFeedback({ ok: false, text: 'Please select a student first.' });
      return;
    }

    setBusy(true);
    setFeedback(null);

    try {
      if (mode === 'mobile') {
        const video = videoRef.current;
        if (!video || video.readyState < 2 || !video.videoWidth) {
          throw new Error('Phone camera is not ready yet. Wait a second and try again.');
        }

        const scale = Math.min(1, 640 / video.videoWidth);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(video.videoWidth * scale);
        canvas.height = Math.round(video.videoHeight * scale);
        canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
        const image_b64 = canvas.toDataURL('image/jpeg', 0.85);

        // 1. Extract 512-D ArcFace vector via Render -> AI_WORKER_URL
        const extracted = await apiRequest('/api/sessions/mobile-extract-embedding', {
          method: 'POST',
          body: JSON.stringify({ image_b64, camera_id: 'MOBILE_CAM' }),
        });

        // 2. Save encrypted biometric vector in PostgreSQL pgvector
        await apiRequest('/api/students/enroll-embedding', {
          method: 'POST',
          body: JSON.stringify({
            student_id: studentId,
            pose_label: poseLabel,
            embedding: extracted.embedding,
          }),
        });
      } else {
        const res = await fetch(`${AI_WORKER_BASE}/enroll`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            student_id: studentId,
            camera_id: cameraId,
            pose_label: poseLabel,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || `AI Worker returned HTTP ${res.status}`);
        }
      }

      const stu = students.find((s) => s.id === studentId);
      setFeedback({
        ok: true,
        text: `Enrolled ${poseLabel} pose for ${stu?.full_name || 'student'} successfully.`,
      });
      if (onEnrolled) onEnrolled();
    } catch (err) {
      setFeedback({
        ok: false,
        text:
          mode === 'desktop' && err?.message === 'Failed to fetch'
            ? `Failed to fetch. Ensure ai_worker (python worker.py) is running on port 8090 and ${cameraId} is streaming, or switch to Phone Cam.`
            : err?.message || 'Face enrollment failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
      <div className="w-full max-w-lg bg-zinc-950 border border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-4 max-h-[92vh] overflow-y-auto shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center shrink-0 mt-0.5">
              <ScanFace className="w-5 h-5 text-cyan-400" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">Live Biometric Face Enrollment</h3>
              <p className="text-xs text-zinc-400">
                Captures a 512-D ArcFace embedding via {mode === 'mobile' ? 'Phone / Browser Camera' : cameraId}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => { stopPhoneCamera(); onClose(); }}
            className="p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-zinc-900"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Camera Source Toggle */}
        <div className="grid grid-cols-2 p-1 rounded-xl bg-surface border border-zinc-800 gap-1">
          <button
            type="button"
            onClick={() => setMode('mobile')}
            className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition-all ${
              mode === 'mobile'
                ? 'bg-gradient-to-r from-indigo-500 to-cyan-500 text-zinc-950'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            Phone Cam
          </button>
          <button
            type="button"
            onClick={() => setMode('desktop')}
            className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition-all ${
              mode === 'desktop'
                ? 'bg-gradient-to-r from-indigo-500 to-cyan-500 text-zinc-950'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Monitor className="w-3.5 h-3.5" />
            Desktop ({cameraId})
          </button>
        </div>

        {/* Camera Preview */}
        <div className="relative rounded-xl overflow-hidden border border-zinc-800 bg-black aspect-[4/3] flex items-center justify-center">
          {mode === 'mobile' ? (
            <>
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                className={`w-full h-full object-cover ${cameraReady ? 'opacity-100' : 'opacity-0'}`}
              />
              {!cameraReady && (
                <div className="absolute inset-0 flex flex-col items-center justify-center text-zinc-400 gap-2 p-4 text-center">
                  <Camera className="w-8 h-8 text-zinc-600" />
                  <span className="text-xs">Opening phone camera...</span>
                </div>
              )}
              {cameraReady && (
                <button
                  type="button"
                  onClick={() => setFacingMode((f) => (f === 'environment' ? 'user' : 'environment'))}
                  aria-label="Flip camera"
                  className="absolute bottom-3 right-3 p-2.5 rounded-full bg-zinc-950/80 text-white border border-zinc-700 backdrop-blur-md active:scale-95"
                >
                  <SwitchCamera className="w-5 h-5" />
                </button>
              )}
            </>
          ) : desktopFrameUrl ? (
            <img src={desktopFrameUrl} alt="Live Enrollment Camera" className="w-full h-full object-cover" />
          ) : (
            <div className="flex flex-col items-center justify-center text-zinc-500 gap-2 p-4 text-center">
              <Camera className="w-8 h-8 text-zinc-700" />
              <span className="text-xs">Waiting for {cameraId} on localhost:8090...</span>
            </div>
          )}

          {/* Face Framing Guide */}
          <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-between p-3">
            <span />
            <div className="w-40 h-48 sm:w-44 sm:h-52 rounded-full border-2 border-dashed border-cyan-400/50" />
            <span className="px-3 py-1 rounded-full bg-zinc-950/75 text-[11px] text-cyan-300 backdrop-blur-sm">
              Center student face in frame before clicking Capture
            </span>
          </div>
        </div>

        {/* Student & Pose Selectors */}
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-zinc-400 mb-1.5">Select Student</label>
            <select
              value={studentId}
              onChange={(e) => setStudentId(e.target.value)}
              className="input-dark text-sm"
            >
              {students.map((stu) => (
                <option key={stu.id} value={stu.id}>
                  {stu.identifier_code} — {stu.full_name}{' '}
                  ({stu.face_enrolled ? `Enrolled: ${stu.enrolled_angles}` : 'Not Enrolled'})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-400 mb-1.5">Pose Angle</label>
            <select
              value={poseLabel}
              onChange={(e) => setPoseLabel(e.target.value)}
              className="input-dark text-sm"
            >
              {POSE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Status Feedback */}
        {feedback && (
          <div
            className={`p-3 rounded-xl text-xs flex items-start gap-2 border ${
              feedback.ok
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-rose-500/10 border-rose-500/30 text-rose-200'
            }`}
          >
            {feedback.ok ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        {/* Footer Buttons */}
        <div className="flex items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => { stopPhoneCamera(); onClose(); }}
            className="btn-ghost text-xs px-4 py-2.5"
          >
            Close
          </button>
          <button
            type="button"
            disabled={busy || !studentId}
            onClick={handleCaptureAndEnroll}
            className="btn-primary text-xs px-4 py-2.5 disabled:opacity-50"
          >
            <ScanFace className="w-4 h-4" />
            {busy ? 'Capturing & Enrolling...' : 'Capture & Enroll Face'}
          </button>
        </div>
      </div>
    </div>
  );
}