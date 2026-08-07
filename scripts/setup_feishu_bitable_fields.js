#!/usr/bin/env node

require('dotenv').config();

const { loadConfig } = require('../server/config');
const { FeishuClient, getBitableFieldDefinitions } = require('../server/feishu-client');

async function main() {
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

  const fields = getBitableFieldDefinitions();
  await client.ensureTableFields(fields);

  console.log('Feishu Bitable fields configured:');
  for (const field of fields) {
    console.log(`- ${field.field_name}`);
  }
  console.log('提示：如果表里仍有旧字段“时间”，请在飞书多维表格界面手动删除。');
}

main().catch((error) => {
  console.error(`Failed to configure Feishu Bitable fields: ${error.message}`);
  process.exitCode = 1;
});
