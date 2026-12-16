// Profil pengguna: nama, telefon, gambar (dikecilkan di pelayar) dan tukar password.
import { apiPost } from './api.js';
import { getStoredUser } from './api.js';
import { showToast } from './ui.js';

const $ = s => document.querySelector(s);
let pendingAvatar = null; // null = kekal; '' = buang; dataURL = baharu

export function renderUser(user) {
  if (!user) return;
  $('#acc-name') && ($('#acc-name').textContent = user.name || user.email);
  const roleLabel = { admin: 'Pentadbir', guru: 'Guru', ibu_bapa: 'Ibu bapa' }[user.role] || user.role;
  $('#acc-meta') && ($('#acc-meta').textContent = `${user.email} · ${roleLabel}`);
  $('#acc-admin-link') && ($('#acc-admin-link').hidden = user.role !== 'admin');
  const avatar = $('#acc-avatar');
  if (avatar) { avatar.hidden = !user.avatar; if (user.avatar) avatar.src = user.avatar; else avatar.removeAttribute('src'); }
  const name = $('#prof-name'); if (name) name.value = user.name || '';
  const phone = $('#prof-phone'); if (phone) phone.value = user.phone || '';
  const remove = $('#prof-remove-avatar'); if (remove) remove.hidden = !user.avatar;
}

function compressImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 256 / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = reject;
    img.src = url;
  });
}

export function initProfile(onUpdated) {
  $('#prof-file')?.addEventListener('change', async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/') || file.size > 8_000_000) {
      $('#profile-msg').textContent = 'Gambar tidak sah atau melebihi 8 MB.';
      e.target.value = '';
      return;
    }
    try {
      pendingAvatar = await compressImage(file);
      const av = $('#acc-avatar');
      av.hidden = false; av.src = pendingAvatar;
      $('#prof-remove-avatar').hidden = false;
    } catch { $('#profile-msg').textContent = 'Gambar tidak dapat dibaca.'; }
  });

  $('#prof-remove-avatar')?.addEventListener('click', () => {
    pendingAvatar = '';
    const av = $('#acc-avatar');
    av.hidden = true; av.removeAttribute('src');
    $('#prof-remove-avatar').hidden = true;
    $('#prof-file').value = '';
  });

  $('#profile-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    const body = { name: $('#prof-name').value.trim(), phone: $('#prof-phone').value.trim() };
    if (pendingAvatar !== null) body.avatar = pendingAvatar;
    try {
      const r = await apiPost('/api/auth/profile', body, { auth: true, timeout: 10000 });
      pendingAvatar = null;
      renderUser(r.user);
      $('#profile-msg').textContent = 'Profil berjaya dikemas kini.';
      showToast('Profil disimpan.');
      onUpdated?.(r.user);
    } catch (err) { $('#profile-msg').textContent = err.message; }
  });

  $('#password-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    if ($('#pw-new').value !== $('#pw-confirm').value) {
      $('#profile-msg').textContent = 'Password baharu dan pengesahan tidak sepadan.';
      return;
    }
    try {
      await apiPost('/api/auth/change-password', {
        current_password: $('#pw-current').value,
        new_password: $('#pw-new').value,
      }, { auth: true, timeout: 10000 });
      e.target.reset();
      $('#profile-msg').textContent = 'Password berjaya dikemas kini. Sesi peranti lain ditamatkan.';
      showToast('Password dikemas kini.');
    } catch (err) { $('#profile-msg').textContent = err.message; }
  });

  const cached = getStoredUser();
  if (cached) renderUser(cached);
}
