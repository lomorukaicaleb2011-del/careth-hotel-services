import { HttpError } from '../auth.js';

export const wrap = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

export function need(condition, status, message, code) {
  if (!condition) throw new HttpError(status, message, code);
}

export function text(value, max = 500) {
  return String(value ?? '').trim().slice(0, max);
}

export function number(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function money(value) {
  const parsed = Math.round(Number(value) || 0);
  return Math.max(0, parsed);
}

export function reference(prefix) {
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
}
