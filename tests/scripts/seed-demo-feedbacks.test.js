const assert = require('node:assert/strict');
const test = require('node:test');

const { buildDemoFeedbackPayloads } = require('../../scripts/seed_demo_feedbacks');

test('builds demo feedback payloads for Feishu table notification and daily report testing', () => {
  const payloads = buildDemoFeedbackPayloads({ runId: 'demo-001' });

  assert.equal(payloads.length, 5);
  assert.deepEqual(payloads.map((payload) => payload.priority), ['P0', 'P1', 'P1', 'P2', 'P3']);
  assert.equal(new Set(payloads.map((payload) => payload.client_request_id)).size, 5);
  assert.equal(payloads[0].client_request_id, 'demo-001-p0-payment');
  assert.equal(payloads[0].player_id, 'demo-player-p0');
  assert.match(payloads[0].raw_question, /充值/);
  assert.equal(payloads[0].type, '支付充值');
  assert.equal(payloads[1].type, '活动奖励');
  assert.equal(payloads[2].type, '举报投诉');
});
