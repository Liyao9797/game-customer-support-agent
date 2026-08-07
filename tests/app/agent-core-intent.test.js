const assert = require('node:assert/strict');
const test = require('node:test');

const AgentCore = require('../../app/agent-core');
const intentRules = require('../../data/agent/intent_rules_day1.json');

test('routes missing activity reward phrases to activity reward feedback', () => {
  const route = AgentCore.classifyMessage('挖宝没奖励', intentRules);

  assert.equal(route.intent, 'submit_feedback');
  assert.equal(route.category, '活动奖励');
  assert.equal(route.next_action, 'ask_clarification');
});
