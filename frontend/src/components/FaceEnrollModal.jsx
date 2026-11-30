import React, { useState } from 'react';
import { X, ScanFace, CheckCircle2, AlertCircle } from 'lucide-react';
import { AI_WORKER_BASE } from '../lib/api';

export default function FaceEnrollModal({ open, onClose, students = [], cameraId = 'CAM_101', onEnrolled }) {
  const [studentId, setStudentId] = useState('');
  const [poseLabel, setPoseLabel] = useState('frontal');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);

  if (!open) return null;

  const selectedId = studentId || students[0]?.id || '';

  const handleCaptureAndEnroll = async () => {
    if (!selectedId) {
      setFeedback({ ok: false, msg: 'Please select a student first.' });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`${AI_WORKER_BASE}/enroll`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ student_id: selectedId, camera_id: cameraId, pose_label: poseLabel }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Enrollment failed');
      setFeedback({ ok: true, msg: `512-D ArcFace vector (${poseLabel}) enrolled into PostgreSQL pgvector!` });
      if (onEnrolled) onEnrolled();
    } catch (err) {
      setFeedback({
        ok: false,
        msg: `${err.message}. Ensure ai_worker (python worker.py) is running on port 8090 and ${cameraId} is streaming.`,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="glass-card w-full max-w-xl p-6 space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <ScanFace className="w-5 h-5 text-cyan-400" />
            <div>
              <h3 className="text-base font-semibold text-white">Live Biometric Face Enrollment</h3>
              <p className="text-xs text-zinc-400">Captures a 512-D ArcFace embedding directly from {cameraId}</p>
            </div>
          </div>
          <button onClick={onClose} className="text-zinc-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="rounded-xl overflow-hidden border border-zinc-800 bg-black aspect-video relative">
          <img
            src={`${AI_WORKER_BASE}/stream/${cameraId}`}
            alt="Live Enrollment Camera"
            className="w-full h-full object-cover"
          />
          <span className="absolute bottom-2.5 left-2.5 px-2.5 py-1 rounded-lg bg-black/75 text-[11px] text-cyan-300">
            Center student face in frame before clicking Capture
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="text-xs text-zinc-400 block mb-1">Select Student</label>
            <select value={selectedId} onChange={(e) => setStudentId(e.target.value)} className="input-dark">
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.identifier_code} — {s.full_name} {s.face_enrolled ? `(${s.enrolled_angles} angles)` : '(Not Enrolled)'}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs text-zinc-400 block mb-1">Pose Angle</label>
            <select value={poseLabel} onChange={(e) => setPoseLabel(e.target.value)} className="input-dark">
              <option value="frontal">Frontal (Straight)</option>
              <option value="left_15">Slightly Left</option>
              <option value="right_15">Slightly Right</option>
              <option value="dim_light">Low Light / Glasses</option>
            </select>
          </div>
        </div>

        {feedback && (
          <div className={`p-3 rounded-xl text-xs flex items-start gap-2 border ${
            feedback.ok
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
          }`}>
            {feedback.ok ? <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" /> : <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />}
            <span>{feedback.msg}</span>
          </div>
        )}

        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="btn-ghost">Close</button>
          <button onClick={handleCaptureAndEnroll} disabled={busy} className="btn-primary">
            <ScanFace className="w-4 h-4" />
            {busy ? 'Extracting 512-D Vector...' : 'Capture & Enroll Face'}
          </button>
        </div>
      </div>
    </div>
  );
}
