#!/usr/bin/env node

const DEFAULT_BASE_URL = 'http://127.0.0.1:3000';

function buildDemoFeedbackPayloads({ runId = makeRunId() } = {}) {
  return [
    {
      client_request_id: `${runId}-p0-payment`,
      player_id: 'demo-player-p0',
      raw_question: '充值 30 元后道具没有到账，订单显示支付成功',
      type: '支付充值',
      priority: 'P0',
      ai_summary: '玩家充值成功但道具未到账，需要优先核查订单状态。',
    },
    {
      client_request_id: `${runId}-p1-reward`,
      player_id: 'demo-player-p1-reward',
      raw_question: '完成挖宝活动后没有收到奖励',
      type: '活动奖励',
      priority: 'P1',
      ai_summary: '玩家反馈活动奖励未到账，需要核对活动配置和发奖记录。',
    },
    {
      client_request_id: `${runId}-p1-report`,
      player_id: 'demo-player-p1-report',
      raw_question: '有人疑似作弊，出牌速度异常',
      type: '举报投诉',
      priority: 'P1',
      ai_summary: '玩家举报疑似作弊，需要核查牌局记录和举报证据。',
    },
    {
      client_request_id: `${runId}-p2-bug`,
      player_id: 'demo-player-p2-bug',
      raw_question: '对局结束后偶尔卡在结算页',
      type: '游戏 BUG',
      priority: 'P2',
      ai_summary: '玩家反馈结算页偶发卡顿，需要确认复现路径和影响范围。',
    },
    {
      client_request_id: `${runId}-p3-rule`,
      player_id: 'demo-player-p3-rule',
      raw_question: '想确认标准玩法完整牌型大小怎么排',
      type: '玩法规则',
      priority: 'P3',
      ai_summary: '玩家咨询玩法规则，可用于补充知识库说明。',
    },
  ];
}

async function main() {
  const baseUrl = (process.env.DEMO_BASE_URL || DEFAULT_BASE_URL).replace(/\/$/, '');
  const runId = process.argv[2] || makeRunId();
  const payloads = buildDemoFeedbackPayloads({ runId });

  console.log(`Seeding ${payloads.length} demo feedbacks to ${baseUrl}`);
  console.log('提示：默认包含 1 条 P0，会触发实时飞书群通知；其余用于表格和日报测试。');

  for (const payload of payloads) {
    const feedback = await createFeedback(baseUrl, payload);
    console.log([
      feedback.feedback_id,
      feedback.priority,
      feedback.type,
      `table=${feedback.table_sync_status}`,
      `notification=${feedback.notification_status}`,
    ].join(' | '));
  }

  console.log('完成。可稍等数秒后检查飞书表格；如需测试日报，运行 npm run feishu:daily-report。');
}

async function createFeedback(baseUrl, payload) {
  const response = await fetch(`${baseUrl}/api/feedbacks`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(body.message || body.error || `Create feedback failed: ${response.status}`);
  }
  return body.feedback;
}

function makeRunId() {
  return `demo-${new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)}`;
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`Failed to seed demo feedbacks: ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = {
  buildDemoFeedbackPayloads,
};
