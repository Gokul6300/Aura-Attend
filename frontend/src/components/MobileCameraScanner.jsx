import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Camera, SwitchCamera, Lock, CheckCircle2, AlertTriangle,
  Users, Sparkles, Square, Play, ShieldAlert, X, Clock
} from 'lucide-react';
import { apiRequest } from '../lib/api';

function fmtTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function fmtDur(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export default function MobileCameraScanner({
  selectedClass,
  activeSession,
  records = [],
  roster = [],
  onStartSession,
  onStopSession,
  onResolveRecord,
  onManualMark,
  onAcceptPeriod,
  onMobileScanSync,
  slotNumber = 1,
  setSlotNumber,
  periodLabel,
  setPeriodLabel,
}) {
  const videoRef = useRef(null);
  const overlayCanvasRef = useRef(null);
  const captureCanvasRef = useRef(null);
  const streamRef = useRef(null);
  const scanningRef = useRef(false);
  const sessionIdRef = useRef(activeSession?.id || null);

  const [facingMode, setFacingMode] = useState('environment');
  const [cameraReady, setCameraReady] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [starting, setStarting] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [scanError, setScanError] = useState('');
  const [latencyMs, setLatencyMs] = useState(null);
  const [facesInView, setFacesInView] = useState(0);
  const [lastDetectedToast, setLastDetectedToast] = useState('');
  const [activeListTab, setActiveListTab] = useState('detected');
  const [lockModalOpen, setLockModalOpen] = useState(false);
  const [locking, setLocking] = useState(false);

  useEffect(() => {
    sessionIdRef.current = activeSession?.id || null;
  }, [activeSession?.id]);

  const clearOverlay = useCallback(() => {
    const canvas = overlayCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
  }, []);

  const drawOverlayBoxes = useCallback((faces = []) => {
    const video = videoRef.current;
    const canvas = overlayCanvasRef.current;
    if (!video || !canvas) return;

    const w = video.clientWidth || 360;
    const h = video.clientHeight || 270;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);

    for (const face of faces) {
      const [nx1, ny1, nx2, ny2] = face.bbox_norm || [0, 0, 0, 0];
      const x1 = nx1 * w;
      const y1 = ny1 * h;
      const bw = Math.max(24, (nx2 - nx1) * w);
      const bh = Math.max(24, (ny2 - ny1) * h);

      let stroke = '#facc15'; // yellow scanning/unknown
      let bg = 'rgba(250, 204, 21, 0.92)';
      let textColor = '#09090b';
      if (face.state === 'present') {
        stroke = '#34d399';
        bg = 'rgba(16, 185, 129, 0.92)';
      } else if (face.state === 'needs_review') {
        stroke = '#38bdf8';
        bg = 'rgba(14, 165, 233, 0.92)';
      } else if (face.state === 'spoof') {
        stroke = '#f43f5e';
        bg = 'rgba(244, 63, 94, 0.94)';
        textColor = '#ffffff';
      }

      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2.5;
      ctx.strokeRect(x1, y1, bw, bh);

      const label = face.label || 'Scanning...';
      ctx.font = '600 12px Inter, system-ui, sans-serif';
      const tw = ctx.measureText(label).width;
      const pillW = Math.min(w - 8, tw + 14);
      const pillX = Math.max(4, Math.min(x1, w - pillW - 4));
      const pillY = Math.max(4, y1 - 24);

      ctx.fillStyle = bg;
      ctx.fillRect(pillX, pillY, pillW, 20);
      ctx.fillStyle = textColor;
      ctx.fillText(label, pillX + 7, pillY + 14);
    }
  }, []);

  const stopCameraStream = useCallback(() => {
    scanningRef.current = false;
    setIsScanning(false);
    setCameraReady(false);
    setFacesInView(0);
    clearOverlay();
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, [clearOverlay]);

  useEffect(() => {
    return () => stopCameraStream();
  }, [stopCameraStream]);

  // Stop camera automatically if user switches class or locks attendance
  useEffect(() => {
    if (activeSession?.teacher_accepted) {
      stopCameraStream();
    }
  }, [activeSession?.teacher_accepted, stopCameraStream]);

  const openCamera = useCallback(async (targetFacing) => {
    setCameraError('');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Camera access requires HTTPS (open via your Vercel https:// link).');
      return false;
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: targetFacing },
          width: { ideal: 640 },
          height: { ideal: 480 },
          frameRate: { ideal: 24, max: 30 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraReady(true);
      return true;
    } catch (err) {
      setCameraError(
        err?.name === 'NotAllowedError'
          ? 'Camera permission denied. Allow camera access in your browser settings.'
          : `Could not open camera: ${err?.message || 'Unknown error'}`
      );
      setCameraReady(false);
      return false;
    }
  }, []);

  const runScanLoop = useCallback(async (sid) => {
    scanningRef.current = true;
    setIsScanning(true);
    setScanError('');

    const capCanvas = captureCanvasRef.current || document.createElement('canvas');
    captureCanvasRef.current = capCanvas;

    while (scanningRef.current && sessionIdRef.current === sid) {
      const video = videoRef.current;
      if (video && video.readyState >= 2 && video.videoWidth > 0) {
        try {
          // Compact 480px frame keeps upload ~20-35KB for fast mobile 4G response
          const scale = Math.min(1, 480 / video.videoWidth);
          const cw = Math.round(video.videoWidth * scale);
          const ch = Math.round(video.videoHeight * scale);
          if (capCanvas.width !== cw || capCanvas.height !== ch) {
            capCanvas.width = cw;
            capCanvas.height = ch;
          }
          const ctx = capCanvas.getContext('2d');
          ctx.drawImage(video, 0, 0, cw, ch);
          const dataUrl = capCanvas.toDataURL('image/jpeg', 0.62);

          const res = await apiRequest(`/api/sessions/${sid}/mobile-scan`, {
            method: 'POST',
            body: JSON.stringify({
              image_b64: dataUrl,
              camera_id: selectedClass?.camera_id || 'MOBILE_CAM',
            }),
          });

          if (!scanningRef.current) break;

          setScanError('');
          setLatencyMs(res.processing_ms ?? null);
          setFacesInView(res.faces?.length ?? 0);
          drawOverlayBoxes(res.faces || []);

          if (onMobileScanSync) {
            onMobileScanSync(res);
          }

          if (res.newly_detected && res.newly_detected.length > 0) {
            const names = res.newly_detected.map((d) => d.student_name).join(', ');
            setLastDetectedToast(`Detected: ${names}`);
            if (typeof navigator !== 'undefined' && navigator.vibrate) {
              navigator.vibrate(40);
            }
            setTimeout(() => setLastDetectedToast(''), 2600);
          }
        } catch (err) {
          if (!scanningRef.current) break;
          setScanError(err?.message || 'Scan request failed. Retrying...');
          clearOverlay();
          await new Promise((r) => setTimeout(r, 1200));
        }
      }
      // Short breather prevents mobile battery drain & server saturation while staying snappy
      await new Promise((r) => setTimeout(r, 320));
    }

    setIsScanning(false);
  }, [selectedClass?.camera_id, drawOverlayBoxes, clearOverlay, onMobileScanSync]);

  const handleStartMobileScan = async () => {
    setStarting(true);
    setCameraError('');
    setScanError('');
    try {
      let sid = activeSession?.id;
      if (!sid || activeSession?.teacher_accepted) {
        const created = await onStartSession();
        sid = created?.session_id || created?.id;
      }
      if (!sid) {
        setScanError('Could not start attendance session.');
        return;
      }
      sessionIdRef.current = sid;

      const camOk = await openCamera(facingMode);
      if (!camOk) return;

      runScanLoop(sid);
    } catch (err) {
      setScanError(err?.message || 'Failed to start mobile scan.');
    } finally {
      setStarting(false);
    }
  };

  const handleStopAndAskLock = async () => {
    stopCameraStream();
    if (activeSession && activeSession.status === 'live' && onStopSession) {
      try {
        await onStopSession();
      } catch {}
    }
    if (activeSession && !activeSession.teacher_accepted) {
      setLockModalOpen(true);
    }
  };

  const handleFlipCamera = async () => {
    const nextFacing = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(nextFacing);
    if (cameraReady || isScanning) {
      await openCamera(nextFacing);
    }
  };

  const handleConfirmLock = async () => {
    setLocking(true);
    try {
      stopCameraStream();
      await onAcceptPeriod();
      setLockModalOpen(false);
    } catch (err) {
      setScanError(err?.message || 'Failed to lock attendance.');
    } finally {
      setLocking(false);
    }
  };

  const presentRecords = records.filter((r) => r.status === 'present' || r.status === 'late');
  const reviewRecords = records.filter((r) => r.status === 'needs_review');
  const undetectedCount = roster.filter((s) => s.status === 'not_detected' || s.status === 'absent').length;
  const isLocked = Boolean(activeSession?.teacher_accepted);

  return (
    <div className="space-y-4 pb-20 sm:pb-6">
      {/* Compact Session Controls (hidden while actively scanning for clean focus) */}
      {!isScanning && !isLocked && (
        <div className="glass-card p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-2.5">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-white truncate">
              {selectedClass?.course_code} &mdash; {selectedClass?.course_name}
            </p>
            <p className="text-[11px] text-zinc-400">
              Mobile AI Scanner &middot; {activeSession ? `Slot ${activeSession.slot_number}` : 'Ready to scan'}
            </p>
          </div>
          {!activeSession && setSlotNumber && (
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <select
                value={slotNumber}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  setSlotNumber(n);
                  setPeriodLabel(`Slot ${n}`);
                }}
                className="input-dark py-2 text-xs w-28"
              >
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <option key={n} value={n}>Slot {n}</option>
                ))}
              </select>
              <input
                value={periodLabel}
                onChange={(e) => setPeriodLabel(e.target.value)}
                placeholder="Period label"
                className="input-dark py-2 text-xs flex-1 sm:w-40"
              />
            </div>
          )}
        </div>
      )}

      {/* Edge-to-edge Mobile Camera Viewfinder */}
      <div className="glass-card overflow-hidden border border-zinc-800">
        <div className="relative bg-black aspect-[4/3] sm:aspect-video w-full overflow-hidden flex items-center justify-center">
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className={`w-full h-full object-cover ${cameraReady ? 'opacity-100' : 'opacity-0'}`}
          />
          <canvas
            ref={overlayCanvasRef}
            className="absolute inset-0 w-full h-full pointer-events-none"
          />

          {/* Top Floating HUD */}
          <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2 pointer-events-none">
            <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold backdrop-blur-md ${
              isScanning
                ? 'bg-emerald-500/85 text-zinc-950'
                : isLocked
                  ? 'bg-indigo-500/85 text-white'
                  : 'bg-zinc-900/80 text-zinc-200 border border-zinc-700'
            }`}>
              <span className={`w-2 h-2 rounded-full ${isScanning ? 'bg-zinc-950 animate-ping' : 'bg-zinc-400'}`} />
              {isScanning
                ? `SCANNING${latencyMs ? ` • ${latencyMs}ms` : ''}`
                : isLocked
                  ? 'PERIOD LOCKED'
                  : 'CAMERA READY'}
            </span>

            <div className="flex items-center gap-1.5">
              {isScanning && (
                <span className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-zinc-950/75 text-cyan-300 backdrop-blur-md border border-cyan-500/30">
                  {facesInView} in view
                </span>
              )}
              <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-zinc-950/75 text-emerald-300 backdrop-blur-md border border-emerald-500/30">
                {presentRecords.length} Present
              </span>
            </div>
          </div>

          {/* Instant Recognition Toast */}
          {lastDetectedToast && (
            <div className="absolute bottom-14 left-3 right-3 flex justify-center pointer-events-none">
              <div className="px-3.5 py-1.5 rounded-full bg-emerald-500 text-zinc-950 text-xs font-bold shadow-lg flex items-center gap-1.5 animate-bounce">
                <Sparkles className="w-3.5 h-3.5" />
                {lastDetectedToast}
              </div>
            </div>
          )}

          {/* Idle State Placeholder */}
          {!cameraReady && (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center space-y-3">
              <div className="w-14 h-14 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center">
                <Camera className="w-7 h-7 text-indigo-400" />
              </div>
              <div className="space-y-1 max-w-xs">
                <p className="text-sm font-semibold text-white">
                  {isLocked ? 'Attendance Locked for This Period' : 'Point Phone Camera at Students'}
                </p>
                <p className="text-xs text-zinc-400">
                  {isLocked
                    ? `${presentRecords.length} students marked present. Start a new slot anytime.`
                    : 'Auto-detects multiple students in real time and prompts you to lock attendance.'}
                </p>
              </div>
            </div>
          )}

          {/* Camera Flip Floating Button */}
          {cameraReady && (
            <button
              type="button"
              onClick={handleFlipCamera}
              aria-label="Switch Camera"
              className="absolute bottom-3 right-3 p-2.5 rounded-full bg-zinc-950/80 text-white border border-zinc-700 backdrop-blur-md active:scale-95"
            >
              <SwitchCamera className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Clean Action Strip directly below viewfinder */}
        <div className="p-3 bg-surface/90 border-t border-zinc-800 flex items-center gap-2.5">
          {!isScanning ? (
            <button
              type="button"
              disabled={starting}
              onClick={handleStartMobileScan}
              className="btn-primary flex-1 justify-center py-3 text-sm font-semibold min-h-[46px]"
            >
              <Play className="w-4 h-4 fill-current" />
              {starting
                ? 'Opening Camera...'
                : activeSession && !isLocked
                  ? 'Resume Live Scan'
                  : 'Start Live AI Scan'}
            </button>
          ) : (
            <button
              type="button"
              onClick={handleStopAndAskLock}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-rose-500 hover:bg-rose-600 text-white text-sm font-semibold min-h-[46px] transition-all active:scale-[0.99]"
            >
              <Square className="w-4 h-4 fill-current" />
              Stop &amp; Lock ({presentRecords.length})
            </button>
          )}

          {activeSession && !isLocked && !isScanning && (
            <button
              type="button"
              onClick={() => setLockModalOpen(true)}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-3 rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-sm font-semibold min-h-[46px]"
            >
              <Lock className="w-4 h-4" />
              Lock
            </button>
          )}
        </div>

        {(cameraError || scanError) && (
          <div className="px-3.5 py-2.5 bg-rose-950/50 border-t border-rose-500/30 text-xs text-rose-200 flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{cameraError || scanError}</span>
          </div>
        )}
      </div>

      {/* Clean Tabbed Student List (Detected | Roster | Review) */}
      <div className="glass-card overflow-hidden">
        <div className="grid grid-cols-3 border-b border-zinc-800 bg-elevated/60 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setActiveListTab('detected')}
            className={`py-3 flex items-center justify-center gap-1.5 border-b-2 transition-colors ${
              activeListTab === 'detected'
                ? 'border-emerald-400 text-emerald-300 bg-emerald-500/5'
                : 'border-transparent text-zinc-400'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            Detected ({presentRecords.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveListTab('roster')}
            className={`py-3 flex items-center justify-center gap-1.5 border-b-2 transition-colors ${
              activeListTab === 'roster'
                ? 'border-indigo-400 text-indigo-300 bg-indigo-500/5'
                : 'border-transparent text-zinc-400'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            Roster ({roster.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveListTab('review')}
            className={`py-3 flex items-center justify-center gap-1.5 border-b-2 transition-colors ${
              activeListTab === 'review'
                ? 'border-amber-400 text-amber-300 bg-amber-500/5'
                : 'border-transparent text-zinc-400'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            Review ({reviewRecords.length})
          </button>
        </div>

        <div className="p-3.5 max-h-96 overflow-y-auto divide-y divide-zinc-800/70">
          {activeListTab === 'detected' && (
            presentRecords.length === 0 ? (
              <p className="text-xs text-zinc-500 py-8 text-center">
                {isScanning
                  ? 'Scanning faces... Detected students will appear here instantly.'
                  : 'Tap "Start Live AI Scan" and point your camera at students.'}
              </p>
            ) : (
              presentRecords.map((item) => (
                <div key={item.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white truncate flex items-center gap-2">
                      <span className={`w-2 h-2 rounded-full shrink-0 ${item.in_frame && isScanning ? 'bg-emerald-400 animate-pulse' : 'bg-emerald-500/60'}`} />
                      {item.student_name}
                    </p>
                    <p className="text-xs text-zinc-400 font-mono">
                      {item.identifier_code} &middot; {Math.round((item.confidence_score || 0) * 100)}% &middot; {fmtTime(item.check_in_time)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {item.presence_seconds > 0 && (
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-cyan-500/10 text-cyan-300 font-mono text-[11px]">
                        <Clock className="w-3 h-3" />
                        {fmtDur(item.presence_seconds)}
                      </span>
                    )}
                    <span className="px-2 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 text-[11px] font-semibold">
                      Present
                    </span>
                  </div>
                </div>
              ))
            )
          )}

          {activeListTab === 'roster' && (
            roster.length === 0 ? (
              <p className="text-xs text-zinc-500 py-8 text-center">Start a scan to load the class roster.</p>
            ) : (
              roster.map((stu) => (
                <div key={stu.student_id} className="py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-white truncate">{stu.student_name}</p>
                    <p className="text-xs text-zinc-500 font-mono">
                      {stu.identifier_code} &middot; {(stu.status || 'not_detected').replace(/_/g, ' ')}
                    </p>
                  </div>
                  <div className="flex gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={isLocked}
                      onClick={() => onManualMark(stu.student_id, 'present')}
                      className={`w-10 h-9 rounded-lg text-xs font-bold transition-colors ${
                        stu.status === 'present'
                          ? 'bg-emerald-500 text-zinc-950'
                          : 'bg-elevated text-zinc-300 border border-zinc-700'
                      }`}
                    >
                      P
                    </button>
                    <button
                      type="button"
                      disabled={isLocked}
                      onClick={() => onManualMark(stu.student_id, 'absent')}
                      className={`w-10 h-9 rounded-lg text-xs font-bold transition-colors ${
                        stu.status === 'absent'
                          ? 'bg-rose-500 text-white'
                          : 'bg-elevated text-zinc-300 border border-zinc-700'
                      }`}
                    >
                      A
                    </button>
                  </div>
                </div>
              ))
            )
          )}

          {activeListTab === 'review' && (
            reviewRecords.length === 0 ? (
              <p className="text-xs text-zinc-500 py-8 text-center">No borderline faces waiting for review.</p>
            ) : (
              reviewRecords.map((item) => (
                <div key={item.id} className="py-3 space-y-2.5">
                  <div className="flex items-center gap-3">
                    {item.snapshot_b64 && (
                      <img
                        src={`data:image/jpeg;base64,${item.snapshot_b64}`}
                        alt="Face crop"
                        className="w-12 h-12 rounded-xl object-cover border border-zinc-700"
                      />
                    )}
                    <div>
                      <p className="text-sm font-semibold text-white">{item.student_name}</p>
                      <p className="text-xs text-zinc-400">
                        {item.identifier_code} &middot; {Math.round((item.confidence_score || 0) * 100)}% match
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => onResolveRecord(item.id, 'present')}
                      className="py-2 rounded-xl bg-emerald-500/20 text-emerald-300 text-xs font-semibold"
                    >
                      Approve Present
                    </button>
                    <button
                      type="button"
                      onClick={() => onResolveRecord(item.id, 'absent')}
                      className="py-2 rounded-xl bg-rose-500/15 text-rose-300 text-xs font-semibold"
                    >
                      Mark Absent
                    </button>
                  </div>
                </div>
              ))
            )
          )}
        </div>
      </div>

      {/* Mobile Sticky Bottom Lock Bar */}
      {activeSession && !isLocked && presentRecords.length > 0 && (
        <div className="fixed bottom-0 left-0 right-0 z-30 p-3 bg-zinc-950/95 border-t border-zinc-800 backdrop-blur-md sm:static sm:p-0 sm:bg-transparent sm:border-0">
          <button
            type="button"
            onClick={handleStopAndAskLock}
            className="w-full py-3.5 px-4 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-500 text-zinc-950 font-bold text-sm shadow-lg shadow-emerald-500/20 flex items-center justify-center gap-2 active:scale-[0.99]"
          >
            <Lock className="w-4 h-4" />
            Lock Attendance ({presentRecords.length} Present &middot; {undetectedCount} Absent)
          </button>
        </div>
      )}

      {/* Confirm & Lock Attendance Bottom Sheet Modal */}
      {lockModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-md bg-zinc-950 border border-zinc-800 rounded-t-3xl sm:rounded-2xl p-5 space-y-4 max-h-[88vh] flex flex-col">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <Lock className="w-4 h-4 text-emerald-400" />
                  Lock Period Attendance?
                </h3>
                <p className="text-xs text-zinc-400">
                  {selectedClass?.course_code} &middot; Slot {activeSession?.slot_number || slotNumber}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLockModalOpen(false)}
                className="p-2 rounded-xl bg-zinc-900 text-zinc-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Summary KPI Strip */}
            <div className="grid grid-cols-3 gap-2.5 text-center">
              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25">
                <p className="text-xl font-bold text-emerald-400">{presentRecords.length}</p>
                <p className="text-[11px] text-zinc-400">Present</p>
              </div>
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25">
                <p className="text-xl font-bold text-rose-400">{undetectedCount}</p>
                <p className="text-[11px] text-zinc-400">Auto-Absent</p>
              </div>
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25">
                <p className="text-xl font-bold text-amber-400">{reviewRecords.length}</p>
                <p className="text-[11px] text-zinc-400">Review</p>
              </div>
            </div>

            {/* Resolve pending reviews inline before locking */}
            {reviewRecords.length > 0 && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-2.5">
                <p className="text-xs font-semibold text-amber-300">
                  Approve or reject {reviewRecords.length} borderline face(s) before locking:
                </p>
                {reviewRecords.map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-white truncate">{item.student_name}</span>
                    <div className="flex gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onResolveRecord(item.id, 'present')}
                        className="px-2.5 py-1 rounded-lg bg-emerald-500/25 text-emerald-300 font-semibold"
                      >
                        Present
                      </button>
                      <button
                        type="button"
                        onClick={() => onResolveRecord(item.id, 'absent')}
                        className="px-2.5 py-1 rounded-lg bg-rose-500/20 text-rose-300 font-semibold"
                      >
                        Absent
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Detected Student List */}
            <div className="flex-1 overflow-y-auto space-y-1.5 border border-zinc-800/80 rounded-xl p-3 bg-zinc-900/50">
              <p className="text-[11px] uppercase tracking-wider text-zinc-500 font-semibold mb-1.5">
                Students Seen by AI ({presentRecords.length})
              </p>
              {presentRecords.length === 0 ? (
                <p className="text-xs text-zinc-500 py-4 text-center">No students detected yet.</p>
              ) : (
                presentRecords.map((item) => (
                  <div key={item.id} className="flex items-center justify-between text-xs py-1.5 border-b border-zinc-800/60 last:border-0">
                    <div>
                      <span className="text-white font-medium">{item.student_name}</span>
                      <span className="text-zinc-500 font-mono ml-2">{item.identifier_code}</span>
                    </div>
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  </div>
                ))
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => { setLockModalOpen(false); handleStartMobileScan(); }}
                className="btn-ghost justify-center py-3 text-xs font-semibold"
              >
                Scan More
              </button>
              <button
                type="button"
                disabled={locking || reviewRecords.length > 0}
                onClick={handleConfirmLock}
                className="btn-primary justify-center py-3 text-xs font-bold disabled:opacity-40"
              >
                <Lock className="w-4 h-4" />
                {locking ? 'Locking...' : 'Confirm & Lock'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
