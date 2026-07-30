#!/usr/bin/env node

require('dotenv').config();

const { loadConfig } = require('../server/config');
const { FeishuClient } = require('../server/feishu-client');
const { findLegacyRecordsToMigrate } = require('../server/feishu-record-migration');

async function main() {
  const apply = process.argv.includes('--apply');
  const config = loadConfig();
  const missing = [
    ['FEISHU_APP_ID', config.feishu.appId],
    ['FEISHU_APP_SECRET', config.feishu.appSecret],
    ['FEISHU_BITABLE_APP_TOKEN', config.feishu.bitableAppToken],
    ['FEISHU_BITABLE_TABLE_ID', config.feishu.bitableTableId],
  ].filter(([, value]) => !value);

  if (missing.length) {
    throw new Error(`Missing Feishu env: ${missing.map(([key]) => key).join(', ')}`);
  }

  const client = new FeishuClient({
    appId: config.feishu.appId,
    appSecret: config.feishu.appSecret,
    bitableAppToken: config.feishu.bitableAppToken,
    bitableTableId: config.feishu.bitableTableId,
  });
  const records = await client.listRecords();
  const migrations = findLegacyRecordsToMigrate(records);

  console.log(`Feishu legacy records to migrate: ${migrations.length}`);
  for (const migration of migrations) {
    console.log(`- ${migration.ticketId || migration.recordId}: ${JSON.stringify(migration.fields)}`);
  }

  if (!apply) {
    console.log('Dry run only. Re-run with --apply to update Feishu records.');
    return;
  }

  for (const migration of migrations) {
    await client.updateRecordFields(migration.recordId, migration.fields);
    console.log(`Updated ${migration.ticketId || migration.recordId}`);
  }

  console.log('Feishu legacy record migration finished.');
  console.log('提示：迁移完成后，可以在飞书多维表格界面手动删除旧字段“时间”。');
}

main().catch((error) => {
  console.error(`Failed to migrate Feishu legacy records: ${error.message}`);
  process.exitCode = 1;
});
