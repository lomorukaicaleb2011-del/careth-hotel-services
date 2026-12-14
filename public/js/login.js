import { api, mountTopbar, esc, toast } from './api.js';

const current = await mountTopbar('#topbar');
const authCard = document.getElementById('auth-card');
const verifyCard = document.getElementById('verify-card');

const show = (id) => {
  document.getElementById('login-form').classList.toggle('hidden', id !== 'login');
  document.getElementById('register-form').classList.toggle('hidden', id !== 'register');
  document.querySelectorAll('.tabs button').forEach((button) => {
    button.classList.toggle('active', button.dataset.tab === id);
  });
};

document.querySelectorAll('.tabs button').forEach((button) => {
  button.addEventListener('click', () => show(button.dataset.tab));
});

function redirectAfterAuth(data) {
  window.location.href = data.redirect || (data.user && data.user.role === 'business_owner' ? '/workspace' : '/workspace');
}

if (current.authenticated && !current.isAdmin) {
  authCard.classList.add('hidden');
  document.getElementById('signed-in').classList.remove('hidden');
  document.getElementById('signed-in-text').textContent = `${current.user.fullName} · ${current.user.email} · ${current.role}`;
  verifyCard.classList.remove('hidden');
  document.getElementById('verify-card').classList.remove('hidden');
}
if (current.isAdmin) {
  authCard.classList.add('hidden');
  document.getElementById('signed-in').classList.remove('hidden');
  document.getElementById('signed-in-text').textContent = `${current.user.fullName} · ${current.role} · administrator session`;
}

document.getElementById('login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const email = document.getElementById('login-email').value.trim();
  const password = document.getElementById('login-password').value;
  try {
    const data = await api('/auth/login', { method: 'POST', body: { email, password } });
    toast('Signed in.', 'ok');
    redirectAfterAuth(data);
  } catch (error) {
    toast(error.message, 'error');
  }
});

document.getElementById('register-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const fullName = document.getElementById('reg-name').value.trim();
  const email = document.getElementById('reg-email').value.trim();
  const password = document.getElementById('reg-password').value;
  const accountType = document.getElementById('reg-type').value;
  try {
    const data = await api('/auth/register', { method: 'POST', body: { fullName, email, password, accountType } });
    toast('Account created.', 'ok');
    if (data.verification && data.verification.delivery === 'local' && data.verification.code) {
      const note = document.getElementById('verify-note');
      note.classList.remove('hidden');
      note.textContent = `${data.verification.note} Code: ${data.verification.code}`;
    }
    authCard.classList.add('hidden');
    verifyCard.classList.remove('hidden');
  } catch (error) {
    toast(error.message, 'error');
  }
});

document.getElementById('verify-submit').addEventListener('click', async () => {
  const code = document.getElementById('verify-code').value.trim();
  try {
    await api('/auth/verify-email', { method: 'POST', body: { code } });
    toast('Email verified.', 'ok');
    window.location.href = '/workspace';
  } catch (error) {
    toast(error.message, 'error');
  }
});

document.getElementById('verify-resend').addEventListener('click', async () => {
  try {
    const data = await api('/auth/verification-code', { method: 'POST' });
    const note = document.getElementById('verify-note');
    note.classList.remove('hidden');
    note.textContent = data.code ? `New code: ${data.code}` : 'A new verification code has been sent to your email.';
    toast('Verification code issued.', 'ok');
  } catch (error) {
    toast(error.message, 'error');
  }
});

if (new URLSearchParams(window.location.search).get('mode') === 'business') show('register');
