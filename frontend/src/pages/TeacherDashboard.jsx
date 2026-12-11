import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  LayoutDashboard, ClipboardCheck, ScanFace, UserPlus, FileText, Clock, CheckCircle2,
  MessageSquare, Users, AlertCircle
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest, WS_BASE } from '../lib/api';
import DashboardShell from '../components/DashboardShell';
import LiveCameraFeed from '../components/LiveCameraFeed';
import AttendanceChart from '../components/AttendanceChart';
import ReportPreviewModal from '../components/ReportPreviewModal';
import FaceEnrollModal from '../components/FaceEnrollModal';

function formatTimeShort(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function formatDurShort(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}m ${String(r).padStart(2, '0')}s`;
}

export default function TeacherDashboard() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState('overview');

  const [classes, setClasses] = useState([]);
  const [selectedClass, setSelectedClass] = useState(null);
  const [overviewData, setOverviewData] = useState({ session_trend: [], total_sessions: 0, pending_reviews: 0, pending_enquiries: 0 });
  const [classSessions, setClassSessions] = useState([]);
  const [classStudents, setClassStudents] = useState([]);
  const [enquiries, setEnquiries] = useState([]);
  const [myRequests, setMyRequests] = useState([]);

  const [activeSession, setActiveSession] = useState(null);
  const [sessionRecords, setSessionRecords] = useState([]);
  const [sessionRoster, setSessionRoster] = useState([]);
  const [slotNumber, setSlotNumber] = useState(1);
  const [periodLabel, setPeriodLabel] = useState('Slot 1 (09:00 - 10:00)');
  const [wsConnected, setWsConnected] = useState(false);
  const [spoofCount, setSpoofCount] = useState(0);
  const wsRef = useRef(null);

  const [inspectedSession, setInspectedSession] = useState(null);
  const [inspectedData, setInspectedData] = useState(null);

  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [enrollModalOpen, setEnrollModalOpen] = useState(false);
  const [reqForm, setReqForm] = useState({
    full_name: '', email: '', identifier_code: '', department: 'Data Science',
    designation: 'B.E. Data Science - 5th Sem', phone: '', target_class_id: '',
  });
  const [reqMessage, setReqMessage] = useState(null);

  const loadCoreData = useCallback(async () => {
    try {
      const [clsList, ov, enqList, reqList] = await Promise.all([
        apiRequest('/api/classes/my-classes'),
        apiRequest('/api/analytics/teacher/overview'),
        apiRequest('/api/enquiries/my'),
        apiRequest('/api/students/my-requests'),
      ]);
      setClasses(clsList);
      setOverviewData(ov);
      setEnquiries(enqList);
      setMyRequests(reqList);
      setSelectedClass((prev) => prev || clsList[0] || null);
      if (clsList[0]) {
        setReqForm((f) => ({ ...f, target_class_id: f.target_class_id || clsList[0].id }));
      }
    } catch (err) {
      console.error('Failed loading teacher data:', err);
    }
  }, []);

  const loadClassDetails = useCallback(async (classId) => {
    if (!classId) return;
    try {
      const [sessList, stuList] = await Promise.all([
        apiRequest(`/api/sessions/class/${classId}`),
        apiRequest(`/api/classes/${classId}/students`),
      ]);
      setClassSessions(sessList);
      setClassStudents(stuList);

      const ongoing = sessList.find((s) => s.status === 'live' || !s.teacher_accepted);
      if (ongoing) {
        const detail = await apiRequest(`/api/sessions/${ongoing.id}/records`);
        setActiveSession(detail.session);
        setSessionRecords(detail.records);
        setSessionRoster(detail.roster);
      } else {
        setActiveSession(null);
        setSessionRecords([]);
        setSessionRoster([]);
      }
    } catch (err) {
      console.error('Failed loading class details:', err);
    }
  }, []);

  useEffect(() => {
    loadCoreData();
  }, [loadCoreData]);

  useEffect(() => {
    if (selectedClass?.id) loadClassDetails(selectedClass.id);
  }, [selectedClass?.id, loadClassDetails]);

  useEffect(() => {
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    setWsConnected(false);
    if (!activeSession || activeSession.status !== 'live') return;

    const ws = new WebSocket(`${WS_BASE}/ws/sessions/${activeSession.id}`);
    wsRef.current = ws;
    ws.onopen = () => setWsConnected(true);
    ws.onclose = () => setWsConnected(false);
    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.event === 'spoof_blocked') {
          setSpoofCount((c) => c + 1);
        } else if (msg.event === 'attendance_detected') {
          setSessionRecords((prev) => {
            if (prev.some((r) => r.id === msg.record_id || r.student_id === msg.student_id)) return prev;
            return [{ ...msg, id: msg.record_id || msg.id }, ...prev];
          });
          apiRequest(`/api/sessions/${activeSession.id}/records`)
            .then((d) => { setSessionRecords(d.records); setSessionRoster(d.roster); })
            .catch(() => {});
        } else if (msg.event === 'presence_update') {
          setSessionRecords((prev) =>
            prev.map((r) =>
              r.student_id === msg.student_id
                ? {
                    ...r,
                    in_frame: msg.in_frame,
                    last_seen_time: msg.last_seen_time,
                    presence_seconds: msg.presence_seconds,
                    presence_intervals: msg.presence_intervals,
                  }
                : r
            )
          );
          setSessionRoster((prev) =>
            prev.map((s) =>
              s.student_id === msg.student_id
                ? {
                    ...s,
                    in_frame: msg.in_frame,
                    last_seen_time: msg.last_seen_time,
                    presence_seconds: msg.presence_seconds,
                    presence_intervals: msg.presence_intervals,
                  }
                : s
            )
          );
        }
      } catch {}
    };
    return () => ws.close();
  }, [activeSession?.id, activeSession?.status]);

  const handleStartSession = async () => {
    if (!selectedClass) return null;
    setSpoofCount(0);
    const res = await apiRequest('/api/sessions/start', {
      method: 'POST',
      body: JSON.stringify({ class_id: selectedClass.id, period_label: periodLabel, slot_number: slotNumber }),
    });
    const detail = await apiRequest(`/api/sessions/${res.session_id}/records`);
    setActiveSession(detail.session);
    setSessionRecords(detail.records);
    setSessionRoster(detail.roster);
    await loadClassDetails(selectedClass.id);
    return res;
  };

  const handleMobileScanSync = useCallback((scanRes) => {
    if (scanRes?.session) setActiveSession(scanRes.session);
    if (Array.isArray(scanRes?.records)) setSessionRecords(scanRes.records);
    if (Array.isArray(scanRes?.roster)) setSessionRoster(scanRes.roster);
    if (scanRes?.spoofs_in_frame > 0) {
      setSpoofCount((c) => c + scanRes.spoofs_in_frame);
    }
  }, []);

  const handleStopSession = async () => {
    if (!activeSession) return;
    await apiRequest(`/api/sessions/${activeSession.id}/stop`, { method: 'POST' });
    const detail = await apiRequest(`/api/sessions/${activeSession.id}/records`);
    setActiveSession(detail.session);
    setSessionRecords(detail.records);
    setSessionRoster(detail.roster);
  };

  const handleResolveRecord = async (recordId, nextStatus) => {
    if (!activeSession) return;
    await apiRequest(`/api/sessions/${activeSession.id}/records/${recordId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: nextStatus, reason: 'Teacher verified review queue' }),
    });
    const detail = await apiRequest(`/api/sessions/${activeSession.id}/records`);
    setSessionRecords(detail.records);
    setSessionRoster(detail.roster);
    await loadCoreData();
  };

  const handleManualMark = async (studentId, nextStatus, targetSessId = null) => {
    const sid = targetSessId || activeSession?.id;
    if (!sid) return;
    await apiRequest(`/api/sessions/${sid}/mark-manual`, {
      method: 'POST',
      body: JSON.stringify({ student_id: studentId, status: nextStatus, reason: 'Teacher manual marking' }),
    });
    const detail = await apiRequest(`/api/sessions/${sid}/records`);
    if (targetSessId) setInspectedData(detail);
    else { setSessionRecords(detail.records); setSessionRoster(detail.roster); }
    if (selectedClass?.id) loadClassDetails(selectedClass.id);
  };

  const handleAcceptPeriod = async () => {
    if (!activeSession) return;
    await apiRequest(`/api/sessions/${activeSession.id}/accept`, {
      method: 'POST',
      body: JSON.stringify({ teacher_notes: 'Verified and locked by faculty.' }),
    });
    const detail = await apiRequest(`/api/sessions/${activeSession.id}/records`);
    setActiveSession(detail.session);
    setSessionRecords(detail.records);
    setSessionRoster(detail.roster);
    await loadCoreData();
    if (selectedClass?.id) {
      const sessList = await apiRequest(`/api/sessions/class/${selectedClass.id}`);
      setClassSessions(sessList);
    }
  };

  const handleInspectSession = async (sessionId) => {
    setInspectedSession(sessionId);
    const detail = await apiRequest(`/api/sessions/${sessionId}/records`);
    setInspectedData(detail);
  };

  const handleResolveEnquiry = async (enquiryId, approve) => {
    await apiRequest(`/api/enquiries/${enquiryId}/resolve`, {
      method: 'POST',
      body: JSON.stringify({
        approve,
        teacher_remark: approve ? 'Verified attendance claim and marked present.' : 'Unable to verify presence for this period.',
      }),
    });
    await loadCoreData();
    if (selectedClass?.id) await loadClassDetails(selectedClass.id);
  };

  const handleSubmitStudentRequest = async (e) => {
    e.preventDefault();
    setReqMessage(null);
    try {
      const res = await apiRequest('/api/students/add', {
        method: 'POST',
        body: JSON.stringify({ ...reqForm, target_class_id: reqForm.target_class_id || selectedClass?.id || null }),
      });
      setReqMessage({ ok: true, text: res.message });
      setReqForm((f) => ({ ...f, full_name: '', email: '', identifier_code: '', phone: '' }));
      await loadCoreData();
    } catch (err) {
      setReqMessage({ ok: false, text: err.message });
    }
  };

  const pendingEnquiryCount = enquiries.filter((e) => e.status === 'pending').length;

  const navItems = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'attendance', label: 'Attendance', icon: ClipboardCheck, badge: pendingEnquiryCount },
    { id: 'live', label: 'Live AI Cam', icon: ScanFace },
    { id: 'request', label: 'Request Student', icon: UserPlus },
  ];

  const tabMeta = {
    overview: { title: 'Teacher Overview', sub: `Assigned courses & analytics for ${user?.full_name}` },
    attendance: { title: 'Attendance Records & Reports', sub: 'Period logs, time-in-frame history, manual overrides & PDF report preview' },
    live: { title: 'Live AI Camera', sub: 'Fast mobile phone scanning or desktop CCTV monitoring with 1-tap attendance lock' },
    request: { title: 'Request New Student', sub: 'Submit student additions for Admin approval & track request status' },
  };

  return (
    <DashboardShell
      navItems={navItems}
      activeTab={activeTab}
      setActiveTab={setActiveTab}
      pageTitle={tabMeta[activeTab].title}
      pageSubtitle={tabMeta[activeTab].sub}
    >
      {/* Mobile-friendly horizontally scrollable class selector */}
      {activeTab !== 'request' && classes.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <div className="flex gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible">
            {classes.map((cls) => {
              const active = selectedClass?.id === cls.id;
              return (
                <button
                  key={cls.id}
                  onClick={() => { setSelectedClass(cls); setInspectedSession(null); setInspectedData(null); }}
                  className={`shrink-0 px-3.5 py-2 rounded-xl border text-left transition-all ${
                    active ? 'bg-indigo-500/15 border-indigo-500/50 text-white' : 'bg-surface border-zinc-800 text-zinc-400 hover:border-zinc-700'
                  }`}
                >
                  <span className="text-[11px] font-mono text-cyan-400 block">
                    {cls.course_code} ({cls.slot_type || 'Theory'}) &middot; {cls.camera_id}
                  </span>
                  <span className="text-xs sm:text-sm font-medium whitespace-nowrap">{cls.course_name}</span>
                </button>
              );
            })}
          </div>
          {selectedClass && activeTab !== 'live' && (
            <button onClick={() => setReportModalOpen(true)} className="btn-ghost text-xs shrink-0 self-start sm:self-auto">
              <FileText className="w-4 h-4 text-cyan-400" /> Monthly PDF Preview &amp; Export
            </button>
          )}
        </div>
      )}

      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="glass-card p-4 sm:p-5"><p className="text-xs text-zinc-400">Assigned Classes</p><p className="text-2xl sm:text-3xl font-bold text-white mt-1.5">{classes.length}</p><p className="text-[11px] text-zinc-500 mt-1">Theory &amp; Practical</p></div>
            <div className="glass-card p-4 sm:p-5"><p className="text-xs text-zinc-400">Periods Conducted</p><p className="text-2xl sm:text-3xl font-bold text-cyan-400 mt-1.5">{overviewData.total_sessions}</p><p className="text-[11px] text-zinc-500 mt-1">Logged in PostgreSQL</p></div>
            <div className="glass-card p-4 sm:p-5"><p className="text-xs text-zinc-400">Pending Reviews</p><p className="text-2xl sm:text-3xl font-bold text-amber-400 mt-1.5">{overviewData.pending_reviews}</p><p className="text-[11px] text-zinc-500 mt-1">Borderline queue</p></div>
            <div className="glass-card p-4 sm:p-5"><p className="text-xs text-zinc-400">Enquiries</p><p className="text-2xl sm:text-3xl font-bold text-indigo-400 mt-1.5">{pendingEnquiryCount}</p><p className="text-[11px] text-zinc-500 mt-1">Awaiting review</p></div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7">
              <AttendanceChart data={overviewData.session_trend} title="Recent Class Attendance Consistency (%)" subtitle="Across your conducted periods" />
            </div>
            <div className="lg:col-span-5 glass-card p-5 space-y-4">
              <h3 className="text-sm font-semibold text-zinc-200">Your Assigned Class Schedule</h3>
              <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
                {classes.map((cls) => (
                  <div key={cls.id} className="p-4 rounded-xl bg-elevated border border-zinc-800 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono text-cyan-400">{cls.course_code} &middot; {cls.slot_type}</span>
                      <span className="text-xs text-zinc-400">{cls.room_number} &middot; {cls.camera_id}</span>
                    </div>
                    <p className="text-sm font-semibold text-white">{cls.course_name}</p>
                    <p className="text-xs text-zinc-400 flex items-center gap-1.5"><Clock className="w-3.5 h-3.5" /> {cls.schedule_label}</p>
                    <div className="pt-2 flex items-center justify-between text-xs">
                      <span className="text-zinc-500">{cls.semester} &middot; {cls.enrolled_students} enrolled</span>
                      <button onClick={() => { setSelectedClass(cls); setActiveTab('live'); }} className="text-indigo-400 hover:text-indigo-300 font-medium">
                        Open Live AI Cam &rarr;
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'attendance' && (
        <div className="space-y-6">
          <div className="glass-card p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-white flex items-center gap-2">
                  <Users className="w-4 h-4 text-cyan-400" />
                  Student Attendance Roster &mdash; {selectedClass?.course_code} ({selectedClass?.slot_type})
                </h3>
                <p className="text-xs text-zinc-400">Live percentage calculation &amp; biometric face enrollment status</p>
              </div>
              <button onClick={() => setReportModalOpen(true)} className="btn-primary text-xs">
                <FileText className="w-4 h-4" /> Preview &amp; Download Monthly PDF
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs uppercase text-zinc-500 border-b border-zinc-800">
                  <tr><th className="py-3">USN</th><th className="py-3">Student Name</th><th className="py-3">Biometric Face</th><th className="py-3 text-center">Attended / Total</th><th className="py-3 text-right">Attendance %</th></tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {classStudents.map((stu) => (
                    <tr key={stu.id} className="hover:bg-elevated/40">
                      <td className="py-3 font-mono text-xs text-cyan-400">{stu.identifier_code}</td>
                      <td className="py-3 font-medium text-white">{stu.full_name}</td>
                      <td className="py-3 text-xs">{stu.face_enrolled ? <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400">Enrolled ({stu.enrolled_angles})</span> : <span className="px-2 py-0.5 rounded bg-zinc-800 text-zinc-400">Not Enrolled</span>}</td>
                      <td className="py-3 text-center text-zinc-300">{stu.classes_attended} / {stu.total_sessions}</td>
                      <td className="py-3 text-right"><span className={`font-semibold ${stu.attendance_percentage >= 75 ? 'text-emerald-400' : 'text-rose-400'}`}>{stu.attendance_percentage}%</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-6 glass-card p-5 space-y-3">
              <h3 className="text-sm font-semibold text-zinc-200">Conducted Periods ({classSessions.length})</h3>
              <div className="space-y-2.5 max-h-80 overflow-y-auto">
                {classSessions.map((s) => (
                  <button key={s.id} onClick={() => handleInspectSession(s.id)} className={`w-full text-left p-3.5 rounded-xl border transition-all ${inspectedSession === s.id ? 'bg-indigo-500/10 border-indigo-500/50' : 'bg-elevated/70 border-zinc-800 hover:border-zinc-700'}`}>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono text-cyan-400">{s.session_date} &middot; Slot {s.slot_number}</span>
                      <span className={`px-2 py-0.5 rounded ${s.teacher_accepted ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-400'}`}>{s.teacher_accepted ? 'Accepted' : s.status}</span>
                    </div>
                    <p className="text-sm font-medium text-white mt-1">{s.period_label}</p>
                    <p className="text-xs text-zinc-400 mt-0.5">Present: {s.present_count} &middot; Absent: {s.absent_count} &middot; Review: {s.review_count}</p>
                  </button>
                ))}
              </div>
            </div>

            <div className="lg:col-span-6 glass-card p-5 space-y-3">
              <h3 className="text-sm font-semibold text-zinc-200">Period Presence &amp; Manual Correction</h3>
              {!inspectedData ? (
                <p className="text-xs text-zinc-500 py-10 text-center">Click any conducted period on the left to inspect frame duration or correct attendance.</p>
              ) : (
                <div className="space-y-2.5 max-h-80 overflow-y-auto">
                  <p className="text-xs text-zinc-400">Editing: <strong className="text-white">{inspectedData.session.session_date} (Slot {inspectedData.session.slot_number})</strong></p>
                  {inspectedData.roster.map((row) => (
                    <div key={row.student_id} className="p-3 rounded-xl bg-elevated border border-zinc-800 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-medium text-white">{row.student_name}</p>
                        <p className="text-zinc-500">
                          {row.identifier_code} &middot; {row.status}
                          {row.presence_seconds > 0 && (
                            <span className="ml-1.5 text-cyan-400 font-mono">
                              &middot; {formatDurShort(row.presence_seconds)} ({formatTimeShort(row.check_in_time)} &rarr; {formatTimeShort(row.last_seen_time)})
                            </span>
                          )}
                        </p>
                      </div>
                      <div className="flex gap-1.5 shrink-0">
                        <button onClick={() => handleManualMark(row.student_id, 'present', inspectedData.session.id)} className={`px-2.5 py-1 rounded-lg ${row.status === 'present' ? 'bg-emerald-500 text-white' : 'bg-surface text-zinc-300'}`}>Present</button>
                        <button onClick={() => handleManualMark(row.student_id, 'absent', inspectedData.session.id)} className={`px-2.5 py-1 rounded-lg ${row.status === 'absent' ? 'bg-rose-500 text-white' : 'bg-surface text-zinc-300'}`}>Absent</button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="glass-card p-5 sm:p-6 space-y-4">
            <h3 className="text-base font-semibold text-white flex items-center gap-2"><MessageSquare className="w-4 h-4 text-indigo-400" /> Student Attendance Enquiries ({enquiries.length})</h3>
            {enquiries.length === 0 ? (
              <p className="text-xs text-zinc-500 py-4">No attendance enquiries submitted by students yet.</p>
            ) : (
              <div className="space-y-3">
                {enquiries.map((enq) => (
                  <div key={enq.id} className="p-4 rounded-xl bg-elevated border border-zinc-800 flex flex-wrap items-center justify-between gap-4">
                    <div className="space-y-1">
                      <p className="text-sm font-medium text-white">{enq.student_name} <span className="text-xs font-mono text-cyan-400">({enq.student_usn})</span></p>
                      <p className="text-xs text-zinc-400">{enq.course_code} &middot; {enq.session_date} &middot; {enq.period_label}</p>
                      <p className="text-xs text-zinc-300 bg-surface px-3 py-2 rounded-lg border border-zinc-800/80">&ldquo;{enq.reason}&rdquo;</p>
                    </div>
                    {enq.status === 'pending' ? (
                      <div className="flex gap-2">
                        <button onClick={() => handleResolveEnquiry(enq.id, true)} className="px-3.5 py-2 rounded-xl bg-emerald-500/20 text-emerald-300 text-xs font-medium hover:bg-emerald-500/30">Approve &amp; Mark Present</button>
                        <button onClick={() => handleResolveEnquiry(enq.id, false)} className="px-3.5 py-2 rounded-xl bg-rose-500/15 text-rose-300 text-xs font-medium hover:bg-rose-500/25">Reject</button>
                      </div>
                    ) : (
                      <span className={`px-3 py-1 rounded-lg text-xs font-medium ${enq.status === 'approved' ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400'}`}>{enq.status.toUpperCase()}</span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'live' && selectedClass && (
        <LiveCameraFeed
          selectedClass={selectedClass}
          activeSession={activeSession}
          records={sessionRecords}
          roster={sessionRoster}
          wsConnected={wsConnected}
          spoofCount={spoofCount}
          onStartSession={handleStartSession}
          onStopSession={handleStopSession}
          onResolveRecord={handleResolveRecord}
          onManualMark={(stuId, st) => handleManualMark(stuId, st)}
          onAcceptPeriod={handleAcceptPeriod}
          onOpenEnroll={() => setEnrollModalOpen(true)}
          onMobileScanSync={handleMobileScanSync}
          periodLabel={periodLabel}
          setPeriodLabel={setPeriodLabel}
          slotNumber={slotNumber}
          setSlotNumber={setSlotNumber}
        />
      )}

      {activeTab === 'request' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 glass-card p-6 space-y-4">
            <h3 className="text-base font-semibold text-white">Submit New Student Request</h3>
            <p className="text-xs text-zinc-400">Requests submitted by faculty go to the Administrator Approval Queue.</p>
            <form onSubmit={handleSubmitStudentRequest} className="space-y-3.5">
              <input required placeholder="Student Full Name" value={reqForm.full_name} onChange={(e) => setReqForm({ ...reqForm, full_name: e.target.value })} className="input-dark" />
              <input required type="email" placeholder="Student Campus Email" value={reqForm.email} onChange={(e) => setReqForm({ ...reqForm, email: e.target.value })} className="input-dark" />
              <div className="grid grid-cols-2 gap-3">
                <input required placeholder="USN / Roll No." value={reqForm.identifier_code} onChange={(e) => setReqForm({ ...reqForm, identifier_code: e.target.value })} className="input-dark" />
                <input placeholder="Phone Number" value={reqForm.phone} onChange={(e) => setReqForm({ ...reqForm, phone: e.target.value })} className="input-dark" />
              </div>
              <input required placeholder="Department" value={reqForm.department} onChange={(e) => setReqForm({ ...reqForm, department: e.target.value })} className="input-dark" />
              <select value={reqForm.target_class_id} onChange={(e) => setReqForm({ ...reqForm, target_class_id: e.target.value })} className="input-dark">
                {classes.map((c) => <option key={c.id} value={c.id}>{c.course_code} ({c.slot_type}) &mdash; {c.course_name}</option>)}
              </select>
              {reqMessage && (
                <div className={`p-3 rounded-xl text-xs flex items-center gap-2 border ${reqMessage.ok ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' : 'bg-rose-500/10 border-rose-500/30 text-rose-300'}`}>
                  {reqMessage.ok ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
                  {reqMessage.text}
                </div>
              )}
              <button type="submit" className="btn-primary w-full"><UserPlus className="w-4 h-4" /> Submit Request to Admin</button>
            </form>
          </div>

          <div className="lg:col-span-7 glass-card p-6 space-y-4">
            <h3 className="text-base font-semibold text-white">Your Submitted Student Requests ({myRequests.length})</h3>
            {myRequests.length === 0 ? (
              <p className="text-xs text-zinc-500 py-10 text-center">No student requests submitted yet.</p>
            ) : (
              <div className="space-y-3">
                {myRequests.map((r) => (
                  <div key={r.id} className="p-4 rounded-xl bg-elevated border border-zinc-800 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium text-white">{r.full_name} <span className="text-xs font-mono text-cyan-400">({r.identifier_code})</span></p>
                      <p className="text-xs text-zinc-400">{r.email} &middot; Class: {r.course_code}</p>
                    </div>
                    <span className={`px-2.5 py-1 rounded-lg text-xs font-medium ${r.status === 'approved' ? 'bg-emerald-500/15 text-emerald-400' : r.status === 'rejected' ? 'bg-rose-500/15 text-rose-400' : 'bg-amber-500/15 text-amber-400'}`}>
                      {r.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <ReportPreviewModal open={reportModalOpen} onClose={() => setReportModalOpen(false)} classId={selectedClass?.id} />
      <FaceEnrollModal open={enrollModalOpen} onClose={() => setEnrollModalOpen(false)} students={classStudents} cameraId={selectedClass?.camera_id || 'CAM_101'} onEnrolled={() => selectedClass?.id && loadClassDetails(selectedClass.id)} />
    </DashboardShell>
  );
}
 