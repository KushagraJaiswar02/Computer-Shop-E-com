import { useLayoutEffect, useRef, type RefObject } from 'react';

const focusableSelector = 'button,input,select,textarea,a[href],summary,[tabindex],[contenteditable="true"]';
const isFocusable = (element: HTMLElement) => !element.matches(':disabled') &&
  !element.closest('[inert],[aria-hidden="true"]') && element.tabIndex >= 0 &&
  !!element.getClientRects().length && getComputedStyle(element).visibility !== 'hidden';

/** Share keyboard and background isolation across storefront and admin dialogs. */
export function useModalFocus(ref: RefObject<HTMLElement>, onClose: () => void, active = true) {
  const close = useRef(onClose);
  const opener = useRef<HTMLElement>();
  const generation = useRef(0);
  close.current = onClose;

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!active || !dialog) return;
    const version = ++generation.current;
    const focused = document.activeElement;
    // Keep the opener across Strict Mode's setup/cleanup cycle.
    if (focused instanceof HTMLElement && focused !== document.body && !dialog.contains(focused)) {
      opener.current = focused;
    }
    const fallback = dialog.closest<HTMLElement>('main[tabindex="-1"]');
    const overflow = document.body.style.overflow;
    const isolated: HTMLElement[] = [];
    for (let branch: HTMLElement | null = dialog; branch && branch !== document.body; branch = branch.parentElement) {
      for (const sibling of Array.from(branch.parentElement?.children ?? [])) {
        if (!(sibling instanceof HTMLElement) || sibling === branch || sibling.inert || sibling.hasAttribute('data-modal-backdrop')) continue;
        sibling.inert = true;
        isolated.push(sibling);
      }
    }
    document.body.style.overflow = 'hidden';
    const controls = () => Array.from(dialog.querySelectorAll<HTMLElement>(focusableSelector)).filter(isFocusable);
    const items = controls();
    const initial = items.find(item => item.hasAttribute('data-dialog-initial-focus'))
      ?? items.find(item => item.matches('input:not([type=checkbox]),textarea,select'))
      ?? items[0] ?? dialog;
    initial.focus();

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = controls();
      const current = document.activeElement;
      const first = items[0];
      const last = items[items.length - 1];
      if (!items.some(item => item === current) || current === (event.shiftKey ? first : last)) {
        event.preventDefault();
        ((event.shiftKey ? last : first) ?? dialog).focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      for (const element of isolated) element.inert = false;
      document.body.style.overflow = overflow;
      // Let the browser apply the updated inert state before focusing the page again.
      requestAnimationFrame(() => {
        if (generation.current !== version) return;
        const target = opener.current?.isConnected ? opener.current : fallback;
        opener.current = undefined;
        if (target?.isConnected && !target.closest('[inert]')) target.focus({ preventScroll: true });
      });
    };
  }, [ref, active]);
}
