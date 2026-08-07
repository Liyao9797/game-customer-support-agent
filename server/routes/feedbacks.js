const express = require('express');

const PRIORITY_RANK = { P0: 0, P1: 1, P2: 2, P3: 3 };
const ACTIVE_STATUS_RANK = {
  submitted: 0,
  triaged: 1,
  processing: 2,
  waiting_player: 3,
  resolved: 4,
  closed: 5,
};

function createFeedbackRouter({ store, collaborationService = null }) {
  if (!store) {
    throw new Error('store is required');
  }

  const router = express.Router();

  router.post('/', (request, response, next) => {
    try {
      const validation = validateCreateFeedback(request.body);
      if (validation) {
        response.status(400).json(validation);
        return;
      }

      const existing = store.getFeedbackByClientRequestId(
        request.body.client_request_id,
      );
      const feedback = existing || store.createFeedback(request.body);

      response.status(existing ? 200 : 201).json({
        feedback: toResponseFeedback(feedback),
      });

      if (!existing) {
        collaborationService?.syncTableSoon(feedback.feedback_id);
      }
    } catch (error) {
      next(error);
    }
  });

  router.get('/', (_request, response, next) => {
    try {
      response.json({
        feedbacks: sortFeedbacksForOps(store.listFeedbacks()).map(
          toResponseFeedback,
        ),
      });
    } catch (error) {
      next(error);
    }
  });

  router.get('/:id', (request, response, next) => {
    try {
      const feedback = store.getFeedbackById(request.params.id);
      if (!feedback) {
        response.status(404).json({
          error: 'not_found',
          message: 'Feedback not found',
        });
        return;
      }

      response.json({ feedback: toResponseFeedback(feedback) });
    } catch (error) {
      next(error);
    }
  });

  router.patch('/:id/status', (request, response, next) => {
    try {
      const validation = validateStatusUpdate(request.body);
      if (validation) {
        response.status(400).json(validation);
        return;
      }

      const feedback = store.updateFeedbackStatus(request.params.id, {
        status: request.body.status,
        resolution: request.body.resolution,
        note: request.body.note,
      });

      response.json({ feedback: toResponseFeedback(feedback) });
      collaborationService?.syncTableSoon(feedback.feedback_id);
    } catch (error) {
      if (/not found/i.test(error.message)) {
        response.status(404).json({
          error: 'not_found',
          message: 'Feedback not found',
        });
        return;
      }

      if (/cannot transition/i.test(error.message)) {
        response.status(409).json({
          error: 'invalid_status_transition',
          message: error.message,
        });
        return;
      }

      if (/resolution is required/i.test(error.message)) {
        response.status(400).json({
          error: 'validation_error',
          message: error.message,
        });
        return;
      }

      next(error);
    }
  });

  router.post('/:id/table-sync/retry', async (request, response, next) => {
    try {
      if (!collaborationService) {
        response.status(503).json({
          error: 'collaboration_not_configured',
          message: 'Feishu collaboration is not configured',
        });
        return;
      }
      const feedback = await collaborationService.retryTable(request.params.id);
      response.json({ feedback: toResponseFeedback(feedback) });
    } catch (error) {
      handleCollaborationError(error, response, next);
    }
  });

  router.post('/:id/notification/retry', async (request, response, next) => {
    try {
      if (!collaborationService) {
        response.status(503).json({
          error: 'collaboration_not_configured',
          message: 'Feishu collaboration is not configured',
        });
        return;
      }
      const feedback = await collaborationService.retryNotification(request.params.id);
      response.json({ feedback: toResponseFeedback(feedback) });
    } catch (error) {
      handleCollaborationError(error, response, next);
    }
  });

  return router;
}

function handleCollaborationError(error, response, next) {
  if (/not found/i.test(error.message)) {
    response.status(404).json({
      error: 'not_found',
      message: 'Feedback not found',
    });
    return;
  }
  if (error.code === 'operation_conflict') {
    response.status(409).json({
      error: 'operation_conflict',
      message: 'Operation already running',
    });
    return;
  }
  next(error);
}

function toResponseFeedback(feedback) {
  const payload = feedback.payload || {};
  const issue = payload.issue || {};
  const player = payload.player || {};
  const collaboration = payload.collaboration || {};

  return {
    ...payload,
    feedback_id: feedback.feedback_id,
    client_request_id: feedback.client_request_id,
    player_id: feedback.player_id,
    raw_question: feedback.raw_question,
    type: feedback.type,
    priority: feedback.priority,
    ai_summary: feedback.ai_summary,
    status: feedback.status,
    resolution: feedback.resolution,
    table_sync_status: feedback.table_sync_status,
    notification_status: feedback.notification_status,
    feishu_record_id: feedback.feishu_record_id,
    table_sync_error: feedback.table_sync_error,
    notification_error: feedback.notification_error,
    table_synced_at: feedback.table_synced_at,
    notification_sent_at: feedback.notification_sent_at,
    timeline: feedback.timeline,
    created_at: feedback.created_at,
    updated_at: feedback.updated_at,
    owner: payload.owner || '客服',
    player: {
      ...player,
      uid: player.uid || feedback.player_id,
    },
    issue: {
      ...issue,
      raw_question: issue.raw_question || feedback.raw_question,
      category: issue.category || feedback.type,
      ai_summary: issue.ai_summary || feedback.ai_summary,
      priority: issue.priority || feedback.priority,
    },
    collaboration: {
      ...collaboration,
      resolution: feedback.resolution || collaboration.resolution || '',
    },
  };
}

function validateCreateFeedback(body = {}) {
  const requiredFields = [
    'client_request_id',
    'player_id',
    'raw_question',
    'type',
    'priority',
    'ai_summary',
  ];

  for (const field of requiredFields) {
    if (!hasText(body[field])) {
      return {
        error: 'validation_error',
        message: `${field} is required`,
      };
    }
  }

  if (!Object.hasOwn(PRIORITY_RANK, body.priority)) {
    return {
      error: 'validation_error',
      message: 'priority must be P0, P1, P2, or P3',
    };
  }

  return null;
}

function validateStatusUpdate(body = {}) {
  if (!hasText(body.status)) {
    return {
      error: 'validation_error',
      message: 'status is required',
    };
  }
  return null;
}

function sortFeedbacksForOps(feedbacks) {
  return [...feedbacks].sort((a, b) => {
    return (
      (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9) ||
      (ACTIVE_STATUS_RANK[a.status] ?? 9) -
        (ACTIVE_STATUS_RANK[b.status] ?? 9) ||
      String(b.created_at).localeCompare(String(a.created_at))
    );
  });
}

function hasText(value) {
  return String(value ?? '').trim().length > 0;
}

module.exports = {
  createFeedbackRouter,
};
