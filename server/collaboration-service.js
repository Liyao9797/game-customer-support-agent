const HIGH_PRIORITY = new Set(['P0']);

class CollaborationService {
  constructor({ store, tableClient, notifier }) {
    if (!store) throw new Error('store is required');
    if (!tableClient) throw new Error('tableClient is required');
    if (!notifier) throw new Error('notifier is required');

    this.store = store;
    this.tableClient = tableClient;
    this.notifier = notifier;
    this.tableLocks = new Set();
    this.notificationLocks = new Set();
  }

  syncTable(feedbackId) {
    return this.#withLock(this.tableLocks, feedbackId, async () => {
      const feedback = this.store.getFeedbackById(feedbackId);
      if (!feedback) throw new Error(`Feedback ${feedbackId} not found`);

      try {
        const result = feedback.feishu_record_id
          ? await this.tableClient.updateRecord(feedback)
          : await this.tableClient.createRecord(feedback);
        const updated = this.store.updateTableSyncResult(feedbackId, {
          status: 'success',
          recordId: result.recordId,
        });
        if (updated.notification_status === 'pending') {
          return this.#sendPendingNotification(feedbackId);
        }
        return updated;
      } catch (error) {
        return this.store.updateTableSyncResult(feedbackId, {
          status: 'failed',
          error: sanitizeExternalError(error),
        });
      }
    });
  }

  retryTable(feedbackId) {
    return this.syncTable(feedbackId);
  }

  retryNotification(feedbackId) {
    return this.#withLock(this.notificationLocks, feedbackId, async () => {
      const feedback = this.store.getFeedbackById(feedbackId);
      if (!feedback) throw new Error(`Feedback ${feedbackId} not found`);
      if (feedback.notification_status === 'success') return feedback;
      if (feedback.notification_status === 'not_required') return feedback;
      return this.#sendNotification(feedback);
    });
  }

  syncTableSoon(feedbackId) {
    setImmediate(() => {
      this.syncTable(feedbackId).catch((error) => {
        console.error('Collaboration table sync failed:', sanitizeExternalError(error));
      });
    });
  }

  async #sendPendingNotification(feedbackId) {
    const feedback = this.store.getFeedbackById(feedbackId);
    if (!feedback || feedback.notification_status !== 'pending') {
      return feedback;
    }
    return this.#withLock(this.notificationLocks, feedbackId, async () => {
      const latest = this.store.getFeedbackById(feedbackId);
      if (!latest || latest.notification_status !== 'pending') return latest;
      return this.#sendNotification(latest);
    });
  }

  async #sendNotification(feedback) {
    if (!HIGH_PRIORITY.has(feedback.priority)) {
      return this.store.updateNotificationResult(feedback.feedback_id, {
        status: 'not_required',
      });
    }

    try {
      await this.notifier.sendHighPriorityFeedback(feedback);
      return this.store.updateNotificationResult(feedback.feedback_id, {
        status: 'success',
      });
    } catch (error) {
      return this.store.updateNotificationResult(feedback.feedback_id, {
        status: 'failed',
        error: sanitizeExternalError(error),
      });
    }
  }

  async #withLock(lockSet, key, operation) {
    if (lockSet.has(key)) {
      const error = new Error('Operation already running');
      error.code = 'operation_conflict';
      throw error;
    }
    lockSet.add(key);
    try {
      return await operation();
    } finally {
      lockSet.delete(key);
    }
  }
}

function sanitizeExternalError(error) {
  return String(error?.message || error || 'External service failed')
    .replace(/tenant_access_token[=:]\S+/gi, 'tenant_access_token=[redacted]')
    .replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(/secret[-_a-z0-9]*/gi, '[redacted]')
    .slice(0, 240);
}

module.exports = {
  CollaborationService,
  sanitizeExternalError,
};
