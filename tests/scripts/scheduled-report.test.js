const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const {
  getReportPeriod,
  isLastWorkdayOfMonth,
  isWorkday,
  loadCalendar,
  runScheduledReport,
  selectReportType,
} = require('../../scripts/run_scheduled_report');
const {
  isSchedulerEnabled,
} = require('../../server/report-scheduler-state');
const { FeedbackStore } = require('../../server/store');

const calendar = {
  holidays: ['2026-05-01', '2026-05-04', '2026-05-05'],
  workdays: ['2026-05-09'],
};

function chinaDate(value) {
  return new Date(`${value}T12:00:00+08:00`);
}

test('scheduler uses the persistent flag file for missing, enabled, and disabled states', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'report-switch-'));
  const flagPath = path.join(directory, 'report-scheduler.enabled');
  const databasePath = path.join(directory, 'feedbacks.sqlite');

  assert.equal(isSchedulerEnabled(databasePath), false);
  fs.writeFileSync(flagPath, 'enabled\n');
  assert.equal(isSchedulerEnabled(databasePath), true);
  fs.unlinkSync(flagPath);
  assert.equal(isSchedulerEnabled(databasePath), false);
});

test('enabled scheduler can load the workday calendar without a runtime error', () => {
  const loadedCalendar = loadCalendar(chinaDate('2026-05-21'));

  assert.ok(Array.isArray(loadedCalendar.holidays));
  assert.ok(Array.isArray(loadedCalendar.workdays));
  assert.ok(loadedCalendar.holidays.includes('2026-05-01'));
});

test('workday rules honor holiday and adjusted-weekend overrides', () => {
  assert.equal(isWorkday(chinaDate('2026-05-01'), calendar), false);
  assert.equal(isWorkday(chinaDate('2026-05-09'), calendar), true);
  assert.equal(isWorkday(chinaDate('2026-05-10'), calendar), false);
  assert.equal(isWorkday(chinaDate('2026-05-11'), calendar), true);
});

test('report type priority is monthly then weekly then daily', () => {
  assert.equal(isLastWorkdayOfMonth(chinaDate('2026-05-29'), calendar), true);
  assert.equal(selectReportType(chinaDate('2026-05-29'), calendar), 'monthly');
  assert.equal(selectReportType(chinaDate('2026-05-22'), calendar), 'weekly');
  assert.equal(selectReportType(chinaDate('2026-05-21'), calendar), 'daily');
});

test('enabled scheduler sends the selected report while disabled scheduler exits safely', async () => {
  const databasePath = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), 'report-store-')),
    'feedbacks.sqlite',
  );
  const store = new FeedbackStore({ databasePath });
  const sent = [];
  const sendReport = async (type, reportDate, period) => sent.push({ type, reportDate, period });

  const disabled = await runScheduledReport({
    enabled: false,
    now: chinaDate('2026-05-22'),
    calendar,
    sendReport,
    store,
  });
  assert.deepEqual(disabled, { status: 'disabled' });

  const enabled = await runScheduledReport({
    enabled: true,
    now: chinaDate('2026-05-22'),
    calendar,
    sendReport,
    store,
  });
  assert.equal(enabled.status, 'sent');
  assert.equal(enabled.type, 'weekly');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].type, 'weekly');

  const duplicate = await runScheduledReport({
    enabled: true,
    now: chinaDate('2026-05-22'),
    calendar,
    sendReport,
    store,
  });
  assert.equal(duplicate.status, 'skipped');
  assert.equal(sent.length, 1);
  store.close();
});

test('report period continues from the last successful cutoff', () => {
  const first = getReportPeriod('weekly', chinaDate('2026-05-22'), calendar, null);
  assert.equal(first.period_start, '2026-05-15T11:30:00.000Z');
  assert.equal(first.period_end, '2026-05-22T11:30:00.000Z');

  const resumed = getReportPeriod('weekly', chinaDate('2026-06-05'), calendar, {
    period_end: first.period_end,
  });
  assert.equal(resumed.period_start, first.period_end);
  assert.equal(resumed.period_end, '2026-06-05T11:30:00.000Z');
});

test('failed report is recorded and can be retried for the same window', async () => {
  const databasePath = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), 'report-retry-')),
    'feedbacks.sqlite',
  );
  const store = new FeedbackStore({ databasePath });
  let attempts = 0;
  const sendReport = async () => {
    attempts += 1;
    if (attempts === 1) throw new Error('Webhook timeout');
  };
  const now = chinaDate('2026-05-21');

  await assert.rejects(
    runScheduledReport({ enabled: true, now, calendar, sendReport, store }),
    /Webhook timeout/,
  );
  const failed = store.getReportRun('daily', '2026-05-21T11:30:00.000Z');
  assert.equal(failed.status, 'failed');

  const retried = await runScheduledReport({ enabled: true, now, calendar, sendReport, store });
  assert.equal(retried.status, 'sent');
  assert.equal(attempts, 2);
  store.close();
});

test('month-end Friday sends only monthly and does not advance weekly progress', async () => {
  const databasePath = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), 'report-priority-')),
    'feedbacks.sqlite',
  );
  const store = new FeedbackStore({ databasePath });
  const sent = [];
  const sendReport = async (type, reportDate, period) => sent.push({ type, reportDate, period });

  await runScheduledReport({
    enabled: true,
    now: chinaDate('2026-05-22'),
    calendar,
    sendReport,
    store,
  });
  await runScheduledReport({
    enabled: true,
    now: chinaDate('2026-05-29'),
    calendar,
    sendReport,
    store,
  });

  assert.deepEqual(sent.map((item) => item.type), ['weekly', 'monthly']);
  assert.equal(
    store.getLatestSuccessfulReportRun('weekly').period_end,
    '2026-05-22T11:30:00.000Z',
  );
  assert.equal(store.getLatestSuccessfulReportRun('daily'), null);
  store.close();
});

test('weekly report catches up from its own last success after month-end priority skip', async () => {
  const databasePath = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), 'report-catch-up-')),
    'feedbacks.sqlite',
  );
  const store = new FeedbackStore({ databasePath });
  const sent = [];
  const sendReport = async (type, reportDate, period) => sent.push({ type, reportDate, period });

  for (const date of ['2026-05-22', '2026-05-29', '2026-06-05']) {
    await runScheduledReport({
      enabled: true,
      now: chinaDate(date),
      calendar,
      sendReport,
      store,
    });
  }

  assert.equal(sent[2].type, 'weekly');
  assert.deepEqual(sent[2].period, {
    period_start: '2026-05-22T11:30:00.000Z',
    period_end: '2026-06-05T11:30:00.000Z',
  });
  store.close();
});

test('first monthly report starts after the previous month last workday cutoff', () => {
  const period = getReportPeriod('monthly', chinaDate('2026-05-29'), calendar, null);

  assert.deepEqual(period, {
    period_start: '2026-04-30T11:30:00.000Z',
    period_end: '2026-05-29T11:30:00.000Z',
  });
});
