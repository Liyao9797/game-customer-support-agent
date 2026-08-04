#!/usr/bin/env node

const fs = require('node:fs');
const path = require('node:path');

function isSchedulerEnabled(flagPath) {
  return fs.existsSync(flagPath);
}

function isWorkday(value, calendar) {
  const date = new Date(value);
  const dateKey = formatChinaDate(date);
  if (calendar.workdays.includes(dateKey)) return true;
  if (calendar.holidays.includes(dateKey)) return false;
  const weekday = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Shanghai',
    weekday: 'short',
  }).format(date);
  return weekday !== 'Sat' && weekday !== 'Sun';
}

function isLastWorkdayOfMonth(value, calendar) {
  const date = new Date(value);
  if (!isWorkday(date, calendar)) return false;
  const month = formatChinaDate(date).slice(0, 7);
  let candidate = addChinaDays(date, 1);
  while (formatChinaDate(candidate).startsWith(month)) {
    if (isWorkday(candidate, calendar)) return false;
    candidate = addChinaDays(candidate, 1);
  }
  return true;
}

function selectReportType(value, calendar) {
  const date = new Date(value);
  if (isLastWorkdayOfMonth(date, calendar)) return 'monthly';
  const weekday = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Shanghai',
    weekday: 'short',
  }).format(date);
  return weekday === 'Fri' ? 'weekly' : 'daily';
}

async function runScheduledReport({ enabled, now = new Date(), calendar, sendReport, store }) {
  if (!enabled) return { status: 'disabled' };
  const type = selectReportType(now, calendar);
  const latest = store.getLatestSuccessfulReportRun(type);
  const period = getReportPeriod(type, now, calendar, latest);
  const existing = store.getReportRun(type, period.period_end);
  if (existing?.status === 'success') return { status: 'skipped', type, period };

  store.startReportRun({ report_type: type, ...period });
  try {
    await sendReport(type, now, period);
    store.finishReportRun(type, period.period_end, { status: 'success' });
    return { status: 'sent', type, period };
  } catch (error) {
    store.finishReportRun(type, period.period_end, {
      status: 'failed',
      error: error.message,
    });
    throw error;
  }
}

function getReportPeriod(type, value, calendar, latestSuccessfulRun) {
  const periodEnd = reportCutoff(value);
  if (latestSuccessfulRun?.period_end) {
    return {
      period_start: latestSuccessfulRun.period_end,
      period_end: periodEnd.toISOString(),
    };
  }

  let periodStart;
  if (type === 'daily') periodStart = new Date(periodEnd.getTime() - 24 * 60 * 60 * 1000);
  else if (type === 'weekly') periodStart = new Date(periodEnd.getTime() - 7 * 24 * 60 * 60 * 1000);
  else if (type === 'monthly') periodStart = previousMonthLastWorkdayCutoff(periodEnd, calendar);
  else throw new Error(`Unsupported report type: ${type}`);

  return {
    period_start: periodStart.toISOString(),
    period_end: periodEnd.toISOString(),
  };
}

function schedulerFlagPath(databasePath) {
  return path.join(path.dirname(path.resolve(databasePath)), 'report-scheduler.enabled');
}

function loadCalendar(value) {
  const year = formatChinaDate(value).slice(0, 4);
  const calendarPath = path.join(__dirname, '..', 'data', `china-workday-overrides-${year}.json`);
  if (!fs.existsSync(calendarPath)) throw new Error(`Missing China workday calendar for ${year}`);
  return JSON.parse(fs.readFileSync(calendarPath, 'utf8'));
}

function formatChinaDate(value) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(value));
}

function addChinaDays(value, days) {
  const [year, month, day] = formatChinaDate(value).split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days, 4));
}

function reportCutoff(value) {
  return new Date(`${formatChinaDate(value)}T19:30:00+08:00`);
}

function previousMonthLastWorkdayCutoff(value, calendar) {
  const [year, month] = formatChinaDate(value).split('-').map(Number);
  let candidate = new Date(Date.UTC(year, month - 1, 0, 4));
  while (!isWorkday(candidate, calendar)) candidate = addChinaDays(candidate, -1);
  return reportCutoff(candidate);
}

async function main() {
  require('dotenv').config();
  const { loadConfig } = require('../server/config');
  const { sendReport } = require('./send_feishu_report');
  const { FeedbackStore } = require('../server/store');
  const now = process.argv[2] ? new Date(process.argv[2]) : new Date();
  const config = loadConfig();
  const flagPath = schedulerFlagPath(config.databasePath);
  const enabled = isSchedulerEnabled(flagPath);
  if (!enabled) {
    console.log('Scheduled reports are disabled.');
    return;
  }
  const store = new FeedbackStore({ databasePath: config.databasePath });
  try {
    const result = await runScheduledReport({
      enabled,
      now,
      calendar: loadCalendar(now),
      sendReport,
      store,
    });
    console.log(result.status === 'skipped' ? `Skipped duplicate ${result.type} report.` : `Sent ${result.type} report.`);
  } finally {
    store.close();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`Scheduled report failed: ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = {
  getReportPeriod,
  isLastWorkdayOfMonth,
  isSchedulerEnabled,
  isWorkday,
  loadCalendar,
  runScheduledReport,
  schedulerFlagPath,
  selectReportType,
};
