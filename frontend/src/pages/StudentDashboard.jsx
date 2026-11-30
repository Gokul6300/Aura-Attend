import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  LayoutDashboard, BarChart3, Clock, HelpCircle, Download, CheckCircle2,
  Send, Search, ArrowUpDown, BarChart2, CalendarX2, Grid3X3, FileSpreadsheet
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest, downloadAuthFile } from '../lib/api';
import DashboardShell from '../components/DashboardShell';
import AttendanceChart from '../components/AttendanceChart';
import StudentSlotMatrix from '../components/StudentSlotMatrix';

function fmtTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function fmtDuration(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  if (s === 0) return '—';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h > 0 ? `${h}h ${String(m).padStart(2, '0')}m ${String(r).padStart(2, '0')}s` : `${String(m).padStart(2, '0')}m ${String(r).padStart(2, '0')}s`;
}

export default function StudentDashboard() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState('summary');
  const [summarySubTab, setSummarySubTab] = useState('attendance');
  const [selectedSemester, setSelectedSemester] = useState(null);

  const [analytics, setAnalytics] = useState(null);
  const [missedSessions, setMissedSessions] = useState([]);
  const [myEnquiries, setMyEnquiries] = useState([]);
  const [loading, setLoading] = useState(true);

  const [searchQuery, setSearchQuery] = useState('');
  const [sortField, setSortField] = useState('sr');
  const [sortDir, setSortDir] = useState('asc');
  const [courseFilter, setCourseFilter] = useState('ALL');

  const [enqSessionId, setEnqSessionId] = useState('');
  const [enqReason, setEnqReason] = useState('');
  const [enqFeedback, setEnqFeedback] = useState(null);

  const loadStudentData = useCallback(async (semOverride = undefined) => {
    setLoading(true);
    try {
      const targetSem = semOverride !== undefined ? semOverride : selectedSemester;
      const semQuery = targetSem ? `?semester=${encodeURIComponent(targetSem)}` : '';
      const [an, missed, enqs] = await Promise.all([
        apiRequest(`/api/analytics/student/me${semQuery}`),
        apiRequest('/api/enquiries/student/missed-sessions'),
        apiRequest('/api/enquiries/my'),
      ]);
      setAnalytics(an);
      if (!targetSem && an.selected_semester) {
        setSelectedSemester(an.selected_semester);
      }
      setMissedSessions(missed);
      setMyEnquiries(enqs);
      const firstOpen = missed.find((m) => !m.already_enquired);
      if (firstOpen) setEnqSessionId((prev) => prev || firstOpen.session_id);
    } catch (err) {
      console.error('Failed loading student analytics:', err);
    } finally {
      setLoading(false);
    }
  }, [selectedSemester]);

  useEffect(() => {
    loadStudentData();
  }, [loadStudentData]);

  const handleSemesterChange = (sem) => {
    setSelectedSemester(sem);
    loadStudentData(sem);
  };

  const handleSort = (field) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  };

  const filteredSortedCourses = useMemo(() => {
    const list = analytics?.course_breakdown || [];
    const q = searchQuery.trim().toLowerCase();
    const filtered = q
      ? list.filter(
          (c) =>
            c.course_code.toLowerCase().includes(q) ||
            c.course_name.toLowerCase().includes(q) ||
            c.slot_type.toLowerCase().includes(q)
        )
      : list;

    return [...filtered].sort((a, b) => {
      const av = a[sortField];
      const bv = b[sortField];
      const cmp = typeof av === 'number' ? av - bv : String(av).localeCompare(String(bv));
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [analytics?.course_breakdown, searchQuery, sortField, sortDir]);

  const handleDownloadReport = async () => {
    const semParam = analytics?.selected_semester
      ? `?semester=${encodeURIComponent(analytics.selected_semester)}`
      : '';
    const safeSem = (analytics?.selected_semester || 'Sem').replace(/[^A-Za-z0-9]+/g, '_');
    await downloadAuthFile(
      `/api/analytics/export/student/me/pdf${semParam}`,
      `Attendance_Summary_${user?.identifier_code || 'student'}_${safeSem}.pdf`
    );
  };

  const handleSubmitEnquiry = async (e) => {
    e.preventDefault();
    if (!enqSessionId || !enqReason.trim()) return;
    setEnqFeedback(null);
    try {
      const res = await apiRequest('/api/enquiries', {
        method: 'POST',
        body: JSON.stringify({ session_id: enqSessionId, reason: enqReason }),
      });
      setEnqFeedback({ ok: true, text: res.message });
      setEnqReason('');
      setEnqSessionId('');
      await loadStudentData();
    } catch (err) {
      setEnqFeedback({ ok: false, text: err.message });
    }
  };

  const handleQuickEnquireFromAbsent = (sessionId) => {
    setEnqSessionId(sessionId);
    setActiveTab('enquiry');
  };

  const openMissedCount = missedSessions.filter((m) => !m.already_enquired).length;
  const semesters = analytics?.semesters || [];
  const slotSummary = analytics?.slot_summary || {
    total_slots: 0, present_slots: 0, absent_slots: 0,
    pending_slots: 0, no_attendance_slots: 0, present_percentage: 0,
  };
  const semNum = analytics?.selected_semester_meta?.semester_number || '';

  const navItems = [
    { id: 'summary', label: 'Attendance Summary', icon: LayoutDashboard },
    { id: 'analytics', label: 'Weekly & Monthly', icon: BarChart3 },
    { id: 'logs', label: 'Entry Timestamps', icon: Clock },
    { id: 'enquiry', label: 'Attendance Enquiry', icon: HelpCircle, badge: openMissedCount },
  ];

  const tabMeta = {
    summary: {
      title: `Attendance Summary of Semester ${semNum || ''}`.trim(),
      sub: `${user?.full_name} • ${user?.identifier_code} • ${analytics?.selected_semester_meta?.academic_year || ''}`,
    },
    analytics: {
      title: 'Weekly & Monthly Analytics',
      sub: `Trend insights for ${analytics?.selected_semester || 'Current Semester'}`,
    },
    logs: {
      title: 'Classroom Presence & Entry Timestamps',
      sub: 'Exact From → To time in camera frame, total duration & verification method',
    },
    enquiry: {
      title: 'Attendance Enquiry',
      sub: 'Submit missing-attendance enquiries directly to the course faculty',
    },
  };

  const filteredLogs = (analytics?.entry_logs || []).filter(
    (l) => courseFilter === 'ALL' || l.course_code === courseFilter
  );

  return (
    <DashboardShell
      navItems={navItems}
      activeTab={activeTab}
      setActiveTab={setActiveTab}
      pageTitle={tabMeta[activeTab].title}
      pageSubtitle={tabMeta[activeTab].sub}
    >
      {activeTab === 'summary' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-3 glass-card p-3 space-y-1.5">
            <p className="px-2.5 pt-1 pb-2 text-[11px] uppercase tracking-wider text-zinc-500 font-semibold">
              Academic Semesters
            </p>
            {semesters.length === 0 ? (
              <p className="text-xs text-zinc-500 px-2.5 py-4">Loading semesters...</p>
            ) : (
              semesters.map((s) => {
                const isActive = s.semester === analytics?.selected_semester;
                return (
                  <button
                    key={s.semester}
                    onClick={() => handleSemesterChange(s.semester)}
                    className={`w-full px-3.5 py-3 rounded-xl text-left flex items-center justify-between gap-2 transition-all text-xs ${
                      isActive
                        ? 'bg-gradient-to-r from-sky-500 to-indigo-500 text-white shadow-lg shadow-indigo-500/20 font-semibold'
                        : 'bg-elevated/50 text-zinc-300 border border-zinc-800/70 hover:border-zinc-700 hover:bg-elevated'
                    }`}
                  >
                    <span className="truncate">{s.label}</span>
                    <span className={`font-mono shrink-0 ${isActive ? 'text-white' : 'text-zinc-400'}`}>
                      {s.percentage.toFixed(2)} %
                    </span>
                  </button>
                );
              })
            )}
          </div>

          <div className="lg:col-span-9 glass-card p-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800 pb-3">
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setSummarySubTab('attendance')}
                  className={`px-3.5 py-2 rounded-t-xl text-xs sm:text-sm font-medium transition-all border-b-2 ${
                    summarySubTab === 'attendance' ? 'border-cyan-400 text-cyan-300 bg-cyan-500/5' : 'border-transparent text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5"><FileSpreadsheet className="w-4 h-4" /> Attendance Summary</span>
                </button>
                <button
                  onClick={() => setSummarySubTab('absent')}
                  className={`px-3.5 py-2 rounded-t-xl text-xs sm:text-sm font-medium transition-all border-b-2 ${
                    summarySubTab === 'absent' ? 'border-rose-400 text-rose-300 bg-rose-500/5' : 'border-transparent text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5"><CalendarX2 className="w-4 h-4" /> Absent Days ({analytics?.absent_days?.length ?? 0})</span>
                </button>
                <button
                  onClick={() => setSummarySubTab('month')}
                  className={`px-3.5 py-2 rounded-t-xl text-xs sm:text-sm font-medium transition-all border-b-2 ${
                    summarySubTab === 'month' ? 'border-indigo-400 text-indigo-300 bg-indigo-500/5' : 'border-transparent text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5"><Grid3X3 className="w-4 h-4" /> Month View (Slots 1&ndash;6)</span>
                </button>
              </div>

              <button onClick={handleDownloadReport} className="btn-primary text-xs py-2">
                <Download className="w-3.5 h-3.5" /> Download Report
              </button>
            </div>

            <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
              <div className="relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br from-purple-600/90 to-violet-700/90 border border-purple-400/25 shadow-lg shadow-purple-900/20">
                <BarChart2 className="w-16 h-16 text-white/15 absolute -left-2 -bottom-2" />
                <div className="text-right relative z-10">
                  <p className="text-3xl font-bold text-white">{slotSummary.total_slots}</p>
                  <p className="text-xs text-purple-100/90 mt-1 font-medium">Total Slots</p>
                </div>
              </div>
              <div className="relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br from-teal-500/90 to-emerald-600/90 border border-emerald-400/25 shadow-lg shadow-emerald-900/20">
                <BarChart2 className="w-16 h-16 text-white/15 absolute -left-2 -bottom-2" />
                <div className="text-right relative z-10">
                  <p className="text-3xl font-bold text-white">{slotSummary.present_slots}</p>
                  <p className="text-xs text-emerald-100/90 mt-1 font-medium">Present Slots</p>
                </div>
              </div>
              <div className="relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br from-rose-500/90 to-pink-600/90 border border-rose-400/25 shadow-lg shadow-rose-900/20">
                <BarChart2 className="w-16 h-16 text-white/15 absolute -left-2 -bottom-2" />
                <div className="text-right relative z-10">
                  <p className="text-3xl font-bold text-white">{slotSummary.absent_slots}</p>
                  <p className="text-xs text-rose-100/90 mt-1 font-medium">Absent Slots</p>
                </div>
              </div>
              <div className="relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br from-sky-500/90 to-blue-600/90 border border-sky-400/25 shadow-lg shadow-sky-900/20">
                <BarChart2 className="w-16 h-16 text-white/15 absolute -left-2 -bottom-2" />
                <div className="text-right relative z-10">
                  <p className="text-3xl font-bold text-white">{slotSummary.present_percentage.toFixed(2)}</p>
                  <p className="text-xs text-sky-100/90 mt-1 font-medium">Present %</p>
                </div>
              </div>
            </div>

            {summarySubTab === 'attendance' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-zinc-400">
                    Showing Theory &amp; Practical breakdown for <strong className="text-zinc-200">{analytics?.selected_semester}</strong>
                  </p>
                  <div className="relative w-full sm:w-64">
                    <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-3" />
                    <input value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Search course or slot type..." className="input-dark pl-8 py-2 text-xs" />
                  </div>
                </div>

                <div className="overflow-x-auto rounded-xl border border-zinc-800">
                  <table className="w-full text-left text-xs sm:text-sm border-collapse">
                    <thead className="bg-elevated/90 text-zinc-400 border-b border-zinc-800 text-xs">
                      <tr>
                        <th className="py-3 px-3 cursor-pointer hover:text-white" onClick={() => handleSort('sr')}><span className="inline-flex items-center gap-1">Sr. <ArrowUpDown className="w-3 h-3" /></span></th>
                        <th className="py-3 px-3 cursor-pointer hover:text-white" onClick={() => handleSort('slot_type')}><span className="inline-flex items-center gap-1">Slot Type <ArrowUpDown className="w-3 h-3" /></span></th>
                        <th className="py-3 px-3 cursor-pointer hover:text-white" onClick={() => handleSort('course_code')}><span className="inline-flex items-center gap-1">Course <ArrowUpDown className="w-3 h-3" /></span></th>
                        <th className="py-3 px-3 text-center cursor-pointer hover:text-white" onClick={() => handleSort('conducted')}>Conducted</th>
                        <th className="py-3 px-3 text-center cursor-pointer hover:text-white" onClick={() => handleSort('present')}>Present</th>
                        <th className="py-3 px-3 text-center cursor-pointer hover:text-white" onClick={() => handleSort('absent')}>Absent</th>
                        <th className="py-3 px-3 text-right cursor-pointer hover:text-white" onClick={() => handleSort('percentage')}>Attendance %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/70">
                      {loading ? (
                        <tr><td colSpan={7} className="py-8 text-center text-xs text-zinc-500">Loading attendance summary...</td></tr>
                      ) : filteredSortedCourses.length === 0 ? (
                        <tr><td colSpan={7} className="py-8 text-center text-xs text-zinc-500">No matching courses found.</td></tr>
                      ) : (
                        filteredSortedCourses.map((c) => (
                          <tr key={c.class_id} className="hover:bg-elevated/40 transition-colors">
                            <td className="py-3 px-3 text-zinc-400">{c.sr}</td>
                            <td className="py-3 px-3">
                              <span className={`px-2 py-0.5 rounded-md text-[11px] font-medium ${c.slot_type === 'Practical' ? 'bg-cyan-500/15 text-cyan-300' : 'bg-indigo-500/15 text-indigo-300'}`}>{c.slot_type}</span>
                            </td>
                            <td className="py-3 px-3 font-medium text-zinc-100"><span className="font-mono text-cyan-400">{c.course_code}</span> &ndash; {c.course_name}</td>
                            <td className="py-3 px-3 text-center text-zinc-300">{c.conducted}</td>
                            <td className="py-3 px-3 text-center text-zinc-200">{c.present}</td>
                            <td className="py-3 px-3 text-center text-zinc-400">{c.absent}</td>
                            <td className="py-3 px-3 text-right font-semibold">
                              <span className={c.percentage >= 75 ? 'text-emerald-400' : 'text-rose-400'}>{c.percentage.toFixed(2)} %</span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                    {filteredSortedCourses.length > 0 && (
                      <tfoot>
                        <tr className="bg-elevated/80 border-t border-zinc-700 font-semibold text-white">
                          <td colSpan={3} className="py-3 px-3 text-right text-xs uppercase tracking-wider text-zinc-400">Total</td>
                          <td className="py-3 px-3 text-center">{slotSummary.total_slots}</td>
                          <td className="py-3 px-3 text-center">{slotSummary.present_slots}</td>
                          <td className="py-3 px-3 text-center">{slotSummary.absent_slots}</td>
                          <td className={`py-3 px-3 text-right ${slotSummary.present_percentage >= 75 ? 'text-emerald-400' : 'text-rose-400'}`}>{slotSummary.present_percentage.toFixed(2)} %</td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              </div>
            )}

            {summarySubTab === 'absent' && (
              <div className="space-y-3">
                {(analytics?.absent_days || []).length === 0 ? (
                  <div className="py-12 text-center space-y-2">
                    <CheckCircle2 className="w-8 h-8 text-emerald-500/60 mx-auto" />
                    <p className="text-sm text-zinc-300">Zero absent slots recorded in {analytics?.selected_semester}!</p>
                  </div>
                ) : (
                  <div className="divide-y divide-zinc-800/80 rounded-xl border border-zinc-800 overflow-hidden">
                    {analytics.absent_days.map((ab) => (
                      <div key={ab.record_id} className="p-4 bg-elevated/40 flex flex-wrap items-center justify-between gap-3">
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2 text-xs">
                            <span className="font-mono text-rose-400 font-semibold">{ab.date_display} ({ab.day_short})</span>
                            <span className="px-2 py-0.5 rounded bg-zinc-800 text-zinc-300">Slot {ab.slot_number}</span>
                            <span className="text-cyan-400 font-mono">{ab.course_code}</span>
                            <span className="text-zinc-500">({ab.slot_type})</span>
                          </div>
                          <p className="text-sm font-medium text-white">{ab.course_name}</p>
                          <p className="text-xs text-zinc-400">Faculty: {ab.teacher_name} &middot; {ab.period_label}</p>
                        </div>
                        {ab.already_enquired ? (
                          <span className="px-3 py-1.5 rounded-xl bg-amber-500/15 text-amber-300 text-xs font-medium">Enquiry Submitted</span>
                        ) : (
                          <button onClick={() => handleQuickEnquireFromAbsent(ab.session_id)} className="btn-ghost text-xs py-1.5 px-3 border-indigo-500/40 text-indigo-300">
                            <Send className="w-3.5 h-3.5" /> Enquire Teacher
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {summarySubTab === 'month' && (
              <StudentSlotMatrix
                semesters={semesters}
                selectedSemester={analytics?.selected_semester}
                selectedSemesterMeta={analytics?.selected_semester_meta}
                slotSummary={slotSummary}
                dailyMatrix={analytics?.daily_slot_matrix || []}
                onSelectSemester={handleSemesterChange}
              />
            )}
          </div>
        </div>
      )}

      {activeTab === 'analytics' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {semesters.map((s) => (
                <button
                  key={s.semester}
                  onClick={() => handleSemesterChange(s.semester)}
                  className={`px-3 py-1.5 rounded-xl text-xs border transition-all ${
                    s.semester === analytics?.selected_semester ? 'bg-indigo-500/20 border-indigo-500/50 text-white' : 'bg-surface border-zinc-800 text-zinc-400 hover:text-white'
                  }`}
                >
                  Sem {s.semester_number} ({s.percentage.toFixed(1)}%)
                </button>
              ))}
            </div>
            <button onClick={handleDownloadReport} className="btn-primary text-xs">
              <Download className="w-4 h-4" /> Download Semester PDF
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <AttendanceChart data={analytics?.weekly_analytics || []} title="Weekly Attendance Analytics (%)" subtitle="ISO Week Breakdown" type="area" />
            <AttendanceChart data={analytics?.monthly_analytics || []} title="Monthly Attendance Analytics (%)" subtitle="Month-by-Month Summary" type="bar" />
          </div>
        </div>
      )}

      {activeTab === 'logs' && (
        <div className="glass-card p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-semibold text-white flex items-center gap-2">
              <Clock className="w-4 h-4 text-cyan-400" />
              Classroom Entry &amp; Frame Presence Log ({filteredLogs.length})
            </h3>
            <select value={courseFilter} onChange={(e) => setCourseFilter(e.target.value)} className="input-dark w-56 py-2 text-xs">
              <option value="ALL">All Courses ({analytics?.selected_semester})</option>
              {(analytics?.course_breakdown || []).map((c) => (
                <option key={c.class_id} value={c.course_code}>{c.course_code} ({c.slot_type}) — {c.course_name}</option>
              ))}
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-zinc-500 border-b border-zinc-800">
                <tr>
                  <th className="py-3">Course</th>
                  <th className="py-3">Date &amp; Slot</th>
                  <th className="py-3">From &rarr; To (In Frame)</th>
                  <th className="py-3">Time in Frame</th>
                  <th className="py-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {filteredLogs.map((row) => (
                  <tr key={row.record_id} className="hover:bg-elevated/40">
                    <td className="py-3.5 font-medium text-white">
                      {row.course_code} &mdash; {row.course_name}
                      <span className="ml-2 text-[11px] text-zinc-500">({row.slot_type})</span>
                    </td>
                    <td className="py-3.5 text-xs text-zinc-400">
                      <span className="text-zinc-200 block">{row.session_date} &middot; Slot {row.slot_number}</span>
                      {row.period_label}
                    </td>
                    <td className="py-3.5 font-mono text-xs text-cyan-300">
                      {row.status === 'absent' ? '—' : `${fmtTime(row.check_in_time)} → ${fmtTime(row.last_seen_time)}`}
                    </td>
                    <td className="py-3.5 text-xs">
                      {row.status === 'absent' ? (
                        <span className="text-zinc-500">—</span>
                      ) : (
                        <span className="px-2 py-0.5 rounded bg-cyan-500/10 text-cyan-300 font-mono">
                          {fmtDuration(row.presence_seconds)}
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 text-right">
                      <span className={`px-2.5 py-1 rounded-lg text-xs font-medium ${
                        row.status === 'present' ? 'bg-emerald-500/15 text-emerald-400'
                          : row.status === 'late' ? 'bg-amber-500/15 text-amber-400' : 'bg-rose-500/15 text-rose-400'
                      }`}>
                        {row.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'enquiry' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 glass-card p-6 space-y-4">
            <h3 className="text-base font-semibold text-white">Enquire Missing Period Attendance</h3>
            <p className="text-xs text-zinc-400">Select any period where you were marked absent to send a verification request directly to that subject&apos;s teacher.</p>
            {missedSessions.filter((m) => !m.already_enquired).length === 0 ? (
              <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-300">No un-enquired absent periods found right now.</div>
            ) : (
              <form onSubmit={handleSubmitEnquiry} className="space-y-3.5">
                <div>
                  <label className="text-xs text-zinc-400 block mb-1">Select Missed Period</label>
                  <select required value={enqSessionId} onChange={(e) => setEnqSessionId(e.target.value)} className="input-dark">
                    <option value="">-- Choose a period --</option>
                    {missedSessions.filter((m) => !m.already_enquired).map((m) => (
                      <option key={m.session_id} value={m.session_id}>{m.session_date} | {m.course_code} ({m.period_label}) — {m.teacher_name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs text-zinc-400 block mb-1">Reason / Details for Teacher</label>
                  <textarea required rows={4} value={enqReason} onChange={(e) => setEnqReason(e.target.value)} placeholder="Example: I attended this slot in the back row and submitted the worksheet." className="input-dark resize-none" />
                </div>
                {enqFeedback && (
                  <div className={`p-3 rounded-xl text-xs border ${enqFeedback.ok ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' : 'bg-rose-500/10 border-rose-500/30 text-rose-300'}`}>
                    {enqFeedback.text}
                  </div>
                )}
                <button type="submit" className="btn-primary w-full"><Send className="w-4 h-4" /> Send Enquiry to Teacher</button>
              </form>
            )}
          </div>

          <div className="lg:col-span-7 glass-card p-6 space-y-4">
            <h3 className="text-base font-semibold text-white">Your Submitted Enquiries ({myEnquiries.length})</h3>
            {myEnquiries.length === 0 ? (
              <p className="text-xs text-zinc-500 py-10 text-center">You haven&apos;t submitted any attendance enquiries yet.</p>
            ) : (
              <div className="space-y-3">
                {myEnquiries.map((e) => (
                  <div key={e.id} className="p-4 rounded-xl bg-elevated border border-zinc-800 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-medium text-white">{e.course_code} &mdash; {e.course_name}</p>
                        <p className="text-xs text-zinc-400">{e.session_date} &middot; {e.period_label} &middot; Faculty: {e.teacher_name}</p>
                      </div>
                      <span className={`px-2.5 py-1 rounded-lg text-xs font-medium ${e.status === 'approved' ? 'bg-emerald-500/15 text-emerald-400' : e.status === 'rejected' ? 'bg-rose-500/15 text-rose-400' : 'bg-amber-500/15 text-amber-400'}`}>{e.status.toUpperCase()}</span>
                    </div>
                    <p className="text-xs text-zinc-300">Your note: &ldquo;{e.reason}&rdquo;</p>
                    {e.teacher_remark && <p className="text-xs text-cyan-300 bg-surface px-3 py-2 rounded-lg border border-zinc-800">Teacher remark: {e.teacher_remark}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </DashboardShell>
  );
}
