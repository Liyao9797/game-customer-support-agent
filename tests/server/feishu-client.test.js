const assert = require('node:assert/strict');
const test = require('node:test');

const {
  FeishuClient,
  getBitableFieldDefinitions,
  toBitableFields,
} = require('../../server/feishu-client');

test('maps feedback into Feishu fields for filtering and sorting', () => {
  const fields = toBitableFields({
    feedback_id: 'FB202607290001',
    raw_question: '充值 30 元不到账',
    type: '支付充值',
    priority: 'P0',
    player_id: 'player-1001',
    status: 'processing',
    created_at: '2026-07-29T07:21:35.000Z',
  });

  assert.deepEqual(fields, {
    工单ID: 'FB202607290001',
    玩家问题: '充值 30 元不到账',
    类型: '支付充值',
    优先级: 'P0',
    玩家ID: 'player-1001',
    日期: Date.parse('2026-07-29T07:21:35.000Z'),
    具体时间: '15:21:35',
    状态: '处理中',
  });
  assert.equal(Object.hasOwn(fields, '时间'), false);
});

test('declares Feishu field types for priority date and status filters', () => {
  const fields = getBitableFieldDefinitions();
  const priority = fields.find((field) => field.field_name === '优先级');
  const date = fields.find((field) => field.field_name === '日期');
  const status = fields.find((field) => field.field_name === '状态');

  assert.equal(priority.type, 3);
  assert.deepEqual(priority.property.options.map((option) => option.name), ['P0', 'P1', 'P2', 'P3']);
  assert.equal(date.type, 5);
  assert.equal(status.type, 3);
  assert.deepEqual(status.property.options.map((option) => option.name), ['已提交', '处理中', '已处理']);
});

test('lists paginated Feishu records and updates record fields', async () => {
  const calls = [];
  const client = new FeishuClient({
    appId: 'app-id',
    appSecret: 'app-secret',
    bitableAppToken: 'app-token',
    bitableTableId: 'table-id',
    fetchImpl: async (url, options = {}) => {
      calls.push({ url, options });
      if (url.endsWith('/auth/v3/tenant_access_token/internal')) {
        return jsonResponse({ code: 0, tenant_access_token: 'tenant-token', expire: 7200 });
      }
      if (url.includes('/records?page_size=100') && !url.includes('page_token=')) {
        return jsonResponse({
          code: 0,
          data: { items: [{ record_id: 'rec1', fields: { 工单ID: 'FB1' } }], page_token: 'next' },
        });
      }
      if (url.includes('page_token=next')) {
        return jsonResponse({
          code: 0,
          data: { items: [{ record_id: 'rec2', fields: { 工单ID: 'FB2' } }], page_token: '' },
        });
      }
      if (url.endsWith('/records/rec1')) {
        return jsonResponse({ code: 0, data: { record: { record_id: 'rec1' } } });
      }
      throw new Error(`Unexpected request: ${url}`);
    },
  });

  const records = await client.listRecords();
  const updated = await client.updateRecordFields('rec1', { 状态: '已提交' });

  assert.deepEqual(records.map((record) => record.record_id), ['rec1', 'rec2']);
  assert.equal(updated.recordId, 'rec1');
  assert.equal(calls.at(-1).options.method, 'PUT');
  assert.deepEqual(JSON.parse(calls.at(-1).options.body), { fields: { 状态: '已提交' } });
});

function jsonResponse(body) {
  return {
    ok: true,
    json: async () => body,
  };
}
