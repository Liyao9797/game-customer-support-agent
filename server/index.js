require('dotenv').config();

const { createApp } = require('./app');
const { CollaborationService } = require('./collaboration-service');
const { loadConfig } = require('./config');
const { FeishuClient } = require('./feishu-client');
const { FeishuNotifier } = require('./feishu-notifier');
const { FeedbackStore } = require('./store');

const config = loadConfig();
const store = new FeedbackStore({ databasePath: config.databasePath });
const collaborationService = config.collaborationConfigured
  ? new CollaborationService({
      store,
      tableClient: new FeishuClient({
        appId: config.feishu.appId,
        appSecret: config.feishu.appSecret,
        bitableAppToken: config.feishu.bitableAppToken,
        bitableTableId: config.feishu.bitableTableId,
      }),
      notifier: new FeishuNotifier({
        webhook: config.feishu.botWebhook,
        secret: config.feishu.botSecret,
      }),
    })
  : null;
const app = createApp({ store, collaborationService });

app.listen(config.port, config.host, () => {
  console.log(
    `Game Customer Support Agent listening on http://${config.host}:${config.port}`,
  );
});
