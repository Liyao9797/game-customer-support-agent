#!/usr/bin/env node

const DEFAULT_BASE_URL = 'http://127.0.0.1:3000';
const RESOLUTION = '线上 smoke：订单状态已核查，补发完成。';

function assertRealFeishuEnabled(env = process.env) {
  if (env.RUN_REAL_FEISHU !== '1') {
    throw new Error('Real Feishu smoke is disabled. Set RUN_REAL_FEISHU=1 to continue.');
  }
}

async function runClosedLoop({
  baseUrl = DEFAULT_BASE_URL,
  fetchImpl = fetch,
  sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
  log = console.log,
  runId = `smoke-${Date.now()}`,
} = {}) {
  const api = createApi(baseUrl, fetchImpl);
  let passed = 0;
  const pass = (message) => {
    passed += 1;
    log(`PASS ${message}`);
  };

  const health = await api('/api/health');
  assert(health.ok && health.database_status === 'ready', 'service or database is not ready');
  assert(health.collaboration_configured, 'Feishu collaboration is not configured');
  pass('health');

  const payload = {
    client_request_id: runId,
    player_id: `smoke-player-${runId}`,
    raw_question: '线上 smoke：充值成功但道具未到账',
    type: '支付充值',
    priority: 'P0',
    ai_summary: '线上闭环 smoke，需要核查订单并验证飞书协同。',
  };
  const created = (await api('/api/feedbacks', { method: 'POST', body: payload })).feedback;
  assert(created?.feedback_id, 'feedback ID was not returned');
  pass(`create feedback ${created.feedback_id}`);

  const duplicate = (await api('/api/feedbacks', { method: 'POST', body: payload })).feedback;
  assert(duplicate.feedback_id === created.feedback_id, 'idempotency returned a different feedback ID');
  pass('idempotency');

  const synced = await pollFeedback(api, created.feedback_id, (feedback) =>
    feedback.table_sync_status === 'success' && feedback.notification_status === 'success', sleep);
  pass('Feishu table sync');
  pass('P0 notification');

  const list = await api('/api/feedbacks');
  assert(list.feedbacks?.some((item) => item.feedback_id === created.feedback_id), 'operations list cannot read feedback');
  let current = synced;
  for (const status of ['triaged', 'processing']) {
    current = await updateStatusAndWait(api, current, { status }, sleep);
  }
  const beforeResolvedSync = current.table_synced_at;
  current = await updateStatusAndWait(api, current, {
    status: 'resolved',
    resolution: RESOLUTION,
  }, sleep);
  pass('operations status flow');

  const playerResult = (await api(`/api/feedbacks/${created.feedback_id}`)).feedback;
  assert(playerResult.status === 'resolved' && playerResult.resolution === RESOLUTION, 'player result is incomplete');
  pass('player result query');
  assert(current.table_synced_at && current.table_synced_at !== beforeResolvedSync, 'resolved status was not synced to Feishu');
  pass('Feishu status update');

  log(`\nV3 online closed-loop smoke: ${passed}/8 passed`);
  log(`Persistence check: npm run smoke:v3 -- verify ${created.feedback_id}`);
  return { feedbackId: created.feedback_id, passed };
}

async function verifyPersistence({
  baseUrl = DEFAULT_BASE_URL,
  feedbackId,
  fetchImpl = fetch,
  log = console.log,
}) {
  if (!feedbackId) throw new Error('Feedback ID is required for persistence verification');
  const feedback = (await createApi(baseUrl, fetchImpl)(`/api/feedbacks/${feedbackId}`)).feedback;
  assert(feedback?.feedback_id === feedbackId, 'feedback does not exist after restart');
  assert(feedback.status === 'resolved' && feedback.resolution, 'persisted result is incomplete');
  log(`PASS feedback ${feedbackId} still exists after restart`);
  log('PASS status and resolution persisted');
  return feedback;
}

async function updateStatusAndWait(api, current, body, sleep) {
  const previousSync = current.table_synced_at;
  const updated = (await api(`/api/feedbacks/${current.feedback_id}/status`, {
    method: 'PATCH',
    body,
  })).feedback;
  return pollFeedback(api, current.feedback_id, (feedback) =>
    feedback.status === body.status &&
    feedback.table_sync_status === 'success' &&
    feedback.table_synced_at &&
    feedback.table_synced_at !== previousSync, sleep, updated);
}

async function pollFeedback(api, feedbackId, isDone, sleep, initial = null) {
  const deadline = Date.now() + 15000;
  let feedback = initial;
  while (Date.now() < deadline) {
    feedback ||= (await api(`/api/feedbacks/${feedbackId}`)).feedback;
    if (feedback.table_sync_status === 'failed') throw new Error(`Feishu table sync failed: ${feedback.table_sync_error || 'unknown error'}`);
    if (feedback.notification_status === 'failed') throw new Error(`Feishu notification failed: ${feedback.notification_error || 'unknown error'}`);
    if (isDone(feedback)) return feedback;
    await sleep(250);
    feedback = null;
  }
  throw new Error(`Timed out waiting for feedback ${feedbackId}`);
}

function createApi(baseUrl, fetchImpl) {
  const root = baseUrl.replace(/\/$/, '');
  return async (path, options = {}) => {
    const response = await fetchImpl(`${root}${path}`, {
      method: options.method || 'GET',
      headers: { 'content-type': 'application/json' },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.message || body.error || `HTTP ${response.status}`);
    return body;
  };
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function main() {
  require('dotenv').config();
  const [mode, feedbackId] = process.argv.slice(2);
  const baseUrl = process.env.SMOKE_BASE_URL || DEFAULT_BASE_URL;
  if (mode === 'verify') {
    await verifyPersistence({ baseUrl, feedbackId });
    return;
  }
  assertRealFeishuEnabled();
  await runClosedLoop({ baseUrl });
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`V3 smoke failed: ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = {
  assertRealFeishuEnabled,
  runClosedLoop,
  verifyPersistence,
};
