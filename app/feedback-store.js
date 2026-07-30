(function initFeedbackStore(global) {
  const API_BASE = "/api/feedbacks";

  class FeedbackStoreError extends Error {
    constructor(message, kind, details = {}) {
      super(message);
      this.name = "FeedbackStoreError";
      this.kind = kind;
      this.details = details;
    }
  }

  async function readFeedbacks() {
    const body = await requestJson(API_BASE);
    return body.feedbacks || [];
  }

  async function addFeedback(feedback, options = {}) {
    const clientRequestId = options.clientRequestId || makeClientRequestId();
    const body = await requestJson(API_BASE, {
      method: "POST",
      body: toCreatePayload(feedback, clientRequestId),
    });
    return body.feedback;
  }

  async function findFeedback(feedbackId) {
    const body = await requestJson(`${API_BASE}/${encodeURIComponent(feedbackId)}`);
    return body.feedback;
  }

  async function updateFeedbackStatus(feedbackId, status, options = {}) {
    const body = await requestJson(`${API_BASE}/${encodeURIComponent(feedbackId)}/status`, {
      method: "PATCH",
      body: {
        status,
        resolution: options.resolution,
        note: options.note,
      },
    });
    return body.feedback;
  }

  async function retryTableSync(feedbackId) {
    const body = await requestJson(`${API_BASE}/${encodeURIComponent(feedbackId)}/table-sync/retry`, {
      method: "POST",
    });
    return body.feedback;
  }

  async function retryNotification(feedbackId) {
    const body = await requestJson(`${API_BASE}/${encodeURIComponent(feedbackId)}/notification/retry`, {
      method: "POST",
    });
    return body.feedback;
  }

  function makeClientRequestId() {
    if (global.crypto?.randomUUID) return global.crypto.randomUUID();
    return `client-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  function toCreatePayload(feedback, clientRequestId) {
    const issue = feedback.issue || {};
    const player = feedback.player || {};
    return {
      client_request_id: clientRequestId,
      player_id: player.uid || feedback.player_id || "unknown_player",
      raw_question: issue.raw_question || feedback.raw_question || "",
      type: issue.category || feedback.type || "未分类",
      priority: issue.priority || feedback.priority || "P3",
      ai_summary: issue.ai_summary || feedback.ai_summary || issue.raw_question || "",
      payload: feedback,
    };
  }

  async function requestJson(url, options = {}) {
    let response;
    try {
      response = await global.fetch(url, {
        method: options.method || "GET",
        headers: {
          "content-type": "application/json",
          ...(options.headers || {}),
        },
        body: options.body ? JSON.stringify(options.body) : undefined,
      });
    } catch (error) {
      throw new FeedbackStoreError("网络连接失败，请稍后重试。", "network", {
        cause: error.message,
      });
    }

    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new FeedbackStoreError(
        body.message || `请求失败：${response.status}`,
        body.error === "not_found" ? "not_found" : "business",
        {
          status: response.status,
          body,
        },
      );
    }

    return body;
  }

  async function writeFeedbacks() {
    return undefined;
  }

  async function updateFeedback(feedbackId, updater) {
    const feedback = await findFeedback(feedbackId);
    const updated = updater(feedback);
    return updateFeedbackStatus(feedbackId, updated.status, {
      resolution: updated.resolution || updated.collaboration?.resolution,
    });
  }

  function nextSerial() {
    return 1;
  }

  global.FeedbackStore = {
    readFeedbacks,
    writeFeedbacks,
    addFeedback,
    updateFeedback,
    updateFeedbackStatus,
    retryTableSync,
    retryNotification,
    findFeedback,
    nextSerial,
    makeClientRequestId,
    FeedbackStoreError,
  };

  if (typeof module !== "undefined") {
    module.exports = global.FeedbackStore;
  }
})(typeof window !== "undefined" ? window : globalThis);
