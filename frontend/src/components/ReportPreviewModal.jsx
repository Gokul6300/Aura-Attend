import React, { useEffect, useState } from 'react';
import { X, FileText, Download, Table } from 'lucide-react';
import { apiRequest, downloadAuthFile } from '../lib/api';

export default function ReportPreviewModal({ open, onClose, classId }) {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !classId) return;
    setLoading(true);
    setError('');
    apiRequest(`/api/analytics/report/class/${classId}/preview`)
      .then(setReport)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [open, classId]);

  if (!open) return null;

  const handleDownloadPdf = async () => {
    try {
      await downloadAuthFile(
        `/api/analytics/export/class/${classId}/pdf`,
        `Attendance_Report_${report?.course_code || 'class'}.pdf`
      );
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDownloadCsv = async () => {
    try {
      await downloadAuthFile(
        `/api/analytics/export/class/${classId}/csv`,
        `Attendance_Report_${report?.course_code || 'class'}.csv`
      );
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="glass-card w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="p-5 border-b border-zinc-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <FileText className="w-5 h-5 text-cyan-400" />
            <div>
              <h3 className="text-base font-semibold text-white">Monthly Attendance PDF Review</h3>
              <p className="text-xs text-zinc-400">Inspect the compiled institutional report and download PDF or CSV</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={handleDownloadCsv} disabled={!report} className="btn-ghost text-xs py-2">
              <Table className="w-3.5 h-3.5" /> Export CSV
            </button>
            <button onClick={handleDownloadPdf} disabled={!report} className="btn-primary text-xs py-2">
              <Download className="w-3.5 h-3.5" /> Download PDF
            </button>
            <button onClick={onClose} className="p-2 text-zinc-400 hover:text-white">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-6 overflow-y-auto bg-zinc-950/70">
          {loading && <p className="text-sm text-zinc-400 text-center py-12">Compiling monthly attendance sheet...</p>}
          {error && <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-300">{error}</div>}

          {report && (
            <div className="bg-white text-zinc-900 rounded-xl shadow-2xl overflow-hidden max-w-3xl mx-auto">
              <div className="bg-[#111218] text-white p-6">
                <p className="text-xs uppercase tracking-widest text-cyan-400">{report.institution}</p>
                <h2 className="text-xl font-bold mt-1">Monthly Attendance Report &mdash; {report.course_code}</h2>
                <p className="text-sm text-zinc-300 mt-0.5">
                  {report.course_name} &middot; {report.department} ({report.semester})
                </p>
              </div>

              <div className="p-6 space-y-5">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 p-4 rounded-lg bg-zinc-100 text-xs">
                  <div>
                    <p className="text-zinc-500">Faculty</p>
                    <p className="font-semibold text-zinc-900 mt-0.5">{report.teacher_name}</p>
                  </div>
                  <div>
                    <p className="text-zinc-500">Lecture Hall</p>
                    <p className="font-semibold text-zinc-900 mt-0.5">{report.room_number}</p>
                  </div>
                  <div>
                    <p className="text-zinc-500">Total Periods</p>
                    <p className="font-semibold text-zinc-900 mt-0.5">{report.total_sessions}</p>
                  </div>
                  <div>
                    <p className="text-zinc-500">Class Average</p>
                    <p className="font-semibold text-indigo-700 mt-0.5">{report.average_attendance}%</p>
                  </div>
                </div>

                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-indigo-600 text-white">
                      <th className="p-2.5 border border-indigo-700">USN / ID</th>
                      <th className="p-2.5 border border-indigo-700">Student Name</th>
                      <th className="p-2.5 border border-indigo-700 text-center">Present</th>
                      <th className="p-2.5 border border-indigo-700 text-center">Absent</th>
                      <th className="p-2.5 border border-indigo-700 text-center">Attendance %</th>
                      <th className="p-2.5 border border-indigo-700 text-center">Standing</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.students.map((s, idx) => (
                      <tr key={s.usn} className={idx % 2 === 1 ? 'bg-zinc-50' : 'bg-white'}>
                        <td className="p-2.5 border border-zinc-200 font-mono">{s.usn}</td>
                        <td className="p-2.5 border border-zinc-200 font-medium">{s.full_name}</td>
                        <td className="p-2.5 border border-zinc-200 text-center">{s.present}</td>
                        <td className="p-2.5 border border-zinc-200 text-center">{s.absent}</td>
                        <td className="p-2.5 border border-zinc-200 text-center font-semibold">{s.percentage}%</td>
                        <td className="p-2.5 border border-zinc-200 text-center">
                          <span className={`px-2 py-0.5 rounded font-semibold ${
                            s.percentage >= 75 ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-700'
                          }`}>
                            {s.standing}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
