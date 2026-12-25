import { escapeHtml } from '../utils/format.js';

export function renderLoadingState(message) {
  return `
    <div class="state-panel" role="status" aria-live="polite">
      <div class="skeleton-stack" aria-hidden="true">
        <div class="skeleton-line" style="width: 48%;"></div>
        <div class="skeleton-line" style="width: 92%;"></div>
        <div class="skeleton-line" style="width: 84%;"></div>
        <div class="skeleton-line" style="width: 70%;"></div>
      </div>
      <p class="state-desc">${escapeHtml(message)}</p>
    </div>
  `;
}

export function renderEmptyState({ title, reason, actionLabel = '', actionId = 'empty-reset-btn' }) {
  return `
    <div class="state-panel" role="status">
      <p class="state-title">${escapeHtml(title)}</p>
      <p class="state-desc">${escapeHtml(reason)}</p>
      ${
        actionLabel
          ? `<button type="button" class="btn btn-secondary" id="${escapeHtml(actionId)}">${escapeHtml(actionLabel)}</button>`
          : ''
      }
    </div>
  `;
}

export function renderErrorState({ title, message, retryId = 'error-retry-btn' }) {
  return `
    <div class="state-panel" role="alert">
      <p class="state-title">${escapeHtml(title)}</p>
      <p class="state-desc">${escapeHtml(message)}</p>
      <button type="button" class="btn btn-primary" id="${escapeHtml(retryId)}">Coba Muat Ulang</button>
    </div>
  `;
}
