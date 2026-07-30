const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

test('unknown activity clarification asks for activity type screenshot or entry path', () => {
  const source = fs.readFileSync(
    path.resolve(__dirname, '../../app/player-app.js'),
    'utf8',
  );

  assert.equal(source.includes('buildUnknownActivityClarificationMessage'), true);
  assert.equal(source.includes('活动名称或活动类型'), true);
  assert.equal(source.includes('上传截图'), true);
  assert.equal(source.includes('入口路径'), true);
  assert.equal(source.includes('页面上的奖励文案'), true);
});
