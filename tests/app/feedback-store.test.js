const assert = require('node:assert/strict');
const test = require('node:test');

const FeedbackStore = require('../../app/feedback-store');

function sampleLegacyFeedback(overrides = {}) {
  return {
    feedback_id: 'FB202607280001',
    status: 'submitted',
    owner: '支付/客服',
    player: {
      uid: 'player-frontend-1',
    },
    issue: {
      raw_question: '充值 30 元未到账',
      category: '支付充值',
      sub_category: '充值成功但道具未到账',
      ai_summary: '玩家反馈充值未到账，需要核查订单状态。',
      entities: { amount: 30 },
      emotion: '明显负面',
      risk_flags: ['payment'],
      priority: 'P1',
    },
    timeline: [],
    ...overrides,
  };
}

test('addFeedback posts a legacy feedback through the API with an idempotency key', async () => {
  const calls = [];
  const feedback = sampleLegacyFeedback();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return jsonResponse(201, {
      feedback: {
        ...feedback,
        feedback_id: 'FB202607280009',
        client_request_id: 'client-key-1',
        table_sync_status: 'pending',
        notification_status: 'pending',
      },
    });
  };

  try {
    const created = await FeedbackStore.addFeedback(feedback, {
      clientRequestId: 'client-key-1',
    });
    const sentPayload = JSON.parse(calls[0].options.body);

    assert.equal(calls[0].url, '/api/feedbacks');
    assert.equal(calls[0].options.method, 'POST');
    assert.equal(sentPayload.client_request_id, 'client-key-1');
    assert.equal(sentPayload.player_id, 'player-frontend-1');
    assert.equal(sentPayload.raw_question, '充值 30 元未到账');
    assert.equal(sentPayload.type, '支付充值');
    assert.equal(sentPayload.priority, 'P1');
    assert.equal(sentPayload.payload.issue.category, '支付充值');
    assert.equal(created.feedback_id, 'FB202607280009');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('findFeedback distinguishes not found from network failures', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => jsonResponse(404, {
    error: 'not_found',
    message: 'Feedback not found',
  });

  try {
    await assert.rejects(
      () => FeedbackStore.findFeedback('FB404'),
      (error) => error.kind === 'not_found',
    );
  } finally {
    globalThis.fetch = originalFetch;
  }

  globalThis.fetch = async () => {
    throw new Error('network down');
  };

  try {
    await assert.rejects(
      () => FeedbackStore.findFeedback('FB500'),
      (error) => error.kind === 'network',
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('retry helpers call table and notification retry endpoints', async () => {
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return jsonResponse(200, {
      feedback: sampleLegacyFeedback({ feedback_id: 'FB202607280001' }),
    });
  };

  try {
    await FeedbackStore.retryTableSync('FB202607280001');
    await FeedbackStore.retryNotification('FB202607280001');

    assert.deepEqual(calls.map((call) => call.url), [
      '/api/feedbacks/FB202607280001/table-sync/retry',
      '/api/feedbacks/FB202607280001/notification/retry',
    ]);
    assert.deepEqual(calls.map((call) => call.options.method), ['POST', 'POST']);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

function jsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return body;
    },
  };
}
