const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const { FeedbackStore } = require('../../server/store');

function makeTempDatabasePath() {
  return path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), 'gcs-store-')),
    'feedbacks.sqlite',
  );
}

function sampleFeedback(overrides = {}) {
  return {
    client_request_id: overrides.client_request_id || 'client-request-1',
    player_id: overrides.player_id || 'player-10001',
    raw_question: overrides.raw_question || '充值 30 元没有到账',
    type: overrides.type || '充值异常',
    priority: overrides.priority || 'P1',
    ai_summary: overrides.ai_summary || '玩家反馈充值未到账，需要核查订单状态。',
    ...overrides,
  };
}

test('creates and reads a feedback from sqlite', () => {
  const databasePath = makeTempDatabasePath();
  const store = new FeedbackStore({ databasePath });

  const created = store.createFeedback(sampleFeedback());
  const found = store.getFeedbackById(created.feedback_id);
  const listed = store.listFeedbacks();

  assert.match(created.feedback_id, /^FB\d{12}$/);
  assert.equal(found.feedback_id, created.feedback_id);
  assert.equal(found.client_request_id, 'client-request-1');
  assert.equal(found.player_id, 'player-10001');
  assert.equal(found.raw_question, '充值 30 元没有到账');
  assert.equal(found.type, '充值异常');
  assert.equal(found.priority, 'P1');
  assert.equal(found.status, 'submitted');
  assert.equal(found.table_sync_status, 'pending');
  assert.equal(found.notification_status, 'not_required');
  assert.equal(listed.length, 1);

  store.close();
});

test('returns the original feedback for a repeated client_request_id', () => {
  const databasePath = makeTempDatabasePath();
  const store = new FeedbackStore({ databasePath });

  const first = store.createFeedback(sampleFeedback({ client_request_id: 'same-key' }));
  const second = store.createFeedback(
    sampleFeedback({
      client_request_id: 'same-key',
      raw_question: '第二次点击提交，不应该新建工单',
    }),
  );

  assert.equal(second.feedback_id, first.feedback_id);
  assert.equal(store.listFeedbacks().length, 1);
  assert.equal(second.raw_question, first.raw_question);

  store.close();
});

test('persists records after closing and reopening the database', () => {
  const databasePath = makeTempDatabasePath();
  const store = new FeedbackStore({ databasePath });
  const created = store.createFeedback(sampleFeedback({ client_request_id: 'persist-key' }));

  store.updateFeedbackStatus(created.feedback_id, {
    status: 'triaged',
    note: '运营已受理',
  });
  store.close();

  const reopened = new FeedbackStore({ databasePath });
  const found = reopened.getFeedbackById(created.feedback_id);

  assert.equal(found.feedback_id, created.feedback_id);
  assert.equal(found.status, 'triaged');
  assert.equal(found.timeline.length, 2);
  assert.equal(found.timeline.at(-1).note, '运营已受理');

  reopened.close();
});

test('fails startup with a readable error when the database directory is unavailable', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gcs-store-invalid-'));
  const fileInsteadOfDirectory = path.join(root, 'mounted-data');
  fs.writeFileSync(fileInsteadOfDirectory, 'not a directory');

  assert.throws(
    () => new FeedbackStore({
      databasePath: path.join(fileInsteadOfDirectory, 'feedbacks.sqlite'),
    }),
    /database directory is unavailable or not writable/i,
  );
});

test('validates status transitions and resolution inside store transactions', () => {
  const databasePath = makeTempDatabasePath();
  const store = new FeedbackStore({ databasePath });
  const created = store.createFeedback(sampleFeedback({ client_request_id: 'status-key' }));

  assert.throws(
    () => store.updateFeedbackStatus(created.feedback_id, { status: 'resolved' }),
    /cannot transition/i,
  );

  store.updateFeedbackStatus(created.feedback_id, { status: 'triaged' });
  store.updateFeedbackStatus(created.feedback_id, { status: 'processing' });

  assert.throws(
    () => store.updateFeedbackStatus(created.feedback_id, { status: 'resolved' }),
    /resolution is required/i,
  );

  const resolved = store.updateFeedbackStatus(created.feedback_id, {
    status: 'resolved',
    resolution: '已补发欢乐豆，请玩家重新登录查看。',
  });

  assert.equal(resolved.status, 'resolved');
  assert.equal(resolved.resolution, '已补发欢乐豆，请玩家重新登录查看。');

  store.close();
});

test('updates table and notification collaboration results independently', () => {
  const databasePath = makeTempDatabasePath();
  const store = new FeedbackStore({ databasePath });
  const created = store.createFeedback(sampleFeedback({ client_request_id: 'sync-key' }));

  const tableUpdated = store.updateTableSyncResult(created.feedback_id, {
    status: 'success',
    recordId: 'rec123',
  });
  const notificationUpdated = store.updateNotificationResult(created.feedback_id, {
    status: 'failed',
    error: 'Webhook returned 500',
  });

  assert.equal(tableUpdated.table_sync_status, 'success');
  assert.equal(tableUpdated.feishu_record_id, 'rec123');
  assert.equal(notificationUpdated.notification_status, 'failed');
  assert.equal(notificationUpdated.notification_error, 'Webhook returned 500');
  assert.equal(notificationUpdated.table_sync_status, 'success');

  store.close();
});

test('persists report runs and returns the latest successful cutoff', () => {
  const databasePath = makeTempDatabasePath();
  const store = new FeedbackStore({ databasePath });

  store.startReportRun({
    report_type: 'daily',
    period_start: '2026-08-02T11:30:00.000Z',
    period_end: '2026-08-03T11:30:00.000Z',
  });
  store.finishReportRun('daily', '2026-08-03T11:30:00.000Z', {
    status: 'failed',
    error: 'Webhook timeout',
  });
  store.startReportRun({
    report_type: 'daily',
    period_start: '2026-08-02T11:30:00.000Z',
    period_end: '2026-08-03T11:30:00.000Z',
  });
  store.finishReportRun('daily', '2026-08-03T11:30:00.000Z', {
    status: 'success',
  });
  store.close();

  const reopened = new FeedbackStore({ databasePath });
  const latest = reopened.getLatestSuccessfulReportRun('daily');
  const saved = reopened.getReportRun('daily', '2026-08-03T11:30:00.000Z');

  assert.equal(latest.period_end, '2026-08-03T11:30:00.000Z');
  assert.equal(saved.status, 'success');
  assert.ok(saved.sent_at);
  assert.equal(saved.error, null);
  reopened.close();
});
