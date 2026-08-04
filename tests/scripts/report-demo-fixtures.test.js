const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const { FeedbackStore } = require('../../server/store');
const {
  buildReportDemoRows,
  buildMonthlyReportDemoRows,
  buildWeeklyReportDemoRows,
  seedReportDemoRows,
} = require('../../scripts/report-demo-fixtures');
const { buildReportText } = require('../../scripts/send_feishu_report');

test('weekly report demo rows cover current and previous periods with mixed handling efficiency', () => {
  const rows = buildWeeklyReportDemoRows(new Date('2026-07-30T10:00:00+08:00'));

  assert.equal(rows.length, 10);
  assert.equal(rows.filter((row) => row.period === 'current').length, 6);
  assert.equal(rows.filter((row) => row.period === 'previous').length, 4);
  assert.ok(rows.some((row) => row.priority === 'P0' && row.status === 'resolved'));
  assert.ok(rows.some((row) => row.status === 'processing'));
  assert.ok(rows.every((row) => row.timeline[0].status === 'submitted'));
});

test('monthly report demo rows cover current and previous months', () => {
  const rows = buildMonthlyReportDemoRows(new Date('2026-07-30T10:00:00+08:00'));

  assert.equal(rows.length, 16);
  assert.equal(rows.filter((row) => row.period === 'current').length, 9);
  assert.equal(rows.filter((row) => row.period === 'previous').length, 7);
  assert.ok(rows.some((row) => row.type === '活动奖励'));
  assert.ok(rows.some((row) => row.type === '支付充值'));
});

test('one demo data selector supports weekly and monthly presets', () => {
  const date = new Date('2026-07-30T10:00:00+08:00');

  assert.equal(buildReportDemoRows('weekly', date).length, 10);
  assert.equal(buildReportDemoRows('monthly', date).length, 16);
  assert.throws(() => buildReportDemoRows('daily', date), /Unsupported demo report type/);
});

test('report demo rows can be seeded repeatedly without creating duplicates', (context) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'report-demo-'));
  const store = new FeedbackStore({ databasePath: path.join(directory, 'feedbacks.sqlite') });
  context.after(() => {
    store.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const rows = buildWeeklyReportDemoRows(new Date('2026-07-30T10:00:00+08:00'));

  seedReportDemoRows(store, rows);
  seedReportDemoRows(store, rows);

  assert.equal(store.listFeedbacks().length, rows.length);
  assert.equal(store.listFeedbacks()[0].timeline[0].status, 'submitted');
});

test('one report runner builds daily weekly and monthly text from the same feedback list', () => {
  const reportDate = new Date('2026-07-30T10:00:00+08:00');
  const feedbacks = [
    ...buildWeeklyReportDemoRows(reportDate),
    ...buildMonthlyReportDemoRows(reportDate),
  ];

  assert.match(buildReportText('daily', feedbacks, reportDate), /^游戏客服日报 2026-07-30/);
  assert.match(buildReportText('weekly', feedbacks, reportDate), /^游戏客服周报 2026-07-24 ～ 2026-07-30/);
  assert.match(buildReportText('monthly', feedbacks, reportDate), /^游戏客服月报 2026-07/);
  assert.throws(() => buildReportText('yearly', feedbacks, reportDate), /Unsupported report type/);
});

test('scheduled report uses the cutoff window instead of the calendar day', () => {
  const feedbacks = [
    { feedback_id: 'BEFORE', priority: 'P2', type: '建议', status: 'submitted', raw_question: '截止前反馈', created_at: '2026-07-29T11:29:00.000Z' },
    { feedback_id: 'INSIDE', priority: 'P1', type: '活动奖励', status: 'submitted', raw_question: '窗口内反馈', created_at: '2026-07-29T11:31:00.000Z' },
    { feedback_id: 'END', priority: 'P0', type: '游戏 BUG', status: 'resolved', raw_question: '截止点反馈', created_at: '2026-07-30T11:30:00.000Z' },
    { feedback_id: 'AFTER', priority: 'P3', type: '建议', status: 'submitted', raw_question: '截止后反馈', created_at: '2026-07-30T11:31:00.000Z' },
  ];
  const text = buildReportText('daily', feedbacks, new Date('2026-07-30T11:30:00.000Z'), {
    period_start: '2026-07-29T11:30:00.000Z',
    period_end: '2026-07-30T11:30:00.000Z',
  });

  assert.match(text, /INSIDE/);
  assert.match(text, /END/);
  assert.doesNotMatch(text, /BEFORE/);
  assert.doesNotMatch(text, /AFTER/);
});
