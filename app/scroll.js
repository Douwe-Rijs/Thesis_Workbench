const SCROLL_TARGETS = [
  {selector: '.sidebar', name: 'sidebar', global: true, label: 'Workspace navigation'},
  {selector: '.board', name: 'work-board', label: 'Work board lanes'},
  {
    selector: '.board-col',
    name: 'work-lane',
    identity: (element, index) => element.getAttribute('data-drop-status') || String(index),
  },
  {selector: '.week-grid', name: 'week-plan', label: 'Week plan'},
  {selector: '.table-wrap', name: 'table', label: tableLabel},
  {selector: '.gantt-wrap', name: 'timeline-chart', label: 'Timeline chart and date labels'},
  {selector: '.note-list', name: 'notes-list', label: 'Notes list'},
  {
    selector: '.note-detail',
    name: 'note-detail',
    identity: element => element.getAttribute('data-note-id') || 'selected',
    label: 'Working note',
  },
  {selector: '.synthesis-index', name: 'synthesis-index', label: 'Synthesis notes'},
  {
    selector: '.synthesis-detail',
    name: 'synthesis-detail',
    identity: element => element.getAttribute('data-synthesis-id') || 'selected',
    label: 'Synthesis argument',
  },
  {selector: '.synthesis-source-picker', name: 'source-picker', label: 'Synthesis source picker'},
  {selector: '.knowledge-record-list', name: 'knowledge-list', label: 'Evidence map records'},
  {
    selector: '.knowledge-inspector',
    name: 'knowledge-inspector',
    identity: element => element.getAttribute('data-inspector-key') || 'intro',
    label: 'Evidence record details',
  },
  {selector: '.knowledge-gap-queue > div', name: 'knowledge-gap-queue', label: 'Open evidence checks'},
  {selector: '.vault-folders', name: 'vault-folders', label: 'Exported notes'},
  {
    selector: '.vault-note-preview pre',
    name: 'vault-preview',
    identity: element => element.parentElement?.getAttribute('data-vault-path')
      || element.parentElement?.closest('[data-vault-path]')?.getAttribute('data-vault-path')
      || 'markdown',
    label: 'Generated Markdown preview',
  },
  {selector: '.vault-warnings ul', name: 'vault-notices', label: 'Export notices'},
  {selector: '.dialog-body', name: 'dialog-body', label: dialogBodyLabel},
  {
    selector: 'textarea',
    name: 'textarea',
    identity: (element, index) => element.id || element.name || String(index),
    label: textareaLabel,
    nativeControl: true,
  },
];

function allMatching(root, selector) {
  const matches = [];
  if (root?.nodeType === 1 && root.matches?.(selector)) matches.push(root);
  if (root?.querySelectorAll) matches.push(...root.querySelectorAll(selector));
  return matches;
}

function targetsIn(root, namespace) {
  const found = [];
  const seen = new Set();

  for (const rule of SCROLL_TARGETS) {
    const elements = allMatching(root, rule.selector);
    elements.forEach((element, index) => {
      if (seen.has(element)) return;
      seen.add(element);
      const identity = rule.identity?.(element, index) ?? String(index);
      const scope = rule.global || !namespace ? 'workspace' : String(namespace);
      found.push({
        element,
        rule,
        key: `${scope}/${rule.name}/${identity}`,
      });
    });
  }

  return found;
}

function normalText(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function tableLabel(element) {
  const panelTitle = normalText(element.closest('.panel')?.querySelector('.panel-title h2')?.textContent);
  const pageTitle = normalText(element.closest('main')?.querySelector('h1')?.textContent);
  const headings = [...(element.querySelectorAll('thead th') || [])]
    .slice(0, 2)
    .map(cell => normalText(cell.textContent))
    .filter(Boolean);
  const subject = panelTitle || pageTitle;
  if (subject) return `${subject} table`;
  return headings.length ? `${headings.join(', ')} table` : 'Scrollable table';
}

function dialogBodyLabel(element) {
  const title = normalText(element.closest('dialog')?.querySelector('.dialog-head h2')?.textContent);
  return title ? `${title} form` : 'Dialog content';
}

function textareaLabel(element) {
  const label = normalText(element.labels?.[0]?.textContent);
  return label || element.getAttribute('aria-label') || element.name || 'Text field';
}

function setOwnedAttribute(element, name, value, ownedAttributes) {
  if (element.hasAttribute(name)) return;
  element.setAttribute(name, value);
  const owned = ownedAttributes.get(element) || new Set();
  owned.add(name);
  ownedAttributes.set(element, owned);
}

function removeOwnedAttribute(element, name, ownedAttributes) {
  const owned = ownedAttributes.get(element);
  if (!owned?.has(name)) return;
  element.removeAttribute(name);
  owned.delete(name);
  if (!owned.size) ownedAttributes.delete(element);
}

function canReceiveRegionRole(element) {
  return element.tagName === 'DIV';
}

function overflowDirection(element) {
  const horizontal = element.clientWidth > 0 && element.scrollWidth > element.clientWidth + 1;
  const vertical = element.clientHeight > 0 && element.scrollHeight > element.clientHeight + 1;
  if (horizontal && vertical) return 'both';
  if (horizontal) return 'horizontal';
  if (vertical) return 'vertical';
  return '';
}

function labelFor(target, root) {
  const {element, rule} = target;
  if (rule.nativeControl) return '';
  const rootHeading = normalText(root?.querySelector?.('h1')?.textContent);
  const configuredLabel = typeof rule.label === 'function' ? rule.label(element) : rule.label;
  return element.getAttribute('aria-label')
    || configuredLabel
    || element.closest('.board-col')?.getAttribute('aria-label')
    || (rootHeading ? `${rootHeading} content` : '')
    || 'Scrollable content';
}

function decorateTarget(target, root, ownedAttributes) {
  const {element, rule, key} = target;
  element.setAttribute('data-scroll-key', key);
  const direction = overflowDirection(element);

  if (!direction) {
    element.removeAttribute('data-scroll-region');
    for (const attribute of ['role', 'aria-label', 'tabindex']) {
      removeOwnedAttribute(element, attribute, ownedAttributes);
    }
    return;
  }

  element.setAttribute('data-scroll-region', direction);
  if (!rule.nativeControl) {
    if (!element.hasAttribute('aria-label') && !element.hasAttribute('aria-labelledby')) {
      setOwnedAttribute(element, 'aria-label', labelFor(target, root), ownedAttributes);
    }
    if (!element.hasAttribute('role') && canReceiveRegionRole(element)) {
      setOwnedAttribute(element, 'role', 'region', ownedAttributes);
    }
    if (!element.hasAttribute('tabindex')) {
      setOwnedAttribute(element, 'tabindex', '0', ownedAttributes);
    }
  }
}

/**
 * Label and monitor known work surfaces that overflow in either direction.
 * The returned function disconnects observers and listeners when the view is replaced.
 */
export function decorateScrollRegions(root, namespace = '') {
  if (!root) return () => {};

  let active = true;
  let frame = 0;
  const ownedAttributes = new WeakMap();
  const observed = new WeakSet();
  const resizeObserver = typeof ResizeObserver === 'function'
    ? new ResizeObserver(schedule)
    : null;
  const mutationObserver = typeof MutationObserver === 'function'
    ? new MutationObserver(schedule)
    : null;

  function observeTargets() {
    if (!resizeObserver) return;
    for (const {element} of targetsIn(root, namespace)) {
      if (observed.has(element)) continue;
      observed.add(element);
      resizeObserver.observe(element);
      if (element.firstElementChild) resizeObserver.observe(element.firstElementChild);
    }
  }

  function update() {
    if (!active) return;
    const targets = targetsIn(root, namespace);
    targets.forEach(target => decorateTarget(target, root, ownedAttributes));
    observeTargets();
  }

  function schedule() {
    if (!active || frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      update();
    });
  }

  update();
  schedule();
  mutationObserver?.observe(root, {subtree: true, childList: true, characterData: true});
  window.addEventListener('resize', schedule, {passive: true});
  root.addEventListener?.('input', schedule);
  root.addEventListener?.('toggle', schedule, true);
  document.fonts?.ready?.then(schedule);

  return () => {
    active = false;
    if (frame) cancelAnimationFrame(frame);
    resizeObserver?.disconnect();
    mutationObserver?.disconnect();
    window.removeEventListener('resize', schedule);
    root.removeEventListener?.('input', schedule);
    root.removeEventListener?.('toggle', schedule, true);
  };
}

function scrollableTargets(root) {
  return allMatching(root, '[data-scroll-key]')
    .filter(element => element.hasAttribute('data-scroll-region'));
}

export function captureScrollPositions(root) {
  if (!root) return [];
  return scrollableTargets(root).map(element => ({
    key: element.getAttribute('data-scroll-key'),
    top: element.scrollTop,
    left: element.scrollLeft,
  }));
}

export function restoreScrollPositions(root, snapshot) {
  if (!root || !Array.isArray(snapshot) || !snapshot.length) return 0;
  const positions = new Map(snapshot.filter(position => position?.key).map(position => [position.key, position]));
  let restored = 0;

  for (const element of scrollableTargets(root)) {
    const position = positions.get(element.getAttribute('data-scroll-key'));
    if (!position) continue;
    element.scrollTop = Number(position.top) || 0;
    element.scrollLeft = Number(position.left) || 0;
    restored += 1;
  }

  return restored;
}
