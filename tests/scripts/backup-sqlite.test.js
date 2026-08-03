const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const { backupSqlite } = require('../../scripts/backup_sqlite');
const { FeedbackStore } = require('../../server/store');

test('creates a restorable SQLite backup containing existing feedbacks', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gcs-backup-'));
  const sourcePath = path.join(root, 'data', 'feedbacks.sqlite');
  const backupPath = path.join(root, 'backups', 'feedbacks.sqlite');
  const store = new FeedbackStore({ databasePath: sourcePath });
  const created = store.createFeedback({
    client_request_id: 'backup-request',
    player_id: 'backup-player',
    raw_question: '备份验证反馈',
    type: '游戏 BUG',
    priority: 'P2',
    ai_summary: '验证线上数据库备份可以恢复。',
  });
  store.close();

  await backupSqlite({ sourcePath, backupPath });

  const restored = new FeedbackStore({ databasePath: backupPath });
  assert.equal(restored.getFeedbackById(created.feedback_id).raw_question, '备份验证反馈');
  restored.close();
});
