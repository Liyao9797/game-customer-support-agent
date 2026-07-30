#!/usr/bin/env node

require('dotenv').config();

const { loadConfig } = require('../server/config');
const { FeedbackStore } = require('../server/store');
const {
  buildReportDemoRows,
  seedReportDemoRows,
} = require('./report-demo-fixtures');

const type = process.argv[2];
const reportDate = process.argv[3] ? new Date(process.argv[3]) : new Date();
const config = loadConfig();
const store = new FeedbackStore({ databasePath: config.databasePath });

try {
  const count = seedReportDemoRows(store, buildReportDemoRows(type, reportDate));
  const periodLabel = type === 'weekly' ? '本周与上周' : '本月与上月';
  console.log(`已写入 ${count} 条${type === 'weekly' ? '周报' : '月报'}模拟数据（${periodLabel}），不会触发飞书实时通知。`);
  console.log(`运行 npm run feishu:${type}-report 可生成并发送报表。`);
} finally {
  store.close();
}
