const DEFAULT_BASE_URL = 'https://open.feishu.cn/open-apis';
const DEFAULT_TIMEOUT_MS = 10000;

class FeishuClient {
  constructor({
    appId,
    appSecret,
    bitableAppToken,
    bitableTableId,
    fetchImpl = fetch,
    baseUrl = DEFAULT_BASE_URL,
    timeoutMs = DEFAULT_TIMEOUT_MS,
  }) {
    this.appId = appId;
    this.appSecret = appSecret;
    this.bitableAppToken = bitableAppToken;
    this.bitableTableId = bitableTableId;
    this.fetch = fetchImpl;
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.timeoutMs = timeoutMs;
    this.cachedTenantToken = '';
    this.tokenExpiresAt = 0;
  }

  async createRecord(feedback) {
    const token = await this.#getTenantAccessToken();
    const body = await this.#request(
      `/bitable/v1/apps/${encodeURIComponent(this.bitableAppToken)}/tables/${encodeURIComponent(this.bitableTableId)}/records`,
      {
        method: 'POST',
        token,
        body: {
          fields: toBitableFields(feedback),
        },
      },
    );
    return {
      recordId: body.data?.record?.record_id || body.data?.record_id,
    };
  }

  async updateRecord(feedback) {
    if (!feedback.feishu_record_id) {
      return this.createRecord(feedback);
    }

    const token = await this.#getTenantAccessToken();
    const body = await this.#request(
      `/bitable/v1/apps/${encodeURIComponent(this.bitableAppToken)}/tables/${encodeURIComponent(this.bitableTableId)}/records/${encodeURIComponent(feedback.feishu_record_id)}`,
      {
        method: 'PUT',
        token,
        body: {
          fields: toBitableFields(feedback),
        },
      },
    );
    return {
      recordId:
        body.data?.record?.record_id ||
        body.data?.record_id ||
        feedback.feishu_record_id,
    };
  }

  async listRecords({ pageSize = 100 } = {}) {
    const token = await this.#getTenantAccessToken();
    const records = [];
    let pageToken = '';

    do {
      const query = new URLSearchParams({
        page_size: String(pageSize),
        ...(pageToken ? { page_token: pageToken } : {}),
      });
      const body = await this.#request(
        `/bitable/v1/apps/${encodeURIComponent(this.bitableAppToken)}/tables/${encodeURIComponent(this.bitableTableId)}/records?${query}`,
        {
          method: 'GET',
          token,
        },
      );
      records.push(...(body.data?.items || []));
      pageToken = body.data?.page_token || '';
    } while (pageToken);

    return records;
  }

  async updateRecordFields(recordId, fields) {
    const token = await this.#getTenantAccessToken();
    const body = await this.#request(
      `/bitable/v1/apps/${encodeURIComponent(this.bitableAppToken)}/tables/${encodeURIComponent(this.bitableTableId)}/records/${encodeURIComponent(recordId)}`,
      {
        method: 'PUT',
        token,
        body: { fields },
      },
    );
    return {
      recordId: body.data?.record?.record_id || body.data?.record_id || recordId,
    };
  }

  async ensureTableFields(fieldDefinitions = getBitableFieldDefinitions()) {
    const token = await this.#getTenantAccessToken();
    const existing = await this.#listFields(token);
    const existingByName = new Map(existing.map((field) => [field.field_name, field]));
    const results = [];

    for (const definition of fieldDefinitions) {
      const current = existingByName.get(definition.field_name);
      if (current?.field_id) {
        results.push(await this.#updateField(token, current.field_id, definition));
      } else {
        results.push(await this.#createField(token, definition));
      }
    }

    return results;
  }

  async #listFields(token) {
    const body = await this.#request(
      `/bitable/v1/apps/${encodeURIComponent(this.bitableAppToken)}/tables/${encodeURIComponent(this.bitableTableId)}/fields`,
      {
        method: 'GET',
        token,
      },
    );
    return body.data?.items || body.data?.fields || [];
  }

  async #createField(token, field) {
    const body = await this.#request(
      `/bitable/v1/apps/${encodeURIComponent(this.bitableAppToken)}/tables/${encodeURIComponent(this.bitableTableId)}/fields`,
      {
        method: 'POST',
        token,
        body: field,
      },
    );
    return body.data?.field || body.data || field;
  }

  async #updateField(token, fieldId, field) {
    try {
      const body = await this.#request(
        `/bitable/v1/apps/${encodeURIComponent(this.bitableAppToken)}/tables/${encodeURIComponent(this.bitableTableId)}/fields/${encodeURIComponent(fieldId)}`,
        {
          method: 'PUT',
          token,
          body: field,
        },
      );
      return body.data?.field || body.data || field;
    } catch (error) {
      if (/DataNotChange/i.test(error.message)) {
        return { ...field, field_id: fieldId, unchanged: true };
      }
      throw error;
    }
  }

  async #getTenantAccessToken() {
    if (this.cachedTenantToken && Date.now() < this.tokenExpiresAt) {
      return this.cachedTenantToken;
    }

    const body = await this.#request('/auth/v3/tenant_access_token/internal', {
      method: 'POST',
      body: {
        app_id: this.appId,
        app_secret: this.appSecret,
      },
    });
    const token = body.tenant_access_token;
    if (!token) throw new Error('Feishu tenant access token missing');

    this.cachedTenantToken = token;
    this.tokenExpiresAt = Date.now() + Math.max((body.expire || 7200) - 300, 60) * 1000;
    return token;
  }

  async #request(path, { method, token = '', body }) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: controller.signal,
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok || Number(json.code || 0) !== 0) {
        throw new Error(json.msg || `Feishu request failed: ${response.status}`);
      }
      return json;
    } finally {
      clearTimeout(timeout);
    }
  }
}

function toBitableFields(feedback) {
  const createdAt = parseFeedbackDate(feedback.created_at);
  return {
    工单ID: feedback.feedback_id,
    玩家问题: feedback.raw_question || feedback.issue?.raw_question || '',
    类型: feedback.type || feedback.issue?.category || '',
    优先级: feedback.priority || feedback.issue?.priority || '',
    玩家ID: feedback.player_id || feedback.player?.uid || '',
    日期: createdAt ? createdAt.getTime() : '',
    具体时间: createdAt ? formatChinaTime(createdAt) : '',
    状态: toFeishuStatus(feedback.status),
  };
}

function getBitableFieldDefinitions() {
  return [
    textField('工单ID'),
    textField('玩家问题'),
    textField('类型'),
    singleSelectField('优先级', [
      option('P0', 0),
      option('P1', 1),
      option('P2', 2),
      option('P3', 3),
    ]),
    textField('玩家ID'),
    dateField('日期'),
    textField('具体时间'),
    singleSelectField('状态', [
      option('已提交', 1),
      option('处理中', 2),
      option('已处理', 3),
    ]),
  ];
}

function textField(fieldName) {
  return {
    field_name: fieldName,
    type: 1,
  };
}

function singleSelectField(fieldName, options) {
  return {
    field_name: fieldName,
    type: 3,
    property: { options },
  };
}

function dateField(fieldName) {
  return {
    field_name: fieldName,
    type: 5,
    property: {
      date_formatter: 'yyyy/MM/dd',
    },
  };
}

function option(name, color) {
  return { name, color };
}

function parseFeedbackDate(value) {
  const date = new Date(value || '');
  return Number.isNaN(date.getTime()) ? null : date;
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

function toFeishuStatus(status) {
  if (['resolved', 'closed'].includes(status)) return '已处理';
  if (['processing', 'waiting_player'].includes(status)) return '处理中';
  return '已提交';
}

module.exports = {
  FeishuClient,
  getBitableFieldDefinitions,
  toBitableFields,
};
