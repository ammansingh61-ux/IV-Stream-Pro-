type Dir = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight';

const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  'a[href]',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
  '[role="button"]:not([aria-disabled="true"])',
].join(',');

let lastSidebarEl: HTMLElement | null = null;
let lastContentEl: HTMLElement | null = null;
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
  const modals = Array.from(
    document.querySelectorAll<HTMLElement>('[role="dialog"], .fixed.inset-0')
  ).filter(isVisible);
  return modals.length > 0 ? modals[modals.length - 1] : null;
}

function getSidebar(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-tv-zone="sidebar"]');
}

function getContent(): HTMLElement {
  return document.querySelector<HTMLElement>('[data-tv-zone="content"]') ?? document.body;
}

function focusEl(el: HTMLElement | null | undefined): boolean {
  if (!el || !isVisible(el)) return false;
  el.focus({ preventScroll: false });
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
    const match = rows.find((r) => Math.abs(r.midY - midY) < 44);
    if (match) {
      match.items.push(el);
    } else {
      rows.push({ midY, items: [el] });
    }
  }
  return rows.map((r) => r.items.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left));
}

function closestByX(target: HTMLElement, candidates: HTMLElement[]): HTMLElement {
  const tr = target.getBoundingClientRect();
  const tx = tr.left + tr.width / 2;
  return candidates.reduce((best, item) => {
    const br = best.getBoundingClientRect();
    const ir = item.getBoundingClientRect();
    const bx = br.left + br.width / 2;
    const ix = ir.left + ir.width / 2;
    return Math.abs(ix - tx) < Math.abs(bx - tx) ? item : best;
  });
}

function handleArrow(dir: Dir, current: HTMLElement | null) {
  const modal = getActiveModal();
  if (modal) {
    const rows = getRows(modal);
    if (rows.length === 0) return;
    if (!current || !modal.contains(current) || !isVisible(current)) {
      focusEl(rows[0][0]);
      return;
    }
    moveInRows(rows, current, dir, null);
    return;
  }

  const sidebar = getSidebar();
  const content = getContent();

  if (!current || current === document.body || !isVisible(current)) {
    const activeNav =
      sidebar?.querySelector<HTMLElement>('[aria-current="page"]') ??
      (sidebar ? getFocusable(sidebar)[0] : null);
    focusEl(activeNav ?? getFocusable(content)[0]);
    return;
  }

  if (sidebar?.contains(current)) {
    const items = getFocusable(sidebar);
    const idx = items.indexOf(current);
    if (dir === 'ArrowDown') {
      focusEl(items[Math.min(idx + 1, items.length - 1)]);
    } else if (dir === 'ArrowUp') {
      focusEl(items[Math.max(idx - 1, 0)]);
    } else if (dir === 'ArrowRight') {
      const target =
        lastContentEl && content.contains(lastContentEl) && isVisible(lastContentEl)
          ? lastContentEl
          : getRows(content, sidebar)[0]?.[0];
      focusEl(target);
    }
    return;
  }

  const rows = getRows(content, sidebar);
  moveInRows(rows, current, dir, sidebar);
}

function moveInRows(
  rows: HTMLElement[][],
  current: HTMLElement,
  dir: Dir,
  sidebar: HTMLElement | null
) {
  const rowIdx = rows.findIndex((r) => r.includes(current));
  if (rowIdx === -1) {
    focusEl(rows[0]?.[0]);
    return;
  }

  const row = rows[rowIdx];
  const colIdx = row.indexOf(current);

  if (dir === 'ArrowRight') {
    focusEl(row[Math.min(colIdx + 1, row.length - 1)]);
  } else if (dir === 'ArrowLeft') {
    if (colIdx > 0) {
      focusEl(row[colIdx - 1]);
    } else if (sidebar) {
      const target =
        sidebar.querySelector<HTMLElement>('[aria-current="page"]') ??
        lastSidebarEl ??
        getFocusable(sidebar)[0];
      focusEl(target);
    }
  } else if (dir === 'ArrowDown' && rowIdx < rows.length - 1) {
    const nextRow = rows[rowIdx + 1];
    const nextParent = nextRow[0].closest<HTMLElement>('[data-tv-row]');
    const remembered = nextParent ? lastInRow.get(nextParent) : undefined;
    focusEl(remembered && nextRow.includes(remembered) ? remembered : closestByX(current, nextRow));
  } else if (dir === 'ArrowUp' && rowIdx > 0) {
    const prevRow = rows[rowIdx - 1];
    const prevParent = prevRow[0].closest<HTMLElement>('[data-tv-row]');
    const remembered = prevParent ? lastInRow.get(prevParent) : undefined;
    focusEl(remembered && prevRow.includes(remembered) ? remembered : closestByX(current, prevRow));
  }
}

export function initTvSpatialNavigation(): void {
  if (typeof window === 'undefined' || (window as any).__imstreamTvNavInit) return;
  (window as any).__imstreamTvNavInit = true;

  document.documentElement.classList.add('tv-mode');

  window.addEventListener(
    'keydown',
    (e: KeyboardEvent) => {
      const key = e.key;
      const active = document.activeElement as HTMLElement | null;
      const isTextInput =
        !!active &&
        (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA') &&
        (active as HTMLInputElement).type !== 'checkbox' &&
        (active as HTMLInputElement).type !== 'radio';

      let dir: Dir | null = null;
      if (key === 'ArrowUp' || key === 'Up') dir = 'ArrowUp';
      else if (key === 'ArrowDown' || key === 'Down') dir = 'ArrowDown';
      else if (key === 'ArrowLeft' || key === 'Left') dir = 'ArrowLeft';
      else if (key === 'ArrowRight' || key === 'Right') dir = 'ArrowRight';

      if (dir) {
        if (isTextInput && (dir === 'ArrowLeft' || dir === 'ArrowRight')) return;
        e.preventDefault();
        e.stopPropagation();
        handleArrow(dir, active);
        return;
      }

      if (key === 'Enter' || key === ' ' || key === 'Select') {
        if (isTextInput) return;
        if (active && active !== document.body && isVisible(active)) {
          e.preventDefault();
          e.stopPropagation();
          active.click();
        }
      }
    },
    true
  );
}
