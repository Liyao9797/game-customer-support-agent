function findLegacyRecordsToMigrate(records = []) {
  return records
    .map((record) => {
      const fields = buildLegacyRecordPatch(record);
      if (!fields) return null;
      return {
        recordId: record.record_id,
        ticketId: record.fields?.工单ID || '',
        fields,
      };
    })
    .filter(Boolean);
}

function buildLegacyRecordPatch(record = {}) {
  const fields = record.fields || {};
  if (!fields.时间) return null;
  if (fields.日期 && fields.具体时间) return null;

  const date = new Date(fields.时间);
  if (Number.isNaN(date.getTime())) return null;

  return {
    日期: date.getTime(),
    具体时间: formatChinaTime(date),
    状态: toChineseStatus(fields.状态),
  };
}

function toChineseStatus(status) {
  if (['已提交', '处理中', '已处理'].includes(status)) return status;
  if (['resolved', 'closed'].includes(status)) return '已处理';
  if (['processing', 'waiting_player'].includes(status)) return '处理中';
  return '已提交';
}

function formatChinaTime(date) {
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}

module.exports = {
  buildLegacyRecordPatch,
  findLegacyRecordsToMigrate,
};
