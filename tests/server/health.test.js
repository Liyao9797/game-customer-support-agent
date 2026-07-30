const assert = require('node:assert/strict');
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
  const app = createApp({
    env: {
      DATABASE_PATH: './data/test.sqlite',
      FEISHU_APP_SECRET: 'must-not-leak',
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
    });
    assert.equal(JSON.stringify(body).includes('must-not-leak'), false);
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
