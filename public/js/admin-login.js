import { api, mountTopbar, esc, toast } from './api.js';

await mountTopbar('#topbar');

const step1 = document.getElementById('step-1');
const step2 = document.getElementById('step-2');
let challenge = null;

document.getElementById('identify-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const fullName = document.getElementById('full-name').value.trim();
  const email = document.getElementById('email').value.trim();
  try {
    const data = await api('/auth/admin/auth/start', { method: 'POST', body: { fullName, email } });
    challenge = data;
    step1.classList.add('hidden');
    step2.classList.remove('hidden');
    document.getElementById('challenge-summary').textContent = `${esc(email)} · code expires at ${new Date(data.expiresAt).toLocaleTimeString('en-GB')}`;
    const message = document.getElementById('step-1-message');
    message.classList.remove('hidden');
    message.textContent = data.message;
    toast('Verification challenge created.', 'ok');
  } catch (error) {
    const message = document.getElementById('step-1-message');
    message.classList.remove('hidden');
    message.className = 'notice error';
    message.textContent = error.message;
  }
});

document.getElementById('verify-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const code = document.getElementById('code').value.trim();
  try {
    const data = await api('/auth/admin/auth/verify', {
      method: 'POST',
      body: { challengeId: challenge ? challenge.challengeId : undefined, code, fullName: document.getElementById('full-name').value.trim() },
    });
    toast('Administrator session created.', 'ok');
    window.location.href = data.redirect || '/admin';
  } catch (error) {
    toast(error.message, 'error');
  }
});

document.getElementById('restart').addEventListener('click', () => {
  challenge = null;
  step2.classList.add('hidden');
  step1.classList.remove('hidden');
});
