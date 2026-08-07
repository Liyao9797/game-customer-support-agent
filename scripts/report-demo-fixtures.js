function buildWeeklyReportDemoRows(endDate = new Date()) {
  const key = compactDate(endDate);
  return [
    demoRow(key, 'W', 1, 'current', addDays(endDate, -6), 'P0', '支付充值', '充值成功但钻石未到账', 3),
    demoRow(key, 'W', 2, 'current', addDays(endDate, -5), 'P0', '游戏 BUG', '更新后无法进入牌桌', 28),
    demoRow(key, 'W', 3, 'current', addDays(endDate, -4), 'P1', '活动奖励', '挖宝活动奖励未到账', 5),
    demoRow(key, 'W', 4, 'current', addDays(endDate, -3), 'P1', '活动奖励', '签到奖励显示已领取但背包没有', 7),
    demoRow(key, 'W', 5, 'current', addDays(endDate, -2), 'P2', '游戏 BUG', '结算页偶尔卡住', null, 'processing'),
    demoRow(key, 'W', 6, 'current', addDays(endDate, -1), 'P3', '玩法规则', '标准玩法牌型大小如何排序', 10),
    demoRow(key, 'W', 7, 'previous', addDays(endDate, -13), 'P0', '支付充值', '礼包支付后未到账', 26),
    demoRow(key, 'W', 8, 'previous', addDays(endDate, -12), 'P1', '活动奖励', '赛事奖励没有收到', 12),
    demoRow(key, 'W', 9, 'previous', addDays(endDate, -10), 'P2', '游戏 BUG', '匹配后闪退', 16),
    demoRow(key, 'W', 10, 'previous', addDays(endDate, -8), 'P3', '玩法规则', '连对规则咨询', null, 'submitted'),
  ];
}

function buildReportDemoRows(type, date = new Date()) {
  if (type === 'weekly') return buildWeeklyReportDemoRows(date);
  if (type === 'monthly') return buildMonthlyReportDemoRows(date);
  throw new Error(`Unsupported demo report type: ${type}`);
}

function buildMonthlyReportDemoRows(reportDate = new Date()) {
  const key = compactDate(reportDate);
  const currentMonth = startOfMonth(reportDate);
  const previousMonth = startOfMonth(addMonths(reportDate, -1));
  const currentSpecs = [
    [2, 'P0', '支付充值', '充值成功但道具未到账', 2],
    [4, 'P0', '游戏 BUG', '版本更新后无法进入游戏', 20],
    [7, 'P1', '活动奖励', '挖宝奖励没有收到', 5],
    [9, 'P1', '活动奖励', '签到奖励未到账', 6],
    [12, 'P1', '举报投诉', '牌局中疑似存在作弊', 9],
    [16, 'P2', '游戏 BUG', '结算页显示异常', 12],
    [20, 'P2', '活动奖励', '活动入口消失', null, 'processing'],
    [24, 'P3', '玩法规则', '咨询炸弹牌型大小', 8],
    [27, 'P3', '产品建议', '希望增加战绩筛选', null, 'submitted'],
  ];
  const previousSpecs = [
    [2, 'P0', '支付充值', '充值不到账', 30],
    [5, 'P0', '游戏 BUG', '启动后黑屏', 18],
    [8, 'P1', '活动奖励', '赛事奖励延迟', 10],
    [12, 'P1', '举报投诉', '举报疑似外挂', 14],
    [17, 'P2', '游戏 BUG', '对局中闪退', 20],
    [21, 'P3', '玩法规则', '咨询顺子规则', 12],
    [24, 'P3', '产品建议', '希望增加好友备注', null, 'submitted'],
  ];

  return [
    ...currentSpecs.map((spec, index) =>
      demoRow(key, 'M', index + 1, 'current', addDays(currentMonth, spec[0] - 1), ...spec.slice(1)),
    ),
    ...previousSpecs.map((spec, index) =>
      demoRow(key, 'M', index + 10, 'previous', addDays(previousMonth, spec[0] - 1), ...spec.slice(1)),
    ),
  ];
}

function seedReportDemoRows(store, rows) {
  const insert = store.db.prepare(`
    INSERT OR REPLACE INTO feedbacks (
      feedback_id, client_request_id, player_id, raw_question, type, priority,
      ai_summary, status, resolution, table_sync_status, notification_status,
      feishu_record_id, table_sync_error, notification_error, table_synced_at,
      notification_sent_at, payload_json, timeline_json, created_at, updated_at
    ) VALUES (
      @feedback_id, @client_request_id, @player_id, @raw_question, @type, @priority,
      @ai_summary, @status, @resolution, 'success', 'not_required',
      NULL, NULL, NULL, @created_at, NULL, NULL, @timeline_json, @created_at, @updated_at
    )
  `);
  const transaction = store.db.transaction((items) => {
    for (const row of items) {
      insert.run({
        ...row,
        timeline_json: JSON.stringify(row.timeline),
      });
    }
  });
  transaction(rows);
  return rows.length;
}

function demoRow(key, scope, index, period, createdDate, priority, type, rawQuestion, handlingHours, status) {
  const createdAt = atChinaHour(createdDate, 9);
  const processedAt = handlingHours === null
    ? null
    : new Date(new Date(createdAt).getTime() + handlingHours * 3600000).toISOString();
  const finalStatus = status || 'resolved';
  const timeline = [
    { at: createdAt, status: 'submitted', note: '模拟玩家提交' },
    ...(processedAt
      ? [{ at: processedAt, status: finalStatus, note: '模拟处理完成' }]
      : finalStatus === 'processing'
        ? [{ at: new Date(new Date(createdAt).getTime() + 2 * 3600000).toISOString(), status: 'processing', note: '模拟处理中' }]
        : []),
  ];

  return {
    period,
    feedback_id: `DEMO-${scope}-${key}-${String(index).padStart(2, '0')}`,
    client_request_id: `report-demo-${scope.toLowerCase()}-${key}-${index}`,
    player_id: `report-demo-player-${index}`,
    raw_question: rawQuestion,
    type,
    priority,
    ai_summary: `模拟数据：${rawQuestion}`,
    status: finalStatus,
    resolution: processedAt ? '模拟处理结论：问题已核查并完成处理。' : null,
    timeline,
    created_at: createdAt,
    updated_at: timeline.at(-1).at,
  };
}

function atChinaHour(date, hour) {
  const value = new Date(date);
  value.setHours(hour, 0, 0, 0);
  return value.toISOString();
}

function startOfMonth(date) {
  const value = new Date(date);
  value.setDate(1);
  value.setHours(12, 0, 0, 0);
  return value;
}

function addDays(date, days) {
  const value = new Date(date);
  value.setDate(value.getDate() + days);
  return value;
}

function addMonths(date, months) {
  const value = new Date(date);
  value.setMonth(value.getMonth() + months);
  return value;
}

function compactDate(date) {
  const value = new Date(date);
  return [
    value.getFullYear(),
    String(value.getMonth() + 1).padStart(2, '0'),
    String(value.getDate()).padStart(2, '0'),
  ].join('');
}

module.exports = {
  buildReportDemoRows,
  buildMonthlyReportDemoRows,
  buildWeeklyReportDemoRows,
  seedReportDemoRows,
};
