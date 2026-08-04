#!/usr/bin/env node

const { loadConfig } = require('../server/config');
const {
  FeishuNotifier,
  buildDailyReportText,
  buildMonthlyReportText,
  buildWeeklyReportText,
} = require('../server/feishu-notifier');
const { FeedbackStore } = require('../server/store');

function buildReportText(type, allFeedbacks, reportDate = new Date(), period = null) {
  if (period) {
    const currentFeedbacks = filterTimestampRange(
      allFeedbacks,
      period.period_start,
      period.period_end,
    );
    if (type === 'daily') return buildDailyReportText(currentFeedbacks, reportDate);

    const duration = new Date(period.period_end) - new Date(period.period_start);
    const previousStart = new Date(new Date(period.period_start).getTime() - duration);
    const previousFeedbacks = filterTimestampRange(
      allFeedbacks,
      previousStart,
      period.period_start,
    );
    if (type === 'weekly') {
      return buildWeeklyReportText(
        currentFeedbacks,
        new Date(period.period_start),
        new Date(period.period_end),
        previousFeedbacks,
      );
    }
    if (type === 'monthly') {
      return buildMonthlyReportText(currentFeedbacks, reportDate, previousFeedbacks);
    }
    throw new Error(`Unsupported report type: ${type}`);
  }

  if (type === 'daily') {
    const feedbacks = allFeedbacks.filter((feedback) =>
      formatChinaDate(feedback.created_at) === formatChinaDate(reportDate),
    );
    return buildDailyReportText(feedbacks, reportDate);
  }

  if (type === 'weekly') {
    const startDate = addDays(reportDate, -6);
    const previousEndDate = addDays(startDate, -1);
    const previousStartDate = addDays(previousEndDate, -6);
    return buildWeeklyReportText(
      filterDateRange(allFeedbacks, startDate, reportDate),
      startDate,
      reportDate,
      filterDateRange(allFeedbacks, previousStartDate, previousEndDate),
    );
  }

  if (type === 'monthly') {
    const previousMonth = new Date(
      reportDate.getFullYear(),
      reportDate.getMonth() - 1,
      15,
      12,
    );
    return buildMonthlyReportText(
      filterMonth(allFeedbacks, reportDate),
      reportDate,
      filterMonth(allFeedbacks, previousMonth),
    );
  }

  throw new Error(`Unsupported report type: ${type}`);
}

async function main() {
  require('dotenv').config();
  const type = process.argv[2];
  const reportDate = process.argv[3] ? new Date(process.argv[3]) : new Date();
  const text = await sendReport(type, reportDate);
  console.log(text);
}

async function sendReport(type, reportDate = new Date(), period = null) {
  const config = loadConfig();
  if (!config.feishu.botWebhook) throw new Error('Missing FEISHU_BOT_WEBHOOK');

  const store = new FeedbackStore({ databasePath: config.databasePath });
  try {
    const text = buildReportText(type, store.listFeedbacks(), reportDate, period);
    const notifier = new FeishuNotifier({
      webhook: config.feishu.botWebhook,
      secret: config.feishu.botSecret,
    });
    await notifier.sendTextReport(text);
    return text;
  } finally {
    store.close();
  }
}

function filterDateRange(feedbacks, startDate, endDate) {
  const start = formatChinaDate(startDate);
  const end = formatChinaDate(endDate);
  return feedbacks.filter((feedback) => {
    const date = formatChinaDate(feedback.created_at);
    return date >= start && date <= end;
  });
}

function filterMonth(feedbacks, date) {
  const month = formatChinaMonth(date);
  return feedbacks.filter((feedback) => formatChinaMonth(feedback.created_at) === month);
}

function filterTimestampRange(feedbacks, startDate, endDate) {
  const start = new Date(startDate).getTime();
  const end = new Date(endDate).getTime();
  return feedbacks.filter((feedback) => {
    const timestamp = new Date(feedback.created_at).getTime();
    return timestamp > start && timestamp <= end;
  });
}

function formatChinaDate(value) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(value));
}

function formatChinaMonth(value) {
  return formatChinaDate(value).slice(0, 7);
}

function addDays(date, days) {
  const value = new Date(date);
  value.setDate(value.getDate() + days);
  return value;
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`Failed to send Feishu report: ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = {
  buildReportText,
  sendReport,
};
