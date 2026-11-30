import React, { useState } from 'react';
import { X, Upload, Trash2, Image as ImageIcon } from 'lucide-react';
import { apiRequest } from '../lib/api';
import UserAvatar from './UserAvatar';

function resizeImageToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const size = 256;
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = reject;
      img.src = e.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export default function EditPhotoModal({ open, onClose, targetUser, onUpdated }) {
  const [previewUrl, setPreviewUrl] = useState(targetUser?.avatar_url || '');
  const [urlInput, setUrlInput] = useState(targetUser?.avatar_url || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  if (!open || !targetUser) return null;

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await resizeImageToBase64(file);
      setPreviewUrl(dataUrl);
      setUrlInput(dataUrl);
      setError('');
    } catch {
      setError('Could not process selected image file.');
    }
  };

  const handleSave = async (nextUrl) => {
    setSaving(true);
    setError('');
    try {
      await apiRequest(`/api/admin/users/${targetUser.id}/photo`, {
        method: 'PATCH',
        body: JSON.stringify({ avatar_url: nextUrl || null }),
      });
      if (onUpdated) onUpdated();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="glass-card w-full max-w-md p-6 space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <ImageIcon className="w-5 h-5 text-cyan-400" />
            <div>
              <h3 className="text-base font-semibold text-white">Manage Profile Photo</h3>
              <p className="text-xs text-zinc-400">
                {targetUser.full_name} ({targetUser.identifier_code})
              </p>
            </div>
          </div>
          <button onClick={onClose} className="text-zinc-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex items-center gap-4 p-4 rounded-xl bg-elevated border border-zinc-800">
          <UserAvatar name={targetUser.full_name} avatarUrl={previewUrl || null} size="lg" />
          <div className="text-xs text-zinc-400 space-y-1">
            <p className="text-zinc-200 font-medium">Privacy Respect Enabled</p>
            <p>
              Upload a photo only with consent. If removed or left blank, initials (first letter of name &amp; surname) are shown automatically.
            </p>
          </div>
        </div>

        <div className="space-y-3">
          <label className="btn-ghost w-full cursor-pointer">
            <Upload className="w-4 h-4 text-cyan-400" />
            Upload Photo from Computer
            <input type="file" accept="image/*" onChange={handleFileChange} className="hidden" />
          </label>

          <div>
            <label className="text-xs text-zinc-400 block mb-1">Or paste an Image URL</label>
            <input
              value={urlInput.startsWith('data:') ? '(Uploaded image ready to save)' : urlInput}
              onChange={(e) => {
                setUrlInput(e.target.value);
                setPreviewUrl(e.target.value);
              }}
              placeholder="https://example.com/photo.jpg"
              className="input-dark"
            />
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
            {error}
          </div>
        )}

        <div className="flex items-center justify-between pt-2">
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSave(null)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs font-medium hover:bg-rose-500/20"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Remove Photo (Use Initials)
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSave(previewUrl)}
            className="btn-primary text-xs"
          >
            {saving ? 'Saving...' : 'Save Photo'}
          </button>
        </div>
      </div>
    </div>
  );
}
