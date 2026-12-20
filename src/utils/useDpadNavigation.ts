import { useEffect } from 'react';

type Direction = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight';

const FOCUSABLE_SELECTOR =
  'button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [tabindex]:not([tabindex="-1"])';

function isVisibleFocusable(el: HTMLElement): boolean {
  if (
    el.hasAttribute('disabled') ||
    el.getAttribute('aria-hidden') === 'true' ||
    el.getAttribute('aria-disabled') === 'true'
  ) {
    return false;
  }
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  const style = window.getComputedStyle(el);
  if (style.visibility === 'hidden' || style.display === 'none' || style.opacity === '0') {
    return false;
  }
  return true;
}

function getNavigationRoot(): HTMLElement {
  const dialogs = Array.from(
    document.querySelectorAll<HTMLElement>('[role="dialog"], [aria-modal="true"]')
  ).filter((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  });
  if (dialogs.length > 0) {
    return dialogs[dialogs.length - 1];
  }
  return document.body;
}

function getCandidates(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    isVisibleFocusable
  );
}

function findBestInDirection(
  current: HTMLElement,
  candidates: HTMLElement[],
  dir: Direction
): HTMLElement | null {
  const curRect = current.getBoundingClientRect();
  const cx = curRect.left + curRect.width / 2;
  const cy = curRect.top + curRect.height / 2;

  let best: HTMLElement | null = null;
  let bestScore = Infinity;

  for (const el of candidates) {
    if (el === current) continue;
    const r = el.getBoundingClientRect();
    const tx = r.left + r.width / 2;
    const ty = r.top + r.height / 2;
    const dx = tx - cx;
    const dy = ty - cy;

    let valid = false;
    let primaryDist = 0;
    let secondaryDist = 0;

    if (dir === 'ArrowRight' && r.left >= curRect.left + 4 && dx > 2) {
      valid = true;
      primaryDist = dx;
      secondaryDist = Math.abs(dy);
    } else if (dir === 'ArrowLeft' && r.right <= curRect.right - 4 && dx < -2) {
      valid = true;
      primaryDist = -dx;
      secondaryDist = Math.abs(dy);
    } else if (dir === 'ArrowDown' && r.top >= curRect.top + 4 && dy > 2) {
      valid = true;
      primaryDist = dy;
      secondaryDist = Math.abs(dx);
    } else if (dir === 'ArrowUp' && r.bottom <= curRect.bottom - 4 && dy < -2) {
      valid = true;
      primaryDist = -dy;
      secondaryDist = Math.abs(dx);
    }

    if (!valid) continue;

    // Prioritize items in the same row/column first, then closest distance
    const isSameBand =
      (dir === 'ArrowLeft' || dir === 'ArrowRight')
        ? Math.abs(dy) < Math.max(curRect.height, r.height) * 0.75
        : Math.abs(dx) < Math.max(curRect.width, r.width) * 0.75;

    const score = primaryDist + secondaryDist * (isSameBand ? 1.2 : 3.5);
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }

  return best;
}

function findNextFocusable(current: HTMLElement | null, dir: Direction): HTMLElement | null {
  const root = getNavigationRoot();
  const candidates = getCandidates(root);

  if (candidates.length === 0) return null;
  if (!current || !candidates.includes(current)) {
    return candidates[0];
  }

  if (root === document.body) {
    const tvRail = current.closest('aside[aria-label="TV Vertical Navigation Rail"]');
    const inMain = Boolean(current.closest('main, header')) && !tvRail;

    if (dir === 'ArrowRight' && tvRail) {
      const contentCandidates = candidates.filter((el) => Boolean(el.closest('main, header')));
      if (contentCandidates.length > 0) {
        return findBestInDirection(current, contentCandidates, dir) || contentCandidates[0];
      }
    }

    if (dir === 'ArrowLeft' && inMain) {
      const sameZoneCandidates = candidates.filter((el) => Boolean(el.closest('main, header')));
      const localMatch = findBestInDirection(current, sameZoneCandidates, dir);
      if (localMatch) return localMatch;

      const sidebarCandidates = candidates.filter((el) =>
        Boolean(el.closest('aside[aria-label="TV Vertical Navigation Rail"]'))
      );
      if (sidebarCandidates.length > 0) {
        return findBestInDirection(current, sidebarCandidates, dir) || sidebarCandidates[0];
      }
    }
  }

  return findBestInDirection(current, candidates, dir);
}

function focusElement(el: HTMLElement) {
  el.focus({ preventScroll: true });
  try {
    el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  } catch {
    el.scrollIntoView();
  }
}

export function useDpadNavigation(disabled: boolean, onBack?: () => void) {
  useEffect(() => {
    if (disabled) return;

    // Ensure an element is focused automatically when a modal or screen opens
    const ensureFocus = () => {
      const root = getNavigationRoot();
      const active = document.activeElement as HTMLElement | null;
      if (!active || active === document.body || !root.contains(active) || !isVisibleFocusable(active)) {
        const candidates = getCandidates(root);
        if (candidates.length > 0) {
          focusElement(candidates[0]);
        }
      }
    };

    const initTimer = window.setTimeout(ensureFocus, 120);

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTextInput =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        Boolean(target?.isContentEditable);
      const isSelect = target instanceof HTMLSelectElement;

      if (e.key === 'Escape' || e.key === 'GoBack' || (e.key === 'Backspace' && !isTextInput && !isSelect)) {
        if (onBack) {
          e.preventDefault();
          onBack();
        }
        return;
      }

      if ((e.key === 'Enter' || e.key === ' ') && target && !isTextInput && !isSelect) {
        const tag = target.tagName.toLowerCase();
        if (tag !== 'button' && tag !== 'a') {
          e.preventDefault();
          target.click();
          return;
        }
      }

      if (isTextInput || isSelect) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          const next = findNextFocusable(target, e.key);
          if (next) {
            e.preventDefault();
            focusElement(next);
          }
        }
        return;
      }

      if (
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown' ||
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight'
      ) {
        e.preventDefault();
        const active = document.activeElement as HTMLElement | null;
        const next = findNextFocusable(active, e.key);
        if (next) {
          focusElement(next);
        } else {
          ensureFocus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.clearTimeout(initTimer);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [disabled, onBack]);
}
