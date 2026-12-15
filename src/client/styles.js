/** Component-local styles; every color comes from a host theme token. */
export const STYLES = `
.wt-ext-root {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  color: var(--dsw-alias-label-primary);
  font-size: 14px;
}
.wt-ext-root:not(.wt-ext-rail) {
  flex: none;
  max-height: 100cqh;
}
.wt-ext-header {
  flex: none;
  display: flex;
  align-items: center;
  gap: 4px;
  height: 36px;
  padding-left: var(--dsh-sidebar-row-padding, 12px);
  margin-right: -4px;
  padding-right: 1px;
  box-sizing: border-box;
  color: var(--dsw-alias-label-tertiary);
}
.wt-ext-header-search {
  margin-right: 0;
  padding-left: calc(var(--dsh-sidebar-paint-inset, 3px) + 1px);
  padding-right: 0;
  gap: 0;
}
.wt-ext-section-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  line-height: 20px;
  color: var(--dsw-alias-label-tertiary);
}
.wt-ext-actions {
  flex: none;
  display: flex;
  align-items: center;
  gap: 4px;
}
.wt-ext-icon-btn {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: none;
  border-radius: var(--dsw-radius-sm);
  padding: 0;
  background: transparent;
  cursor: pointer;
  color: var(--dsw-alias-label-secondary);
}
.wt-ext-icon-btn-small {
  width: 24px;
  height: 24px;
}
@media (hover: hover) {
  .wt-ext-icon-btn:hover {
    background: var(--dsw-alias-interactive-bg-hover);
  }
}
.wt-ext-icon-btn:focus-visible,
.wt-ext-menu-item:focus-visible,
.wt-ext-row:focus-visible,
.wt-ext-btn:focus-visible,
.wt-ext-search-clear:focus-visible,
.wt-ext-overflow-button:focus-visible,
.wt-ext-toast-action:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: -2px;
}
.wt-ext-search-row {
  flex: none;
  padding: 0 calc(var(--dsh-sidebar-row-padding, 12px) - 4px) 4px;
}
.wt-ext-search-field {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 32px;
  padding: 0 4px;
  box-sizing: border-box;
  border: 0.5px solid var(--dsw-alias-border-l4);
  border-radius: var(--dsw-radius-md);
}
.wt-ext-search-inline {
  flex: 1;
  width: 100%;
  height: 32px;
  padding: 0 4px 0 0;
}
.wt-ext-search-leading {
  flex: none;
  width: 28px;
  height: 32px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--dsw-alias-label-tertiary);
}
.wt-ext-search-input {
  flex: 1;
  min-width: 0;
  border: none;
  outline: none;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  line-height: 18px;
}
.wt-ext-search-input::placeholder {
  color: var(--dsw-alias-label-tertiary);
}
.wt-ext-search-clear {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: none;
  border-radius: var(--dsw-radius-sm);
  padding: 0;
  background: transparent;
  cursor: pointer;
  color: var(--dsw-alias-label-secondary);
}
.wt-ext-list-area {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: visible;
}
.wt-ext-root:not(.wt-ext-rail) .wt-ext-list-area {
  display: block;
  margin-left: -4px;
  margin-right: -6px;
  padding-left: 4px;
  padding-right: 8px;
  overflow-x: hidden;
  overflow-y: auto;
  scrollbar-gutter: stable;
}
.wt-ext-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.wt-ext-row {
  display: flex;
  align-items: center;
  gap: var(--dsh-sidebar-label-gap, 6px);
  height: 32px;
  border-radius: var(--dsw-radius-md);
  border-inline: 3px solid transparent;
  background-clip: padding-box;
  box-sizing: border-box;
  padding: 0 8px;
  padding-inline-start: calc(var(--dsh-sidebar-row-padding, 12px) - 3px + var(--wt-ext-indent, 0px));
  cursor: pointer;
  user-select: none;
  -webkit-user-select: none;
  color: var(--dsw-alias-label-primary);
}
.wt-ext-row.wt-ext-search-row-item {
  height: auto;
  min-height: 48px;
  flex-direction: column;
  align-items: stretch;
  justify-content: center;
  gap: 0;
  padding-top: 4px;
  padding-bottom: 4px;
  border-inline: 3px solid transparent;
}
@media (hover: hover) {
  .wt-ext-row:hover {
    background-color: var(--dsw-alias-interactive-bg-hover);
  }
}
.wt-ext-row.wt-ext-selected {
  background-color: var(--dsw-alias-interactive-bg-hover);
}
.wt-ext-row.wt-ext-menu-open {
  background-color: var(--dsw-alias-interactive-bg-hover);
}
.wt-ext-row.wt-ext-drop-before {
  box-shadow: inset 0 2px 0 var(--dsw-alias-brand-primary);
}
.wt-ext-row.wt-ext-drop-after {
  box-shadow: inset 0 -2px 0 var(--dsw-alias-brand-primary);
}
.wt-ext-folder-cell {
  flex: none;
  width: 16px;
  height: 20px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--dsw-alias-label-tertiary);
}
.wt-ext-folder-active {
  color: var(--dsw-alias-state-business-primary);
}
.wt-ext-chevron {
  flex: none;
  width: 16px;
  height: 20px;
  display: none;
  align-items: center;
  justify-content: center;
  color: var(--dsw-alias-label-tertiary);
}
.wt-ext-chevron svg {
  transition: transform 150ms var(--ds-ease-in-out, ease);
}
.wt-ext-chevron-open svg {
  transform: rotate(90deg);
}
@media (hover: hover) {
  .wt-ext-row:hover .wt-ext-chevron {
    display: inline-flex;
  }
  .wt-ext-row.wt-ext-folder-row:hover .wt-ext-folder-cell {
    display: none;
  }
  .wt-ext-row:hover .wt-ext-row-meta,
  .wt-ext-row:focus-within .wt-ext-row-meta {
    display: none;
  }
  .wt-ext-row:hover .wt-ext-row-actions,
  .wt-ext-row:focus-within .wt-ext-row-actions,
  .wt-ext-row.wt-ext-menu-open .wt-ext-row-actions {
    display: inline-flex;
  }
}
@media (hover: none) {
  .wt-ext-row-actions {
    display: inline-flex;
  }
}
.wt-ext-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 14px;
  line-height: 20px;
}
.wt-ext-virtual-label {
  opacity: 0.68;
}
.wt-ext-session-row {
  gap: 0;
}
.wt-ext-session-row .wt-ext-title {
  margin-left: var(--dsh-sidebar-label-gap, 6px);
  margin-right: 12px;
}
.wt-ext-session-row:hover .wt-ext-title,
.wt-ext-session-row.wt-ext-menu-open .wt-ext-title {
  text-overflow: clip;
}
.wt-ext-row-meta {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--dsw-alias-label-tertiary);
}
.wt-ext-time {
  flex: none;
  font-size: 10px;
  line-height: 16px;
  color: var(--dsw-alias-label-tertiary);
}
.wt-ext-pin {
  flex: none;
  width: 16px;
  height: 20px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--dsw-alias-label-caption);
}
.wt-ext-row-actions {
  flex: none;
  display: none;
  align-items: center;
  gap: 2px;
  margin-left: 1px;
}
.wt-ext-dot {
  width: 10px;
  height: 10px;
  box-sizing: border-box;
  padding: 2px;
  border-radius: 50%;
  background-color: currentColor;
  background-clip: content-box;
  color: var(--dsw-alias-state-idle-primary);
}
.wt-ext-dot-running {
  color: var(--dsw-alias-label-tertiary);
}
.wt-ext-dot-waiting {
  color: var(--dsw-alias-state-warn-primary);
}
.wt-ext-dot-failed {
  color: var(--dsw-alias-state-error-primary);
}
.wt-ext-dot-done {
  color: var(--dsw-alias-state-success-primary);
}
.wt-ext-status {
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.wt-ext-spinner {
  position: relative;
  display: inline-block;
  flex: none;
  color: var(--dsw-alias-label-tertiary);
}
.wt-ext-spinner-track,
.wt-ext-spinner-arc {
  position: absolute;
  box-sizing: border-box;
  border: var(--wt-ext-spinner-stroke) solid currentColor;
  border-radius: 50%;
  corner-shape: round;
}
.wt-ext-spinner-track {
  inset: var(--wt-ext-spinner-inset);
  opacity: 0.25;
}
.wt-ext-spinner-rotor {
  position: absolute;
  inset: 0;
  animation: wt-ext-state-dot-rotate 1.5s linear infinite;
  animation-delay: var(--wt-ext-spinner-phase, 0ms);
  will-change: transform;
}
.wt-ext-spinner-clip {
  position: absolute;
  top: 0;
  width: 50%;
  height: 100%;
  overflow: hidden;
}
.wt-ext-spinner-clip[data-side='left'] {
  left: 0;
}
.wt-ext-spinner-clip[data-side='right'] {
  right: 0;
}
.wt-ext-spinner-arc {
  top: var(--wt-ext-spinner-inset);
  width: calc(200% - 2 * var(--wt-ext-spinner-inset));
  height: calc(100% - 2 * var(--wt-ext-spinner-inset));
  forced-color-adjust: none;
  will-change: transform;
}
.wt-ext-spinner-clip[data-side='left'] .wt-ext-spinner-arc {
  left: var(--wt-ext-spinner-inset);
  border-color: currentColor transparent transparent currentColor;
  transform: rotate(81deg);
  animation: wt-ext-state-dot-breathe-left 1.5s ease-in-out infinite;
  animation-delay: var(--wt-ext-spinner-phase, 0ms);
}
.wt-ext-spinner-clip[data-side='right'] .wt-ext-spinner-arc {
  right: var(--wt-ext-spinner-inset);
  border-color: currentColor currentColor transparent transparent;
  transform: rotate(-81deg);
  animation: wt-ext-state-dot-breathe-right 1.5s ease-in-out infinite;
  animation-delay: var(--wt-ext-spinner-phase, 0ms);
}
@keyframes wt-ext-state-dot-rotate {
  to { transform: rotate(360deg); }
}
@keyframes wt-ext-state-dot-breathe-left {
  0%, 100% { transform: rotate(99deg); }
  50% { transform: rotate(62.5deg); }
}
@keyframes wt-ext-state-dot-breathe-right {
  0%, 100% { transform: rotate(-99deg); }
  50% { transform: rotate(-62.5deg); }
}
@media (forced-colors: active) {
  .wt-ext-spinner-clip[data-side='left'] .wt-ext-spinner-arc {
    border-color: CanvasText transparent transparent CanvasText;
  }
  .wt-ext-spinner-clip[data-side='right'] .wt-ext-spinner-arc {
    border-color: CanvasText CanvasText transparent transparent;
  }
}
@media (prefers-reduced-motion: reduce) {
  .wt-ext-spinner-rotor,
  .wt-ext-spinner-clip[data-side='left'] .wt-ext-spinner-arc,
  .wt-ext-spinner-clip[data-side='right'] .wt-ext-spinner-arc {
    animation: none;
    will-change: auto;
  }
}
.wt-ext-archived .wt-ext-title {
  color: var(--dsw-alias-label-caption);
}
.wt-ext-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 140px;
  padding: 16px;
  box-sizing: border-box;
  color: var(--dsw-alias-label-tertiary);
  text-align: center;
  font-size: 13px;
  line-height: 18px;
}
.wt-ext-empty-action {
  border: none;
  padding: 0;
  background: transparent;
  color: var(--dsw-alias-brand-primary);
  cursor: pointer;
  font: inherit;
}
.wt-ext-loading {
  padding: 16px 12px;
  color: var(--dsw-alias-label-tertiary);
  font-size: 13px;
}
.wt-ext-overflow-button {
  width: 100%;
  height: 28px;
  margin: 0;
  padding: 0 var(--dsh-sidebar-row-padding, 12px) 0 calc(var(--dsh-sidebar-row-padding, 12px) + 16px + var(--dsh-sidebar-label-gap, 6px) + var(--wt-ext-indent, 0px));
  border: none;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: var(--dsw-alias-label-tertiary);
  cursor: pointer;
  font: inherit;
  font-size: 12px;
  line-height: 28px;
  text-align: left;
  box-sizing: border-box;
}
.wt-ext-overflow-button:hover {
  background: transparent;
  color: var(--dsw-alias-label-secondary);
}
.wt-ext-search-heading {
  display: flex;
  align-items: center;
  min-width: 0;
}
.wt-ext-search-title {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 14px;
  line-height: 20px;
}
.wt-ext-search-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  margin-left: calc(16px + var(--dsh-sidebar-label-gap, 6px));
  color: var(--dsw-alias-label-tertiary);
}
.wt-ext-search-workspace,
.wt-ext-search-snippet {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  line-height: 17px;
}
.wt-ext-search-workspace {
  flex: none;
  max-width: 40%;
}
.wt-ext-search-snippet {
  flex: 1;
  min-width: 0;
  color: var(--dsw-alias-label-secondary);
}
.wt-ext-menu,
.wt-ext-toast {
  box-sizing: border-box;
  background: var(--dsw-alias-bg-overlay);
  color: var(--dsw-alias-label-primary);
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-md);
}
.wt-ext-menu {
  position: fixed;
  z-index: 10000;
  min-width: 210px;
  max-height: min(70vh, 420px);
  overflow: auto;
  padding: 4px;
}
.wt-ext-menu-label {
  padding: 6px 8px 4px;
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  line-height: 16px;
}
.wt-ext-menu-separator {
  height: 1px;
  margin: 4px 6px;
  background: var(--dsw-alias-border-l1);
}
.wt-ext-menu-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 30px;
  padding: 4px 8px;
  box-sizing: border-box;
  border: none;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: inherit;
  cursor: pointer;
  font: inherit;
  text-align: left;
  font-size: 13px;
  line-height: 18px;
}
.wt-ext-menu-item:hover:not(:disabled),
.wt-ext-menu-item:focus-visible:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover);
}
.wt-ext-menu-item:disabled {
  opacity: 0.45;
  cursor: default;
}
.wt-ext-menu-item.wt-ext-danger {
  color: var(--dsw-alias-state-error-primary);
}
.wt-ext-menu-item-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.wt-ext-menu-check {
  flex: none;
  width: 14px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--dsw-alias-brand-primary);
}
.wt-ext-dialog-overlay {
  position: fixed;
  inset: 0;
  z-index: 10001;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  box-sizing: border-box;
  background: color-mix(in srgb, var(--dsw-alias-bg-base) 72%, transparent);
}
.wt-ext-dialog {
  width: min(380px, calc(100vw - 32px));
  max-height: calc(100vh - 32px);
  overflow: auto;
  box-sizing: border-box;
  padding: 16px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-lg);
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
}
.wt-ext-dialog-title {
  margin: 0 0 8px;
  font-size: 15px;
  line-height: 22px;
  font-weight: 600;
}
.wt-ext-dialog-body {
  margin: 0 0 12px;
  color: var(--dsw-alias-label-secondary);
  font-size: 13px;
  line-height: 20px;
}
.wt-ext-dialog-input {
  width: 100%;
  height: 32px;
  margin: 0 0 14px;
  padding: 0 8px;
  box-sizing: border-box;
  border: 0.5px solid var(--dsw-alias-border-l4);
  border-radius: var(--dsw-radius-sm);
  outline: none;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font-size: 14px;
  line-height: 20px;
}
.wt-ext-dialog-input:focus-visible {
  border-color: var(--dsw-alias-brand-primary);
}
.wt-ext-activity {
  margin: 0 0 12px;
  padding-left: 18px;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 18px;
}
.wt-ext-dialog-error {
  margin: 0 0 10px;
  color: var(--dsw-alias-state-error-primary);
  font-size: 12px;
  line-height: 18px;
  overflow-wrap: anywhere;
}
.wt-ext-dialog-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
.wt-ext-btn {
  min-height: 30px;
  padding: 4px 12px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: var(--dsw-alias-label-primary);
  cursor: pointer;
  font: inherit;
  font-size: 13px;
  line-height: 18px;
}
.wt-ext-btn:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover);
}
.wt-ext-btn:disabled {
  opacity: 0.45;
  cursor: default;
}
.wt-ext-btn-primary {
  border-color: var(--dsw-alias-brand-primary);
  background: var(--dsw-alias-brand-primary);
  color: var(--dsw-alias-bg-base);
}
.wt-ext-btn-primary:hover:not(:disabled) {
  background: var(--dsw-alias-brand-primary);
}
.wt-ext-btn-danger {
  border-color: var(--dsw-alias-state-error-primary);
  color: var(--dsw-alias-state-error-primary);
}
.wt-ext-toast {
  position: fixed;
  left: 50%;
  bottom: 24px;
  z-index: 10002;
  display: flex;
  align-items: center;
  gap: 10px;
  max-width: min(420px, calc(100vw - 32px));
  padding: 10px 14px;
  transform: translateX(-50%);
  font-size: 13px;
  line-height: 18px;
}
.wt-ext-toast-error {
  border-color: var(--dsw-alias-state-error-primary);
}
.wt-ext-toast-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex: none;
}
.wt-ext-toast-action {
  border: none;
  padding: 0;
  background: transparent;
  color: var(--dsw-alias-brand-primary);
  cursor: pointer;
  font: inherit;
  font-size: 13px;
  line-height: 18px;
}
.wt-ext-toast-action:hover {
  text-decoration: underline;
}
.wt-ext-rail {
  align-items: flex-start;
}
.wt-ext-rail .wt-ext-header {
  height: auto;
  padding: 0;
  margin: 0 0 12px;
}
.wt-ext-rail .wt-ext-icon-btn {
  width: 36px;
  height: 36px;
  border-radius: var(--dsw-radius-md);
  color: var(--dsw-alias-label-primary);
}
.wt-ext-rail .wt-ext-actions {
  flex-direction: column;
  gap: 0;
}
`
