const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const { createApp } = require('../../server/app');
const { CollaborationService } = require('../../server/collaboration-service');
const { FeedbackStore } = require('../../server/store');

function makeTempStore() {
  const databasePath = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), 'gcs-collab-')),
    'feedbacks.sqlite',
  );
  return new FeedbackStore({ databasePath });
}

function sampleFeedback(overrides = {}) {
  return {
    client_request_id: overrides.client_request_id || 'collab-key-1',
    player_id: overrides.player_id || 'player-collab-1',
    raw_question: overrides.raw_question || '充值 30 元未到账',
    type: overrides.type || '支付充值',
    priority: overrides.priority || 'P1',
    ai_summary: overrides.ai_summary || '玩家反馈充值未到账，需要核查订单状态。',
    payload: {
      owner: '支付/客服',
      player: { uid: overrides.player_id || 'player-collab-1' },
      issue: {
        raw_question: overrides.raw_question || '充值 30 元未到账',
        category: overrides.type || '支付充值',
        ai_summary: overrides.ai_summary || '玩家反馈充值未到账，需要核查订单状态。',
        priority: overrides.priority || 'P1',
      },
    },
    ...overrides,
  };
}

function makeFakeClients(options = {}) {
  const tableCalls = [];
  const notificationCalls = [];
  return {
    tableCalls,
    notificationCalls,
    tableClient: {
      async createRecord(feedback) {
        tableCalls.push({ action: 'create', feedbackId: feedback.feedback_id });
        if (options.failCreate) throw new Error(options.failCreate);
        return { recordId: options.recordId || `rec_${feedback.feedback_id}` };
      },
      async updateRecord(feedback) {
        tableCalls.push({ action: 'update', feedbackId: feedback.feedback_id });
        if (options.failUpdate) throw new Error(options.failUpdate);
        return { recordId: feedback.feishu_record_id };
      },
    },
    notifier: {
      async sendHighPriorityFeedback(feedback) {
        notificationCalls.push({
          feedbackId: feedback.feedback_id,
          priority: feedback.priority,
        });
        if (options.failNotify) throw new Error(options.failNotify);
        return { ok: true };
      },
    },
  };
}

async function jsonRequest(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      'content-type': 'application/json',
      ...(options.headers || {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const body = await response.json();
  return { response, body };
}

async function withApiServer({ collaborationService }, run) {
  const store = makeTempStore();
  const app = createApp({
    env: {},
    store,
    collaborationService,
  });
  const server = app.listen(0, '127.0.0.1');

  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });

  try {
    await run({
      store,
      baseUrl: `http://127.0.0.1:${server.address().port}`,
    });
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    store.close();
  }
}

test('syncTable creates a table record and sends a pending P0 notification once', async () => {
  const store = makeTempStore();
  const fake = makeFakeClients();
  const service = new CollaborationService({
    store,
    tableClient: fake.tableClient,
    notifier: fake.notifier,
  });
  const feedback = store.createFeedback(sampleFeedback({ priority: 'P0' }));

  const synced = await service.syncTable(feedback.feedback_id);
  await service.syncTable(feedback.feedback_id);

  assert.equal(synced.table_sync_status, 'success');
  assert.match(synced.feishu_record_id, /^rec_/);
  assert.equal(store.getFeedbackById(feedback.feedback_id).notification_status, 'success');
  assert.deepEqual(fake.tableCalls.map((call) => call.action), ['create', 'update']);
  assert.deepEqual(fake.notificationCalls, [{
    feedbackId: feedback.feedback_id,
    priority: 'P0',
  }]);

  store.close();
});

test('table failure is recorded without changing feedback creation success', async () => {
  const store = makeTempStore();
  const fake = makeFakeClients({ failCreate: 'tenant token expired: secret-token' });
  const service = new CollaborationService({
    store,
    tableClient: fake.tableClient,
    notifier: fake.notifier,
  });
  const feedback = store.createFeedback(sampleFeedback({ priority: 'P0' }));

  const failed = await service.syncTable(feedback.feedback_id);

  assert.equal(failed.table_sync_status, 'failed');
  assert.match(failed.table_sync_error, /tenant token expired/);
  assert.equal(failed.table_sync_error.includes('secret-token'), false);
  assert.equal(failed.notification_status, 'pending');
  assert.equal(fake.notificationCalls.length, 0);

  store.close();
});

test('table retry success triggers the first pending notification but does not retry failed notifications', async () => {
  const store = makeTempStore();
  const failingTable = makeFakeClients({ failCreate: 'bitable 500' });
  const service = new CollaborationService({
    store,
    tableClient: failingTable.tableClient,
    notifier: failingTable.notifier,
  });
  const feedback = store.createFeedback(sampleFeedback({ priority: 'P0' }));

  await service.syncTable(feedback.feedback_id);
  service.tableClient = makeFakeClients().tableClient;
  service.notifier = failingTable.notifier;
  await service.syncTable(feedback.feedback_id);

  assert.equal(store.getFeedbackById(feedback.feedback_id).notification_status, 'success');
  assert.deepEqual(failingTable.notificationCalls, [{
    feedbackId: feedback.feedback_id,
    priority: 'P0',
  }]);

  const failedNotify = makeFakeClients({ failNotify: 'webhook 500' });
  const secondStore = makeTempStore();
  const secondService = new CollaborationService({
    store: secondStore,
    tableClient: failedNotify.tableClient,
    notifier: failedNotify.notifier,
  });
  const secondFeedback = secondStore.createFeedback(
    sampleFeedback({ client_request_id: 'failed-notify-key', priority: 'P0' }),
  );
  await secondService.syncTable(secondFeedback.feedback_id);
  await secondService.syncTable(secondFeedback.feedback_id);

  assert.equal(secondStore.getFeedbackById(secondFeedback.feedback_id).notification_status, 'failed');
  assert.deepEqual(failedNotify.notificationCalls, [{
    feedbackId: secondFeedback.feedback_id,
    priority: 'P0',
  }]);

  store.close();
  secondStore.close();
});

test('P1 P2 and P3 feedbacks do not send immediate group notifications', async () => {
  const store = makeTempStore();
  const fake = makeFakeClients();
  const service = new CollaborationService({
    store,
    tableClient: fake.tableClient,
    notifier: fake.notifier,
  });
  for (const priority of ['P1', 'P2', 'P3']) {
    const feedback = store.createFeedback(sampleFeedback({
      client_request_id: `${priority}-key`,
      priority,
    }));
    await service.syncTable(feedback.feedback_id);
    assert.equal(store.getFeedbackById(feedback.feedback_id).notification_status, 'not_required');
  }

  assert.equal(fake.notificationCalls.length, 0);

  store.close();
});

test('legacy pending P1 feedback is marked not required without sending notification', async () => {
  const store = makeTempStore();
  const fake = makeFakeClients();
  const service = new CollaborationService({
    store,
    tableClient: fake.tableClient,
    notifier: fake.notifier,
  });
  const feedback = store.createFeedback(sampleFeedback({
    client_request_id: 'legacy-p1-pending-key',
    priority: 'P1',
  }));
  store.updateNotificationResult(feedback.feedback_id, { status: 'pending' });

  await service.syncTable(feedback.feedback_id);

  assert.equal(store.getFeedbackById(feedback.feedback_id).notification_status, 'not_required');
  assert.equal(fake.notificationCalls.length, 0);

  store.close();
});

test('manual notification retry sends failed notifications once and blocks duplicate success', async () => {
  const store = makeTempStore();
  const fake = makeFakeClients({ failNotify: 'webhook 500' });
  const service = new CollaborationService({
    store,
    tableClient: fake.tableClient,
    notifier: fake.notifier,
  });
  const feedback = store.createFeedback(sampleFeedback({ priority: 'P0' }));

  await service.syncTable(feedback.feedback_id);
  service.notifier = makeFakeClients().notifier;
  const retried = await service.retryNotification(feedback.feedback_id);
  const duplicate = await service.retryNotification(feedback.feedback_id);

  assert.equal(retried.notification_status, 'success');
  assert.equal(duplicate.notification_status, 'success');

  store.close();
});

test('status update success keeps player state even when table update fails', async () => {
  const store = makeTempStore();
  const fake = makeFakeClients();
  const service = new CollaborationService({
    store,
    tableClient: fake.tableClient,
    notifier: fake.notifier,
  });
  const feedback = store.createFeedback(sampleFeedback({ priority: 'P0' }));
  await service.syncTable(feedback.feedback_id);

  service.tableClient = makeFakeClients({ failUpdate: 'bitable update 500' }).tableClient;
  const updated = store.updateFeedbackStatus(feedback.feedback_id, { status: 'triaged' });
  await service.syncTable(updated.feedback_id);

  const found = store.getFeedbackById(feedback.feedback_id);
  assert.equal(found.status, 'triaged');
  assert.equal(found.table_sync_status, 'failed');
  assert.equal(found.notification_status, 'success');

  store.close();
});

test('POST /api/feedbacks returns before asynchronous table sync finishes', async () => {
  let resolveCreate;
  const slowTableClient = {
    async createRecord(feedback) {
      await new Promise((resolve) => {
        resolveCreate = resolve;
      });
      return { recordId: `rec_${feedback.feedback_id}` };
    },
    async updateRecord(feedback) {
      return { recordId: feedback.feishu_record_id };
    },
  };
  const notifier = {
    async sendHighPriorityFeedback() {
      return { ok: true };
    },
  };

  await withApiServer({ collaborationService: null }, async ({ baseUrl, store }) => {
    const service = new CollaborationService({
      store,
      tableClient: slowTableClient,
      notifier,
    });
    const app = createApp({
      env: {},
      store,
      collaborationService: service,
    });
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });
    const url = `http://127.0.0.1:${server.address().port}`;

    try {
      const created = await jsonRequest(`${url}/api/feedbacks`, {
        method: 'POST',
        body: sampleFeedback({ client_request_id: 'async-api-key' }),
      });

      assert.equal(created.response.status, 201);
      assert.equal(created.body.feedback.table_sync_status, 'pending');
      assert.equal(store.getFeedbackById(created.body.feedback.feedback_id).table_sync_status, 'pending');
      resolveCreate();
      await new Promise((resolve) => setTimeout(resolve, 10));
      assert.equal(store.getFeedbackById(created.body.feedback.feedback_id).table_sync_status, 'success');
    } finally {
      await new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
  });
});

test('retry endpoints expose table and notification recovery through the API', async () => {
  const store = makeTempStore();
  const fake = makeFakeClients({ failCreate: 'bitable 500' });
  const service = new CollaborationService({
    store,
    tableClient: fake.tableClient,
    notifier: fake.notifier,
  });
  const app = createApp({
    env: {},
    store,
    collaborationService: service,
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const created = store.createFeedback(sampleFeedback({
      client_request_id: 'retry-api-key',
      priority: 'P0',
    }));
    await service.syncTable(created.feedback_id);
    service.tableClient = makeFakeClients().tableClient;

    const tableRetry = await jsonRequest(
      `${baseUrl}/api/feedbacks/${created.feedback_id}/table-sync/retry`,
      { method: 'POST' },
    );
    const notificationRetry = await jsonRequest(
      `${baseUrl}/api/feedbacks/${created.feedback_id}/notification/retry`,
      { method: 'POST' },
    );

    assert.equal(tableRetry.response.status, 200);
    assert.equal(tableRetry.body.feedback.table_sync_status, 'success');
    assert.equal(notificationRetry.response.status, 200);
    assert.equal(notificationRetry.body.feedback.notification_status, 'success');
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    store.close();
  }
});
