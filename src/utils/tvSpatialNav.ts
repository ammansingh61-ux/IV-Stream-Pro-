const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  'a[href]',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
  '[role="button"]:not([aria-disabled="true"])',
].join(',');

function isVisible(el: HTMLElement): boolean {
  if (!el || !el.isConnected) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function getFocusableElements(): HTMLElement[] {
  // If a modal/dialog is open, trap D-pad navigation inside the topmost modal
  const modals = Array.from(
    document.querySelectorAll<HTMLElement>('[role="dialog"], .fixed.inset-0')
  ).filter(isVisible);

  const root: ParentNode = modals.length > 0 ? modals[modals.length - 1] : document;
  const candidates = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(isVisible);
  return candidates.length > 0
    ? candidates
    : Array.from(document.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(isVisible);
}

function findNextElement(current: HTMLElement | null, dir: 'up' | 'down' | 'left' | 'right'): HTMLElement | null {
  const items = getFocusableElements();
  if (items.length === 0) return null;
  if (!current || !items.includes(current)) return items[0];

  const cRect = current.getBoundingClientRect();
  const cx = cRect.left + cRect.width / 2;
  const cy = cRect.top + cRect.height / 2;

  let best: HTMLElement | null = null;
  let bestScore = Infinity;

  for (const el of items) {
    if (el === current) continue;
    const r = el.getBoundingClientRect();
    const ex = r.left + r.width / 2;
    const ey = r.top + r.height / 2;
    const dx = ex - cx;
    const dy = ey - cy;

    let inDirection = false;
    let primary = 0;
    let secondary = 0;

    if (dir === 'right') {
      inDirection = dx > 8;
      primary = dx;
      secondary = Math.abs(dy);
    } else if (dir === 'left') {
      inDirection = dx < -8;
      primary = -dx;
      secondary = Math.abs(dy);
    } else if (dir === 'down') {
      inDirection = dy > 8;
      primary = dy;
      secondary = Math.abs(dx);
    } else if (dir === 'up') {
      inDirection = dy < -8;
      primary = -dy;
      secondary = Math.abs(dx);
    }

    if (!inDirection) continue;

    // Heavily favor items aligned on the same row/column
    const score = primary + secondary * 2.5;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }

  return best;
}

export function initTvSpatialNavigation(): void {
  if (typeof window === 'undefined' || (window as any).__imstreamTvNavInit) return;
  (window as any).__imstreamTvNavInit = true;
  document.documentElement.classList.add('tv-mode');

  const ensureFocus = () => {
    const active = document.activeElement as HTMLElement | null;
    if (!active || active === document.body || active === document.documentElement || !isVisible(active)) {
      const items = getFocusableElements();
      if (items.length > 0) {
        items[0].focus({ preventScroll: true });
      }
    }
  };

  setTimeout(ensureFocus, 400);

  const observer = new MutationObserver(() => {
    setTimeout(ensureFocus, 120);
  });
  observer.observe(document.body, { childList: true, subtree: true });

  window.addEventListener(
    'keydown',
    (e: KeyboardEvent) => {
      const key = e.key;
      const active = document.activeElement as HTMLElement | null;
      const isTextInput =
        active &&
        (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA') &&
        (active as HTMLInputElement).type !== 'checkbox' &&
        (active as HTMLInputElement).type !== 'radio';

      let dir: 'up' | 'down' | 'left' | 'right' | null = null;
      if (key === 'ArrowUp' || key === 'Up') dir = 'up';
      else if (key === 'ArrowDown' || key === 'Down') dir = 'down';
      else if (key === 'ArrowLeft' || key === 'Left') dir = 'left';
      else if (key === 'ArrowRight' || key === 'Right') dir = 'right';

      if (dir) {
        if (isTextInput && (dir === 'left' || dir === 'right')) return;
        e.preventDefault();
        e.stopPropagation();
        const next = findNextElement(active, dir);
        if (next) {
          next.focus({ preventScroll: true });
          next.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
        } else {
          ensureFocus();
        }
        return;
      }

      if (key === 'Enter' || key === ' ' || key === 'Select') {
        if (isTextInput) return;
        if (active && active !== document.body && isVisible(active)) {
          e.preventDefault();
          e.stopPropagation();
          active.click();
        } else {
          ensureFocus();
        }
      }
    },
    true
  );
}
