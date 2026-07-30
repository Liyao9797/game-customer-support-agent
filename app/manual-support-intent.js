(function initManualSupportIntent(global) {
  function normalizeManualSupportText(text) {
    return String(text || "").trim().replace(/\s+/g, "");
  }

  function isManualSupportIntent(text) {
    const normalized = normalizeManualSupportText(text);
    if (!normalized) return false;
    if (/人工智能|真人认证/.test(normalized)) return false;

    return [
      /转人工/,
      /接人工/,
      /找人工/,
      /找客服/,
      /转真人/,
      /找真人/,
      /人工客服/,
      /真人客服/,
      /人工处理/,
      /人工服务/,
      /^(人工|真人|客服)[吧吗呢啊]*$/,
    ].some((pattern) => pattern.test(normalized));
  }

  global.ManualSupportIntent = { isManualSupportIntent };

  if (typeof module !== "undefined") {
    module.exports = global.ManualSupportIntent;
  }
})(typeof window !== "undefined" ? window : globalThis);
