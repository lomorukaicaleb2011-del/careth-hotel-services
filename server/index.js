import { createApp } from './app.js';
import { CONFIG } from './config.js';
import { flush } from './store.js';
import { startAutomationScheduler } from './automation.js';

const app = createApp();

const server = app.listen(CONFIG.port, '0.0.0.0', () => {
  console.log(`[brightpath] listening on 0.0.0.0:${CONFIG.port} (${CONFIG.nodeEnv})`);
});

const stopScheduler = startAutomationScheduler();

function shutdown(signal) {
  console.log(`[brightpath] ${signal} received, shutting down`);
  stopScheduler();
  flush();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
