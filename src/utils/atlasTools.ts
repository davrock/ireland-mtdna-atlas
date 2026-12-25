/**
 * SHARED ACROSS ALL FOUR ATLASES. Canonical copy: ydna-world-atlas. Run scripts/sync_suite.sh after editing.
 * URL state with working Back/Forward, copy-to-clipboard, keyboard shortcuts and citations.
 */
import { buildQuery, parseUrlState, type UrlState } from './lineage';

let toastTimer: number | null = null;

export function showToast(message: string): void {
  let el = document.getElementById('atlas-toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'atlas-toast';
    el.className = 'atlas-toast';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    document.body.appendChild(el);
  }
  el.textContent = message;
  el.classList.add('show');
  if (toastTimer !== null) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    el?.classList.remove('show');
  }, 2400);
}

export async function copyText(text: string, toastMsg: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    showToast(toastMsg);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    showToast(ok ? toastMsg : 'Copy was blocked. Please copy the address bar instead.');
  }
}

export function readUrlState(): UrlState {
  return parseUrlState(window.location.search);
}

// Until the page has finished restoring its link, and while Back/Forward is being applied, never add history entries.
let recordHistory = false;

export function syncUrlState(
  tab: string | null,
  clade?: string | null,
  extra?: { a?: string | null; b?: string | null; sample?: string | null },
): void {
  const next = window.location.pathname + buildQuery(tab, clade || null, [], extra);
  if (next === window.location.pathname + window.location.search && !window.location.hash) return;
  try {
    if (recordHistory) window.history.pushState(null, '', next);
    else window.history.replaceState(null, '', next);
  } catch {
    // Ignore history API errors in restricted contexts
  }
}

/** Call once after the initial link has been applied. `apply` must restore the view for a given state. */
export function enableHistory(apply: (state: UrlState) => void): void {
  recordHistory = true;
  window.addEventListener('popstate', () => {
    recordHistory = false;
    try {
      apply(readUrlState());
    } finally {
      recordHistory = true;
    }
  });
}

export function wireShareButton(btnId: string): void {
  document.getElementById(btnId)?.addEventListener('click', () => {
    void copyText(window.location.href, 'Link to this view copied');
  });
}

export function wireKeyboardShortcuts(): void {
  document.addEventListener('keydown', (ev) => {
    const el = ev.target as HTMLElement | null;
    const tag = el?.tagName || '';
    const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(el?.isContentEditable);
    const isSlash = ev.key === '/' && !isTyping && !ev.ctrlKey && !ev.metaKey && !ev.altKey;
    const isCmdK = (ev.ctrlKey || ev.metaKey) && !ev.altKey && ev.key.toLowerCase() === 'k' && !isTyping;
    if (isSlash || isCmdK) {
      const input = document.getElementById('atlas-lookup-input') as HTMLInputElement | null;
      if (input) {
        ev.preventDefault();
        input.focus();
        input.select();
      }
    } else if (ev.key === 'Escape') {
      const glossary = document.getElementById('glossary-panel');
      if (glossary) glossary.hidden = true;
    }
  });
}

export function mountCiteButton(citationText: string): void {
  const footerRight = document.querySelector('.footer-right');
  if (!footerRight || footerRight.querySelector('#copy-citation-btn')) return;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'copy-citation-btn';
  btn.className = 'export-btn';
  btn.textContent = 'Cite Atlas';
  btn.title = 'Copy formatted citation for forum posts or research notes';
  btn.addEventListener('click', () => void copyText(citationText, 'Citation copied to clipboard!'));
  footerRight.insertBefore(btn, footerRight.firstChild);
}
