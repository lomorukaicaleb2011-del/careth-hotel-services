import nodemailer from 'nodemailer';
import { CONFIG } from './config.js';

let transport = null;

export function mailerConfigured() {
  return Boolean(CONFIG.smtp.host && CONFIG.smtp.user && CONFIG.smtp.pass);
}

export async function sendMail({ to, subject, text }) {
  if (!mailerConfigured()) {
    return { sent: false, reason: 'smtp_not_configured' };
  }
  try {
    if (!transport) {
      transport = nodemailer.createTransport({
        host: CONFIG.smtp.host,
        port: CONFIG.smtp.port,
        secure: CONFIG.smtp.secure,
        auth: { user: CONFIG.smtp.user, pass: CONFIG.smtp.pass },
      });
    }
    await transport.sendMail({ from: CONFIG.smtp.from, to, subject, text });
    return { sent: true };
  } catch (error) {
    console.error('[brightpath] mail delivery failed:', error.message);
    return { sent: false, reason: 'smtp_error' };
  }
}
