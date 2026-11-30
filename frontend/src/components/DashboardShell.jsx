import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ScanFace, LogOut, ChevronRight } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import ProfileDrawer from './ProfileDrawer';
import UserAvatar from './UserAvatar';

export default function DashboardShell({ navItems, activeTab, setActiveTab, pageTitle, pageSubtitle, children }) {
  const { user, logout, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const [profileOpen, setProfileOpen] = useState(false);

  const handleOpenProfile = async () => {
    setProfileOpen(true);
    await refreshProfile();
  };

  const handleLogout = async () => {
    await logout();
    navigate('/');
  };

  return (
    <div className="flex min-h-screen bg-obsidian text-zinc-100">
      <aside className="w-72 shrink-0 bg-surface border-r border-zinc-800/80 min-h-screen flex flex-col p-5 gap-7">
        <div className="flex items-center gap-3 px-2">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 to-cyan-500 flex items-center justify-center shadow-lg shadow-indigo-500/20">
            <ScanFace className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-base font-semibold tracking-tight text-white">AuraAttend</h1>
            <p className="text-[11px] text-zinc-500 uppercase tracking-wider">{user?.role} portal</p>
          </div>
        </div>

        <button
          onClick={handleOpenProfile}
          className="w-full text-left p-3.5 rounded-2xl bg-elevated border border-zinc-800 hover:border-indigo-500/50 transition-all group"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <UserAvatar name={user?.full_name} avatarUrl={user?.avatar_url} />
              <div className="min-w-0">
                <p className="text-sm font-medium text-white truncate">{user?.full_name}</p>
                <p className="text-xs text-zinc-400 truncate">{user?.designation}</p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-zinc-500 group-hover:text-indigo-400 shrink-0" />
          </div>
          <p className="text-[11px] text-cyan-400 mt-2.5 font-medium">View complete profile &rarr;</p>
        </button>

        <nav className="space-y-1.5 flex-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
                  isActive
                    ? 'bg-indigo-500/15 text-indigo-300 border border-indigo-500/30'
                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-elevated'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="w-4 h-4" />
                  {item.label}
                </span>
                {item.badge > 0 && (
                  <span className="px-2 py-0.5 text-[11px] rounded-full bg-amber-500/20 text-amber-300 font-semibold">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="px-2 pt-4 border-t border-zinc-800/70 text-[11px] text-zinc-500">
          AuraAttend Academic Suite &middot; v2.0
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        {/* Persistent Top Header with Sign Out in Top-Right Corner */}
        <header className="sticky top-0 z-30 h-16 px-8 bg-obsidian/85 backdrop-blur-xl border-b border-zinc-800/80 flex items-center justify-between">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-white truncate">{pageTitle}</h2>
            {pageSubtitle && <p className="text-xs text-zinc-400 truncate">{pageSubtitle}</p>}
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              onClick={handleOpenProfile}
              className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-surface border border-zinc-800 hover:border-zinc-700 text-xs text-zinc-300"
            >
              <UserAvatar name={user?.full_name} avatarUrl={user?.avatar_url} size="sm" />
              <span>{user?.full_name}</span>
            </button>
            <button
              onClick={handleLogout}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs font-medium hover:bg-rose-500/20 transition-all"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </header>

        <main className="flex-1 p-8 max-w-7xl w-full space-y-6">{children}</main>
      </div>

      <ProfileDrawer user={user} open={profileOpen} onClose={() => setProfileOpen(false)} />
    </div>
  );
}
