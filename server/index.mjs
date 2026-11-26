import { mkdir } from 'node:fs/promises';
import { openDatabase } from './db.mjs';
import { createApp } from './app.mjs';
import { runEscalation } from './incidents.mjs';
import { seed } from './seed.mjs';

const demo = process.env.DEMO_MODE !== 'false';
const url = process.env.DATABASE_URL;
const memberKeys = JSON.parse(process.env.MEMBER_KEYS ?? '{}');
const webhookKey = process.env.WEBHOOK_KEY ?? (demo ? 'local-demo-webhook' : undefined);
if (!demo && (!url || !webhookKey || webhookKey.length < 24 || !Object.keys(memberKeys).length ||
    Object.values(memberKeys).some((key) => typeof key !== 'string' || key.length < 24))) {
  throw new Error('Configure PostgreSQL, a webhook key, and member keys of at least 24 characters.');
}
const directory = process.env.OPSDESK_DATA_DIR ?? '.opsdesk-data';
if (!url && directory !== 'memory://') await mkdir(directory, { recursive: true });
const db = await openDatabase({ url, directory: url ? undefined : directory });
await seed(db, { demo });
const app = createApp(db, {
  demo, webhookKey, memberKeys, staticDirectory: 'dist',
  secureCookie: process.env.SECURE_COOKIES === 'true' || !demo,
});
const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '127.0.0.1';
const server = app.listen(port, host, () => console.log(`OpsDesk listening at http://${host}:${port}`));

let activeTick;
const timer = setInterval(() => {
  if (activeTick) return;
  activeTick = runEscalation(db, { simulateFailure: demo })
    .catch((error) => console.error('Escalation tick failed', error))
    .finally(() => { activeTick = undefined; });
}, 1000);

async function shutdown() {
  clearInterval(timer);
  await new Promise((resolve) => server.close(resolve));
  await activeTick;
  await db.close();
}
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
