const assert = require('node:assert/strict');
const test = require('node:test');

const { isManualSupportIntent } = require('../../app/manual-support-intent');

test('recognizes short manual support intents', () => {
  [
    '人工',
    '真人',
    '客服',
    '转人工',
    '转 真人',
    '接人工',
    '找人工',
    '找客服',
    '人工客服',
    '真人客服',
    '人工处理',
    '人工服务',
  ].forEach((message) => {
    assert.equal(isManualSupportIntent(message), true, message);
  });
});

test('does not treat unrelated words as manual support intents', () => {
  [
    '',
    '人工智能客服怎么用',
    '真人认证失败',
    '我想反馈充值不到账',
  ].forEach((message) => {
    assert.equal(isManualSupportIntent(message), false, message);
  });
});
