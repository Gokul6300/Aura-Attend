import React, { useEffect, useState, useCallback } from 'react';
import {
  BarChart3, Camera, CalendarDays, Users, UserCheck, ShieldAlert,
  Check, X, UserPlus, BookPlus, Image as ImageIcon, ScanFace, FileText, RefreshCw, Radio
} from 'lucide-react';
import { apiRequest, AI_WORKER_BASE } from '../lib/api';
import DashboardShell from '../components/DashboardShell';
import AttendanceChart from '../components/AttendanceChart';
import UserAvatar from '../components/UserAvatar';
import EditPhotoModal from '../components/EditPhotoModal';
import FaceEnrollModal from '../components/FaceEnrollModal';
import ReportPreviewModal from '../components/ReportPreviewModal';

export default function AdminDashboard() {
  const [activeTab, setActiveTab] = useState('analytics');

  const [campusData, setCampusData] = useState(null);
  const [teachers, setTeachers] = useState([]);
  const [students, setStudents] = useState([]);
  const [classes, setClasses] = useState([]);
  const [allSessions, setAllSessions] = useState([]);
  const [pendingApprovals, setPendingApprovals] = useState([]);
  const [cameras, setCameras] = useState([]);
  const [workerHealth, setWorkerHealth] = useState(null);
  const [auditLogs, setAuditLogs] = useState([]);

  const [photoTarget, setPhotoTarget] = useState(null);
  const [enrollOpen, setEnrollOpen] = useState(false);
  const [reportClassId, setReportClassId] = useState(null);
  const [inspectedSession, setInspectedSession] = useState(null);
  const [streamNonce, setStreamNonce] = useState(Date.now());

  const [teacherForm, setTeacherForm] = useState({
    full_name: '', email: '', identifier_code: '', department: 'Data Science',
    designation: 'Assistant Professor', phone: '', qualification: 'M.Tech / Ph.D.',
    experience_years: 3, office_room: '', specialization: '', password: 'password123',
  });
  const [classForm, setClassForm] = useState({
    course_code: '', course_name: '', department: 'Data Science', semester: '5th Sem',
    academic_year: '2026-27 - Odd', slot_type: 'Theory',
    room_number: 'LH-305', camera_id: 'CAM_101', schedule_label: 'Mon/Wed 10:30 - 11:30', teacher_id: '',
  });
  const [studentForm, setStudentForm] = useState({
    full_name: '', email: '', identifier_code: '', department: 'Data Science',
    designation: 'B.E. Data Science - 5th Sem', phone: '', target_class_id: '', password: 'password123',
  });
  const [toast, setToast] = useState(null);

  const showToast = (ok, text) => {
    setToast({ ok, text });
    setTimeout(() => setToast(null), 5000);
  };

  const loadAllAdminData = useCallback(async () => {
    try {
      const [an, tList, sList, cList, sessList, apprList, camRes, logs] = await Promise.all([
        apiRequest('/api/admin/analytics'),
        apiRequest('/api/admin/teachers'),
        apiRequest('/api/students/all'),
        apiRequest('/api/classes/my-classes'),
        apiRequest('/api/admin/sessions'),
        apiRequest('/api/students/approvals/pending'),
        apiRequest('/api/analytics/camera-health'),
        apiRequest('/api/analytics/audit-logs'),
      ]);
      setCampusData(an);
      setTeachers(tList);
      setStudents(sList);
      setClasses(cList);
      setAllSessions(sessList);
      setPendingApprovals(apprList);
      setCameras(camRes.cameras || []);
      setAuditLogs(logs);

      if (tList[0]) setClassForm((f) => ({ ...f, teacher_id: f.teacher_id || tList[0].id }));
      if (cList[0]) setStudentForm((f) => ({ ...f, target_class_id: f.target_class_id || cList[0].id }));
    } catch (err) {
      console.error('Admin load error:', err);
    }

    try {
      const wRes = await fetch(`${AI_WORKER_BASE}/health`);
      setWorkerHealth(wRes.ok ? await wRes.json() : null);
    } catch {
      setWorkerHealth(null);
    }
  }, []);

  useEffect(() => {
    loadAllAdminData();
  }, [loadAllAdminData]);

  const handleDecision = async (reqId, approve) => {
    try {
      await apiRequest(`/api/students/approvals/${reqId}/decide`, {
        method: 'POST',
        body: JSON.stringify({ approve, rejection_reason: approve ? null : 'Declined by Administrator' }),
      });
      showToast(true, approve ? 'Student approved and enrolled.' : 'Student request rejected.');
      await loadAllAdminData();
    } catch (err) {
      showToast(false, err.message);
    }
  };

  const handleAddTeacher = async (e) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/teachers', {
        method: 'POST',
        body: JSON.stringify({ ...teacherForm, experience_years: Number(teacherForm.experience_years) || 1 }),
      });
      showToast(true, `Teacher ${teacherForm.full_name} created successfully!`);
      setTeacherForm({
        full_name: '', email: '', identifier_code: '', department: 'Data Science',
        designation: 'Assistant Professor', phone: '', qualification: 'M.Tech / Ph.D.',
        experience_years: 3, office_room: '', specialization: '', password: 'password123',
      });
      await loadAllAdminData();
    } catch (err) {
      showToast(false, err.message);
    }
  };

  const handleCreateClass = async (e) => {
    e.preventDefault();
    try {
      await apiRequest('/api/classes', { method: 'POST', body: JSON.stringify(classForm) });
      showToast(true, `Class ${classForm.course_code} (${classForm.slot_type}) created & assigned.`);
      setClassForm((f) => ({ ...f, course_code: '', course_name: '' }));
      await loadAllAdminData();
    } catch (err) {
      showToast(false, err.message);
    }
  };

  const handleAddStudentDirect = async (e) => {
    e.preventDefault();
    try {
      const res = await apiRequest('/api/students/add', {
        method: 'POST',
        body: JSON.stringify({ ...studentForm, target_class_id: studentForm.target_class_id || null }),
      });
      showToast(true, res.message);
      setStudentForm((f) => ({ ...f, full_name: '', email: '', identifier_code: '', phone: '' }));
      await loadAllAdminData();
    } catch (err) {
      showToast(false, err.message);
    }
  };

  const handleInspectSession = async (sessionId) => {
    const detail = await apiRequest(`/api/sessions/${sessionId}/records`);
    setInspectedSession(detail);
  };

  const navItems = [
    { id: 'analytics', label: 'Campus Analytics', icon: BarChart3 },
    { id: 'cameras', label: 'Live Campus Cams', icon: Camera },
    { id: 'sessions', label: 'All Periods', icon: CalendarDays },
    { id: 'faculty', label: 'Faculty & Classes', icon: Users },
    { id: 'students', label: 'Students & Approvals', icon: UserCheck, badge: pendingApprovals.length },
    { id: 'audit', label: 'Audit Logs', icon: ShieldAlert },
  ];

  const tabMeta = {
    analytics: { title: 'Institutional Analytics', sub: 'Student & teacher attendance metrics, defaulter alerts & course reports' },
    cameras: { title: 'Live Campus Surveillance & AI Feeds', sub: 'Monitor classroom camera feeds, FPS & real-time diagnostics' },
    sessions: { title: 'All Faculty Periods & Logs', sub: 'Complete visibility over every live and finalized lecture across campus' },
    faculty: { title: 'Faculty & Classroom Governance', sub: 'Add teachers, assign Theory/Practical courses & manage faculty photos' },
    students: { title: 'Students & Approval Queue', sub: 'Direct student enrollment, teacher request approvals & student photos' },
    audit: { title: 'Immutable Audit Trail', sub: 'Chronological governance record of overrides, approvals & system changes' },
  };

  const kpis = campusData?.kpis || {};

  return (
    <DashboardShell
      navItems={navItems}
      activeTab={activeTab}
      setActiveTab={setActiveTab}
      pageTitle={tabMeta[activeTab].title}
      pageSubtitle={tabMeta[activeTab].sub}
    >
      {toast && (
        <div className={`p-3.5 rounded-xl border text-xs font-medium ${
          toast.ok ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300' : 'bg-rose-500/15 border-rose-500/35 text-rose-300'
        }`}>
          {toast.text}
        </div>
      )}

      {activeTab === 'analytics' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="glass-card p-5"><p className="text-xs text-zinc-400">Campus Avg Attendance</p><p className="text-3xl font-bold text-emerald-400 mt-1.5">{kpis.campus_avg_attendance ?? 0}%</p><p className="text-xs text-zinc-500 mt-1">{kpis.total_sessions ?? 0} total periods</p></div>
            <div className="glass-card p-5"><p className="text-xs text-zinc-400">Students &amp; Faculty</p><p className="text-3xl font-bold text-white mt-1.5">{kpis.total_students ?? 0} <span className="text-base font-normal text-zinc-500">/ {kpis.total_teachers ?? 0}</span></p><p className="text-xs text-zinc-500 mt-1">{kpis.total_classes ?? 0} active courses</p></div>
            <div className="glass-card p-5"><p className="text-xs text-zinc-400">Live Sessions Now</p><p className="text-3xl font-bold text-cyan-400 mt-1.5">{kpis.live_sessions ?? 0}</p><p className="text-xs text-zinc-500 mt-1">Active AI monitors</p></div>
            <div className="glass-card p-5"><p className="text-xs text-zinc-400">Pending Approvals</p><p className="text-3xl font-bold text-amber-400 mt-1.5">{pendingApprovals.length}</p><p className="text-xs text-zinc-500 mt-1">Teacher-submitted requests</p></div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <AttendanceChart data={campusData?.monthly_trend || []} title="Campus Monthly Attendance Trend (%)" type="area" />
            <AttendanceChart data={campusData?.course_breakdown || []} title="Course-Wise Attendance Comparison (%)" type="bar" />
          </div>

          <div className="glass-card p-6 space-y-4">
            <h3 className="text-base font-semibold text-white">Teacher &amp; Period Acceptance Analytics</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs uppercase text-zinc-500 border-b border-zinc-800">
                  <tr><th className="py-3">Faculty</th><th className="py-3">Department</th><th className="py-3">Assigned Courses</th><th className="py-3 text-center">Periods</th><th className="py-3 text-center">Acceptance %</th><th className="py-3 text-right">Avg Turnout</th></tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {teachers.map((t) => (
                    <tr key={t.id} className="hover:bg-elevated/40">
                      <td className="py-3 flex items-center gap-2.5"><UserAvatar name={t.full_name} avatarUrl={t.avatar_url} size="sm" /><div><p className="font-medium text-white">{t.full_name}</p><p className="text-xs text-zinc-500">{t.designation}</p></div></td>
                      <td className="py-3 text-zinc-400 text-xs">{t.department}</td>
                      <td className="py-3 text-xs text-cyan-400">{t.assigned_courses.join(', ') || 'None'}</td>
                      <td className="py-3 text-center text-white">{t.sessions_conducted}</td>
                      <td className="py-3 text-center text-emerald-400 font-medium">{t.acceptance_rate}%</td>
                      <td className="py-3 text-right font-semibold text-indigo-300">{t.avg_turnout_pct}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 glass-card p-6 space-y-3">
              <h3 className="text-base font-semibold text-white">All Students Attendance Standing</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="uppercase text-zinc-500 border-b border-zinc-800"><tr><th className="py-2.5">USN</th><th className="py-2.5">Student</th><th className="py-2.5 text-center">Attended</th><th className="py-2.5 text-right">Percentage</th></tr></thead>
                  <tbody className="divide-y divide-zinc-800/70">
                    {(campusData?.student_attendance_list || []).map((s) => (
                      <tr key={s.id}><td className="py-2.5 font-mono text-cyan-400">{s.identifier_code}</td><td className="py-2.5 font-medium text-white">{s.full_name}</td><td className="py-2.5 text-center text-zinc-400">{s.present} / {s.total}</td><td className="py-2.5 text-right"><span className={`px-2 py-0.5 rounded font-semibold ${s.percentage >= 75 ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400'}`}>{s.percentage}%</span></td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="lg:col-span-5 glass-card p-6 space-y-3">
              <h3 className="text-base font-semibold text-white">Generate Course Monthly PDF Reports</h3>
              <div className="space-y-2.5 max-h-80 overflow-y-auto">
                {classes.map((c) => (
                  <div key={c.id} className="p-3.5 rounded-xl bg-elevated border border-zinc-800 flex items-center justify-between gap-2">
                    <div><p className="text-sm font-medium text-white">{c.course_code} ({c.slot_type}) &mdash; {c.course_name}</p><p className="text-xs text-zinc-400">{c.semester} &middot; {c.teacher_name}</p></div>
                    <button onClick={() => setReportClassId(c.id)} className="btn-ghost text-xs py-1.5 px-3 shrink-0"><FileText className="w-3.5 h-3.5 text-cyan-400" /> PDF</button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'cameras' && (
        <div className="space-y-5">
          <div className="glass-card p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 text-xs">
              <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full font-medium ${workerHealth ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/20 text-rose-300'}`}>
                <Radio className={`w-3.5 h-3.5 ${workerHealth ? 'animate-pulse' : ''}`} />
                AI Edge Worker: {workerHealth ? 'Connected (Port 8090)' : 'Offline'}
              </span>
            </div>
            <div className="flex gap-2">
              <button onClick={() => setEnrollOpen(true)} className="btn-primary text-xs py-2"><ScanFace className="w-4 h-4" /> Live Student Face Enrollment</button>
              <button onClick={() => { loadAllAdminData(); setStreamNonce(Date.now()); }} className="btn-ghost text-xs py-2"><RefreshCw className="w-3.5 h-3.5" /> Refresh Feeds</button>
            </div>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {cameras.map((cam) => {
              const online = cam.status === 'online';
              return (
                <div key={cam.camera_id} className="glass-card p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div><p className="text-sm font-semibold text-white">{cam.camera_id} &mdash; Room {cam.room_number}</p><p className="text-xs text-zinc-400">{cam.course_code} ({cam.course_name})</p></div>
                    <span className={`text-xs px-2.5 py-1 rounded-full font-medium ${online ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400'}`}>{online ? `ONLINE • ${cam.fps} FPS` : 'OFFLINE'}</span>
                  </div>
                  <div className="rounded-xl overflow-hidden border border-zinc-800 bg-black aspect-video flex items-center justify-center">
                    {workerHealth ? (
                      <img src={`${AI_WORKER_BASE}/snapshot/${cam.camera_id}?t=${streamNonce}`} alt={cam.camera_id} className="w-full h-full object-cover" />
                    ) : (
                      <div className="text-center p-4 space-y-1"><Camera className="w-8 h-8 text-zinc-700 mx-auto" /><p className="text-xs text-zinc-400">AI Worker Offline</p></div>
                    )}
                  </div>
                  {!online && <p className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/25 p-2.5 rounded-lg">Diagnostic: {cam.error || 'Camera not attached.'}</p>}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {activeTab === 'sessions' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 glass-card p-6 space-y-4">
            <h3 className="text-base font-semibold text-white">All Conducted Periods Across Campus ({allSessions.length})</h3>
            <div className="space-y-2.5 max-h-[540px] overflow-y-auto">
              {allSessions.map((s) => (
                <button key={s.id} onClick={() => handleInspectSession(s.id)} className={`w-full text-left p-4 rounded-xl border transition-all ${inspectedSession?.session?.id === s.id ? 'bg-indigo-500/10 border-indigo-500/50' : 'bg-elevated/70 border-zinc-800 hover:border-zinc-700'}`}>
                  <div className="flex items-center justify-between text-xs"><span className="font-mono text-cyan-400">{s.session_date} &middot; {s.course_code} ({s.room_number})</span><span className={`px-2 py-0.5 rounded font-medium ${s.teacher_accepted ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-400'}`}>{s.teacher_accepted ? 'Teacher Accepted' : s.status}</span></div>
                  <p className="text-sm font-semibold text-white mt-1">{s.period_label} &mdash; {s.teacher_name}</p>
                  <p className="text-xs text-zinc-400 mt-1">Present: {s.present_count} &middot; Absent: {s.absent_count} &middot; Review: {s.review_count}</p>
                </button>
              ))}
            </div>
          </div>
          <div className="lg:col-span-5 glass-card p-6 space-y-4">
            <h3 className="text-base font-semibold text-white">Period Attendance Inspector</h3>
            {!inspectedSession ? (
              <p className="text-xs text-zinc-500 py-12 text-center">Select any period on the left to inspect student records.</p>
            ) : (
              <div className="space-y-3 max-h-[500px] overflow-y-auto">
                <div className="p-3 rounded-xl bg-elevated border border-zinc-800 text-xs">
                  <p className="font-semibold text-white">{inspectedSession.session.period_label} (Slot {inspectedSession.session.slot_number})</p>
                  <p className="text-zinc-400">Date: {inspectedSession.session.session_date} &middot; Camera: {inspectedSession.session.camera_id}</p>
                </div>
                {inspectedSession.roster.map((r) => (
                  <div key={r.student_id} className="p-3 rounded-xl bg-elevated/60 border border-zinc-800 flex items-center justify-between text-xs">
                    <div><p className="font-medium text-white">{r.student_name}</p><p className="text-zinc-500">{r.identifier_code} &middot; {r.verification_method || 'unmarked'}</p></div>
                    <span className={`px-2 py-0.5 rounded font-medium ${r.status === 'present' ? 'bg-emerald-500/15 text-emerald-400' : r.status === 'late' ? 'bg-amber-500/15 text-amber-400' : 'bg-rose-500/15 text-rose-400'}`}>{r.status}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'faculty' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 glass-card p-6 space-y-4">
              <h3 className="text-base font-semibold text-white flex items-center gap-2"><UserPlus className="w-4 h-4 text-cyan-400" /> Add New Teacher / Faculty (Admin-Only)</h3>
              <form onSubmit={handleAddTeacher} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input required placeholder="Full Name" value={teacherForm.full_name} onChange={(e) => setTeacherForm({ ...teacherForm, full_name: e.target.value })} className="input-dark" />
                <input required type="email" placeholder="Campus Email" value={teacherForm.email} onChange={(e) => setTeacherForm({ ...teacherForm, email: e.target.value })} className="input-dark" />
                <input required placeholder="Employee ID (FAC-230)" value={teacherForm.identifier_code} onChange={(e) => setTeacherForm({ ...teacherForm, identifier_code: e.target.value })} className="input-dark" />
                <input required placeholder="Designation" value={teacherForm.designation} onChange={(e) => setTeacherForm({ ...teacherForm, designation: e.target.value })} className="input-dark" />
                <input required placeholder="Department" value={teacherForm.department} onChange={(e) => setTeacherForm({ ...teacherForm, department: e.target.value })} className="input-dark" />
                <input placeholder="Phone" value={teacherForm.phone} onChange={(e) => setTeacherForm({ ...teacherForm, phone: e.target.value })} className="input-dark" />
                <input placeholder="Qualification" value={teacherForm.qualification} onChange={(e) => setTeacherForm({ ...teacherForm, qualification: e.target.value })} className="input-dark" />
                <input type="number" min="0" placeholder="Years Experience" value={teacherForm.experience_years} onChange={(e) => setTeacherForm({ ...teacherForm, experience_years: e.target.value })} className="input-dark" />
                <input placeholder="Cabin Room" value={teacherForm.office_room} onChange={(e) => setTeacherForm({ ...teacherForm, office_room: e.target.value })} className="input-dark" />
                <input placeholder="Specialization" value={teacherForm.specialization} onChange={(e) => setTeacherForm({ ...teacherForm, specialization: e.target.value })} className="input-dark" />
                <button type="submit" className="btn-primary sm:col-span-2">Create Faculty Account</button>
              </form>
            </div>

            <div className="lg:col-span-5 glass-card p-6 space-y-4">
              <h3 className="text-base font-semibold text-white flex items-center gap-2"><BookPlus className="w-4 h-4 text-indigo-400" /> Create &amp; Assign Classroom</h3>
              <form onSubmit={handleCreateClass} className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <input required placeholder="Course Code (DS509)" value={classForm.course_code} onChange={(e) => setClassForm({ ...classForm, course_code: e.target.value })} className="input-dark" />
                  <select value={classForm.slot_type} onChange={(e) => setClassForm({ ...classForm, slot_type: e.target.value })} className="input-dark">
                    <option value="Theory">Theory</option>
                    <option value="Practical">Practical</option>
                  </select>
                </div>
                <input required placeholder="Course Name" value={classForm.course_name} onChange={(e) => setClassForm({ ...classForm, course_name: e.target.value })} className="input-dark" />
                <div className="grid grid-cols-2 gap-3">
                  <select value={classForm.semester} onChange={(e) => setClassForm({ ...classForm, semester: e.target.value })} className="input-dark">
                    {['5th Sem', '4th Sem', '3rd Sem', '2nd Sem', '1st Sem'].map((sem) => <option key={sem} value={sem}>{sem}</option>)}
                  </select>
                  <input required placeholder="A.Y. (2026-27 - Odd)" value={classForm.academic_year} onChange={(e) => setClassForm({ ...classForm, academic_year: e.target.value })} className="input-dark" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <input required placeholder="Room (LH-305)" value={classForm.room_number} onChange={(e) => setClassForm({ ...classForm, room_number: e.target.value })} className="input-dark" />
                  <input required placeholder="Camera ID (CAM_101)" value={classForm.camera_id} onChange={(e) => setClassForm({ ...classForm, camera_id: e.target.value })} className="input-dark" />
                </div>
                <input required placeholder="Schedule (Mon/Wed 10:30 - 11:30)" value={classForm.schedule_label} onChange={(e) => setClassForm({ ...classForm, schedule_label: e.target.value })} className="input-dark" />
                <select required value={classForm.teacher_id} onChange={(e) => setClassForm({ ...classForm, teacher_id: e.target.value })} className="input-dark">
                  {teachers.map((t) => <option key={t.id} value={t.id}>{t.full_name} ({t.identifier_code})</option>)}
                </select>
                <button type="submit" className="btn-primary w-full">Create &amp; Assign Class</button>
              </form>
            </div>
          </div>

          <div className="glass-card p-6 space-y-4">
            <h3 className="text-base font-semibold text-white">Faculty Directory &amp; Profile Photo Management</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {teachers.map((t) => (
                <div key={t.id} className="p-4 rounded-xl bg-elevated border border-zinc-800 flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3.5">
                    <UserAvatar name={t.full_name} avatarUrl={t.avatar_url} size="lg" />
                    <div className="space-y-0.5 text-xs">
                      <p className="text-sm font-semibold text-white">{t.full_name}</p>
                      <p className="text-cyan-400">{t.designation} &middot; {t.identifier_code}</p>
                      <p className="text-zinc-400">{t.department} &middot; {t.qualification || 'Faculty'}</p>
                    </div>
                  </div>
                  <button onClick={() => setPhotoTarget(t)} className="btn-ghost text-xs py-1.5 px-3 shrink-0"><ImageIcon className="w-3.5 h-3.5 text-cyan-400" /> Photo</button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'students' && (
        <div className="space-y-6">
          <div className="glass-card p-6 space-y-4">
            <h3 className="text-base font-semibold text-white">Teacher Student Requests Awaiting Admin Approval ({pendingApprovals.length})</h3>
            {pendingApprovals.length === 0 ? (
              <p className="text-xs text-zinc-500 py-5 text-center">No pending requests from teachers.</p>
            ) : (
              <div className="space-y-3">
                {pendingApprovals.map((req) => (
                  <div key={req.id} className="p-4 rounded-xl bg-elevated border border-zinc-800 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-semibold text-white">{req.full_name} <span className="text-xs font-mono text-cyan-400">({req.identifier_code})</span></p>
                      <p className="text-xs text-zinc-400">{req.email} &middot; {req.department} &middot; Class: {req.course_code} &middot; Requested by {req.requested_by_name}</p>
                    </div>
                    <div className="flex gap-2">
                      <button onClick={() => handleDecision(req.id, true)} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500/20 text-emerald-300 text-xs font-medium"><Check className="w-4 h-4" /> Approve</button>
                      <button onClick={() => handleDecision(req.id, false)} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-500/15 text-rose-300 text-xs font-medium"><X className="w-4 h-4" /> Reject</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="glass-card p-6 space-y-4">
            <h3 className="text-base font-semibold text-white flex items-center gap-2"><UserPlus className="w-4 h-4 text-emerald-400" /> Add Student Directly</h3>
            <form onSubmit={handleAddStudentDirect} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input required placeholder="Full Name" value={studentForm.full_name} onChange={(e) => setStudentForm({ ...studentForm, full_name: e.target.value })} className="input-dark" />
              <input required type="email" placeholder="Campus Email" value={studentForm.email} onChange={(e) => setStudentForm({ ...studentForm, email: e.target.value })} className="input-dark" />
              <input required placeholder="USN / Roll No." value={studentForm.identifier_code} onChange={(e) => setStudentForm({ ...studentForm, identifier_code: e.target.value })} className="input-dark" />
              <input required placeholder="Department" value={studentForm.department} onChange={(e) => setStudentForm({ ...studentForm, department: e.target.value })} className="input-dark" />
              <input placeholder="Phone" value={studentForm.phone} onChange={(e) => setStudentForm({ ...studentForm, phone: e.target.value })} className="input-dark" />
              <select value={studentForm.target_class_id} onChange={(e) => setStudentForm({ ...studentForm, target_class_id: e.target.value })} className="input-dark">
                <option value="">(Optional) Enroll in Class</option>
                {classes.map((c) => <option key={c.id} value={c.id}>{c.course_code} ({c.slot_type}) — {c.course_name}</option>)}
              </select>
              <button type="submit" className="btn-primary sm:col-span-3">Add &amp; Enroll Student Immediately</button>
            </form>
          </div>

          <div className="glass-card p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">All Enrolled Students ({students.length})</h3>
              <button onClick={() => setEnrollOpen(true)} className="btn-ghost text-xs py-1.5"><ScanFace className="w-4 h-4 text-cyan-400" /> Enroll Biometric Face</button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {students.map((s) => (
                <div key={s.id} className="p-4 rounded-xl bg-elevated border border-zinc-800 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <UserAvatar name={s.full_name} avatarUrl={s.avatar_url} />
                    <div className="min-w-0 text-xs">
                      <p className="text-sm font-medium text-white truncate">{s.full_name}</p>
                      <p className="text-cyan-400 font-mono">{s.identifier_code} &middot; {s.attendance_percentage}%</p>
                      <p className="text-zinc-500">{s.face_enrolled ? `Face Enrolled (${s.enrolled_angles})` : 'Face Not Enrolled'}</p>
                    </div>
                  </div>
                  <button onClick={() => setPhotoTarget(s)} className="btn-ghost text-xs py-1.5 px-3 shrink-0"><ImageIcon className="w-3.5 h-3.5 text-cyan-400" /> Photo</button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'audit' && (
        <div className="glass-card p-6 space-y-4">
          <h3 className="text-base font-semibold text-white">Institutional Audit Trail ({auditLogs.length})</h3>
          <div className="divide-y divide-zinc-800/70">
            {auditLogs.map((l) => (
              <div key={l.id} className="py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div><span className="font-mono text-cyan-400">{l.action}</span><span className="text-zinc-400 ml-2">by <strong className="text-zinc-200">{l.actor_name}</strong> ({l.actor_role})</span><p className="text-zinc-500 mt-0.5">{JSON.stringify(l.details)}</p></div>
                <span className="text-zinc-500 font-mono">{new Date(l.created_at).toLocaleString()}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <EditPhotoModal open={Boolean(photoTarget)} onClose={() => setPhotoTarget(null)} targetUser={photoTarget} onUpdated={loadAllAdminData} />
      <FaceEnrollModal open={enrollOpen} onClose={() => setEnrollOpen(false)} students={students} cameraId="CAM_101" onEnrolled={loadAllAdminData} />
      <ReportPreviewModal open={Boolean(reportClassId)} onClose={() => setReportClassId(null)} classId={reportClassId} />
    </DashboardShell>
  );
}
