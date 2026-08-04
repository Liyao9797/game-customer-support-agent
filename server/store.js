const fs = require('node:fs');
const path = require('node:path');

const Database = require('better-sqlite3');

const PRIORITIES_REQUIRING_NOTIFICATION = new Set(['P0']);
const TABLE_SYNC_STATUSES = new Set(['pending', 'success', 'failed']);
const NOTIFICATION_STATUSES = new Set(['not_required', 'pending', 'success', 'failed']);
const REPORT_RUN_STATUSES = new Set(['success', 'failed']);

const STATUS_FLOW = {
  submitted: new Set(['triaged', 'waiting_player', 'closed']),
  triaged: new Set(['processing', 'waiting_player', 'closed']),
  processing: new Set(['resolved', 'waiting_player', 'closed']),
  waiting_player: new Set(['closed']),
  resolved: new Set(['closed']),
  closed: new Set(),
};

const SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS feedbacks (
    feedback_id TEXT PRIMARY KEY,
    client_request_id TEXT NOT NULL UNIQUE,
    player_id TEXT NOT NULL,
    raw_question TEXT NOT NULL,
    type TEXT NOT NULL,
    priority TEXT NOT NULL,
    ai_summary TEXT NOT NULL,
    status TEXT NOT NULL,
    resolution TEXT,
    table_sync_status TEXT NOT NULL,
    notification_status TEXT NOT NULL,
    feishu_record_id TEXT,
    table_sync_error TEXT,
    notification_error TEXT,
    table_synced_at TEXT,
    notification_sent_at TEXT,
    payload_json TEXT,
    timeline_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_feedbacks_priority_created
    ON feedbacks(priority, created_at);

  CREATE INDEX IF NOT EXISTS idx_feedbacks_status
    ON feedbacks(status);

  CREATE TABLE IF NOT EXISTS report_runs (
    report_type TEXT NOT NULL,
    period_start TEXT NOT NULL,
    period_end TEXT NOT NULL,
    status TEXT NOT NULL,
    sent_at TEXT,
    error TEXT,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (report_type, period_end)
  );

  CREATE INDEX IF NOT EXISTS idx_report_runs_success
    ON report_runs(report_type, status, period_end);
`;

class FeedbackStore {
  constructor({ databasePath }) {
    if (!databasePath) {
      throw new Error('databasePath is required');
    }

    this.databasePath = databasePath;
    ensureDatabaseDirectory(databasePath);
    this.db = new Database(databasePath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('busy_timeout = 5000');
    this.db.exec(SCHEMA_SQL);
    ensureColumn(this.db, 'feedbacks', 'payload_json', 'TEXT');
  }

  close() {
    this.db.close();
  }

  getFeedbackById(feedbackId) {
    const row = this.db
      .prepare('SELECT * FROM feedbacks WHERE feedback_id = ?')
      .get(feedbackId);
    return row ? mapFeedbackRow(row) : null;
  }

  getFeedbackByClientRequestId(clientRequestId) {
    const row = this.db
      .prepare('SELECT * FROM feedbacks WHERE client_request_id = ?')
      .get(clientRequestId);
    return row ? mapFeedbackRow(row) : null;
  }

  listFeedbacks() {
    return this.db
      .prepare('SELECT * FROM feedbacks ORDER BY created_at DESC, feedback_id DESC')
      .all()
      .map(mapFeedbackRow);
  }

  createFeedback(input) {
    const createTransaction = this.db.transaction((feedbackInput) => {
      const existing = this.getFeedbackByClientRequestId(
        feedbackInput.client_request_id,
      );
      if (existing) return existing;

      const now = new Date();
      const timestamp = now.toISOString();
      const feedbackId = this.#nextFeedbackId(now);
      const notificationStatus = PRIORITIES_REQUIRING_NOTIFICATION.has(
        feedbackInput.priority,
      )
        ? 'pending'
        : 'not_required';

      const feedback = normalizeNewFeedback({
        ...feedbackInput,
        feedback_id: feedbackId,
        status: 'submitted',
        table_sync_status: 'pending',
        notification_status: notificationStatus,
        created_at: timestamp,
        updated_at: timestamp,
        timeline: [
          {
            at: timestamp,
            status: 'submitted',
            note: '玩家已提交反馈',
          },
        ],
      });

      this.db
        .prepare(
          `INSERT INTO feedbacks (
            feedback_id,
            client_request_id,
            player_id,
            raw_question,
            type,
            priority,
            ai_summary,
            status,
            resolution,
            table_sync_status,
            notification_status,
            feishu_record_id,
            table_sync_error,
            notification_error,
            table_synced_at,
            notification_sent_at,
            payload_json,
            timeline_json,
            created_at,
            updated_at
          ) VALUES (
            @feedback_id,
            @client_request_id,
            @player_id,
            @raw_question,
            @type,
            @priority,
            @ai_summary,
            @status,
            @resolution,
            @table_sync_status,
            @notification_status,
            @feishu_record_id,
            @table_sync_error,
            @notification_error,
            @table_synced_at,
            @notification_sent_at,
            @payload_json,
            @timeline_json,
            @created_at,
            @updated_at
          )`,
        )
        .run(toDatabaseParams(feedback));

      return this.getFeedbackById(feedbackId);
    });

    return createTransaction(input);
  }

  updateFeedbackStatus(feedbackId, { status, resolution = null, note = '' }) {
    const updateTransaction = this.db.transaction(() => {
      const current = this.getFeedbackById(feedbackId);
      if (!current) throw new Error(`Feedback ${feedbackId} not found`);

      const allowedStatuses = STATUS_FLOW[current.status];
      if (!allowedStatuses?.has(status)) {
        throw new Error(`Cannot transition from ${current.status} to ${status}`);
      }

      const normalizedResolution = normalizeOptionalText(resolution);
      if (status === 'resolved' && !normalizedResolution) {
        throw new Error('Resolution is required when resolving feedback');
      }

      const timestamp = new Date().toISOString();
      const timeline = [
        ...current.timeline,
        {
          at: timestamp,
          status,
          note: normalizeOptionalText(note) || defaultStatusNote(status),
        },
      ];

      this.db
        .prepare(
          `UPDATE feedbacks
           SET status = @status,
               resolution = @resolution,
               timeline_json = @timeline_json,
               updated_at = @updated_at
           WHERE feedback_id = @feedback_id`,
        )
        .run({
          feedback_id: feedbackId,
          status,
          resolution: normalizedResolution || current.resolution || null,
          timeline_json: JSON.stringify(timeline),
          updated_at: timestamp,
        });

      return this.getFeedbackById(feedbackId);
    });

    return updateTransaction();
  }

  updateTableSyncResult(feedbackId, { status, recordId = null, error = null }) {
    if (!TABLE_SYNC_STATUSES.has(status)) {
      throw new Error(`Invalid table sync status: ${status}`);
    }

    const updateTransaction = this.db.transaction(() => {
      const current = this.getFeedbackById(feedbackId);
      if (!current) throw new Error(`Feedback ${feedbackId} not found`);

      const timestamp = new Date().toISOString();
      const success = status === 'success';

      this.db
        .prepare(
          `UPDATE feedbacks
           SET table_sync_status = @status,
               feishu_record_id = @feishu_record_id,
               table_sync_error = @table_sync_error,
               table_synced_at = @table_synced_at,
               updated_at = @updated_at
           WHERE feedback_id = @feedback_id`,
        )
        .run({
          feedback_id: feedbackId,
          status,
          feishu_record_id: recordId || current.feishu_record_id || null,
          table_sync_error: success ? null : normalizeOptionalText(error),
          table_synced_at: success ? timestamp : current.table_synced_at,
          updated_at: timestamp,
        });

      return this.getFeedbackById(feedbackId);
    });

    return updateTransaction();
  }

  updateNotificationResult(feedbackId, { status, error = null }) {
    if (!NOTIFICATION_STATUSES.has(status)) {
      throw new Error(`Invalid notification status: ${status}`);
    }

    const updateTransaction = this.db.transaction(() => {
      const current = this.getFeedbackById(feedbackId);
      if (!current) throw new Error(`Feedback ${feedbackId} not found`);

      const timestamp = new Date().toISOString();
      const success = status === 'success';

      this.db
        .prepare(
          `UPDATE feedbacks
           SET notification_status = @status,
               notification_error = @notification_error,
               notification_sent_at = @notification_sent_at,
               updated_at = @updated_at
           WHERE feedback_id = @feedback_id`,
        )
        .run({
          feedback_id: feedbackId,
          status,
          notification_error: success ? null : normalizeOptionalText(error),
          notification_sent_at: success ? timestamp : current.notification_sent_at,
          updated_at: timestamp,
        });

      return this.getFeedbackById(feedbackId);
    });

    return updateTransaction();
  }

  getReportRun(reportType, periodEnd) {
    return this.db
      .prepare('SELECT * FROM report_runs WHERE report_type = ? AND period_end = ?')
      .get(reportType, periodEnd) || null;
  }

  getLatestSuccessfulReportRun(reportType) {
    return this.db
      .prepare(
        `SELECT * FROM report_runs
         WHERE report_type = ? AND status = 'success'
         ORDER BY period_end DESC
         LIMIT 1`,
      )
      .get(reportType) || null;
  }

  startReportRun({ report_type, period_start, period_end }) {
    const timestamp = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO report_runs (
          report_type, period_start, period_end, status, sent_at, error, updated_at
        ) VALUES (
          @report_type, @period_start, @period_end, 'pending', NULL, NULL, @updated_at
        )
        ON CONFLICT(report_type, period_end) DO UPDATE SET
          period_start = excluded.period_start,
          status = 'pending',
          sent_at = NULL,
          error = NULL,
          updated_at = excluded.updated_at
        WHERE report_runs.status != 'success'`,
      )
      .run({ report_type, period_start, period_end, updated_at: timestamp });
    return this.getReportRun(report_type, period_end);
  }

  finishReportRun(reportType, periodEnd, { status, error = null }) {
    if (!REPORT_RUN_STATUSES.has(status)) {
      throw new Error(`Invalid report run status: ${status}`);
    }
    const timestamp = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE report_runs
         SET status = @status,
             sent_at = @sent_at,
             error = @error,
             updated_at = @updated_at
         WHERE report_type = @report_type AND period_end = @period_end`,
      )
      .run({
        report_type: reportType,
        period_end: periodEnd,
        status,
        sent_at: status === 'success' ? timestamp : null,
        error: status === 'failed' ? normalizeOptionalText(error) : null,
        updated_at: timestamp,
      });
    return this.getReportRun(reportType, periodEnd);
  }

  #nextFeedbackId(date) {
    const datePart = formatDatePart(date);
    const latest = this.db
      .prepare(
        `SELECT feedback_id
         FROM feedbacks
         WHERE feedback_id LIKE ?
         ORDER BY feedback_id DESC
         LIMIT 1`,
      )
      .get(`FB${datePart}%`);
    const nextSerial = latest
      ? Number.parseInt(latest.feedback_id.slice(-4), 10) + 1
      : 1;
    return `FB${datePart}${String(nextSerial).padStart(4, '0')}`;
  }
}

function ensureDatabaseDirectory(databasePath) {
  const directory = path.dirname(databasePath);
  try {
    fs.mkdirSync(directory, { recursive: true });
    fs.accessSync(directory, fs.constants.W_OK);
  } catch (error) {
    throw new Error(
      `Database directory is unavailable or not writable: ${directory}`,
      { cause: error },
    );
  }
}

function ensureColumn(db, tableName, columnName, definition) {
  const columns = db.prepare(`PRAGMA table_info(${tableName})`).all();
  if (!columns.some((column) => column.name === columnName)) {
    db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition}`);
  }
}

function normalizeNewFeedback(input) {
  const requiredFields = [
    'feedback_id',
    'client_request_id',
    'player_id',
    'raw_question',
    'type',
    'priority',
    'ai_summary',
    'status',
    'table_sync_status',
    'notification_status',
    'created_at',
    'updated_at',
  ];

  for (const field of requiredFields) {
    if (!normalizeOptionalText(input[field])) {
      throw new Error(`${field} is required`);
    }
  }

  return {
    feedback_id: input.feedback_id,
    client_request_id: input.client_request_id,
    player_id: input.player_id,
    raw_question: input.raw_question,
    type: input.type,
    priority: input.priority,
    ai_summary: input.ai_summary,
    status: input.status,
    resolution: normalizeOptionalText(input.resolution),
    table_sync_status: input.table_sync_status,
    notification_status: input.notification_status,
    feishu_record_id: normalizeOptionalText(input.feishu_record_id),
    table_sync_error: normalizeOptionalText(input.table_sync_error),
    notification_error: normalizeOptionalText(input.notification_error),
    table_synced_at: normalizeOptionalText(input.table_synced_at),
    notification_sent_at: normalizeOptionalText(input.notification_sent_at),
    payload: normalizePayload(input.payload),
    timeline: Array.isArray(input.timeline) ? input.timeline : [],
    created_at: input.created_at,
    updated_at: input.updated_at,
  };
}

function toDatabaseParams(feedback) {
  return {
    ...feedback,
    payload_json: feedback.payload ? JSON.stringify(feedback.payload) : null,
    timeline_json: JSON.stringify(feedback.timeline),
  };
}

function mapFeedbackRow(row) {
  return {
    feedback_id: row.feedback_id,
    client_request_id: row.client_request_id,
    player_id: row.player_id,
    raw_question: row.raw_question,
    type: row.type,
    priority: row.priority,
    ai_summary: row.ai_summary,
    status: row.status,
    resolution: row.resolution,
    table_sync_status: row.table_sync_status,
    notification_status: row.notification_status,
    feishu_record_id: row.feishu_record_id,
    table_sync_error: row.table_sync_error,
    notification_error: row.notification_error,
    table_synced_at: row.table_synced_at,
    notification_sent_at: row.notification_sent_at,
    payload: parseJsonObject(row.payload_json),
    timeline: parseJsonArray(row.timeline_json),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function parseJsonObject(value) {
  try {
    const parsed = JSON.parse(value || 'null');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed
      : null;
  } catch {
    return null;
  }
}

function normalizePayload(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value;
}

function parseJsonArray(value) {
  try {
    const parsed = JSON.parse(value || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function normalizeOptionalText(value) {
  const text = String(value ?? '').trim();
  return text || null;
}

function formatDatePart(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}${month}${day}`;
}

function defaultStatusNote(status) {
  const map = {
    triaged: '运营已受理',
    processing: '运营处理中',
    waiting_player: '需要玩家补充信息',
    resolved: '运营已处理',
    closed: '工单已关闭',
  };
  return map[status] || '状态已更新';
}

module.exports = {
  FeedbackStore,
};
