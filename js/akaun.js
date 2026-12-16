// Halaman akaun saya — profil, gambar dan tukar password.
import { logout, requireUser } from './auth.js';
import { initProfile, renderUser } from './profile.js';

const loading = document.querySelector('#akaun-loading');
const panel = document.querySelector('#account-panel');
const user = await requireUser();
if (user) {
  loading.hidden = true;
  panel.hidden = false;
  renderUser(user);
  document.querySelector('#must-change-note').hidden = !user.must_change;
  initProfile(updated => { document.querySelector('#must-change-note').hidden = true; renderUser(updated); });
}
document.querySelector('#acc-logout')?.addEventListener('click', async () => {
  await logout();
  location.replace('log-masuk.html');
});
