const assert = require('node:assert/strict');
const test = require('node:test');

const {
  FeishuNotifier,
  buildDailyBriefStats,
  buildDailyReportText,
  buildMonthlyReportText,
  buildNotificationText,
  buildWeeklyReportText,
} = require('../../server/feishu-notifier');

function feedback(overrides = {}) {
  return {
    feedback_id: overrides.feedback_id || 'FB202607290001',
    raw_question: overrides.raw_question || '充值 30 元不到账',
    type: overrides.type || '支付充值',
    priority: overrides.priority || 'P0',
    player_id: overrides.player_id || 'player-1001',
    status: overrides.status || 'submitted',
    ai_summary: overrides.ai_summary || '玩家充值不到账',
    created_at: overrides.created_at || '2026-07-29T01:00:00.000Z',
    timeline: overrides.timeline || [
      {
        at: overrides.created_at || '2026-07-29T01:00:00.000Z',
        status: 'submitted',
        note: '玩家已提交反馈',
      },
    ],
  };
}

function handled(id, priority, createdAt, hours, overrides = {}) {
  const status = overrides.status || 'resolved';
  const handledAt = new Date(
    new Date(createdAt).getTime() + hours * 3600000,
  ).toISOString();
  return feedback({
    ...overrides,
    feedback_id: id,
    priority,
    created_at: createdAt,
    status,
    timeline: [
      { at: createdAt, status: 'submitted' },
      { at: handledAt, status },
    ],
  });
}

function dailyFeedbacks() {
  return [
    feedback({ feedback_id: 'FB1', priority: 'P1', type: '活动奖励', status: 'submitted', raw_question: '活动奖励没有到账' }),
    feedback({ feedback_id: 'FB2', priority: 'P2', type: '游戏 BUG', status: 'processing', raw_question: '对局卡顿' }),
    feedback({ feedback_id: 'FB3', priority: 'P0', type: '支付充值', status: 'submitted', raw_question: '充值 30 元不到账' }),
    feedback({ feedback_id: 'FB4', priority: 'P3', type: '玩法规则', status: 'resolved', raw_question: '牌型大小怎么排' }),
    feedback({ feedback_id: 'FB5', priority: 'P0', type: '支付充值', status: 'closed', raw_question: '礼包扣费未到账' }),
    feedback({ feedback_id: 'FB6', priority: 'P1', type: '活动奖励', status: 'submitted', raw_question: '签到奖励没发' }),
  ];
}

test('P0 notification mentions everyone and has no blank first line', () => {
  const text = buildNotificationText(feedback({ priority: 'P0' }));

  assert.equal(text.startsWith('\n'), false);
  assert.match(text.split('\n')[0], /^高优玩家反馈/);
  assert.match(text.split('\n')[0], /<at user_id="all">所有人<\/at>$/);
  assert.match(text, /高优玩家反馈/);
  assert.match(text, /优先级：P0/);
});

test('P1 notification text does not mention everyone', () => {
  const text = buildNotificationText(feedback({ priority: 'P1' }));

  assert.equal(text.startsWith('\n'), false);
  assert.equal(text.includes('<at user_id="all">'), false);
});

test('high-priority notifications and reports use the same signed text transport', async () => {
  const requests = [];
  const notifier = new FeishuNotifier({
    webhook: 'https://example.test/feishu',
    secret: 'test-secret',
    fetchImpl: async (url, options) => {
      requests.push({ url, options, body: JSON.parse(options.body) });
      return {
        ok: true,
        status: 200,
        async json() {
          return { code: 0 };
        },
      };
    },
  });

  await notifier.sendHighPriorityFeedback(feedback({ priority: 'P0' }));
  await notifier.sendTextReport('模拟运营周报');

  assert.equal(requests.length, 2);
  assert.equal(requests[0].url, 'https://example.test/feishu');
  assert.equal(requests[0].body.msg_type, 'text');
  assert.match(requests[0].body.content.text, /高优玩家反馈/);
  assert.equal(requests[1].body.content.text, '模拟运营周报');
  assert.ok(requests.every((request) => request.body.timestamp && request.body.sign));
  assert.ok(requests.every((request) => request.options.signal instanceof AbortSignal));
});

test('daily brief stats keeps only the fields needed by the concise report', () => {
  const stats = buildDailyBriefStats(dailyFeedbacks());

  assert.equal(stats.total, 6);
  assert.deepEqual(stats.priorityCounts, { P0: 2, P1: 2, P2: 1, P3: 1 });
  assert.equal(stats.processedCount, 2);
  assert.equal(stats.unprocessedCount, 4);
  assert.deepEqual(stats.pendingPriorityCounts, { P0: 1, P1: 2, P2: 1, P3: 0 });
  assert.deepEqual(stats.topTypes, ['支付充值', '活动奖励']);
  assert.deepEqual(stats.feedbackLines, [
    '1. FB1｜P1｜活动奖励｜活动奖励没有到账｜已提交',
    '2. FB2｜P2｜游戏 BUG｜对局卡顿｜处理中',
    '3. FB3｜P0｜支付充值｜充值 30 元不到账｜已提交',
    '4. FB4｜P3｜玩法规则｜牌型大小怎么排｜已处理',
    '5. FB5｜P0｜支付充值｜礼包扣费未到账｜已处理',
    '6. FB6｜P1｜活动奖励｜签到奖励没发｜已提交',
  ]);
});

test('daily report reads like a concise operations brief', () => {
  const text = buildDailyReportText(
    dailyFeedbacks(),
    new Date('2026-07-29T10:00:00+08:00'),
  );

  assert.equal(text.startsWith('\n'), false);
  assert.match(text, /^游戏客服日报 2026-07-29/);
  assert.match(text, /今日共收到 6 条反馈，其中 P0 2 条、P1 2 条，主要集中在支付充值、活动奖励类问题。/);
  assert.match(text, /处理进度：已处理 2 条，未处理 4 条。/);
  assert.match(text, /待处理高优：P0 1 条、P1 2 条、P2 1 条。/);
  assert.match(text, /近期支付充值问题出现较多，目前已处理 1 条，仍有 1 条待跟进，建议继续关注订单到账状态。/);
  assert.match(text, /玩家关于活动奖励的反馈较多，建议后续核对活动入口、奖励规则和发奖配置。/);
  assert.match(text, /玩家今日反馈如下：/);
  assert.match(text, /1\. FB1｜P1｜活动奖励｜活动奖励没有到账｜已提交/);
  assert.match(text, /3\. FB3｜P0｜支付充值｜充值 30 元不到账｜已提交/);
  assert.match(text, /5\. FB5｜P0｜支付充值｜礼包扣费未到账｜已处理/);
  assert.equal(text.includes('优先级分布：'), false);
  assert.equal(text.includes('类型分布：'), false);
});

test('daily report avoids concentrated wording when each feedback type appears once', () => {
  const text = buildDailyReportText([
    feedback({ feedback_id: 'FB1', priority: 'P0', type: '支付充值', status: 'submitted', raw_question: '充值未到账' }),
    feedback({ feedback_id: 'FB2', priority: 'P1', type: '活动奖励', status: 'submitted', raw_question: '奖励没发' }),
    feedback({ feedback_id: 'FB3', priority: 'P2', type: '游戏 BUG', status: 'submitted', raw_question: '结算卡住' }),
  ], new Date('2026-07-30T10:00:00+08:00'));

  assert.match(text, /今日共收到 3 条反馈，其中 P0 1 条、P1 1 条，反馈类型较分散，暂无明显集中问题。/);
  assert.equal(text.match(/反馈类型较分散/g).length, 1);
  assert.equal(text.includes('较多'), false);
});

test('daily report has a short empty-state message', () => {
  const text = buildDailyReportText([], new Date('2026-07-29T10:00:00+08:00'));

  assert.equal(text, '游戏客服日报 2026-07-29\n\n今日暂无新增玩家反馈。');
});

test('weekly report summarizes progress and efficiency without listing every feedback', () => {
  const current = [
    handled('FB1', 'P0', '2026-07-24T01:00:00.000Z', 4, {
      type: '支付充值',
      raw_question: '充值未到账',
    }),
    handled('FB2', 'P1', '2026-07-25T01:00:00.000Z', 6, {
      type: '活动奖励',
      raw_question: '奖励没发',
    }),
    feedback({ feedback_id: 'FB3', priority: 'P2', type: '支付充值', status: 'processing', raw_question: '礼包未到账' }),
  ];
  const previous = [
    handled('OLD1', 'P0', '2026-07-17T01:00:00.000Z', 25),
    handled('OLD2', 'P1', '2026-07-18T01:00:00.000Z', 8),
  ];
  const text = buildWeeklyReportText(
    current,
    new Date('2026-07-24T10:00:00+08:00'),
    new Date('2026-07-30T10:00:00+08:00'),
    previous,
  );

  assert.match(text, /^游戏客服周报 2026-07-24 ～ 2026-07-30/);
  assert.match(text, /本周共收到 3 条反馈，其中 P0 1 条、P1 1 条，主要集中在支付充值类问题。/);
  assert.match(text, /处理进度：已处理 2\/3 条，待处理 P2 1 条。/);
  assert.match(text, /P0 当日处理：1\/1 条，达成率 100%，较上周提高 100 个百分点。/);
  assert.match(text, /其他已处理问题平均耗时：6 小时，较上周缩短 2 小时。/);
  assert.equal(text.includes('玩家本周反馈如下：'), false);
  assert.equal(text.includes('FB1｜'), false);
});

test('progress summary includes P3 and hides priority groups with zero pending items', () => {
  const text = buildMonthlyReportText([
    handled('FB1', 'P0', '2026-07-01T01:00:00.000Z', 2),
    handled('FB2', 'P1', '2026-07-02T01:00:00.000Z', 3),
    feedback({ feedback_id: 'FB3', priority: 'P2', status: 'processing' }),
    feedback({ feedback_id: 'FB4', priority: 'P3', status: 'submitted' }),
  ]);

  assert.match(text, /处理进度：已处理 2\/4 条，待处理 P2 1 条、P3 1 条。/);
  assert.equal(text.includes('待处理 P0 0 条'), false);
  assert.equal(text.includes('P1 0 条'), false);
});

test('progress summary has clear wording for all-processed and none-processed states', () => {
  const cases = [
    {
      feedbacks: [
        handled('FB1', 'P0', '2026-07-29T01:00:00.000Z', 2),
      ],
      expected: /处理进度：已处理 1\/1 条，无待处理事项。/,
    },
    {
      feedbacks: [
        feedback({ feedback_id: 'FB1', priority: 'P0', status: 'submitted' }),
        feedback({ feedback_id: 'FB2', priority: 'P2', status: 'processing' }),
      ],
      expected: /处理进度：暂无已处理事项，待处理 P0 1 条、P2 1 条。/,
    },
  ];

  for (const scenario of cases) {
    assert.match(buildWeeklyReportText(scenario.feedbacks), scenario.expected);
  }
});

test('period summary keeps a readable space before 类 after an English type name', () => {
  const text = buildWeeklyReportText([
    feedback({ feedback_id: 'FB1', priority: 'P1', type: '活动奖励' }),
    feedback({ feedback_id: 'FB2', priority: 'P2', type: '游戏 BUG' }),
    feedback({ feedback_id: 'FB3', priority: 'P2', type: '游戏 BUG' }),
  ]);

  assert.match(text, /主要集中在游戏 BUG 类问题。/);
});

test('monthly report compares efficiency with last month without listing every feedback', () => {
  const current = [
    handled('FB1', 'P0', '2026-07-02T01:00:00.000Z', 2, {
      type: '活动奖励',
      raw_question: '活动奖励未到账',
    }),
    handled('FB2', 'P1', '2026-07-03T01:00:00.000Z', 4, {
      type: '活动奖励',
      status: 'closed',
      raw_question: '签到奖励没发',
    }),
    feedback({ feedback_id: 'FB3', priority: 'P3', type: '玩法规则', status: 'submitted', raw_question: '牌型大小咨询' }),
  ];
  const previous = [
    handled('OLD1', 'P0', '2026-06-02T01:00:00.000Z', 24),
    handled('OLD2', 'P1', '2026-06-03T01:00:00.000Z', 6),
  ];
  const text = buildMonthlyReportText(current, new Date('2026-07-30T10:00:00+08:00'), previous);

  assert.match(text, /^游戏客服月报 2026-07/);
  assert.match(text, /本月共收到 3 条反馈，其中 P0 1 条、P1 1 条，主要集中在活动奖励类问题。/);
  assert.match(text, /处理进度：已处理 2\/3 条，待处理 P3 1 条。/);
  assert.match(text, /P0 当日处理：1\/1 条，达成率 100%，较上月提高 100 个百分点。/);
  assert.match(text, /其他已处理问题平均耗时：4 小时，较上月缩短 2 小时。/);
  assert.equal(text.includes('玩家本月反馈如下：'), false);
  assert.equal(text.includes('FB1｜'), false);
});
