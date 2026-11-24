// Full-page rendering replaces DOM nodes, so remember the action rather than the element.
export function rememberActionFocus(root) {
  const active = typeof document !== "undefined" ? document.activeElement?.closest("[data-action]") : null;
  if (!active || !root.contains(active)) return null;
  const action = active.dataset.action;
  const matches = [...root.querySelectorAll("[data-action]")].filter((node) => node.dataset.action === action);
  return { action, index: matches.indexOf(active) };
}

export function restoreActionFocus(root, bookmark) {
  if (!bookmark) return;
  const matches = [...root.querySelectorAll("[data-action]")].filter((node) => node.dataset.action === bookmark.action);
  matches[bookmark.index]?.focus({ preventScroll: true });
}
