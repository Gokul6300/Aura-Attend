import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';

export default function StudentSlotMatrix({
  semesters = [],
  selectedSemester,
  selectedSemesterMeta,
  slotSummary,
  dailyMatrix = [],
  onSelectSemester,
}) {
  const [mode, setMode] = useState('current'); // 'current' | 'previous'
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const latestSem = semesters[0]?.semester;
  const previousSemesters = semesters.slice(1);

  const handleModeSwitch = (nextMode) => {
    setMode(nextMode);
    if (nextMode === 'current' && latestSem && selectedSemester !== latestSem) {
      onSelectSemester(latestSem);
    } else if (nextMode === 'previous' && previousSemesters.length > 0 && selectedSemester === latestSem) {
      onSelectSemester(previousSemesters[0].semester);
    }
  };

  const pct = slotSummary?.present_percentage ?? 0;
  const denom = slotSummary?.all_scheduled_slots || slotSummary?.total_slots || 0;
  const semNum = selectedSemesterMeta?.semester_number || 5;
  const academicYear = selectedSemesterMeta?.academic_year || '2026-27 - Odd';

  const cellStyle = (code) => {
    if (code === 'P') {
      return 'bg-emerald-500/15 text-emerald-400 border-emerald-500/20 font-semibold';
    }
    if (code === 'A') {
      return 'bg-rose-500/15 text-rose-400 border-rose-500/20 font-semibold';
    }
    if (code === 'NA') {
      return 'bg-sky-500/15 text-sky-300 border-sky-500/20 font-semibold';
    }
    return 'bg-transparent text-zinc-600 border-zinc-800/40';
  };

  return (
    <div className="space-y-4">
      {/* Current / Previous Toggle Bar (Matches mobile view) */}
      <div className="flex items-center gap-6 border-b border-zinc-800 px-1">
        <button
          onClick={() => handleModeSwitch('current')}
          className={`pb-2.5 text-sm font-semibold border-b-2 transition-colors ${
            mode === 'current'
              ? 'border-indigo-400 text-white'
              : 'border-transparent text-zinc-500 hover:text-zinc-300'
          }`}
        >
          Current
        </button>
        <button
          onClick={() => handleModeSwitch('previous')}
          disabled={previousSemesters.length === 0}
          className={`pb-2.5 text-sm font-semibold border-b-2 transition-colors disabled:opacity-40 ${
            mode === 'previous'
              ? 'border-indigo-400 text-white'
              : 'border-transparent text-zinc-500 hover:text-zinc-300'
          }`}
        >
          Previous
        </button>
      </div>

      {/* Semester Progress Card */}
      <div className="relative p-4 rounded-2xl bg-elevated border border-zinc-800">
        <button
          type="button"
          onClick={() => setDropdownOpen((o) => !o)}
          className="w-full flex items-center justify-between gap-4 text-left"
        >
          <div className="flex items-center gap-4 flex-1 min-w-0">
            <div className="w-14 h-14 rounded-xl bg-surface border border-zinc-700/80 flex flex-col items-center justify-center shrink-0">
              <span className="text-[11px] text-zinc-400 leading-none">Sem</span>
              <span className="text-lg font-bold text-white leading-tight mt-0.5">{semNum}</span>
            </div>
            <div className="flex-1 min-w-0 space-y-2">
              <p className="text-sm font-medium text-zinc-200">A.Y. {academicYear}</p>
              <div className="flex items-center gap-3">
                <div className="flex-1 h-2 rounded-full bg-zinc-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      pct >= 75
                        ? 'bg-gradient-to-r from-emerald-500 to-teal-400'
                        : 'bg-gradient-to-r from-emerald-500 via-amber-400 to-rose-400'
                    }`}
                    style={{ width: `${Math.min(100, pct)}%` }}
                  />
                </div>
                <span className={`text-sm font-bold shrink-0 ${pct >= 75 ? 'text-emerald-400' : 'text-amber-300'}`}>
                  {pct.toFixed(2)}%
                </span>
              </div>
            </div>
          </div>
          <ChevronDown className={`w-5 h-5 text-zinc-400 transition-transform ${dropdownOpen ? 'rotate-180' : ''}`} />
        </button>

        {dropdownOpen && semesters.length > 0 && (
          <div className="mt-3 pt-3 border-t border-zinc-800 grid grid-cols-1 sm:grid-cols-2 gap-2">
            {semesters.map((s) => (
              <button
                key={s.semester}
                onClick={() => {
                  onSelectSemester(s.semester);
                  setMode(s.semester === latestSem ? 'current' : 'previous');
                  setDropdownOpen(false);
                }}
                className={`px-3 py-2 rounded-xl text-xs flex items-center justify-between border transition-all ${
                  s.semester === selectedSemester
                    ? 'bg-indigo-500/15 border-indigo-500/40 text-white'
                    : 'bg-surface border-zinc-800 text-zinc-400 hover:text-white'
                }`}
              >
                <span>{s.label}</span>
                <span className="font-mono font-semibold">{s.percentage.toFixed(2)}%</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 4-Metric Summary Strip: Present / Absent / Pending / No Attendance */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 rounded-2xl bg-elevated/80 border border-zinc-800 text-xs sm:text-sm">
        <div className="flex items-center justify-between sm:justify-start sm:gap-2">
          <span className="text-emerald-400 font-medium">Present :</span>
          <span className="font-semibold text-white">
            {slotSummary?.present_slots ?? 0} <span className="text-zinc-500">/ {denom}</span>
          </span>
        </div>
        <div className="flex items-center justify-between sm:justify-start sm:gap-2">
          <span className="text-rose-400 font-medium">Absent :</span>
          <span className="font-semibold text-white">
            {slotSummary?.absent_slots ?? 0} <span className="text-zinc-500">/ {denom}</span>
          </span>
        </div>
        <div className="flex items-center justify-between sm:justify-start sm:gap-2">
          <span className="text-amber-400 font-medium">Pending :</span>
          <span className="font-semibold text-white">
            {slotSummary?.pending_slots ?? 0} <span className="text-zinc-500">/ {denom}</span>
          </span>
        </div>
        <div className="flex items-center justify-between sm:justify-start sm:gap-2">
          <span className="text-sky-400 font-medium">No Attendance :</span>
          <span className="font-semibold text-white">
            {slotSummary?.no_attendance_slots ?? 0} <span className="text-zinc-500">/ {denom}</span>
          </span>
        </div>
      </div>

      {/* Legend */}
      <div className="px-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-400">
        <span><strong className="text-emerald-400">P</strong> = Present</span>
        <span><strong className="text-rose-400">A</strong> = Absent</span>
        <span><strong className="text-sky-300">NA</strong> = No Attendance</span>
        <span><strong className="text-zinc-300">-</strong> = No Lecture/Lab</span>
        <span className="text-zinc-500 ml-auto hidden sm:inline">Hover any slot cell for subject details</span>
      </div>

      {/* Date x Slot 1-6 Matrix Table */}
      <div className="rounded-2xl border border-zinc-800 overflow-hidden bg-surface/60">
        <div className="overflow-x-auto">
          <table className="w-full text-center border-collapse min-w-[520px]">
            <thead>
              <tr className="bg-elevated/90 border-b border-zinc-800 text-xs font-semibold text-zinc-300">
                <th className="py-3 px-4 text-left w-36">Date</th>
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <th key={n} className="py-3 px-2">
                    <span className="block text-[11px] text-zinc-500 font-normal">Slot</span>
                    <span>{n}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70 text-sm">
              {dailyMatrix.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-xs text-zinc-500">
                    No lecture/lab slots recorded for {selectedSemester}.
                  </td>
                </tr>
              ) : (
                dailyMatrix.map((row) => (
                  <tr key={row.date_iso} className="hover:bg-elevated/30 transition-colors">
                    <td className="py-3 px-4 text-left">
                      <span className="block text-xs sm:text-sm font-medium text-zinc-100">{row.date_display}</span>
                      <span className="block text-[11px] text-zinc-500">{row.day_short}</span>
                    </td>
                    {row.slots.map((cell) => (
                      <td key={cell.slot} className="p-1.5">
                        <div
                          title={
                            cell.course_code
                              ? `${cell.course_code} - ${cell.course_name} (${cell.slot_type})${
                                  cell.check_in_time ? ' • ' + new Date(cell.check_in_time).toLocaleTimeString() : ''
                                }`
                              : 'No Lecture / Lab scheduled'
                          }
                          className={`h-11 rounded-lg border flex items-center justify-center text-sm transition-transform hover:scale-[1.03] ${cellStyle(
                            cell.code
                          )}`}
                        >
                          {cell.code}
                        </div>
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
