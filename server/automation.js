import { db, persist, nextId, nowIso, findById } from './store.js';

export function notifyUser(userId, title, body, link = null) {
  if (!userId) return null;
  const notification = {
    id: nextId('notifications'),
    userId: Number(userId),
    title,
    body,
    link,
    readAt: null,
    createdAt: nowIso(),
  };
  db.notifications.push(notification);
  persist();
  return notification;
}

export function notifyAdmins(title, body, link = '/admin') {
  const recipients = db.users.filter((user) => user.role === 'administrator' || user.role === 'platform_owner');
  for (const user of recipients) notifyUser(user.id, title, body, link);
  return recipients.length;
}

function runRule(rule, payload) {
  const run = {
    id: nextId('automationRuns'),
    ruleId: rule.id,
    ruleName: rule.name,
    trigger: rule.trigger,
    status: 'success',
    attempts: 1,
    detail: '',
    createdAt: nowIso(),
  };
  try {
    switch (rule.action) {
      case 'notify_business_owner': {
        const business = payload.businessId ? findById('businesses', payload.businessId) : null;
        if (business) {
          notifyUser(business.ownerUserId, payload.title || rule.name, payload.body || rule.detail, payload.link || '/workspace');
          run.detail = `Notified business owner #${business.ownerUserId}.`;
        } else {
          run.status = 'skipped';
          run.detail = 'No business record matched this event.';
        }
        break;
      }
      case 'notify_customer': {
        if (payload.customerUserId) {
          notifyUser(payload.customerUserId, payload.title || rule.name, payload.body || rule.detail, payload.link || '/workspace');
          run.detail = `Notified customer #${payload.customerUserId}.`;
        } else {
          run.status = 'skipped';
          run.detail = 'No customer matched this event.';
        }
        break;
      }
      case 'notify_admins': {
        const count = notifyAdmins(payload.title || rule.name, payload.body || rule.detail, payload.link || '/admin');
        run.detail = `Notified ${count} administrator account(s).`;
        break;
      }
      default:
        run.status = 'skipped';
        run.detail = `Unknown action "${rule.action}".`;
    }
  } catch (error) {
    run.status = 'failed';
    run.attempts = 2;
    run.detail = `Retry after failure: ${error.message}`;
    try {
      notifyAdmins('Automation rule failed', `${rule.name} failed: ${error.message}`, '/admin');
    } catch {
      /* ignore secondary failure */
    }
  }
  db.automationRuns.push(run);
  if (db.automationRuns.length > 500) db.automationRuns.splice(0, db.automationRuns.length - 500);
  persist();
  return run;
}

export function emitEvent(trigger, payload = {}) {
  const rules = db.automationRules.filter((rule) => rule.enabled && rule.trigger === trigger);
  return rules.map((rule) => runRule(rule, payload));
}

/**
 * Runs time-based rules (scheduled reports / reminders). Each rule records an
 * execution row so administrators can inspect history and failures.
 */
export function runScheduledRules(reference = new Date()) {
  const hour = reference.getUTCHours();
  const due = db.automationRules.filter(
    (rule) => rule.enabled && rule.trigger === 'schedule.daily' && !rule.lastRunAt?.startsWith(reference.toISOString().slice(0, 10)),
  );
  return due.map((rule) => {
    rule.lastRunAt = nowIso();
    const run = runRule(rule, {
      title: rule.name,
      body: `Scheduled run at ${hour}:00 UTC — generated from live BrightPath records.`,
      link: '/admin',
    });
    return run;
  });
}

export function startAutomationScheduler(intervalMs = 5 * 60 * 1000) {
  const timer = setInterval(() => {
    try {
      runScheduledRules();
    } catch (error) {
      console.error('[brightpath] automation scheduler error:', error.message);
    }
  }, intervalMs);
  timer.unref?.();
  return () => clearInterval(timer);
}
