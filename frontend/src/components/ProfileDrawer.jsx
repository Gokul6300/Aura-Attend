import React from 'react';
import {
  X, Mail, Phone, Building2, BadgeCheck, Clock, BookOpen, ShieldCheck,
  GraduationCap, MapPin, Briefcase, Calendar, Sparkles
} from 'lucide-react';
import UserAvatar from './UserAvatar';

export default function ProfileDrawer({ user, open, onClose }) {
  if (!open || !user) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-sm">
      <div className="w-full max-w-md bg-surface border-l border-zinc-800 h-full overflow-y-auto p-6 flex flex-col gap-6">
        <div className="flex items-center justify-between border-b border-zinc-800 pb-4">
          <div className="flex items-center gap-3.5">
            <UserAvatar name={user.full_name} avatarUrl={user.avatar_url} size="lg" />
            <div>
              <span className="text-[11px] uppercase tracking-widest text-cyan-400 font-semibold">
                {user.role} profile
              </span>
              <h2 className="text-lg font-semibold text-white">{user.full_name}</h2>
              <p className="text-xs text-zinc-400">{user.identifier_code}</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 rounded-lg hover:bg-zinc-800 text-zinc-400">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 rounded-xl bg-elevated border border-zinc-800 space-y-2.5 text-sm">
          <div className="flex items-center gap-2.5 text-zinc-100">
            <BadgeCheck className="w-4 h-4 text-indigo-400 shrink-0" />
            <span className="font-medium">{user.designation || user.role}</span>
          </div>
          <div className="flex items-center gap-2.5 text-zinc-400">
            <Building2 className="w-4 h-4 text-zinc-500 shrink-0" />
            <span>Department: {user.department}</span>
          </div>
          {user.qualification && (
            <div className="flex items-center gap-2.5 text-zinc-400">
              <GraduationCap className="w-4 h-4 text-zinc-500 shrink-0" />
              <span>Qualification: {user.qualification}</span>
            </div>
          )}
          {user.experience_years != null && (
            <div className="flex items-center gap-2.5 text-zinc-400">
              <Briefcase className="w-4 h-4 text-zinc-500 shrink-0" />
              <span>Experience: {user.experience_years} years</span>
            </div>
          )}
          {user.office_room && (
            <div className="flex items-center gap-2.5 text-zinc-400">
              <MapPin className="w-4 h-4 text-zinc-500 shrink-0" />
              <span>Cabin / Office: {user.office_room}</span>
            </div>
          )}
          {user.specialization && (
            <div className="flex items-center gap-2.5 text-zinc-400">
              <Sparkles className="w-4 h-4 text-zinc-500 shrink-0" />
              <span>Specialization: {user.specialization}</span>
            </div>
          )}
          {user.joined_date && (
            <div className="flex items-center gap-2.5 text-zinc-400">
              <Calendar className="w-4 h-4 text-zinc-500 shrink-0" />
              <span>Joined: {user.joined_date}</span>
            </div>
          )}
          <div className="flex items-center gap-2.5 text-zinc-400">
            <Mail className="w-4 h-4 text-zinc-500 shrink-0" />
            <span>{user.email}</span>
          </div>
          {user.phone && (
            <div className="flex items-center gap-2.5 text-zinc-400">
              <Phone className="w-4 h-4 text-zinc-500 shrink-0" />
              <span>{user.phone}</span>
            </div>
          )}
          {!user.avatar_url && (user.role === 'teacher' || user.role === 'student') && (
            <p className="text-[11px] text-zinc-500 pt-2 border-t border-zinc-800/80">
              Profile photo is managed by the Administrator. Initials remain shown if you prefer not to upload one.
            </p>
          )}
        </div>

        {user.role === 'teacher' && user.teacher_details && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 rounded-xl bg-elevated border border-zinc-800">
                <p className="text-xs text-zinc-400">Periods Conducted</p>
                <p className="text-xl font-bold text-white mt-0.5">{user.teacher_details.sessions_conducted}</p>
              </div>
              <div className="p-3 rounded-xl bg-elevated border border-zinc-800">
                <p className="text-xs text-zinc-400">Periods Accepted</p>
                <p className="text-xl font-bold text-emerald-400 mt-0.5">{user.teacher_details.sessions_accepted}</p>
              </div>
            </div>
            <h3 className="text-sm font-semibold text-zinc-200 flex items-center gap-2 pt-1">
              <BookOpen className="w-4 h-4 text-indigo-400" />
              Assigned Classes ({user.teacher_details.total_classes_assigned})
            </h3>
            <div className="space-y-2.5">
              {user.teacher_details.assigned_classes.map((cls) => (
                <div key={cls.id} className="p-3.5 rounded-xl bg-elevated/70 border border-zinc-800">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-mono text-cyan-400">{cls.course_code}</span>
                    <span className="text-xs text-zinc-400">{cls.room_number} &middot; {cls.camera_id}</span>
                  </div>
                  <p className="text-sm font-medium text-white mt-1">{cls.course_name}</p>
                  <p className="text-xs text-zinc-400 mt-1">
                    {cls.schedule_label} &middot; {cls.enrolled_students} students
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {user.role === 'student' && user.student_details && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3.5 rounded-xl bg-elevated border border-zinc-800">
                <p className="text-xs text-zinc-400">Classes Attended</p>
                <p className="text-xl font-bold text-white mt-1">
                  {user.student_details.classes_attended} / {user.student_details.total_sessions_logged}
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-elevated border border-zinc-800">
                <p className="text-xs text-zinc-400">Attendance Rate</p>
                <p className={`text-xl font-bold mt-1 ${
                  user.student_details.overall_percentage >= 75 ? 'text-emerald-400' : 'text-rose-400'
                }`}>
                  {user.student_details.overall_percentage}%
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-zinc-200 flex items-center gap-2">
                <Clock className="w-4 h-4 text-cyan-400" />
                Recent Entry Timestamps
              </h3>
              {(user.student_details.recent_entries || []).slice(0, 8).map((entry, idx) => (
                <div key={idx} className="p-3 rounded-xl bg-elevated/70 border border-zinc-800 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-white truncate">
                      {entry.course_code} &mdash; {entry.course_name}
                    </p>
                    <p className="text-xs text-zinc-400">
                      {entry.status === 'absent'
                        ? `Absent (${entry.session_date})`
                        : `Entered: ${new Date(entry.check_in_time).toLocaleString()}`}
                    </p>
                  </div>
                  <span className={`text-xs px-2 py-1 rounded-md font-medium shrink-0 ${
                    entry.status === 'present'
                      ? 'bg-emerald-500/15 text-emerald-400'
                      : entry.status === 'late'
                      ? 'bg-amber-500/15 text-amber-400'
                      : 'bg-rose-500/15 text-rose-400'
                  }`}>
                    {entry.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {user.role === 'admin' && user.admin_details && (
          <div className="p-4 rounded-xl bg-indigo-500/10 border border-indigo-500/30 space-y-2">
            <div className="flex items-center gap-2 text-indigo-300 font-medium text-sm">
              <ShieldCheck className="w-4 h-4" />
              {user.admin_details.authority_level}
            </div>
            <p className="text-xs text-zinc-400">
              Overseeing {user.admin_details.total_teachers} faculty, {user.admin_details.total_students} students, and{' '}
              {user.admin_details.total_classes} classrooms.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
