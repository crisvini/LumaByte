import type { KeyboardEvent as ReactKeyboardEvent } from 'react';

const focusableSelector = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

export function containDialogTabFocus(event: ReactKeyboardEvent<HTMLElement>): void {
  if (event.key !== 'Tab') return;

  const current = event.currentTarget;
  const dialog = current.closest<HTMLElement>('[role="dialog"]') ?? current.querySelector<HTMLElement>('[role="dialog"]');
  if (!dialog) return;

  const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(focusableSelector)).filter(element => {
    const style = getComputedStyle(element);
    return element.tabIndex >= 0 && element.getClientRects().length > 0 && style.visibility !== 'hidden' && !element.closest('[aria-hidden="true"]');
  });
  if (focusable.length === 0) {
    event.preventDefault();
    dialog.focus({ preventScroll: true });
    return;
  }

  const activeIndex = focusable.indexOf(document.activeElement as HTMLElement);
  const nextIndex = event.shiftKey
    ? activeIndex <= 0 ? focusable.length - 1 : activeIndex - 1
    : activeIndex === -1 || activeIndex === focusable.length - 1 ? 0 : activeIndex + 1;
  event.preventDefault();
  event.stopPropagation();
  focusable[nextIndex]?.focus({ preventScroll: true });
}
