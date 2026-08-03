const path = require('node:path');

const REQUIRED_TABLE_KEYS = [
  'FEISHU_APP_ID',
  'FEISHU_APP_SECRET',
  'FEISHU_BITABLE_APP_TOKEN',
  'FEISHU_BITABLE_TABLE_ID',
];

function value(env, key, fallback = '') {
  return env[key]?.trim() || fallback;
}

function loadConfig(env = process.env) {
  const port = Number.parseInt(env.PORT || '3000', 10);
  const resolvedPort = Number.isNaN(port) ? 3000 : port;
  const feishuTableConfigured = REQUIRED_TABLE_KEYS.every(
    (key) => Boolean(value(env, key)),
  );
  const feishuNotificationConfigured = Boolean(value(env, 'FEISHU_BOT_WEBHOOK'));

  return {
    nodeEnv: value(env, 'NODE_ENV', 'development'),
    port: resolvedPort,
    host: value(env, 'HOST', '0.0.0.0'),
    appBaseUrl: value(env, 'APP_BASE_URL', `http://localhost:${resolvedPort}`).replace(/\/+$/, ''),
    databasePath: path.resolve(
      value(env, 'DATABASE_PATH', path.join('data', 'v3-feedbacks.sqlite')),
    ),
    databaseUrl: value(env, 'DATABASE_URL'),
    timezone: value(env, 'TZ', 'Asia/Shanghai'),
    cronSecret: value(env, 'CRON_SECRET'),
    feishu: {
      appId: value(env, 'FEISHU_APP_ID'),
      appSecret: value(env, 'FEISHU_APP_SECRET'),
      bitableAppToken: value(env, 'FEISHU_BITABLE_APP_TOKEN'),
      bitableTableId: value(env, 'FEISHU_BITABLE_TABLE_ID'),
      botWebhook: value(env, 'FEISHU_BOT_WEBHOOK'),
      botSecret: value(env, 'FEISHU_BOT_SECRET'),
    },
    feishuTableConfigured,
    feishuNotificationConfigured,
    collaborationConfigured: feishuTableConfigured && feishuNotificationConfigured,
    reportingConfigured: Boolean(value(env, 'CRON_SECRET')),
  };
}

module.exports = {
  loadConfig,
};
