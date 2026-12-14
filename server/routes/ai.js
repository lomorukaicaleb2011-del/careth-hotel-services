import express from 'express';
import { CONFIG } from '../config.js';
import { db, findById } from '../store.js';
import { wrap, need, text } from './helpers.js';
import { HttpError, requireUser } from '../auth.js';
import { platformMetrics, businessMetrics, businessForUser } from '../analytics.js';

const router = express.Router();

function contextFor(user) {
  if (user.role === 'administrator' || user.role === 'platform_owner') {
    const metrics = platformMetrics();
    return {
      scope: 'platform',
      facts: [
        `Platform revenue confirmed: ${metrics.revenue.confirmedCents / 100} ${db.settings.currency}`,
        `Orders: ${metrics.counts.orders}, bookings: ${metrics.counts.bookings}, businesses: ${metrics.counts.businesses} (${metrics.counts.pendingBusinesses} awaiting review)`,
        `Open support tickets: ${metrics.counts.openTickets}`,
        `Top businesses by revenue: ${metrics.topBusinesses.map((row) => `${row.name} (${row.revenueCents / 100})`).join(', ') || 'none yet'}`,
      ],
    };
  }
  const context = businessForUser(user);
  if (context) {
    const metrics = businessMetrics(context.business.id);
    return {
      scope: 'business',
      facts: [
        `Business: ${context.business.name} (${context.business.status})`,
        `Revenue confirmed: ${metrics.revenue.confirmedCents / 100} ${context.business.currency || db.settings.currency}`,
        `Orders: ${metrics.counts.orders}, open: ${metrics.counts.openOrders}, bookings: ${metrics.counts.bookings}`,
        `Low stock products: ${metrics.inventory.lowStock.map((product) => `${product.name} (${product.stock})`).join(', ') || 'none'}`,
        `Top products: ${metrics.topProducts.map((row) => `${row.name} x${row.qty}`).join(', ') || 'none yet'}`,
      ],
    };
  }
  const orders = db.orders.filter((order) => order.customerUserId === user.id);
  const bookings = db.bookings.filter((booking) => booking.customerUserId === user.id);
  return {
    scope: 'customer',
    facts: [
      `Orders placed: ${orders.length}, bookings: ${bookings.length}`,
      `Latest order: ${orders.length ? `${orders[orders.length - 1].reference} (${orders[orders.length - 1].status})` : 'none yet'}`,
      `Notifications unread: ${db.notifications.filter((row) => row.userId === user.id && !row.readAt).length}`,
    ],
  };
}

router.post(
  '/ai/ask',
  requireUser,
  wrap(async (req, res) => {
    need(CONFIG.ai.apiKey, 503, 'The BrightPath assistant is not connected yet. An administrator must add an AI provider key in Settings → Environment variables.', 'ai_not_configured');
    const question = text(req.body.question, 1000);
    need(question.length >= 3, 400, 'Ask a question first.', 'invalid_question');

    const { scope, facts } = contextFor(req.auth.user);
    const system = [
      'You are the BrightPath assistant, a business operations adviser for a Ugandan business ecosystem.',
      `You are speaking to ${req.auth.user.fullName} whose data scope is "${scope}".`,
      'Use only the facts provided. Never invent numbers, revenue, customers or private records.',
      'If the facts do not contain the answer, say what is missing and what action would produce it.',
      'Answer in at most six short sentences or a short bullet list.',
      '',
      'Authorised facts:',
      ...facts.map((fact) => `- ${fact}`),
    ].join('\n');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const response = await fetch(`${CONFIG.ai.baseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${CONFIG.ai.apiKey}` },
        body: JSON.stringify({
          model: CONFIG.ai.model,
          temperature: 0.2,
          max_tokens: 400,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: question },
          ],
        }),
        signal: controller.signal,
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        const detail = payload?.error?.message || `Provider responded ${response.status}`;
        throw new HttpError(502, `The assistant provider rejected the request: ${String(detail).slice(0, 200)}`, 'ai_provider_error');
      }
      const answer = payload?.choices?.[0]?.message?.content;
      need(answer, 502, 'The assistant returned an empty answer.', 'ai_empty');
      res.json({ answer, scope, model: CONFIG.ai.model, provider: 'openai-compatible', factsUsed: facts.length });
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(502, `The assistant could not be reached (${error.message}).`, 'ai_unreachable');
    } finally {
      clearTimeout(timer);
    }
  }),
);

export default router;
