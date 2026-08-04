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

async function runScheduledReport({ enabled, now = new Date(), calendar, sendReport }) {
  if (!enabled) return { status: 'disabled' };
  const type = selectReportType(now, calendar);
  await sendReport(type, now);
  return { status: 'sent', type };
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

async function main() {
  require('dotenv').config();
  const { loadConfig } = require('../server/config');
  const { sendReport } = require('./send_feishu_report');
  const now = process.argv[2] ? new Date(process.argv[2]) : new Date();
  const config = loadConfig();
  const flagPath = schedulerFlagPath(config.databasePath);
  const result = await runScheduledReport({
    enabled: isSchedulerEnabled(flagPath),
    now,
    calendar: loadCalendar(now),
    sendReport,
  });
  console.log(result.status === 'disabled' ? 'Scheduled reports are disabled.' : `Sent ${result.type} report.`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`Scheduled report failed: ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = {
  isLastWorkdayOfMonth,
  isSchedulerEnabled,
  isWorkday,
  loadCalendar,
  runScheduledReport,
  schedulerFlagPath,
  selectReportType,
};
