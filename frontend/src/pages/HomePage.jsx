import React from 'react';
import { Link } from 'react-router-dom';
import { ScanFace, ArrowRight, GraduationCap, Award, Building2, Users, BookOpen, Quote } from 'lucide-react';

const LEADERSHIP = [
  {
    name: 'Dr. Raghavendra Kulkarni',
    role: 'Principal',
    dept: 'Office of the Principal',
    photo: '/images/principal.svg',
    bio: '24+ years in engineering education, driving student-centric research and modern digital campus initiatives.',
  },
  {
    name: 'Dr. Vikram Rao',
    role: 'Dean of Academic Systems',
    dept: 'Institutional Administration',
    photo: '/images/dean.svg',
    bio: 'Leads academic governance, curriculum modernization, and transparent campus analytics.',
  },
  {
    name: 'Prof. Ananya Sharma',
    role: 'Associate Professor & Program Lead',
    dept: 'Department of Data Science',
    photo: '/images/hod-ds.svg',
    bio: 'Ph.D. in Machine Learning; mentors undergraduate research in applied AI and distributed computing.',
  },
  {
    name: 'Prof. Rohit Menon',
    role: 'Assistant Professor',
    dept: 'Department of Computer Science',
    photo: '/images/faculty-cs.svg',
    bio: 'Specializes in Computer Networks, Cloud Systems, and hands-on laboratory instruction.',
  },
];

export default function HomePage() {
  return (
    <div className="min-h-screen bg-obsidian text-zinc-100 flex flex-col">
      {/* Top Navbar */}
      <header className="max-w-6xl w-full mx-auto px-6 py-6 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 to-cyan-500 flex items-center justify-center shadow-lg shadow-indigo-500/20">
            <ScanFace className="w-5 h-5 text-white" />
          </div>
          <div>
            <span className="font-semibold tracking-tight text-lg block leading-none">AuraAttend</span>
            <span className="text-[11px] text-zinc-500">Smart Campus Academic Portal</span>
          </div>
        </div>
        <Link to="/login" className="btn-primary">
          Sign In to Portal
          <ArrowRight className="w-4 h-4" />
        </Link>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-10 space-y-20">
        {/* Hero Section */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-6 space-y-6">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-500/10 border border-indigo-500/30 text-indigo-300 text-xs font-medium">
              <GraduationCap className="w-3.5 h-3.5 text-cyan-400" />
              Est. 1986 &middot; Excellence in Engineering &amp; Applied Sciences
            </div>
            <h1 className="text-4xl sm:text-5xl font-bold tracking-tight text-white leading-[1.12]">
              Empowering Every Classroom with{' '}
              <span className="bg-gradient-to-r from-indigo-400 to-cyan-400 bg-clip-text text-transparent">
                Smart Campus Presence.
              </span>
            </h1>
            <p className="text-zinc-400 text-base leading-relaxed">
              Welcome to the official AuraAttend portal for our institution. Designed for our faculty,
              students, and academic administration to keep classroom attendance effortless, transparent,
              and focused on learning.
            </p>
            <div className="flex flex-wrap gap-4 pt-1">
              <Link to="/login" className="btn-primary px-6 py-3 text-sm">
                Access Your Account
                <ArrowRight className="w-4 h-4" />
              </Link>
              <a href="#campus-leadership" className="btn-ghost px-6 py-3 text-sm">
                Meet Leadership &amp; Faculty
              </a>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="glass-card p-3 overflow-hidden">
              <img
                src="/images/campus-banner.svg"
                alt="Campus Academic Block"
                className="w-full rounded-xl object-cover"
              />
              <div className="grid grid-cols-3 gap-3 pt-3 px-2 pb-1 text-center">
                <div className="p-2.5 rounded-xl bg-elevated/70">
                  <p className="text-lg font-bold text-white">3,400+</p>
                  <p className="text-[11px] text-zinc-400">Active Students</p>
                </div>
                <div className="p-2.5 rounded-xl bg-elevated/70">
                  <p className="text-lg font-bold text-cyan-400">180+</p>
                  <p className="text-[11px] text-zinc-400">Dedicated Faculty</p>
                </div>
                <div className="p-2.5 rounded-xl bg-elevated/70">
                  <p className="text-lg font-bold text-indigo-400">12</p>
                  <p className="text-[11px] text-zinc-400">Academic Departments</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* About the Institution + Principal's Note */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <div className="lg:col-span-7 glass-card p-7 space-y-4">
            <span className="text-xs uppercase tracking-widest text-cyan-400 font-semibold">About Our Institution</span>
            <h2 className="text-2xl font-semibold text-white">
              Building Tomorrow&apos;s Engineers on a Connected Campus
            </h2>
            <p className="text-sm text-zinc-400 leading-relaxed">
              Our college blends rigorous academic foundations with modern research labs, interdisciplinary
              departments, and digital classroom tools. By automating routine classroom administration through
              AuraAttend, faculty reclaim valuable lecture hours for mentoring and interactive problem-solving,
              while students gain full visibility into their semester standing.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
              <div className="p-3.5 rounded-xl bg-elevated border border-zinc-800 space-y-1">
                <Award className="w-4 h-4 text-indigo-400" />
                <p className="text-sm font-medium text-white">NAAC Accredited</p>
                <p className="text-xs text-zinc-400">Recognized academic standards</p>
              </div>
              <div className="p-3.5 rounded-xl bg-elevated border border-zinc-800 space-y-1">
                <Building2 className="w-4 h-4 text-cyan-400" />
                <p className="text-sm font-medium text-white">Smart Lecture Halls</p>
                <p className="text-xs text-zinc-400">AI-assisted digital classrooms</p>
              </div>
              <div className="p-3.5 rounded-xl bg-elevated border border-zinc-800 space-y-1">
                <BookOpen className="w-4 h-4 text-emerald-400" />
                <p className="text-sm font-medium text-white">Student First</p>
                <p className="text-xs text-zinc-400">Transparent academic tracking</p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 glass-card p-7 flex flex-col justify-between gap-5">
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-indigo-400 text-xs font-semibold uppercase tracking-widest">
                <Quote className="w-4 h-4" />
                Principal&apos;s Message
              </div>
              <p className="text-sm text-zinc-300 leading-relaxed italic">
                &ldquo;Discipline, curiosity, and meaningful interaction between faculty and students form the
                cornerstone of great education. AuraAttend allows our teachers to spend every minute teaching
                and mentoring rather than calling out roll numbers.&rdquo;
              </p>
            </div>
            <div className="flex items-center gap-3.5 pt-4 border-t border-zinc-800">
              <img
                src="/images/principal.svg"
                alt="Dr. Raghavendra Kulkarni"
                className="w-12 h-12 rounded-full object-cover border border-indigo-500/40"
              />
              <div>
                <p className="text-sm font-semibold text-white">Dr. Raghavendra Kulkarni</p>
                <p className="text-xs text-zinc-400">Principal &amp; Professor of Engineering</p>
              </div>
            </div>
          </div>
        </section>

        {/* Principal & Faculty Showcase */}
        <section id="campus-leadership" className="space-y-6 pb-8">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <span className="text-xs uppercase tracking-widest text-cyan-400 font-semibold flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5" /> Leadership &amp; Faculty
              </span>
              <h2 className="text-2xl font-semibold text-white mt-1">Academic Mentors Guiding Our Campus</h2>
            </div>
            <Link to="/login" className="text-xs text-indigo-400 hover:text-indigo-300 font-medium">
              Faculty &amp; Student Login &rarr;
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {LEADERSHIP.map((person) => (
              <div key={person.name} className="glass-card p-4 space-y-3.5 hover:border-zinc-700 transition-colors">
                <img
                  src={person.photo}
                  alt={person.name}
                  className="w-full aspect-square rounded-xl object-cover border border-zinc-800"
                />
                <div>
                  <h3 className="text-sm font-semibold text-white">{person.name}</h3>
                  <p className="text-xs text-cyan-400 font-medium mt-0.5">{person.role}</p>
                  <p className="text-[11px] text-zinc-500">{person.dept}</p>
                </div>
                <p className="text-xs text-zinc-400 leading-relaxed">{person.bio}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-zinc-900 py-6 text-center text-xs text-zinc-500">
        &copy; {new Date().getFullYear()} AuraAttend Campus Portal &middot; Academic Excellence &amp; Smart Classrooms
      </footer>
    </div>
  );
}
