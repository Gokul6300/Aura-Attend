import React from 'react';

export function getInitials(fullName = '') {
  const cleaned = fullName
    .replace(/^(Dr\.|Prof\.|Mr\.|Ms\.|Mrs\.)\s+/i, '')
    .trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export default function UserAvatar({ name, avatarUrl, size = 'md' }) {
  const sizeClass =
    size === 'lg'
      ? 'w-14 h-14 text-base'
      : size === 'sm'
      ? 'w-8 h-8 text-xs'
      : 'w-10 h-10 text-sm';

  if (avatarUrl) {
    return (
      <img
        src={avatarUrl}
        alt={name}
        className={`${sizeClass} rounded-full object-cover border border-indigo-500/40 shrink-0`}
      />
    );
  }

  return (
    <div
      className={`${sizeClass} rounded-full bg-indigo-500/20 border border-indigo-500/40 flex items-center justify-center text-indigo-300 font-semibold shrink-0`}
    >
      {getInitials(name)}
    </div>
  );
}
