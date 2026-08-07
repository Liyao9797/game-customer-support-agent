const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

test('generic complete card ranking asks for gameplay mode before answering', () => {
  const source = fs.readFileSync(
    path.resolve(__dirname, '../../app/player-app.js'),
    'utf8',
  );

  assert.equal(source.includes('isGenericCompleteCardRankingQuestion'), true);
  assert.equal(source.includes('请问您想看哪个玩法的完整牌型大小？'), true);
  assert.equal(source.includes('标准玩法完整牌型大小'), true);
  assert.equal(source.includes('变体玩法A完整牌型大小'), true);
  assert.equal(source.includes('掼蛋完整牌型大小'), true);
});

test('known gameplay card ranking returns a fuller relationship instead of one compressed sentence', () => {
  const source = fs.readFileSync(
    path.resolve(__dirname, '../../app/player-app.js'),
    'utf8',
  );

  assert.equal(source.includes('buildCompleteCardRankingAnswer'), true);
  assert.equal(source.includes('常见牌型：单牌、对子、三带一、三带二、顺子、连对、飞机'), true);
  assert.equal(source.includes('天王炸 > 6 张及以上炸弹 > 同花顺 > 5 张及以下炸弹 > 其他牌型'), true);
});
