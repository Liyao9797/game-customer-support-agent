const crypto = require('node:crypto');

const DEFAULT_TIMEOUT_MS = 10000;

class FeishuNotifier {
  constructor({
    webhook,
    secret = '',
    fetchImpl = fetch,
    timeoutMs = DEFAULT_TIMEOUT_MS,
  }) {
    this.webhook = webhook;
    this.secret = secret;
    this.fetch = fetchImpl;
    this.timeoutMs = timeoutMs;
  }

  sendHighPriorityFeedback(feedback) {
    return this.sendTextReport(buildNotificationText(feedback));
  }

  async sendDailyReport(feedbacks = [], date = new Date()) {
    return this.sendTextReport(buildDailyReportText(feedbacks, date));
  }

  async sendTextReport(text) {
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const body = {
      msg_type: 'text',
      content: {
        text,
      },
    };

    if (this.secret) {
      body.timestamp = timestamp;
      body.sign = signBotRequest(timestamp, this.secret);
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetch(this.webhook, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok || Number(json.code || json.StatusCode || 0) !== 0) {
        throw new Error(json.msg || json.StatusMessage || `Feishu bot failed: ${response.status}`);
      }
      return { ok: true };
    } finally {
      clearTimeout(timeout);
    }
  }
}

function buildNotificationText(feedback) {
  const priority = feedback.priority || feedback.issue?.priority || '-';
  const lines = [
    priority === 'P0' ? '高优玩家反馈 <at user_id="all">所有人</at>' : '高优玩家反馈',
    `类型：${feedback.type || feedback.issue?.category || '-'}`,
    `优先级：${priority}`,
    `工单ID：${feedback.feedback_id}`,
    `玩家ID：${feedback.player_id || feedback.player?.uid || '-'}`,
    `建议处理：${suggestAction(feedback)}`,
  ];
  return lines.join('\n').trim();
}

function buildDailyReportText(feedbacks = [], date = new Date()) {
  return buildPeriodReportText({
    title: `游戏客服日报 ${formatReportDate(date)}`,
    periodName: '今日',
    feedbackListTitle: '玩家今日反馈如下：',
    emptyText: '今日暂无新增玩家反馈。',
    feedbacks,
  });
}

function buildWeeklyReportText(feedbacks = [], startDate, endDate = new Date(), previousFeedbacks = []) {
  const start = startDate || addDays(endDate, -6);
  return buildProgressReportText({
    title: `游戏客服周报 ${formatReportDate(start)} ～ ${formatReportDate(endDate)}`,
    periodName: '本周',
    comparisonName: '上周',
    emptyText: '本周暂无新增玩家反馈。',
    feedbacks,
    previousFeedbacks,
  });
}

function buildMonthlyReportText(feedbacks = [], date = new Date(), previousFeedbacks = []) {
  return buildProgressReportText({
    title: `游戏客服月报 ${formatReportMonth(date)}`,
    periodName: '本月',
    comparisonName: '上月',
    emptyText: '本月暂无新增玩家反馈。',
    feedbacks,
    previousFeedbacks,
  });
}

function buildPeriodReportText({ title, periodName, feedbackListTitle, emptyText, feedbacks }) {
  const stats = buildDailyBriefStats(feedbacks);
  if (stats.total === 0) {
    return `${title}\n\n${emptyText}`;
  }
  const insightLines = buildDailyBriefInsightLines(feedbacks, periodName);

  return [
    title,
    '',
    buildPeriodSummaryLine(stats, periodName),
    '',
    `处理进度：已处理 ${stats.processedCount} 条，未处理 ${stats.unprocessedCount} 条。`,
    `待处理高优：P0 ${stats.pendingPriorityCounts.P0} 条、P1 ${stats.pendingPriorityCounts.P1} 条、P2 ${stats.pendingPriorityCounts.P2} 条。`,
    ...(insightLines.length ? ['', ...insightLines] : []),
    '',
    feedbackListTitle,
    ...stats.feedbackLines,
  ].join('\n').trim();
}

function buildProgressReportText({
  title,
  periodName,
  comparisonName,
  emptyText,
  feedbacks,
  previousFeedbacks,
}) {
  const stats = buildDailyBriefStats(feedbacks);
  if (stats.total === 0) {
    return `${title}\n\n${emptyText}`;
  }

  const efficiency = buildEfficiencyStats(feedbacks);
  const previousEfficiency = buildEfficiencyStats(previousFeedbacks);
  const insightLines = buildDailyBriefInsightLines(feedbacks, periodName);

  return [
    title,
    '',
    buildPeriodSummaryLine(stats, periodName),
    '',
    buildProgressLine(stats),
    buildP0EfficiencyLine(efficiency, previousEfficiency, comparisonName),
    buildAverageHandlingLine(efficiency, previousEfficiency, comparisonName),
    ...(insightLines.length ? ['', ...insightLines] : []),
  ].join('\n').trim();
}

function buildEfficiencyStats(feedbacks = []) {
  const p0Items = feedbacks.filter((feedback) => feedback.priority === 'P0');
  const p0SameDayProcessed = p0Items.filter((feedback) => {
    const processedAt = getProcessedAt(feedback);
    return processedAt && formatChinaDateKey(feedback.created_at) === formatChinaDateKey(processedAt);
  }).length;
  const otherDurations = feedbacks
    .filter((feedback) => feedback.priority !== 'P0')
    .map(getHandlingHours)
    .filter((hours) => hours !== null);

  return {
    p0Total: p0Items.length,
    p0SameDayProcessed,
    p0SameDayRate: p0Items.length ? (p0SameDayProcessed / p0Items.length) * 100 : null,
    otherProcessedCount: otherDurations.length,
    otherAverageHours: otherDurations.length
      ? otherDurations.reduce((sum, hours) => sum + hours, 0) / otherDurations.length
      : null,
  };
}

function buildP0EfficiencyLine(current, previous, comparisonName) {
  if (!current.p0Total) {
    return `P0 当日处理：本期无 P0 工单，${comparisonName}对比不适用。`;
  }

  const base = `P0 当日处理：${current.p0SameDayProcessed}/${current.p0Total} 条，达成率 ${formatPercent(current.p0SameDayRate)}`;
  if (previous.p0SameDayRate === null) {
    return `${base}，${comparisonName}暂无可比数据。`;
  }

  const difference = current.p0SameDayRate - previous.p0SameDayRate;
  return `${base}，较${comparisonName}${formatPercentagePointChange(difference)}。`;
}

function buildAverageHandlingLine(current, previous, comparisonName) {
  if (current.otherAverageHours === null) {
    return `其他已处理问题平均耗时：暂无已处理样本，${comparisonName}对比不适用。`;
  }

  const base = `其他已处理问题平均耗时：${formatHours(current.otherAverageHours)}`;
  if (previous.otherAverageHours === null) {
    return `${base}，${comparisonName}暂无可比数据。`;
  }

  const difference = current.otherAverageHours - previous.otherAverageHours;
  if (Math.abs(difference) < 0.05) return `${base}，与${comparisonName}持平。`;
  return `${base}，较${comparisonName}${difference < 0 ? '缩短' : '增加'} ${formatHours(Math.abs(difference))}。`;
}

function getHandlingHours(feedback) {
  const processedAt = getProcessedAt(feedback);
  const createdAt = new Date(feedback.created_at).getTime();
  const completedAt = processedAt ? new Date(processedAt).getTime() : NaN;
  if (!Number.isFinite(createdAt) || !Number.isFinite(completedAt) || completedAt < createdAt) {
    return null;
  }
  return (completedAt - createdAt) / 3600000;
}

function getProcessedAt(feedback) {
  const event = (feedback.timeline || []).find((item) =>
    ['resolved', 'closed'].includes(item.status),
  );
  return event?.at || null;
}

function formatChinaDateKey(value) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(value));
}

function formatPercent(value) {
  return `${Math.round(value)}%`;
}

function formatPercentagePointChange(value) {
  const rounded = Math.round(Math.abs(value));
  if (rounded === 0) return '持平';
  return `${value > 0 ? '提高' : '下降'} ${rounded} 个百分点`;
}

function formatHours(value) {
  const rounded = Math.round(value * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)} 小时`;
}

function buildDailyBriefStats(feedbacks = []) {
  const reportItems = feedbacks.slice();
  const priorityCounts = buildFixedPriorityCounts(reportItems, ['P0', 'P1', 'P2', 'P3']);
  const processedItems = reportItems.filter((feedback) => isProcessedStatus(feedback.status));
  const unprocessedItems = reportItems.filter((feedback) => !isProcessedStatus(feedback.status));
  const pendingPriorityCounts = buildFixedPriorityCounts(unprocessedItems, ['P0', 'P1', 'P2', 'P3']);
  const typeCounts = countBy(reportItems, getFeedbackType);

  return {
    total: reportItems.length,
    priorityCounts,
    processedCount: processedItems.length,
    unprocessedCount: unprocessedItems.length,
    pendingPriorityCounts,
    topTypes: Object.entries(typeCounts)
      .filter(([, count]) => count >= 2)
      .sort((a, b) => b[1] - a[1] || getTypeRank(a[0]) - getTypeRank(b[0]))
      .slice(0, 2)
      .map(([type]) => type),
    feedbackLines: reportItems.map((feedback, index) =>
      `${index + 1}. ${feedback.feedback_id}｜${feedback.priority || '-'}｜${getFeedbackType(feedback)}｜${feedback.raw_question || feedback.issue?.raw_question || '-'}｜${toDailyStatusLabel(feedback.status)}`,
    ),
  };
}

function buildProgressLine(stats) {
  const pendingParts = ['P0', 'P1', 'P2', 'P3']
    .filter((priority) => stats.pendingPriorityCounts[priority] > 0)
    .map((priority) => `${priority} ${stats.pendingPriorityCounts[priority]} 条`);
  const processedText = stats.processedCount
    ? `已处理 ${stats.processedCount}/${stats.total} 条`
    : '暂无已处理事项';
  const pendingText = pendingParts.length
    ? `待处理 ${pendingParts.join('、')}`
    : '无待处理事项';
  return `处理进度：${processedText}，${pendingText}。`;
}

function suggestAction(feedback) {
  const text = `${feedback.type || ''}${feedback.raw_question || ''}${feedback.ai_summary || ''}`;
  if (/充值|支付|到账|扣费|订单/.test(text)) return '检查订单状态';
  if (/BUG|卡|闪退|异常/.test(text)) return '复现问题并确认影响范围';
  if (/举报|外挂|骂人/.test(text)) return '核查牌局和举报证据';
  return '尽快查看工单详情';
}

function signBotRequest(timestamp, secret) {
  return crypto
    .createHmac('sha256', `${timestamp}\n${secret}`)
    .update('')
    .digest('base64');
}

function countBy(items, getKey) {
  return items.reduce((accumulator, item) => {
    const key = getKey(item);
    accumulator[key] = (accumulator[key] || 0) + 1;
    return accumulator;
  }, {});
}

function buildFixedPriorityCounts(items, priorities) {
  const counts = Object.fromEntries(priorities.map((priority) => [priority, 0]));
  for (const item of items) {
    if (Object.hasOwn(counts, item.priority)) counts[item.priority] += 1;
  }
  return counts;
}

function buildPeriodSummaryLine(stats, periodName) {
  const base = `${periodName}共收到 ${stats.total} 条反馈，其中 P0 ${stats.priorityCounts.P0} 条、P1 ${stats.priorityCounts.P1} 条`;
  if (!stats.topTypes.length) {
    return `${base}，反馈类型较分散，暂无明显集中问题。`;
  }
  const typeText = stats.topTypes.join('、');
  const typeSuffix = /[A-Za-z]$/.test(typeText) ? ' 类问题' : '类问题';
  return `${base}，主要集中在${typeText}${typeSuffix}。`;
}

function buildDailyBriefInsightLines(feedbacks, periodName = '今日') {
  const typeCounts = countBy(feedbacks, getFeedbackType);
  const lines = [];

  if ((typeCounts.支付充值 || 0) >= 2) {
    const paymentItems = feedbacks.filter((feedback) => getFeedbackType(feedback) === '支付充值');
    const processed = paymentItems.filter((feedback) => isProcessedStatus(feedback.status)).length;
    lines.push(`近期支付充值问题出现较多，目前已处理 ${processed} 条，仍有 ${paymentItems.length - processed} 条待跟进，建议继续关注订单到账状态。`);
  }

  if ((typeCounts.活动奖励 || 0) >= 2) {
    lines.push('玩家关于活动奖励的反馈较多，建议后续核对活动入口、奖励规则和发奖配置。');
  }

  if ((typeCounts['游戏 BUG'] || 0) >= 2) {
    lines.push(`${periodName}游戏 BUG 反馈较多，建议确认是否存在版本稳定性问题。`);
  }

  return lines.slice(0, 2);
}

function getFeedbackType(feedback) {
  return feedback.type || feedback.issue?.category || '未分类';
}

function getTypeRank(type) {
  const ranks = {
    支付充值: 0,
    活动奖励: 1,
    '游戏 BUG': 2,
    举报投诉: 3,
    玩法规则: 4,
  };
  return ranks[type] ?? 99;
}

function isProcessedStatus(status) {
  return ['resolved', 'closed'].includes(status);
}

function toDailyStatusLabel(status) {
  if (['resolved', 'closed'].includes(status)) return '已处理';
  if (['processing', 'waiting_player'].includes(status)) return '处理中';
  return '已提交';
}

function formatReportDate(date) {
  const value = date instanceof Date ? date : new Date(date);
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatReportMonth(date) {
  const value = date instanceof Date ? date : new Date(date);
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

function addDays(date, days) {
  const value = date instanceof Date ? new Date(date) : new Date(date);
  value.setDate(value.getDate() + days);
  return value;
}

module.exports = {
  FeishuNotifier,
  buildDailyBriefStats,
  buildDailyReportText,
  buildMonthlyReportText,
  buildNotificationText,
  buildWeeklyReportText,
  signBotRequest,
};
