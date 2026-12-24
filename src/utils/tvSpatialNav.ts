type Dir = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight';

const FOCUSABLE_SELECTOR = [
  'button:not([disabled]):not([data-tv-ignore])',
  'a[href]:not([data-tv-ignore])',
  'input:not([disabled]):not([data-tv-ignore])',
  'select:not([disabled]):not([data-tv-ignore])',
  'textarea:not([disabled]):not([data-tv-ignore])',
  '[tabindex="0"]:not([data-tv-ignore])',
].join(',');

let currentEl: HTMLElement | null = null;
let lastSidebarEl: HTMLElement | null = null;
let lastContentEl: HTMLElement | null = null;
let lastMoveAt = 0;
const lastInRow = new WeakMap<HTMLElement, HTMLElement>();

function isVisible(el: HTMLElement): boolean {
  if (!el || !el.isConnected) return false;
  if (el.closest('[data-tv-ignore]')) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function getFocusable(root: ParentNode): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(isVisible);
}

function getActiveModal(): HTMLElement | null {
  const candidates = Array.from(
    document.querySelectorAll<HTMLElement>('[role="dialog"], [aria-modal="true"], .fixed.inset-0')
  ).filter((el) => isVisible(el) && getFocusable(el).length > 0);
  return candidates.length > 0 ? candidates[candidates.length - 1] : null;
}

function getSidebar(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-tv-zone="sidebar"]');
}

function getContent(): HTMLElement {
  return document.querySelector<HTMLElement>('[data-tv-zone="content"]') ?? document.body;
}

function setTvFocus(el: HTMLElement | null | undefined): boolean {
  if (!el || !isVisible(el)) return false;

  document.querySelectorAll('.tv-focus').forEach((node) => node.classList.remove('tv-focus'));
  currentEl = el;
  el.classList.add('tv-focus');
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' });

  const sidebar = getSidebar();
  if (sidebar?.contains(el)) {
    lastSidebarEl = el;
  } else if (getContent().contains(el)) {
    lastContentEl = el;
    const row = el.closest<HTMLElement>('[data-tv-row]');
    if (row) lastInRow.set(row, el);
  }
  return true;
}

function getRows(root: HTMLElement, exclude?: HTMLElement | null): HTMLElement[][] {
  const explicit = Array.from(root.querySelectorAll<HTMLElement>('[data-tv-row]'))
    .map((row) => getFocusable(row).filter((el) => !exclude?.contains(el)))
    .filter((items) => items.length > 0);
  if (explicit.length > 0) return explicit;

  const items = getFocusable(root).filter((el) => !exclude?.contains(el));
  const sorted = items
    .map((el) => ({ el, rect: el.getBoundingClientRect() }))
    .sort((a, b) => a.rect.top - b.rect.top || a.rect.left - b.rect.left);

  const rows: { midY: number; items: HTMLElement[] }[] = [];
  for (const { el, rect } of sorted) {
    const midY = rect.top + rect.height / 2;
      const match = rows.find((r) => {
        if (Math.abs(r.midY - midY) >= 44) return false;
        return r.items.every((other) => {
          const o = other.getBoundingClientRect();
          const horizOverlap = Math.min(o.right, rect.right) - Math.max(o.left, rect.left);
          return horizOverlap <= Math.min(o.width, rect.width) * 0.4;
        });
      });
    if (match) match.items.push(el);
    else rows.push({ midY, items: [el] });
  }
  return rows.map((r) =>
    r.items.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left)
  );
}

function closestByX(target: HTMLElement, candidates: HTMLElement[]): HTMLElement {
  const tr = target.getBoundingClientRect();
  const tx = tr.left + tr.width / 2;
  return candidates.reduce((best, item) => {
    const br = best.getBoundingClientRect();
    const ir = item.getBoundingClientRect();
    return Math.abs(ir.left + ir.width / 2 - tx) < Math.abs(br.left + br.width / 2 - tx)
      ? item
      : best;
  });
}

function moveInRows(
  rows: HTMLElement[][],
  active: HTMLElement,
  dir: Dir,
  sidebar: HTMLElement | null
) {
  const rowIdx = rows.findIndex((r) => r.includes(active));
  if (rowIdx === -1) {
    setTvFocus(rows[0]?.[0]);
    return;
  }

  const row = rows[rowIdx];
  const colIdx = row.indexOf(active);

  if (dir === 'ArrowRight') {
    const catBox = active.closest('[data-tv-categories]');
    if (catBox) {
      const catRight = catBox.getBoundingClientRect().right;
      const a = active.getBoundingClientRect();
      const aMidY = (a.top + a.bottom) / 2;
      const posters = rows
        .flat()
        .filter((el) => !catBox.contains(el))
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.left >= catRight - 8 && r.bottom > 0 && r.top < window.innerHeight;
        })
        .sort((x, y) => {
          const rx = x.getBoundingClientRect();
          const ry = y.getBoundingClientRect();
          const dy =
            Math.abs((rx.top + rx.bottom) / 2 - aMidY) -
            Math.abs((ry.top + ry.bottom) / 2 - aMidY);
          return Math.abs(dy) > 40 ? dy : rx.left - ry.left;
        });
      if (posters[0]) {
        setTvFocus(posters[0]);
        return;
      }
    }
    if (colIdx + 1 < row.length) {
      setTvFocus(row[colIdx + 1]);
    } else if (active.closest('[data-tv-categories]')) {

        const a = active.getBoundingClientRect();
        const aMidY = (a.top + a.bottom) / 2;
        const candidates = rows
          .flat()
          .filter((el) => !el.closest('[data-tv-categories]'))
          .filter((el) => el.getBoundingClientRect().left >= a.right - 8);
        candidates.sort((x, y) => {
          const rx = x.getBoundingClientRect();
          const ry = y.getBoundingClientRect();
          const dy =
            Math.abs((rx.top + rx.bottom) / 2 - aMidY) -
            Math.abs((ry.top + ry.bottom) / 2 - aMidY);
          return Math.abs(dy) > 24 ? dy : rx.left - ry.left;
        });
        if (candidates[0]) setTvFocus(candidates[0]);
      }
    } else if (dir === 'ArrowLeft') {
    if (colIdx > 0) {
      setTvFocus(row[colIdx - 1]);
    } else if (sidebar) {
      const target =
        sidebar.querySelector<HTMLElement>('[aria-current="page"]') ??
        lastSidebarEl ??
        getFocusable(sidebar)[0];
      setTvFocus(target);
    }
  } else if (dir === 'ArrowDown' && rowIdx < rows.length - 1) {
    const nextRow = rows[rowIdx + 1];
    const nextParent = nextRow[0].closest<HTMLElement>('[data-tv-row]');
    const remembered = nextParent ? lastInRow.get(nextParent) : undefined;
    setTvFocus(remembered && nextRow.includes(remembered) ? remembered : closestByX(active, nextRow));
  } else if (dir === 'ArrowUp' && rowIdx > 0) {
    const prevRow = rows[rowIdx - 1];
    const prevParent = prevRow[0].closest<HTMLElement>('[data-tv-row]');
    const remembered = prevParent ? lastInRow.get(prevParent) : undefined;
    setTvFocus(remembered && prevRow.includes(remembered) ? remembered : closestByX(active, prevRow));
  }
}

function handleArrow(dir: Dir) {
  const modal = getActiveModal();
  if (modal) {
    const rows = getRows(modal);
    if (rows.length === 0) return;
    if (!currentEl || !modal.contains(currentEl) || !isVisible(currentEl)) {
      setTvFocus(rows[0][0]);
      return;
    }
    moveInRows(rows, currentEl, dir, null);
    return;
  }

  const sidebar = getSidebar();
  const content = getContent();
  const focused = document.activeElement as HTMLElement | null;
  const active =
    focused && focused !== document.body && isVisible(focused)
      ? focused
      : currentEl && isVisible(currentEl)
        ? currentEl
        : null;

  if (!active) {
    const activeNav =
      sidebar?.querySelector<HTMLElement>('[aria-current="page"]') ??
      (sidebar ? getFocusable(sidebar)[0] : null);
    setTvFocus(activeNav ?? getFocusable(content)[0]);
    return;
  }

  if (sidebar?.contains(active)) {
    const items = getFocusable(sidebar);
    const idx = items.indexOf(active);
    if (dir === 'ArrowDown') {
      setTvFocus(items[Math.min(idx + 1, items.length - 1)]);
    } else if (dir === 'ArrowUp') {
      setTvFocus(items[Math.max(idx - 1, 0)]);
    } else if (dir === 'ArrowRight') {
      const target =
        lastContentEl && content.contains(lastContentEl) && isVisible(lastContentEl)
          ? lastContentEl
          : getRows(content, sidebar)[0]?.[0];
      setTvFocus(target);
    }
    return;
  }

  const rows = getRows(content, sidebar);
  moveInRows(rows, active, dir, sidebar);
}

export function initTvSpatialNavigation(): void {
  if (typeof window === 'undefined' || (window as any).__imstreamTvNavInit) return;
  (window as any).__imstreamTvNavInit = true;

  document.documentElement.classList.add('tv-mode');

  const mapDir = (e: KeyboardEvent): Dir | null => {
    if (e.key === 'ArrowUp' || e.key === 'Up' || e.keyCode === 38) return 'ArrowUp';
    if (e.key === 'ArrowDown' || e.key === 'Down' || e.keyCode === 40) return 'ArrowDown';
    if (e.key === 'ArrowLeft' || e.key === 'Left' || e.keyCode === 37) return 'ArrowLeft';
    if (e.key === 'ArrowRight' || e.key === 'Right' || e.keyCode === 39) return 'ArrowRight';
    return null;
  };

  window.addEventListener(
    'keydown',
    (e: KeyboardEvent) => {
      const dir = mapDir(e);
      if (dir) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        const now = performance.now();
        if (now - lastMoveAt < 90) return;
        lastMoveAt = now;
        handleArrow(dir);
        return;
      }

      if (
        e.key === 'Enter' ||
        e.key === ' ' ||
        e.key === 'Select' ||
        e.keyCode === 13 ||
        e.keyCode === 23
      ) {
        if (currentEl && isVisible(currentEl)) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          currentEl.click();
        }
      }
    },
    true
  );
  let lastNonOverlayEl: HTMLElement | null = null;

  document.addEventListener(
    'focusin',
    (e) => {
      const el = e.target as HTMLElement | null;
      if (!el || el === document.body) return;
      if (!el.closest('[role="dialog"], [aria-modal="true"]')) {
        lastNonOverlayEl = el;
      }
    },
    true
  );

  window.addEventListener('keyup', (e) => {
    if (e.key !== 'Escape' && e.key !== 'Backspace' && e.key !== 'GoBack') return;
    window.setTimeout(() => {
      const active = document.activeElement as HTMLElement | null;
      const lostFocus = !active || active === document.body || !active.isConnected;
      if (lostFocus && lastNonOverlayEl && lastNonOverlayEl.isConnected) {
        setTvFocus(lastNonOverlayEl);
      }
    }, 60);
  });
  window.addEventListener(
    'keyup',
    (e: KeyboardEvent) => {
      if (mapDir(e)) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
      }
    },
    true
  );
}
