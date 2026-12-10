import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  Camera, ShieldAlert, CheckCircle2, AlertTriangle, Radio, ScanFace, Info,
  RefreshCw, StopCircle, Clock, Smartphone, Monitor
} from 'lucide-react';
import { AI_WORKER_BASE } from '../lib/api';
import MobileCameraScanner from './MobileCameraScanner';

function formatTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function formatDuration(totalSec) {
  const sec = Math.max(0, Math.floor(totalSec || 0));
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const rem = sec % 60;
  if (hrs > 0) return `${hrs}h ${String(mins).padStart(2, '0')}m ${String(rem).padStart(2, '0')}s`;
  return `${String(mins).padStart(2, '0')}m ${String(rem).padStart(2, '0')}s`;
}

function detectMobileDefault() {
  if (typeof window === 'undefined') return false;
  return window.innerWidth < 768 || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
}

export default function LiveCameraFeed({
  selectedClass,
  activeSession,
  records = [],
  roster = [],
  wsConnected,
  spoofCount = 0,
  onStartSession,
  onStopSession,
  onResolveRecord,
  onManualMark,
  onAcceptPeriod,
  onOpenEnroll,
  onMobileScanSync,
  periodLabel,
  setPeriodLabel,
  slotNumber = 1,
  setSlotNumber,
}) {
  const [cameraMode, setCameraMode] = useState(() => (detectMobileDefault() ? 'mobile' : 'desktop'));
  const [workerHealth, setWorkerHealth] = useState(null);
  const [workerReachable, setWorkerReachable] = useState(null);
  const [streamKey, setStreamKey] = useState(Date.now());
  const [frameUrl, setFrameUrl] = useState(null);
  const [snapshotError, setSnapshotError] = useState('');
  const [showLogGuide, setShowLogGuide] = useState(false);
  const [nowMs, setNowMs] = useState(Date.now());

  const prevUrlRef = useRef(null);
  const cameraId = selectedClass?.camera_id;
  const isLive = activeSession && activeSession.status === 'live';

  useEffect(() => {
    if (!isLive || cameraMode !== 'desktop') return;
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, [isLive, cameraMode]);

  const pollHealth = useCallback(async () => {
    if (cameraMode !== 'desktop') return;
    try {
      const res = await fetch(`${AI_WORKER_BASE}/health`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setWorkerHealth(data);
      setWorkerReachable(true);
    } catch {
      setWorkerReachable(false);
      setWorkerHealth(null);
    }
  }, [cameraMode]);

  useEffect(() => {
    if (cameraMode !== 'desktop') return;
    pollHealth();
    const timer = setInterval(pollHealth, 4000);
    return () => clearInterval(timer);
  }, [pollHealth, cameraId, cameraMode]);

  useEffect(() => {
    if (prevUrlRef.current) {
      URL.revokeObjectURL(prevUrlRef.current);
      prevUrlRef.current = null;
    }
    setFrameUrl(null);
    setSnapshotError('');

    if (cameraMode !== 'desktop' || workerReachable !== true || !cameraId) return;

    let cancelled = false;
    let timeoutId = null;

    const pullNextFrame = async () => {
      try {
        const res = await fetch(`${AI_WORKER_BASE}/snapshot/${cameraId}?t=${Date.now()}`, { cache: 'no-store' });
        if (cancelled) return;
        if (res.status === 404) {
          setSnapshotError('Endpoint /snapshot/ returned 404. Ensure stream_server.py is updated and worker.py is restarted.');
          return;
        }
        if (!res.ok) {
          setSnapshotError(`Camera snapshot failed (HTTP ${res.status}).`);
        } else {
          const blob = await res.blob();
          if (cancelled) return;
          const nextUrl = URL.createObjectURL(blob);
          setFrameUrl(nextUrl);
          setSnapshotError('');
          if (prevUrlRef.current) URL.revokeObjectURL(prevUrlRef.current);
          prevUrlRef.current = nextUrl;
        }
      } catch {
        if (!cancelled) setSnapshotError('Lost connection to AI Worker snapshot stream.');
      }
      if (!cancelled) timeoutId = setTimeout(pullNextFrame, 60);
    };

    pullNextFrame();
    return () => {
      cancelled = true;
      if (timeoutId) clearTimeout(timeoutId);
      if (prevUrlRef.current) {
        URL.revokeObjectURL(prevUrlRef.current);
        prevUrlRef.current = null;
      }
    };
  }, [cameraMode, workerReachable, cameraId, streamKey]);

  if (!selectedClass) return null;

  const camDiag = workerHealth?.cameras?.[cameraId];
  const camOnline = workerReachable === true && camDiag?.status === 'online';
  const periodAccepted = Boolean(activeSession?.teacher_accepted);
  const pendingReview = records.filter((d) => d.status === 'needs_review');

  const getLiveSeconds = (item) => {
    const base = Number(item.presence_seconds || 0);
    if (!isLive || !item.in_frame || !item.last_seen_time) return base;
    const lastMs = new Date(item.last_seen_time).getTime();
    if (Number.isNaN(lastMs)) return base;
    const extra = Math.min(6, Math.max(0, Math.floor((nowMs - lastMs) / 1000)));
    return base + extra;
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Mode Switcher: Mobile Phone Camera vs Desktop CCTV Edge Worker */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="inline-flex p-1 rounded-xl bg-surface border border-zinc-800 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => setCameraMode('mobile')}
            className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all ${
              cameraMode === 'mobile'
                ? 'bg-gradient-to-r from-indigo-500 to-cyan-500 text-zinc-950 shadow'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            Phone / Browser Cam
          </button>
          <button
            type="button"
            onClick={() => setCameraMode('desktop')}
            className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all ${
              cameraMode === 'desktop'
                ? 'bg-gradient-to-r from-indigo-500 to-cyan-500 text-zinc-950 shadow'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Monitor className="w-3.5 h-3.5" />
            Desktop CCTV ({cameraId})
          </button>
        </div>

        {cameraMode === 'mobile' && (
          <button onClick={onOpenEnroll} className="btn-ghost text-xs py-2 w-full sm:w-auto justify-center">
            <ScanFace className="w-4 h-4 text-cyan-400" /> Enroll Student Face
          </button>
        )}
      </div>

      {/* MOBILE-FIRST FAST SCANNER VIEW */}
      {cameraMode === 'mobile' ? (
        <MobileCameraScanner
          selectedClass={selectedClass}
          activeSession={activeSession}
          records={records}
          roster={roster}
          onStartSession={onStartSession}
          onStopSession={onStopSession}
          onResolveRecord={onResolveRecord}
          onManualMark={onManualMark}
          onAcceptPeriod={onAcceptPeriod}
          onMobileScanSync={onMobileScanSync}
          slotNumber={slotNumber}
          setSlotNumber={setSlotNumber}
          periodLabel={periodLabel}
          setPeriodLabel={setPeriodLabel}
        />
      ) : (
        <>
          {/* DESKTOP EDGE WORKER VIEW (Original Laptop Experience Preserved) */}
          <div className={`p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-3 ${
            camOnline ? 'bg-emerald-500/5 border-emerald-500/25' : 'bg-rose-500/10 border-rose-500/35'
          }`}>
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-medium ${
                workerReachable === true ? 'bg-emerald-500/15 text-emerald-300'
                  : workerReachable === null ? 'bg-zinc-800 text-zinc-300' : 'bg-rose-500/20 text-rose-300'
              }`}>
                <Radio className={`w-3.5 h-3.5 ${workerReachable === true ? 'animate-pulse' : ''}`} />
                AI Worker: {workerReachable === true ? 'Online (Port 8090)' : workerReachable === null ? 'Checking...' : 'Offline'}
              </span>

              <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-medium ${
                camOnline ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/20 text-amber-300'
              }`}>
                Camera {cameraId}: {camDiag ? `${camDiag.status.toUpperCase()} (${camDiag.fps} FPS)` : 'Not Attached'}
              </span>

              {workerHealth?.models && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-indigo-500/15 text-indigo-300 font-medium">
                  ArcFace: {workerHealth.models.insightface_arcface ? 'Loaded' : 'Not Loaded'} &middot; {workerHealth.models.liveness_mode}
                </span>
              )}

              {isLive && (
                <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-medium ${
                  wsConnected ? 'bg-cyan-500/15 text-cyan-300' : 'bg-amber-500/20 text-amber-300'
                }`}>
                  WebSocket: {wsConnected ? 'Live Presence Connected' : 'Connecting...'}
                </span>
              )}
            </div>

            <button onClick={() => { pollHealth(); setStreamKey(Date.now()); }} className="btn-ghost text-xs py-1.5 px-3">
              <RefreshCw className="w-3.5 h-3.5" /> Refresh Feed
            </button>

            {workerReachable === false && (
              <p className="w-full text-xs text-rose-200 bg-rose-950/50 p-3 rounded-xl border border-rose-500/25">
                <strong>AI Worker is offline on port 8090.</strong> Start it inside <code>ai_worker</code> using <code>python worker.py</code>, or switch to <strong>Phone / Browser Cam</strong> above.
              </p>
            )}

            {workerReachable === true && !camOnline && (
              <p className="w-full text-xs text-amber-200 bg-amber-950/40 p-3 rounded-xl border border-amber-500/25">
                <strong>Camera {cameraId} is not streaming:</strong>{' '}
                {camDiag?.error || `Camera "${cameraId}" is not mapped in CAMERA_SOURCES. Switch to DS501 (CAM_101) or use Phone / Browser Cam.`}
              </p>
            )}

            {snapshotError && (
              <p className="w-full text-xs text-amber-200 bg-amber-950/40 p-3 rounded-xl border border-amber-500/25">
                <strong>Video Feed Notice:</strong> {snapshotError}
              </p>
            )}
          </div>

          <div className="glass-card p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2.5">
                <div className={`w-2.5 h-2.5 rounded-full ${isLive ? 'bg-emerald-400 animate-pulse' : 'bg-zinc-600'}`} />
                <h3 className="text-base font-semibold text-white">
                  {selectedClass.course_code} &mdash; {selectedClass.course_name} ({selectedClass.slot_type || 'Theory'})
                </h3>
              </div>
              <p className="text-xs text-zinc-400">
                Room {selectedClass.room_number} &middot; {cameraId} &middot;{' '}
                {activeSession ? `Slot ${activeSession.slot_number || 1} • ${activeSession.status.replace(/_/g, ' ')}` : 'Ready to start new slot'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {!isLive && setSlotNumber && (
                <select
                  value={slotNumber}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    setSlotNumber(n);
                    setPeriodLabel(`Slot ${n}`);
                  }}
                  className="input-dark w-28 py-2 text-xs"
                >
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <option key={n} value={n}>Slot {n}</option>
                  ))}
                </select>
              )}
              {!isLive && (
                <input
                  value={periodLabel}
                  onChange={(e) => setPeriodLabel(e.target.value)}
                  placeholder="Period label..."
                  className="input-dark w-44 py-2 text-xs"
                />
              )}

              <button onClick={onOpenEnroll} className="btn-ghost text-xs py-2">
                <ScanFace className="w-4 h-4 text-cyan-400" /> Enroll Student Face
              </button>

              {!isLive ? (
                <button onClick={onStartSession} className="btn-primary text-xs py-2">
                  <Camera className="w-4 h-4" /> Start Live AI Period
                </button>
              ) : (
                <button onClick={onStopSession} className="btn-ghost text-xs py-2 border-amber-500/40 text-amber-300">
                  <StopCircle className="w-4 h-4" /> Stop Camera Capture
                </button>
              )}

              {activeSession && (
                <button
                  onClick={onAcceptPeriod}
                  disabled={periodAccepted || pendingReview.length > 0}
                  className="btn-primary text-xs py-2"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {periodAccepted ? 'Period Accepted & Locked' : 'Accept Period Attendance'}
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 glass-card p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold text-zinc-200 flex items-center gap-2">
                  <Camera className="w-4 h-4 text-cyan-400" />
                  Live AI Annotated Camera Feed ({cameraId})
                </h4>
                <span className="text-xs text-zinc-400">
                  Faces in frame: <strong className="text-white">{camDiag?.faces_detected ?? 0}</strong>
                  {spoofCount > 0 && <span className="ml-2 text-rose-400">&middot; Spoofs blocked: {spoofCount}</span>}
                </span>
              </div>

              <div className="rounded-xl overflow-hidden border border-zinc-800 bg-black aspect-video relative flex items-center justify-center">
                {workerReachable === true && frameUrl ? (
                  <img src={frameUrl} alt={`Live stream ${cameraId}`} className="w-full h-full object-cover" />
                ) : (
                  <div className="text-center p-6 space-y-2">
                    <Camera className="w-10 h-10 text-zinc-700 mx-auto" />
                    <p className="text-sm text-zinc-400">
                      {workerReachable === false ? 'Camera feed unavailable while AI Worker is offline' : 'Connecting to camera feed...'}
                    </p>
                  </div>
                )}
              </div>
              <p className="text-[11px] text-zinc-500">
                Green box shows live Name + MM:SS time in frame &middot; Blue/Amber = Confirming / Review &middot; Red = Spoof blocked
              </p>
            </div>

            <div className="lg:col-span-5 glass-card p-5 flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <h4 className="text-sm font-semibold text-amber-300 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4" />
                  Needs Teacher Review ({pendingReview.length})
                </h4>
                {pendingReview.length === 0 ? (
                  <div className="py-10 text-center space-y-2">
                    <CheckCircle2 className="w-8 h-8 text-emerald-500/50 mx-auto" />
                    <p className="text-xs text-zinc-400">No unresolved medium-confidence faces in this session.</p>
                  </div>
                ) : (
                  <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
                    {pendingReview.map((item) => (
                      <div key={item.id} className="p-3.5 rounded-xl bg-elevated border border-amber-500/25 space-y-2.5">
                        <div className="flex items-center gap-3">
                          {item.snapshot_b64 && (
                            <img src={`data:image/jpeg;base64,${item.snapshot_b64}`} alt="Face crop" className="w-12 h-12 rounded-lg object-cover border border-zinc-700" />
                          )}
                          <div>
                            <p className="text-sm font-medium text-white">{item.student_name}</p>
                            <p className="text-xs text-zinc-400">
                              {item.identifier_code} &middot; {((item.confidence_score ?? 0) * 100).toFixed(1)}% match
                            </p>
                          </div>
                        </div>
                        <div className="flex gap-2">
                          <button onClick={() => onResolveRecord(item.id, 'present')} className="flex-1 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 text-xs font-medium hover:bg-emerald-500/30">
                            Approve Present
                          </button>
                          <button onClick={() => onResolveRecord(item.id, 'absent')} className="flex-1 py-1.5 rounded-lg bg-rose-500/15 text-rose-300 text-xs font-medium hover:bg-rose-500/25">
                            Mark Absent
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-zinc-800/80 flex items-center gap-2 text-[11px] text-zinc-500">
                <ShieldAlert className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                Passive liveness silently rejects phone screens &amp; printed photos.
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 glass-card p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold text-zinc-200 flex items-center gap-2">
                  <Clock className="w-4 h-4 text-cyan-400" />
                  Real-Time Recognition &amp; Frame Presence Log
                </h4>
                <button onClick={() => setShowLogGuide((v) => !v)} className="text-xs text-cyan-400 hover:text-cyan-300 inline-flex items-center gap-1">
                  <Info className="w-3.5 h-3.5" /> How presence timer works
                </button>
              </div>
              {showLogGuide && (
                <div className="p-3.5 rounded-xl bg-indigo-500/10 border border-indigo-500/30 text-xs text-zinc-300 leading-relaxed">
                  Tracks every student&apos;s <strong>From &rarr; To</strong> visibility window and exact <strong>Time in Frame</strong> in real time.
                </div>
              )}
              {records.length === 0 ? (
                <p className="text-xs text-zinc-500 py-8 text-center">
                  {activeSession ? 'Listening on WebSocket for live detections and frame duration...' : 'Start a Live AI Period to track real-time presence.'}
                </p>
              ) : (
                <div className="divide-y divide-zinc-800/80 max-h-80 overflow-y-auto">
                  {records.map((item) => {
                    const liveSecs = getLiveSeconds(item);
                    const currentlyInFrame = Boolean(isLive && item.in_frame);
                    const intervals = Array.isArray(item.presence_intervals) ? item.presence_intervals : [];
                    const firstFrom = intervals[0]?.start || item.check_in_time;
                    const latestTo = intervals.length > 0 ? intervals[intervals.length - 1]?.end : item.last_seen_time;

                    return (
                      <div key={item.id} className="py-3.5 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                          <div className="flex items-center gap-2.5">
                            <span className={`w-2 h-2 rounded-full shrink-0 ${currentlyInFrame ? 'bg-emerald-400 animate-pulse' : 'bg-zinc-600'}`} />
                            <div>
                              <p className="font-medium text-white flex items-center gap-2">
                                {item.student_name}
                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide ${
                                  currentlyInFrame
                                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                    : 'bg-zinc-800 text-zinc-400'
                                }`}>
                                  {currentlyInFrame ? 'In Frame' : 'Left Frame'}
                                </span>
                              </p>
                              <p className="text-xs text-zinc-400">
                                {item.identifier_code} &middot; {((item.confidence_score ?? 0) * 100).toFixed(1)}% match &middot; {item.verification_method}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-cyan-500/10 border border-cyan-500/25 text-cyan-300 font-mono text-xs font-semibold">
                              <Clock className="w-3 h-3" />
                              {formatDuration(liveSecs)}
                            </span>
                            <span className={`px-2.5 py-1 rounded-lg text-xs font-medium ${
                              item.status === 'present' ? 'bg-emerald-500/15 text-emerald-400'
                                : item.status === 'needs_review' ? 'bg-amber-500/15 text-amber-400' : 'bg-rose-500/15 text-rose-400'
                            }`}>
                              {item.status}
                            </span>
                          </div>
                        </div>

                        <div className="pl-4.5 flex flex-wrap items-center gap-2 text-xs">
                          <span className="px-2.5 py-1 rounded-lg bg-elevated border border-zinc-800 text-zinc-300 font-mono">
                            From <strong className="text-white">{formatTime(firstFrom)}</strong> &rarr; To{' '}
                            <strong className={currentlyInFrame ? 'text-emerald-400' : 'text-white'}>
                              {currentlyInFrame ? 'Live (Now)' : formatTime(latestTo)}
                            </strong>
                          </span>
                          {intervals.length > 1 && (
                            <span className="text-[11px] text-zinc-500">
                              ({intervals.length} visits:{' '}
                              {intervals
                                .map((iv, idx) =>
                                  `${formatTime(iv.start)}–${currentlyInFrame && idx === intervals.length - 1 ? 'Now' : formatTime(iv.end)}`
                                )
                                .join(', ')})
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="lg:col-span-5 glass-card p-5 space-y-3">
              <h4 className="text-sm font-semibold text-zinc-200">Period Roster &amp; Quick Manual Mark</h4>
              {!activeSession ? (
                <p className="text-xs text-zinc-500 py-8 text-center">Start a live period to view and adjust the student roster.</p>
              ) : (
                <div className="divide-y divide-zinc-800/70 max-h-80 overflow-y-auto">
                  {roster.map((stu) => {
                    const liveSecs = getLiveSeconds(stu);
                    const currentlyInFrame = Boolean(isLive && stu.in_frame);
                    return (
                      <div key={stu.student_id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <p className="font-medium text-white truncate flex items-center gap-1.5">
                            {currentlyInFrame && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />}
                            {stu.student_name}
                          </p>
                          <p className="text-zinc-500">
                            {stu.identifier_code} &middot; {(stu.status || 'not_detected').replace(/_/g, ' ')}
                            {liveSecs > 0 && (
                              <span className="ml-1.5 text-cyan-400 font-mono">
                                &middot; {formatDuration(liveSecs)} ({formatTime(stu.check_in_time)}&ndash;{currentlyInFrame ? 'Now' : formatTime(stu.last_seen_time)})
                              </span>
                            )}
                          </p>
                        </div>
                        <div className="flex gap-1.5 shrink-0">
                          <button disabled={periodAccepted} onClick={() => onManualMark(stu.student_id, 'present')} className={`px-2.5 py-1 rounded-lg font-medium ${stu.status === 'present' ? 'bg-emerald-500 text-white' : 'bg-elevated text-zinc-300 hover:bg-emerald-500/20'}`}>P</button>
                          <button disabled={periodAccepted} onClick={() => onManualMark(stu.student_id, 'absent')} className={`px-2.5 py-1 rounded-lg font-medium ${stu.status === 'absent' ? 'bg-rose-500 text-white' : 'bg-elevated text-zinc-300 hover:bg-rose-500/20'}`}>A</button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
