import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { LogOut, ChevronRight, ScanFace, Menu, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import ProfileDrawer from './ProfileDrawer';

function getInitials(name = '') {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('') || 'U';
}

export default function DashboardShell({
  navItems = [],
  activeTab,
  setActiveTab,
  pageTitle,
  pageSubtitle,
  children,
}) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  // Lock background scroll while the mobile sidebar drawer is open
  useEffect(() => {
    document.body.style.overflow = mobileNavOpen ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [mobileNavOpen]);

  const handleLogout = () => {
    setMobileNavOpen(false);
    logout();
    navigate('/login');
  };

  const handleSelectTab = (tabId) => {
    setActiveTab(tabId);
    setMobileNavOpen(false);
  };

  const handleOpenProfile = () => {
    setMobileNavOpen(false);
    setProfileOpen(true);
  };

  const roleLabel =
    user?.role === 'admin'
      ? 'ADMIN'
      : user?.role === 'student'
        ? 'STUDENT'
        : 'TEACHER';

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex">
      {/* Dark backdrop on mobile when sidebar drawer is open */}
      {mobileNavOpen && (
        <div
          onClick={() => setMobileNavOpen(false)}
          aria-hidden="true"
          className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm lg:hidden"
        />
      )}

      {/* Slide-out drawer on mobile, persistent sidebar on desktop (lg+) */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-72 max-w-[82vw] bg-surface border-r border-zinc-800/80 flex flex-col transform transition-transform duration-200 ease-out lg:static lg:translate-x-0 lg:w-64 lg:shrink-0 ${
          mobileNavOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full'
        }`}
      >
        {/* Brand Header + Mobile Close Button */}
        <div className="p-4 flex items-center justify-between border-b border-zinc-800/70">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500 to-cyan-500 flex items-center justify-center shrink-0 shadow-lg shadow-indigo-500/20">
              <ScanFace className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base font-bold text-white tracking-tight truncate">
                AuraAttend
              </h1>
              <p className="text-[10px] font-semibold tracking-wider uppercase text-zinc-400">
                <span className="px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 mr-1">
                  {roleLabel}
                </span>
                PORTAL
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close navigation menu"
            className="lg:hidden p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-elevated active:scale-95"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Clickable Profile Card */}
        <div className="p-3.5">
          <button
            type="button"
            onClick={handleOpenProfile}
            className="w-full text-left p-3 rounded-2xl bg-elevated/80 border border-zinc-800 hover:border-indigo-500/40 transition-all space-y-2.5"
          >
            <div className="flex items-center gap-3">
              {user?.avatar_url ? (
                <img
                  src={user.avatar_url}
                  alt={user.full_name}
                  className="w-10 h-10 rounded-full object-cover border border-zinc-700 shrink-0"
                />
              ) : (
                <div className="w-10 h-10 rounded-full bg-indigo-500/20 border border-indigo-500/30 text-indigo-300 font-semibold text-xs flex items-center justify-center shrink-0">
                  {getInitials(user?.full_name)}
                </div>
              )}

              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-white truncate">
                  {user?.full_name || 'User'}
                </p>
                <p className="text-xs text-zinc-400 truncate">
                  {user?.designation || user?.department || user?.identifier_code}
                </p>
              </div>
              <ChevronRight className="w-4 h-4 text-zinc-500 shrink-0" />
            </div>

            <span className="block text-[11px] font-medium text-cyan-400">
              View complete profile &rarr;
            </span>
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 px-3 py-2 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectTab(item.id)}
                className={`w-full flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl text-sm font-medium transition-all ${
                  active
                    ? 'bg-indigo-500/15 text-white border border-indigo-500/35'
                    : 'text-zinc-400 hover:text-white hover:bg-elevated/60 border border-transparent'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  {Icon && (
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        active ? 'text-cyan-400' : 'text-zinc-500'
                      }`}
                    />
                  )}
                  <span className="truncate">{item.label}</span>
                </span>

                {item.badge > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-500 text-white shrink-0">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom Sign Out inside mobile drawer */}
        <div className="p-3 border-t border-zinc-800/70 lg:hidden">
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs font-semibold"
          >
            <LogOut className="w-4 h-4" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content Area (min-w-0 prevents horizontal overflow on phones) */}
      <div className="flex-1 min-w-0 flex flex-col min-h-screen">
        {/* Sticky Top Header */}
        <header className="sticky top-0 z-30 bg-zinc-950/90 backdrop-blur-md border-b border-zinc-800/80 px-3.5 sm:px-6 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {/* Hamburger Menu Button (Visible on Mobile / Tablet) */}
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2.5 rounded-xl bg-elevated border border-zinc-800 text-zinc-200 hover:text-white active:scale-95 shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="min-w-0">
              <h2 className="text-base sm:text-xl font-bold text-white truncate">
                {pageTitle}
              </h2>
              {pageSubtitle && (
                <p className="hidden sm:block text-xs text-zinc-400 truncate mt-0.5">
                  {pageSubtitle}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20 text-xs font-medium transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Sign Out</span>
          </button>
        </header>

        {/* Page Body */}
        <main className="flex-1 p-3.5 sm:p-6 space-y-5 overflow-x-hidden">
          {children}
        </main>
      </div>

      {/* Existing Profile Slide-Over Drawer */}
      <ProfileDrawer
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
      />
    </div>
  );
}