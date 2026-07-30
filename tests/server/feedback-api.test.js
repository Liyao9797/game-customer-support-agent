const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const { createApp } = require('../../server/app');
const { FeedbackStore } = require('../../server/store');

async function withApiServer(run) {
  const databasePath = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), 'gcs-api-')),
    'feedbacks.sqlite',
  );
  const store = new FeedbackStore({ databasePath });
  const app = createApp({ env: { DATABASE_PATH: databasePath }, store });
  const server = app.listen(0, '127.0.0.1');

  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });

  const { port } = server.address();

  try {
    await run({
      baseUrl: `http://127.0.0.1:${port}`,
      store,
    });
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    store.close();
  }
}

function feedbackPayload(overrides = {}) {
  return {
    client_request_id: 'api-client-request-1',
    player_id: 'player-api-1',
    raw_question: '充值 30 元未到账',
    type: '充值异常',
    priority: 'P1',
    ai_summary: '玩家反馈充值未到账，需要核查订单状态。',
    ...overrides,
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

test('POST /api/feedbacks creates a feedback and initializes collaboration states', async () => {
  await withApiServer(async ({ baseUrl }) => {
    const { response, body } = await jsonRequest(`${baseUrl}/api/feedbacks`, {
      method: 'POST',
      body: feedbackPayload(),
    });

    assert.equal(response.status, 201);
    assert.equal(body.feedback.player_id, 'player-api-1');
    assert.equal(body.feedback.status, 'submitted');
    assert.equal(body.feedback.table_sync_status, 'pending');
    assert.equal(body.feedback.notification_status, 'not_required');
    assert.match(body.feedback.feedback_id, /^FB\d{12}$/);
  });
});

test('POST /api/feedbacks is idempotent by client_request_id', async () => {
  await withApiServer(async ({ baseUrl, store }) => {
    const first = await jsonRequest(`${baseUrl}/api/feedbacks`, {
      method: 'POST',
      body: feedbackPayload({ client_request_id: 'same-api-key' }),
    });
    const second = await jsonRequest(`${baseUrl}/api/feedbacks`, {
      method: 'POST',
      body: feedbackPayload({
        client_request_id: 'same-api-key',
        raw_question: '重复点击提交',
      }),
    });

    assert.equal(first.response.status, 201);
    assert.equal(second.response.status, 200);
    assert.equal(second.body.feedback.feedback_id, first.body.feedback.feedback_id);
    assert.equal(store.listFeedbacks().length, 1);
  });
});

test('player detail and operations list read the same stored feedback', async () => {
  await withApiServer(async ({ baseUrl }) => {
    const created = await jsonRequest(`${baseUrl}/api/feedbacks`, {
      method: 'POST',
      body: feedbackPayload({
        payload: {
          feedback_id: 'local-draft-id',
          owner: '支付/客服',
          issue: {
            raw_question: '充值 30 元未到账',
            category: '支付充值',
            sub_category: '充值成功但道具未到账',
            ai_summary: '玩家反馈充值未到账，需要核查订单状态。',
            entities: { amount: 30 },
            priority: 'P1',
          },
          player: { uid: 'player-api-1' },
        },
      }),
    });

    const detail = await jsonRequest(
      `${baseUrl}/api/feedbacks/${created.body.feedback.feedback_id}`,
    );
    const list = await jsonRequest(`${baseUrl}/api/feedbacks`);

    assert.equal(detail.response.status, 200);
    assert.equal(detail.body.feedback.feedback_id, created.body.feedback.feedback_id);
    assert.equal(detail.body.feedback.issue.category, '支付充值');
    assert.equal(detail.body.feedback.issue.entities.amount, 30);
    assert.equal(detail.body.feedback.player.uid, 'player-api-1');
    assert.equal(list.response.status, 200);
    assert.equal(list.body.feedbacks.length, 1);
    assert.equal(list.body.feedbacks[0].feedback_id, created.body.feedback.feedback_id);
    assert.equal(list.body.feedbacks[0].issue.category, '支付充值');
  });
});

test('operations list is sorted by priority, active status, and created time', async () => {
  await withApiServer(async ({ baseUrl }) => {
    await jsonRequest(`${baseUrl}/api/feedbacks`, {
      method: 'POST',
      body: feedbackPayload({
        client_request_id: 'p2-newer',
        priority: 'P2',
        raw_question: '普通反馈',
      }),
    });
    const p1 = await jsonRequest(`${baseUrl}/api/feedbacks`, {
      method: 'POST',
      body: feedbackPayload({
        client_request_id: 'p1-active',
        priority: 'P1',
        raw_question: '高优充值问题',
      }),
    });
    const closedP1 = await jsonRequest(`${baseUrl}/api/feedbacks`, {
      method: 'POST',
      body: feedbackPayload({
        client_request_id: 'p1-closed',
        priority: 'P1',
        raw_question: '同优先级已关闭问题',
      }),
    });
    const p0 = await jsonRequest(`${baseUrl}/api/feedbacks`, {
      method: 'POST',
      body: feedbackPayload({
        client_request_id: 'p0-closed',
        priority: 'P0',
        raw_question: '最高优但已关闭',
      }),
    });

    await jsonRequest(`${baseUrl}/api/feedbacks/${p0.body.feedback.feedback_id}/status`, {
      method: 'PATCH',
      body: { status: 'closed', note: '误报关闭' },
    });
    await jsonRequest(
      `${baseUrl}/api/feedbacks/${closedP1.body.feedback.feedback_id}/status`,
      {
        method: 'PATCH',
        body: { status: 'closed', note: '同优先级关闭' },
      },
    );

    const list = await jsonRequest(`${baseUrl}/api/feedbacks`);

    assert.deepEqual(
      list.body.feedbacks.map((feedback) => feedback.feedback_id),
      [
        p0.body.feedback.feedback_id,
        p1.body.feedback.feedback_id,
        closedP1.body.feedback.feedback_id,
        list.body.feedbacks.find((feedback) => feedback.priority === 'P2')
          .feedback_id,
      ],
    );
  });
});

test('PATCH /api/feedbacks/:id/status allows the main flow and rejects key invalid transitions', async () => {
  await withApiServer(async ({ baseUrl }) => {
    const created = await jsonRequest(`${baseUrl}/api/feedbacks`, {
      method: 'POST',
      body: feedbackPayload(),
    });
    const feedbackId = created.body.feedback.feedback_id;

    const invalid = await jsonRequest(`${baseUrl}/api/feedbacks/${feedbackId}/status`, {
      method: 'PATCH',
      body: { status: 'resolved', resolution: '不能跳过处理' },
    });
    const triaged = await jsonRequest(`${baseUrl}/api/feedbacks/${feedbackId}/status`, {
      method: 'PATCH',
      body: { status: 'triaged' },
    });
    const processing = await jsonRequest(`${baseUrl}/api/feedbacks/${feedbackId}/status`, {
      method: 'PATCH',
      body: { status: 'processing' },
    });

    assert.equal(invalid.response.status, 409);
    assert.equal(triaged.response.status, 200);
    assert.equal(processing.response.status, 200);
    assert.equal(processing.body.feedback.status, 'processing');
  });
});

test('resolved status requires a resolution that player queries can read', async () => {
  await withApiServer(async ({ baseUrl }) => {
    const created = await jsonRequest(`${baseUrl}/api/feedbacks`, {
      method: 'POST',
      body: feedbackPayload(),
    });
    const feedbackId = created.body.feedback.feedback_id;
    await jsonRequest(`${baseUrl}/api/feedbacks/${feedbackId}/status`, {
      method: 'PATCH',
      body: { status: 'triaged' },
    });
    await jsonRequest(`${baseUrl}/api/feedbacks/${feedbackId}/status`, {
      method: 'PATCH',
      body: { status: 'processing' },
    });

    const missingResolution = await jsonRequest(
      `${baseUrl}/api/feedbacks/${feedbackId}/status`,
      {
        method: 'PATCH',
        body: { status: 'resolved' },
      },
    );
    const resolved = await jsonRequest(`${baseUrl}/api/feedbacks/${feedbackId}/status`, {
      method: 'PATCH',
      body: {
        status: 'resolved',
        resolution: '已补发欢乐豆，请玩家重新登录查看。',
      },
    });
    const detail = await jsonRequest(`${baseUrl}/api/feedbacks/${feedbackId}`);

    assert.equal(missingResolution.response.status, 400);
    assert.equal(resolved.response.status, 200);
    assert.equal(detail.body.feedback.status, 'resolved');
    assert.equal(detail.body.feedback.resolution, '已补发欢乐豆，请玩家重新登录查看。');
  });
});

test('invalid create payload returns a clear error without writing data', async () => {
  await withApiServer(async ({ baseUrl, store }) => {
    const result = await jsonRequest(`${baseUrl}/api/feedbacks`, {
      method: 'POST',
      body: feedbackPayload({ client_request_id: '' }),
    });

    assert.equal(result.response.status, 400);
    assert.equal(result.body.error, 'validation_error');
    assert.equal(store.listFeedbacks().length, 0);
  });
});
