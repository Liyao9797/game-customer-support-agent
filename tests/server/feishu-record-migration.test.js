const assert = require('node:assert/strict');
const test = require('node:test');

const {
  buildLegacyRecordPatch,
  findLegacyRecordsToMigrate,
} = require('../../server/feishu-record-migration');

test('builds date time and status patch from legacy Feishu time field', () => {
  const patch = buildLegacyRecordPatch({
    record_id: 'rec001',
    fields: {
      工单ID: 'FB202607290001',
      时间: '2026-07-29T06:19:50.246Z',
      状态: 'processing',
    },
  });

  assert.deepEqual(patch, {
    日期: Date.parse('2026-07-29T06:19:50.246Z'),
    具体时间: '14:19:50',
    状态: '处理中',
  });
});

test('does not patch records that already use new date and time fields', () => {
  const patch = buildLegacyRecordPatch({
    record_id: 'rec002',
    fields: {
      工单ID: 'FB202607290002',
      时间: '2026-07-29T06:19:50.246Z',
      日期: Date.parse('2026-07-29T06:19:50.246Z'),
      具体时间: '14:19:50',
      状态: '已提交',
    },
  });

  assert.equal(patch, null);
});

test('selects only legacy records that can be migrated safely', () => {
  const records = [
    { record_id: 'blank', fields: {} },
    { record_id: 'legacy', fields: { 工单ID: 'FB1', 时间: '2026-07-29T06:19:50.246Z', 状态: 'submitted' } },
    { record_id: 'new', fields: { 工单ID: 'FB2', 日期: 1785312499908, 具体时间: '16:08:19', 状态: '已提交' } },
    { record_id: 'bad-time', fields: { 工单ID: 'FB3', 时间: 'not-a-date', 状态: 'submitted' } },
  ];

  const migrations = findLegacyRecordsToMigrate(records);

  assert.deepEqual(migrations, [
    {
      recordId: 'legacy',
      ticketId: 'FB1',
      fields: {
        日期: Date.parse('2026-07-29T06:19:50.246Z'),
        具体时间: '14:19:50',
        状态: '已提交',
      },
    },
  ]);
});
