const assert = require('node:assert/strict');
const test = require('node:test');

const { loadConfig } = require('../../server/config');

test('loadConfig exposes a minimal deployment contract with safe status flags', () => {
  const config = loadConfig({
    NODE_ENV: 'production',
    PORT: '8080',
    APP_BASE_URL: 'https://support.example.com/',
    DATABASE_PATH: '/data/support.sqlite',
    DATABASE_URL: 'postgresql://user:secret@db.example.com/support',
    TZ: 'Asia/Shanghai',
    CRON_SECRET: 'cron-secret',
    FEISHU_APP_ID: 'app-id',
    FEISHU_APP_SECRET: 'app-secret',
    FEISHU_BITABLE_APP_TOKEN: 'app-token',
    FEISHU_BITABLE_TABLE_ID: 'table-id',
    FEISHU_BOT_WEBHOOK: 'https://open.feishu.cn/hook/secret',
  });

  assert.equal(config.nodeEnv, 'production');
  assert.equal(config.port, 8080);
  assert.equal(config.appBaseUrl, 'https://support.example.com');
  assert.equal(config.databaseUrl, 'postgresql://user:secret@db.example.com/support');
  assert.equal(config.timezone, 'Asia/Shanghai');
  assert.equal(config.cronSecret, 'cron-secret');
  assert.equal(config.feishuTableConfigured, true);
  assert.equal(config.feishuNotificationConfigured, true);
  assert.equal(config.collaborationConfigured, true);
  assert.equal(Object.hasOwn(config, 'reportingConfigured'), false);
});

test('loadConfig defaults stay usable for local SQLite development', () => {
  const config = loadConfig({});

  assert.equal(config.nodeEnv, 'development');
  assert.equal(config.port, 3000);
  assert.equal(config.appBaseUrl, 'http://localhost:3000');
  assert.equal(config.databaseUrl, '');
  assert.equal(config.timezone, 'Asia/Shanghai');
  assert.equal(config.feishuTableConfigured, false);
  assert.equal(config.feishuNotificationConfigured, false);
  assert.equal(config.collaborationConfigured, false);
  assert.equal(Object.hasOwn(config, 'reportingConfigured'), false);
});
