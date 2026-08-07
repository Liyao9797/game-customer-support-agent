const path = require('node:path');

const express = require('express');

const { loadConfig } = require('./config');
const { isSchedulerEnabled } = require('./report-scheduler-state');
const { createFeedbackRouter } = require('./routes/feedbacks');

function createApp(options = {}) {
  const config = loadConfig(options.env);
  const store = options.store || null;
  const app = express();

  app.disable('x-powered-by');
  app.use(express.json());

  app.get('/api/health', (_request, response) => {
    response.json({
      ok: true,
      service: 'game-customer-support-agent',
      database_status: options.databaseStatus || (store ? 'ready' : 'not_initialized'),
      collaboration_configured: config.collaborationConfigured,
      configuration: {
        database: Boolean(config.databasePath || config.databaseUrl),
        feishu_table: config.feishuTableConfigured,
        feishu_notification: config.feishuNotificationConfigured,
        scheduled_reports: isSchedulerEnabled(config.databasePath),
      },
    });
  });

  app.get('/', (_request, response) => {
    response.redirect('/app/player.html');
  });

  if (store) {
    app.use('/api/feedbacks', createFeedbackRouter({
      store,
      collaborationService: options.collaborationService || null,
    }));
  }

  app.use('/app', express.static(path.resolve(__dirname, '..', 'app')));
  app.use('/data', express.static(path.resolve(__dirname, '..', 'data')));

  app.use('/api', (_request, response) => {
    response.status(404).json({
      error: 'not_found',
      message: 'API endpoint not found',
    });
  });

  app.use((error, _request, response, _next) => {
    console.error('Unhandled request error:', error.message);
    response.status(500).json({
      error: 'internal_error',
      message: 'Unexpected server error',
    });
  });

  return app;
}

module.exports = {
  createApp,
};
