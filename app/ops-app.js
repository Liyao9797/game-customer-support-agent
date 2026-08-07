const opsState = {
  feedbacks: [],
  activeId: "",
  resolutionDrafts: {},
  searchTimer: null,
  isLoading: false,
  savingId: "",
  tableRetryId: "",
  notificationRetryId: "",
};

const opsEls = {
  list: document.querySelector("#opsTicketList"),
  detail: document.querySelector("#opsTicketDetail"),
  count: document.querySelector("#opsCount"),
  search: document.querySelector("#opsSearch"),
  priority: document.querySelector("#priorityFilter"),
  status: document.querySelector("#statusFilter"),
  category: document.querySelector("#categoryFilter"),
  refresh: document.querySelector("#refreshOps"),
};

bootOps();

function bootOps() {
  opsEls.search.addEventListener("input", debounceRenderOps);
  opsEls.priority.addEventListener("change", renderOps);
  opsEls.status.addEventListener("change", renderOps);
  opsEls.category.addEventListener("change", renderOps);
  opsEls.refresh.addEventListener("click", renderOps);
  renderOps();
}

function debounceRenderOps() {
  clearTimeout(opsState.searchTimer);
  opsState.searchTimer = setTimeout(renderOps, 300);
}

async function renderOps() {
  opsState.isLoading = true;
  opsEls.count.textContent = "加载中";
  opsEls.list.innerHTML = '<div class="empty-state">正在加载反馈列表...</div>';
  try {
    opsState.feedbacks = await FeedbackStore.readFeedbacks();
    const filtered = filterFeedbacks(opsState.feedbacks);
    opsEls.count.textContent = `${filtered.length} 条`;
    renderList(filtered);
    if (opsState.activeId) await renderDetail(opsState.activeId);
  } catch (error) {
    opsEls.count.textContent = "加载失败";
    opsEls.list.innerHTML = '<div class="empty-state">列表加载失败，请点击刷新重试。</div>';
    opsEls.detail.innerHTML = '<div class="empty-state">无法连接服务端，请稍后重试。</div>';
  } finally {
    opsState.isLoading = false;
  }
}

function filterFeedbacks(feedbacks) {
  const keyword = opsEls.search.value.trim().toLowerCase();
  return feedbacks
    .filter((item) => !opsEls.priority.value || item.issue?.priority === opsEls.priority.value)
    .filter((item) => !opsEls.status.value || item.status === opsEls.status.value)
    .filter((item) => !opsEls.category.value || item.issue?.category === opsEls.category.value)
    .filter((item) => {
      if (!keyword) return true;
      return [
        item.feedback_id,
        item.player?.uid,
        item.issue?.raw_question,
        item.issue?.ai_summary,
        item.owner,
      ]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(keyword));
    });
}

function renderList(feedbacks) {
  opsEls.list.innerHTML = "";
  if (!feedbacks.length) {
    opsEls.list.innerHTML = '<div class="empty-state">暂无符合条件的反馈。</div>';
    return;
  }
  for (const feedback of feedbacks) {
    const button = document.createElement("button");
    button.className = `ops-ticket-row ${feedback.feedback_id === opsState.activeId ? "active" : ""}`;
    button.type = "button";
    button.innerHTML = `
      <div class="row-main">
        <span class="pill priority-${feedback.issue.priority.toLowerCase()}">${escapeHtml(feedback.issue.priority)}</span>
        <strong>${escapeHtml(feedback.feedback_id)}</strong>
        <span>${escapeHtml(AgentCore.getStatusLabel(feedback.status))}</span>
      </div>
      <p>${escapeHtml(feedback.issue.ai_summary)}</p>
      <div class="row-meta">
        <span>${escapeHtml(feedback.issue.category)}</span>
        <span>${escapeHtml(feedback.owner)}</span>
        <span>${escapeHtml(feedback.created_at)}</span>
      </div>
    `;
    button.addEventListener("click", () => renderDetail(feedback.feedback_id));
    opsEls.list.appendChild(button);
  }
}

async function renderDetail(feedbackId) {
  opsState.activeId = feedbackId;
  opsEls.detail.innerHTML = '<div class="empty-state">正在加载反馈详情...</div>';
  try {
    const feedback = await FeedbackStore.findFeedback(feedbackId);
    renderDetailContent(feedback);
  } catch (error) {
    opsEls.detail.innerHTML = `
      <div class="empty-state">
        详情加载失败，请重新加载。
        <div class="ticket-actions">
          <button type="button" data-action="reload-detail">重新加载</button>
        </div>
      </div>
    `;
    opsEls.detail
      .querySelector('[data-action="reload-detail"]')
      ?.addEventListener("click", () => renderDetail(feedbackId));
  }
}

function renderDetailContent(feedback, saveError = "") {
  const nextStatuses = getVisibleNextStatuses(feedback.status);
  const resolutionDraft = opsState.resolutionDrafts[feedback.feedback_id] ?? feedback.resolution ?? "";
  opsEls.detail.innerHTML = `
    <div class="ops-detail-header">
      <div>
        <h2>${escapeHtml(feedback.feedback_id)}</h2>
        <p>${escapeHtml(feedback.issue.ai_summary)}</p>
      </div>
      <span class="pill priority-${feedback.issue.priority.toLowerCase()}">${escapeHtml(feedback.issue.priority)}</span>
    </div>
    <div class="feedback-grid">
      ${fieldHtml("状态", AgentCore.getStatusLabel(feedback.status))}
      ${fieldHtml("负责人", feedback.owner)}
      ${fieldHtml("分类", `${feedback.issue.category} / ${feedback.issue.sub_category || "-"}`)}
      ${fieldHtml("情绪", feedback.issue.emotion || "-")}
      ${fieldHtml("风险标签", feedback.issue.risk_flags?.length ? feedback.issue.risk_flags.join("、") : "无")}
      ${fieldHtml("字段完整度", `${completenessText(feedback.field_completeness)} · 缺 ${feedback.missing_fields?.length || 0} 项`)}
      ${fieldHtml("玩家 UID", feedback.player?.uid || "-")}
      ${fieldHtml("创建时间", feedback.created_at)}
    </div>
    <section class="ops-section">
      <h3>玩家原始问题</h3>
      <p>${escapeHtml(feedback.issue.raw_question)}</p>
    </section>
    <section class="ops-section">
      <h3>结构化字段</h3>
      <pre>${escapeHtml(JSON.stringify(feedback.issue.entities || {}, null, 2))}</pre>
    </section>
    <section class="ops-section">
      <h3>处理结论</h3>
      <textarea id="resolutionInput" rows="3" placeholder="标记已处理前，请填写给玩家可见的处理结论。">${escapeHtml(resolutionDraft)}</textarea>
      ${saveError ? `<p class="form-error">${escapeHtml(saveError)}</p>` : ""}
      ${feedback.resolution ? `<p>当前结论：${escapeHtml(feedback.resolution)}</p>` : ""}
    </section>
    <section class="ops-section">
      <h3>飞书协同</h3>
      <div class="collaboration-grid">
        ${collaborationStatusHtml({
          title: "多维表格",
          status: feedback.table_sync_status,
          error: feedback.table_sync_error,
          successAt: feedback.table_synced_at,
          action: "retry-table",
          actionText: opsState.tableRetryId === feedback.feedback_id ? "同步中..." : "重新同步表格",
          disabled: opsState.tableRetryId === feedback.feedback_id,
        })}
        ${collaborationStatusHtml({
          title: "群通知",
          status: feedback.notification_status,
          error: feedback.notification_error,
          successAt: feedback.notification_sent_at,
          action: "retry-notification",
          actionText: opsState.notificationRetryId === feedback.feedback_id ? "发送中..." : "重新发送通知",
          disabled: opsState.notificationRetryId === feedback.feedback_id || feedback.notification_status === "success" || feedback.notification_status === "not_required",
        })}
      </div>
    </section>
    <section class="ops-section">
      <h3>状态时间线</h3>
      <ul class="timeline">
        ${(feedback.timeline || []).map((item) => `<li>${escapeHtml(item.at)} · ${escapeHtml(AgentCore.getStatusLabel(item.status))} · ${escapeHtml(item.note)}</li>`).join("")}
      </ul>
    </section>
    <div class="ticket-actions">
      ${nextStatuses.map((status) => `<button type="button" data-next-status="${status}" ${opsState.savingId === feedback.feedback_id ? "disabled" : ""}>${escapeHtml(actionLabel(status, opsState.savingId === feedback.feedback_id))}</button>`).join("")}
    </div>
  `;
  opsEls.detail.querySelector("#resolutionInput")?.addEventListener("input", (event) => {
    opsState.resolutionDrafts[feedback.feedback_id] = event.target.value;
  });
  opsEls.detail.querySelectorAll("[data-next-status]").forEach((button) => {
    button.addEventListener("click", () => updateStatus(feedback, button.dataset.nextStatus));
  });
  opsEls.detail
    .querySelector('[data-action="retry-table"]')
    ?.addEventListener("click", () => retryTableSync(feedback));
  opsEls.detail
    .querySelector('[data-action="retry-notification"]')
    ?.addEventListener("click", () => retryNotification(feedback));
  renderList(filterFeedbacks(opsState.feedbacks));
}

async function updateStatus(feedback, nextStatus) {
  const resolutionInput = opsEls.detail.querySelector("#resolutionInput");
  const resolution = resolutionInput?.value.trim() || "";
  opsState.resolutionDrafts[feedback.feedback_id] = resolution;
  if (nextStatus === "resolved" && !resolution) {
    renderDetailContent(feedback, "请先填写处理结论，再标记已处理。");
    return;
  }

  opsState.savingId = feedback.feedback_id;
  renderDetailContent(feedback);
  try {
    const updated = await FeedbackStore.updateFeedbackStatus(feedback.feedback_id, nextStatus, {
      resolution: nextStatus === "resolved" ? resolution : undefined,
    });
    opsState.resolutionDrafts[feedback.feedback_id] = updated.resolution || resolution;
    opsState.savingId = "";
    await renderOps();
    await renderDetail(updated.feedback_id);
  } catch (error) {
    opsState.savingId = "";
    renderDetailContent(feedback, error.message || "保存失败，请稍后重试。");
  }
}

async function retryTableSync(feedback) {
  opsState.tableRetryId = feedback.feedback_id;
  renderDetailContent(feedback);
  try {
    const updated = await FeedbackStore.retryTableSync(feedback.feedback_id);
    opsState.tableRetryId = "";
    await renderOps();
    await renderDetail(updated.feedback_id);
  } catch (error) {
    opsState.tableRetryId = "";
    renderDetailContent(feedback, error.message || "表格同步失败，请稍后重试。");
  }
}

async function retryNotification(feedback) {
  opsState.notificationRetryId = feedback.feedback_id;
  renderDetailContent(feedback);
  try {
    const updated = await FeedbackStore.retryNotification(feedback.feedback_id);
    opsState.notificationRetryId = "";
    await renderOps();
    await renderDetail(updated.feedback_id);
  } catch (error) {
    opsState.notificationRetryId = "";
    renderDetailContent(feedback, error.message || "通知发送失败，请稍后重试。");
  }
}

function collaborationStatusHtml({ title, status, error, successAt, action, actionText, disabled }) {
  const canRetry = status === "failed" || (action === "retry-table" && status === "pending");
  return `
    <div class="collaboration-card">
      <div>
        <span>${escapeHtml(title)}</span>
        <strong>${escapeHtml(collaborationStatusText(status))}</strong>
      </div>
      ${successAt ? `<p>最近成功：${escapeHtml(successAt)}</p>` : ""}
      ${error ? `<p class="form-error">${escapeHtml(error)}</p>` : ""}
      ${canRetry ? `<button type="button" data-action="${escapeHtml(action)}" ${disabled ? "disabled" : ""}>${escapeHtml(actionText)}</button>` : ""}
    </div>
  `;
}

function collaborationStatusText(status) {
  const map = {
    pending: "待同步",
    success: "成功",
    failed: "失败",
    not_required: "无需通知",
  };
  return map[status] || "-";
}

function getVisibleNextStatuses(status) {
  const map = {
    submitted: ["triaged", "closed"],
    triaged: ["processing", "closed"],
    processing: ["resolved", "closed"],
    waiting_player: ["closed"],
    resolved: ["closed"],
    closed: [],
  };
  return map[status] || [];
}

function actionLabel(status, isSaving = false) {
  if (isSaving) return "保存中...";
  const map = {
    triaged: "标记已受理",
    processing: "开始处理",
    resolved: "标记已处理",
    closed: "关闭反馈",
  };
  return map[status] || `流转到：${AgentCore.getStatusLabel(status)}`;
}

function fieldHtml(label, value) {
  return `<div class="feedback-field"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`;
}

function completenessText(level) {
  const map = { high: "高", medium: "中", low: "低" };
  return map[level] || "-";
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}
