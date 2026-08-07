const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

test('player page does not silently classify before agent data is ready', () => {
  const source = fs.readFileSync(
    path.resolve(__dirname, '../../app/player-app.js'),
    'utf8',
  );

  assert.equal(source.includes('isPlayerAgentReady()'), true);
  assert.equal(source.includes('智能客服正在初始化，请稍后再试。'), true);
  assert.equal(source.includes('智能客服数据加载失败，请刷新页面或确认服务已启动。'), true);
  assert.equal(source.includes('handlePlayerMessage(text).catch(handlePlayerRuntimeError)'), true);
});
