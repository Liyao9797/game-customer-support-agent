const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

test('player manual support intent stays in AI conversation without waiting state', () => {
  const source = fs.readFileSync(
    path.resolve(__dirname, '../../app/player-app.js'),
    'utf8',
  );

  assert.equal(source.includes('人工客服正在接入中'), false);
  assert.equal(source.includes('manualSupportFallback'), false);
  assert.equal(source.includes('当前人工客服暂未接入，我会继续为您处理。'), true);
});
