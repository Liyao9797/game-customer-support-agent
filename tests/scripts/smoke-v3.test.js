const assert = require('node:assert/strict');
const test = require('node:test');

const {
  assertRealFeishuEnabled,
  runClosedLoop,
  verifyPersistence,
} = require('../../scripts/smoke_v3_closed_loop');

test('real closed-loop smoke requires explicit Feishu approval', () => {
  assert.throws(() => assertRealFeishuEnabled({}), /RUN_REAL_FEISHU=1/);
  assert.doesNotThrow(() => assertRealFeishuEnabled({ RUN_REAL_FEISHU: '1' }));
});

test('online smoke covers health idempotency collaboration status flow and player result', async () => {
  const api = makeFakeApi();
  const lines = [];

  const result = await runClosedLoop({
    baseUrl: 'https://demo.example',
    fetchImpl: api.fetch,
    sleep: async () => {},
    log: (line) => lines.push(line),
    runId: 'smoke-test-1',
  });

  assert.equal(result.feedbackId, 'FB202607300001');
  assert.equal(api.createdCount, 1);
  assert.equal(api.feedback.status, 'resolved');
  assert.equal(api.feedback.resolution, '线上 smoke：订单状态已核查，补发完成。');
  assert.match(lines.join('\n'), /V3 online closed-loop smoke: 8\/8 passed/);
});

test('persistence verification reads an existing resolved feedback', async () => {
  const api = makeFakeApi();
  await runClosedLoop({
    baseUrl: 'https://demo.example',
    fetchImpl: api.fetch,
    sleep: async () => {},
    log: () => {},
    runId: 'smoke-test-2',
  });

  await assert.doesNotReject(() =>
    verifyPersistence({
      baseUrl: 'https://demo.example',
      feedbackId: api.feedback.feedback_id,
      fetchImpl: api.fetch,
      log: () => {},
    }),
  );
});

function makeFakeApi() {
  const api = {
    createdCount: 0,
    feedback: null,
    async fetch(url, options = {}) {
      const path = new URL(url).pathname;
      const method = options.method || 'GET';
      const input = options.body ? JSON.parse(options.body) : {};
      if (path === '/api/health') {
        return response({ ok: true, database_status: 'ready', collaboration_configured: true });
      }
      if (path === '/api/feedbacks' && method === 'POST') {
        if (!api.feedback) {
          api.createdCount += 1;
          api.feedback = {
            ...input,
            feedback_id: 'FB202607300001',
            status: 'submitted',
            resolution: null,
            table_sync_status: 'success',
            notification_status: 'success',
            table_synced_at: '2026-07-30T01:00:00.000Z',
          };
          return response({ feedback: api.feedback }, 201);
        }
        return response({ feedback: api.feedback });
      }
      if (path === '/api/feedbacks' && method === 'GET') {
        return response({ feedbacks: [api.feedback] });
      }
      if (path.endsWith('/status') && method === 'PATCH') {
        api.feedback = {
          ...api.feedback,
          ...input,
          table_synced_at: new Date(new Date(api.feedback.table_synced_at).getTime() + 1000).toISOString(),
        };
        return response({ feedback: api.feedback });
      }
      if (path === `/api/feedbacks/${api.feedback?.feedback_id}`) {
        return response({ feedback: api.feedback });
      }
      return response({ error: 'not_found' }, 404);
    },
  };
  return api;
}

function response(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return body;
    },
  };
}
