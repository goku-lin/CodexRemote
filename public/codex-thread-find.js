const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'BUTTON', 'SVG']);
const DEBOUNCE_MS = 60;

function shouldSkipTextNode(node, root) {
  let el = node?.parentNode || null;
  while (el) {
    if (el.nodeType === 1) {
      const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
      if (SKIP_TAGS.has(tag)) return true;
      if (typeof el.hasAttribute === 'function' && el.hasAttribute('hidden')) return true;
      const cl = el.classList;
      if (cl && typeof cl.contains === 'function') {
        if (
          cl.contains('hidden')
          || cl.contains('user-message-actions')
          || cl.contains('assistant-message-actions')
          || cl.contains('tf-mark')
        ) {
          return true;
        }
      }
    }
    if (el === root) break;
    el = el.parentNode;
  }
  return false;
}

export function createCodexThreadFind({
  container,
  bar,
  input,
  countEl,
  prevBtn,
  nextBtn,
  closeBtn,
  isActive
} = {}) {
  let matches = [];
  let activeIndex = -1;
  let debounceTimer = null;

  const getDocument = () => {
    if (container?.ownerDocument) return container.ownerDocument;
    return typeof document !== 'undefined' ? document : null;
  };

  const isOpen = () => Boolean(bar && bar.classList && !bar.classList.contains('hidden'));

  const cancelDebounce = () => {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
  };

  const clearHighlights = () => {
    const doc = getDocument();
    if (container && doc && typeof container.querySelectorAll === 'function') {
      const marks = Array.from(container.querySelectorAll('mark.tf-mark'));
      const parents = new Set();
      for (const mark of marks) {
        const parent = mark.parentNode;
        if (!parent) continue;
        parents.add(parent);
        parent.replaceChild(doc.createTextNode(mark.textContent || ''), mark);
      }
      for (const parent of parents) {
        if (typeof parent.normalize === 'function') {
          parent.normalize();
        }
      }
    }
    matches = [];
    activeIndex = -1;
  };

  const updateCurrentMatch = ({ scroll = false } = {}) => {
    for (let i = 0; i < matches.length; i += 1) {
      const mark = matches[i];
      if (!mark?.classList) continue;
      if (i === activeIndex) {
        mark.classList.add('is-current');
      } else {
        mark.classList.remove('is-current');
      }
    }
    if (countEl) {
      countEl.textContent = matches.length ? `${activeIndex + 1} / ${matches.length}` : '0 / 0';
    }
    if (scroll && activeIndex >= 0 && matches[activeIndex]) {
      matches[activeIndex].scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    }
  };

  const runSearch = ({ preserveIndex = false } = {}) => {
    const prevIndex = activeIndex;
    clearHighlights();

    const query = typeof input?.value === 'string' ? input.value.trim() : '';
    if (!query) {
      matches = [];
      activeIndex = -1;
      if (countEl) countEl.textContent = '';
      return;
    }

    const doc = getDocument();
    if (
      !container
      || !doc
      || typeof doc.createTreeWalker !== 'function'
      || typeof NodeFilter === 'undefined'
    ) {
      if (countEl) countEl.textContent = '0 / 0';
      return;
    }

    const lowerQuery = query.toLowerCase();
    const queryLength = lowerQuery.length;
    const textNodes = [];
    const walker = doc.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node?.nodeValue) return NodeFilter.FILTER_REJECT;
        return shouldSkipTextNode(node, container)
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_ACCEPT;
      }
    });

    let currentNode = walker.nextNode();
    while (currentNode) {
      textNodes.push(currentNode);
      currentNode = walker.nextNode();
    }

    for (const textNode of textNodes) {
      const text = textNode.nodeValue || '';
      const lowerText = text.toLowerCase();
      let pos = lowerText.indexOf(lowerQuery, 0);
      if (pos === -1) continue;

      const parent = textNode.parentNode;
      if (!parent) continue;

      const fragment = doc.createDocumentFragment();
      let cursor = 0;
      while (pos !== -1) {
        if (pos > cursor) {
          fragment.appendChild(doc.createTextNode(text.slice(cursor, pos)));
        }
        const mark = doc.createElement('mark');
        mark.className = 'tf-mark';
        mark.textContent = text.slice(pos, pos + queryLength);
        fragment.appendChild(mark);
        matches.push(mark);
        cursor = pos + queryLength;
        pos = lowerText.indexOf(lowerQuery, cursor);
      }
      if (cursor < text.length) {
        fragment.appendChild(doc.createTextNode(text.slice(cursor)));
      }
      parent.replaceChild(fragment, textNode);
    }

    if (matches.length === 0) {
      activeIndex = -1;
    } else if (preserveIndex) {
      activeIndex = prevIndex >= 0 ? Math.min(prevIndex, matches.length - 1) : 0;
    } else {
      activeIndex = 0;
    }

    updateCurrentMatch({ scroll: !preserveIndex && matches.length > 0 });
  };

  const open = (initialQuery) => {
    if (!bar) return;
    cancelDebounce();
    bar.classList?.remove('hidden');
    if (typeof initialQuery === 'string' && input) {
      input.value = initialQuery;
    }
    input?.focus?.();
    input?.select?.();
    runSearch({ preserveIndex: false });
  };

  const close = () => {
    cancelDebounce();
    bar?.classList?.add('hidden');
    clearHighlights();
    if (countEl) countEl.textContent = '';
  };

  const refresh = () => {
    if (!isOpen()) return;
    if (!input?.value?.trim()) return;
    runSearch({ preserveIndex: true });
  };

  const next = () => {
    if (!matches.length) return;
    activeIndex = (activeIndex + 1) % matches.length;
    updateCurrentMatch({ scroll: true });
  };

  const prev = () => {
    if (!matches.length) return;
    activeIndex = activeIndex <= 0 ? matches.length - 1 : activeIndex - 1;
    updateCurrentMatch({ scroll: true });
  };

  input?.addEventListener?.('input', () => {
    cancelDebounce();
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      runSearch({ preserveIndex: false });
    }, DEBOUNCE_MS);
  });

  input?.addEventListener?.('keydown', (event) => {
    if (!event) return;
    if (event.key === 'Enter') {
      event.preventDefault?.();
      if (event.shiftKey) prev();
      else next();
    } else if (event.key === 'Escape') {
      event.preventDefault?.();
      close();
    }
  });

  prevBtn?.addEventListener?.('click', () => prev());
  nextBtn?.addEventListener?.('click', () => next());
  closeBtn?.addEventListener?.('click', () => close());

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('keydown', (event) => {
      if (!event) return;
      const key = typeof event.key === 'string' ? event.key : '';
      if ((event.ctrlKey || event.metaKey) && key.toLowerCase() === 'f') {
        if (isActive?.()) {
          event.preventDefault?.();
          open();
        }
        return;
      }
      if (key === 'Escape' && isOpen()) {
        event.preventDefault?.();
        close();
      }
    });
  }

  return {
    open,
    close,
    refresh,
    next,
    prev,
    isOpen
  };
}
