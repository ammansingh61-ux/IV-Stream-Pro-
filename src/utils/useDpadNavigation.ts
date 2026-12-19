import { useEffect } from 'react';

type Direction = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight';

const FOCUSABLE_SELECTOR =
  'button, a[href], input:not([type="hidden"]), select, textarea, [tabindex]:not([tabindex="-1"])';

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
  return style.visibility !== 'hidden' && style.display !== 'none';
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

    if (dir === 'ArrowRight' && dx > 8) {
      valid = true;
      primaryDist = dx;
      secondaryDist = Math.abs(dy);
    } else if (dir === 'ArrowLeft' && dx < -8) {
      valid = true;
      primaryDist = -dx;
      secondaryDist = Math.abs(dy);
    } else if (dir === 'ArrowDown' && dy > 8) {
      valid = true;
      primaryDist = dy;
      secondaryDist = Math.abs(dx);
    } else if (dir === 'ArrowUp' && dy < -8) {
      valid = true;
      primaryDist = -dy;
      secondaryDist = Math.abs(dx);
    }

    if (!valid) continue;

    // Favor elements aligned closely along the navigation axis
    const score = primaryDist + secondaryDist * 2.2;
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

  // Smooth sidebar <-> main content transitions on TV layout (when no modal is open)
  if (root === document.body) {
    const tvRail = current.closest('aside[aria-label="TV Vertical Navigation Rail"]');
    const inMain = Boolean(current.closest('main, header')) && !tvRail;

    if (dir === 'ArrowRight' && tvRail) {
      const contentCandidates = candidates.filter((el) => Boolean(el.closest('main, header')));
      if (contentCandidates.length > 0) {
        const match = findBestInDirection(current, contentCandidates, dir);
        if (match) return match;
        return contentCandidates[0];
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
        const match = findBestInDirection(current, sidebarCandidates, dir);
        if (match) return match;
        return sidebarCandidates[0];
      }
    }
  }

  return findBestInDirection(current, candidates, dir);
}

function focusElement(el: HTMLElement) {
  el.focus({ preventScroll: true });
  try {
    el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'auto' });
  } catch {
    el.scrollIntoView();
  }
}

export function useDpadNavigation(disabled: boolean, onBack?: () => void) {
  useEffect(() => {
    if (disabled) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTextInput =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        Boolean(target?.isContentEditable);
      const isSelect = target instanceof HTMLSelectElement;

      // Back / Escape support for Fire TV remote
      if (e.key === 'Escape' || (e.key === 'Backspace' && !isTextInput && !isSelect)) {
        if (onBack) {
          e.preventDefault();
          onBack();
        }
        return;
      }

      // Allow Enter/OK to trigger non-native focusable elements (cards/rows with tabIndex=0)
      if (e.key === 'Enter' && target && !isTextInput && !isSelect) {
        const tag = target.tagName.toLowerCase();
        if (tag !== 'button' && tag !== 'a' && target.getAttribute('tabindex') === '0') {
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
        const active = document.activeElement as HTMLElement | null;
        const next = findNextFocusable(active, e.key);
        if (next) {
          e.preventDefault();
          focusElement(next);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [disabled, onBack]);
}
