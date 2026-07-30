const path = require('node:path');

const REQUIRED_COLLABORATION_KEYS = [
  'FEISHU_APP_ID',
  'FEISHU_APP_SECRET',
  'FEISHU_BITABLE_APP_TOKEN',
  'FEISHU_BITABLE_TABLE_ID',
  'FEISHU_BOT_WEBHOOK',
];

function loadConfig(env = process.env) {
  const port = Number.parseInt(env.PORT || '3000', 10);

  return {
    port: Number.isNaN(port) ? 3000 : port,
    host: env.HOST || '0.0.0.0',
    databasePath: path.resolve(
      env.DATABASE_PATH || path.join('data', 'v3-feedbacks.sqlite'),
    ),
    feishu: {
      appId: env.FEISHU_APP_ID || '',
      appSecret: env.FEISHU_APP_SECRET || '',
      bitableAppToken: env.FEISHU_BITABLE_APP_TOKEN || '',
      bitableTableId: env.FEISHU_BITABLE_TABLE_ID || '',
      botWebhook: env.FEISHU_BOT_WEBHOOK || '',
      botSecret: env.FEISHU_BOT_SECRET || '',
    },
    collaborationConfigured: REQUIRED_COLLABORATION_KEYS.every(
      (key) => Boolean(env[key]?.trim()),
    ),
  };
}

module.exports = {
  loadConfig,
};
