const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const {
  isLastWorkdayOfMonth,
  isSchedulerEnabled,
  isWorkday,
  runScheduledReport,
  selectReportType,
} = require('../../scripts/run_scheduled_report');

const calendar = {
  holidays: ['2026-05-01', '2026-05-04', '2026-05-05'],
  workdays: ['2026-05-09'],
};

function chinaDate(value) {
  return new Date(`${value}T12:00:00+08:00`);
}

test('scheduler is disabled until its persistent flag file exists', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'report-switch-'));
  const flagPath = path.join(directory, 'report-scheduler.enabled');

  assert.equal(isSchedulerEnabled(flagPath), false);
  fs.writeFileSync(flagPath, 'enabled\n');
  assert.equal(isSchedulerEnabled(flagPath), true);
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
  const sent = [];
  const sendReport = async (type, reportDate) => sent.push({ type, reportDate });

  const disabled = await runScheduledReport({
    enabled: false,
    now: chinaDate('2026-05-22'),
    calendar,
    sendReport,
  });
  assert.deepEqual(disabled, { status: 'disabled' });

  const enabled = await runScheduledReport({
    enabled: true,
    now: chinaDate('2026-05-22'),
    calendar,
    sendReport,
  });
  assert.equal(enabled.status, 'sent');
  assert.equal(enabled.type, 'weekly');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].type, 'weekly');
});
