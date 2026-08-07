const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const { createApp } = require('../../server/app');

async function withServer(app, run) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });

  const { port } = server.address();

  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

test('GET /api/health reports a running service without exposing secrets', async () => {
  const databasePath = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), 'health-reporting-enabled-')),
    'feedbacks.sqlite',
  );
  fs.writeFileSync(path.join(path.dirname(databasePath), 'report-scheduler.enabled'), '');
  const app = createApp({
    env: {
      NODE_ENV: 'production',
      APP_BASE_URL: 'https://support.example.com',
      DATABASE_PATH: databasePath,
      DATABASE_URL: 'postgresql://user:database-password@db.example.com/support',
      FEISHU_APP_SECRET: 'must-not-leak',
      FEISHU_BOT_WEBHOOK: 'https://open.feishu.cn/hook/webhook-secret',
    },
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/health`);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.deepEqual(body, {
      ok: true,
      service: 'game-customer-support-agent',
      database_status: 'not_initialized',
      collaboration_configured: false,
      configuration: {
        database: true,
        feishu_table: false,
        feishu_notification: true,
        scheduled_reports: true,
      },
    });
    const serialized = JSON.stringify(body);
    for (const secret of [
      'must-not-leak',
      'database-password',
      'webhook-secret',
      databasePath,
      'support.example.com',
    ]) {
      assert.equal(serialized.includes(secret), false);
    }
  });
});

test('GET /api/health reports scheduled reports disabled when the flag file is missing', async () => {
  const databasePath = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), 'health-reporting-disabled-')),
    'feedbacks.sqlite',
  );
  const app = createApp({
    env: {
      DATABASE_PATH: databasePath,
      CRON_SECRET: 'legacy-value-must-not-enable-scheduler',
    },
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/health`);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.configuration.scheduled_reports, false);
  });
});

test('GET / redirects to the player page without changing existing routes', async () => {
  const app = createApp({ env: {} });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/`, { redirect: 'manual' });

    assert.equal(response.status, 302);
    assert.equal(response.headers.get('location'), '/app/player.html');
  });
});

test('player and operations pages are served by the Node service', async () => {
  const app = createApp({ env: {} });

  await withServer(app, async (baseUrl) => {
    const [playerResponse, opsResponse] = await Promise.all([
      fetch(`${baseUrl}/app/player.html`),
      fetch(`${baseUrl}/app/ops.html`),
    ]);

    assert.equal(playerResponse.status, 200);
    assert.match(playerResponse.headers.get('content-type'), /^text\/html/);
    assert.equal(opsResponse.status, 200);
    assert.match(opsResponse.headers.get('content-type'), /^text\/html/);
  });
});

test('player agent data files are served by the Node service', async () => {
  const app = createApp({ env: {} });

  await withServer(app, async (baseUrl) => {
    const [intentRulesResponse, knowledgeBaseResponse] = await Promise.all([
      fetch(`${baseUrl}/data/agent/intent_rules_day1.json`),
      fetch(`${baseUrl}/data/knowledge_base/card_game_kb_seed.json`),
    ]);

    assert.equal(intentRulesResponse.status, 200);
    assert.match(intentRulesResponse.headers.get('content-type'), /^application\/json/);
    assert.equal(knowledgeBaseResponse.status, 200);
    assert.match(knowledgeBaseResponse.headers.get('content-type'), /^application\/json/);
  });
});

test('missing Feishu configuration does not prevent startup', async () => {
  const app = createApp({ env: {} });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/health`);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.collaboration_configured, false);
  });
});
