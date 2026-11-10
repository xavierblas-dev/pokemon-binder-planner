// Binder view layer: closed binder → 3D opening, page turns, index, edit drawer,
// card hover tooltip and card focus view. Data and editing logic live in app.js.

// ---------- geometry (CSS reads these as variables) ----------

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// Pockets are laid out at the 3×3 size and scaled (CSS zoom) to fit other grids, so every grid
// fills about the same page. Labels and badges are scaled back towards their normal size so a
// 4×4 page stays readable and a 2×2 one doesn't get chunky text.
function bookGeometry({ cols, rows }) {
  const pocketW = 124, gap = 8, pad = 11, head = 24, foot = 18, spine = 12;
  const pocketH = Math.round(pocketW * 88 / 63);
  const boxW = 3 * pocketW + 2 * gap, boxH = 3 * pocketH + 2 * gap; // the 3×3 card area
  const cellW = Math.min((boxW - (cols - 1) * gap) / cols, ((boxH - (rows - 1) * gap) / rows) * pocketW / pocketH);
  const pz = cellW / pocketW, cellH = pocketH * pz;
  const pageW = Math.round(cols * cellW + (cols - 1) * gap + 2 * pad);
  const pageH = Math.round(pad + head + rows * cellH + (rows - 1) * gap + foot + pad);
  const tz = clamp(pz, 0.88, 1.12) / pz;
  return { pocketW, pocketH, gap, pad, head, foot, spine, pageW, pageH, w: 2 * pageW + spine, h: pageH, cols, rows, pz, tz, cellW, cellH };
}
const BOOK = bookGeometry(G());
// Grid-specific sizes live on #book itself (a sliding copy of the old binder keeps its own).
function applyGeometry() {
  Object.assign(BOOK, bookGeometry(G()));
  const book = document.getElementById('book');
  if (!book) return;
  book.style.width = BOOK.w + 'px';
  book.style.height = BOOK.h + 'px';
  for (const [k, v] of Object.entries({ 'page-w': BOOK.pageW + 'px', 'page-h': BOOK.pageH + 'px', 'cell-w': BOOK.cellW + 'px', 'cell-h': BOOK.cellH + 'px',
    cols: BOOK.cols, rows: BOOK.rows, pz: BOOK.pz.toFixed(4), tz: BOOK.tz.toFixed(4) })) book.style.setProperty('--' + k, v);
}

const INDEX_W = 224, DRAWER_W = 408, TOP_SPACE = 74, BOTTOM_SPACE = 50, ARROW_SPACE = 50;
const TOP_SPACE_CLOSED = 44, BOTTOM_SPACE_CLOSED = 118; // closed: no title on top, the binder's name below
const EASE = 'cubic-bezier(.22,.8,.24,1)';
const TURN_EASE = 'cubic-bezier(.62,.04,.3,1)';
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const reduced = () => reducedMotion.matches;
const $ = sel => document.querySelector(sel);

let editMode = false;
const view = { open: false, opening: false, closing: false, spread: 0, target: 0, turning: false, queued: null, indexOpen: false, binderMenu: false, scale: 1, colorFor: null };

// ---------- spreads: every double page of the binder, in order ----------

function spreadList() {
  const out = [];
  for (const section of state.sections) {
    for (const page of section.pages) {
      const L = layoutOf(page);
      for (let s = 0; s < L.spreads; s++) out.push({ section, page, s, total: L.spreads, slots: L.slots, tray: L.tray });
    }
  }
  return out;
}

// Keep the current spread and app.js's `currentPage` in agreement. app.js actions may set
// currentPage (new page, deleted page, import…); the book follows instantly.
function reconcile(list) {
  const cur = list[view.spread];
  if (cur && currentPage !== cur.page.id) {
    const j = list.findIndex(x => x.page.id === currentPage);
    if (j >= 0) view.spread = j;
  }
  view.spread = clamp(view.spread, 0, Math.max(0, list.length - 1));
  const now = list[view.spread];
  if (now && currentPage !== now.page.id) currentPage = now.page.id;
  if (!view.turning) view.target = view.spread; // at rest the target is simply where we are
  view.target = clamp(view.target, 0, Math.max(0, list.length - 1));
  if (now && location.hash.slice(1) !== now.page.id) history.replaceState(null, '', '#' + now.page.id);
}

// ---------- page faces ----------

function pageFace(sp, side, n) {
  if (!sp) return blankFace(side);
  const cells = [];
  const { cols, rows } = BOOK;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = sp.s * 2 * cols * rows + r * 2 * cols + (side === 'L' ? c : c + cols);
      cells.push(renderSlot(sp.slots[i], 's:' + i));
    }
  }
  const col = pageColor(sp.page);
  const head = side === 'L'
    ? `<span class="pf-title">${col ? `<i class="type-dot" style="--c:${col}"></i>` : ''}${esc(sp.page.title)}</span>`
    : `<span class="pf-sub">${[sp.section.title && esc(sp.section.title), sp.total > 1 && `${sp.s + 1} of ${sp.total}`].filter(Boolean).join(' · ')}</span>`;
  return `<div class="pf pf-${side}"${col ? ` style="--type:${col}"` : ''}>
    <div class="pf-head">${head}</div>
    <div class="pf-grid">${cells.join('')}</div>
    <div class="pf-foot">${n * 2 + (side === 'L' ? 1 : 2)}</div>
  </div>`;
}

const blankFace = side => `<div class="pf pf-${side || 'R'} pf-blank"><div class="pf-head"></div>
  <div class="pf-grid">${'<div class="pocket empty"></div>'.repeat(BOOK.cols * BOOK.rows)}</div><div class="pf-foot"></div></div>`;

// ---------- shell ----------

let shellBuilt = false;
const lastHtml = {};
function setHtml(el, key, html) {
  if (!el || lastHtml[key] === html) return false;
  lastHtml[key] = html;
  el.innerHTML = html;
  return true;
}

// Every binder gets its own colour: the first keeps the original cyan.
const BINDER_HUES = [188, 262, 322, 146, 36, 212, 286, 8];
function binderHue(id) {
  if (id === 'main') return BINDER_HUES[0];
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return BINDER_HUES[1 + (h % (BINDER_HUES.length - 1))];
}
const coverTint = id => (binderHue(id) === BINDER_HUES[0] ? '' : `hue-rotate(${binderHue(id) - BINDER_HUES[0]}deg)`);

// The closed-binder cover; also re-created when a binder closes before switching to another.
const coverHtml = () => `
          <button id="cover" class="leaf leaf-fwd" data-action="open-binder" aria-label="Open ${esc(currentBinderName())}">
            <span class="face front cover-front" style="filter:${coverTint(binders.current) || 'none'}">
              <span class="cover-sheen"></span>
              <span class="emblem"><span class="emblem-ring"></span><span class="emblem-band"></span><span class="emblem-core"></span></span>
              <span class="cover-title">${esc(currentBinderName())}</span>
              <span class="cover-hint">Click to open</span>
            </span>
            <span class="face back cover-inner"><span class="cover-inner-glow"></span></span>
          </button>`;

function buildShell() {
  document.body.insertAdjacentHTML('afterbegin', `
    <div id="ambience" aria-hidden="true"><i class="aurora a1"></i><i class="aurora a2"></i><i class="aurora a3"></i><div class="motes"></div></div>
    <div id="app" class="closed">
      <button id="index-toggle" class="glass-btn icon-btn" data-action="toggle-index" aria-label="Show index">☰</button>
      <aside id="index" class="glass" aria-label="Binder index"></aside>
      <header id="book-title" aria-live="polite"></header>
      <div id="book-scaler">
        <div id="book" style="width:${BOOK.w}px;height:${BOOK.h}px">
          <div id="pages">
            <div class="page-slot page-l"><div class="pf-holder"></div><i class="under-shade"></i></div>
            <div class="spine"></div>
            <div class="page-slot page-r"><div class="pf-holder"></div><i class="under-shade"></i></div>
          </div>
          <div id="leaves"></div>
          ${coverHtml()}
          <div id="cover-caption" aria-live="polite"></div>
        </div>
      </div>
      <button id="turn-prev" class="turn-btn glass-btn" data-action="turn-prev" aria-label="Previous page">‹</button>
      <button id="turn-next" class="turn-btn glass-btn" data-action="turn-next" aria-label="Next page">›</button>
      <button id="binder-prev" class="binder-nav glass-btn" data-action="binder-prev" aria-label="Previous binder">‹</button>
      <button id="binder-next" class="binder-nav glass-btn" data-action="binder-next" aria-label="Next binder">›</button>
      <div id="top-actions">
      <button id="db-toggle" class="glass-btn" data-action="open-db" aria-label="Open the card database"><span class="et-icon">▦</span><span class="et-label">Database</span></button>
      <button id="edit-toggle" class="glass-btn" data-action="toggle-edit" aria-pressed="false"><span class="et-icon">✎</span><span class="et-label">Edit</span></button>
      <button id="theme-toggle" class="glass-btn" data-action="toggle-theme" aria-label="${themeLabel()}">
        <svg class="ti-sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/></svg>
        <svg class="ti-moon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.6A8.2 8.2 0 0 1 9.4 4a8.2 8.2 0 1 0 10.6 10.6z"/></svg>
      </button>
      </div>
      <div id="binder-switch"></div>
      <aside id="drawer" class="glass" aria-label="Edit page"><div id="drawer-body"></div></aside>
    </div>
    <div id="fx" aria-hidden="true"></div>
    <div id="focus-root"></div>
    <div id="tooltip" class="glass" role="tooltip"></div>`);
  const root = document.documentElement.style;
  for (const [k, v] of Object.entries({ 'pocket-w': BOOK.pocketW, 'pocket-h': BOOK.pocketH, gap: BOOK.gap, pad: BOOK.pad,
    head: BOOK.head, foot: BOOK.foot, spine: BOOK.spine, 'page-w': BOOK.pageW, 'page-h': BOOK.pageH, 'index-w': INDEX_W, 'drawer-w': DRAWER_W })) {
    root.setProperty('--' + k, v + 'px');
  }
  buildMotes();
  shellBuilt = true;
  applyGeometry();
  layoutBook(false);
}

function renderShell(dups) {
  if (!shellBuilt) buildShell();
  if (BOOK.cols !== G().cols || BOOK.rows !== G().rows) { // another binder, or its grid changed
    applyGeometry();
    lastHtml.L = lastHtml.R = null;
    layoutBook(false);
  }
  const list = spreadList();
  reconcile(list);
  const cur = list[view.spread];
  const ixList = $('#index .ix-list');
  const ixTop = ixList ? ixList.scrollTop : 0;
  if (!ixDrag && setHtml($('#index'), 'index', renderIndex(list, dups))) {
    // Keep the index's scroll position, and keep the current page in view.
    const box = $('#index .ix-list');
    box.scrollTop = ixTop;
    const curRow = box.querySelector('.ix-row.current');
    if (curRow) {
      const r = curRow.getBoundingClientRect(), b = box.getBoundingClientRect();
      if (r.top < b.top || r.bottom > b.bottom) curRow.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
    }
  }
  setHtml($('#book-title'), 'title', renderTitle(list[view.target] || cur));
  setHtml($('#binder-switch'), 'binders', renderBinderSwitch());
  const coverTitle = $('#cover .cover-title');
  if (coverTitle && coverTitle.textContent !== currentBinderName()) coverTitle.textContent = currentBinderName();
  const coverFront = $('#cover .cover-front');
  if (coverFront) coverFront.style.filter = coverTint(binders.current) || 'none';
  const bi = binders.list.findIndex(b => b.id === binders.current), bn = binders.list.length;
  setHtml($('#cover-caption'), 'caption', `<b>${esc(currentBinderName())}</b>${bn > 1 ? `<span>Binder ${bi + 1} of ${bn}</span>` : ''}`);
  $('#binder-prev').disabled = bi <= 0 || switchingBinder;
  $('#binder-next').disabled = bi >= bn - 1 || switchingBinder;
  $('#app').classList.toggle('one-binder', bn < 2);
  if (!view.turning) {
    setHtml($('#pages .page-l .pf-holder'), 'L', pageFace(cur, 'L', view.spread));
    setHtml($('#pages .page-r .pf-holder'), 'R', list.length ? pageFace(cur, 'R', view.spread) : emptyBinderFace());
  }
  $('#turn-prev').disabled = view.target <= 0;
  $('#turn-next').disabled = view.target >= list.length - 1;
  if (editMode) {
    const body = $('#drawer-body');
    const top = body.scrollTop;
    const trayTop = $('#tray-scroll')?.scrollTop || 0;
    if (setHtml(body, 'drawer', renderDrawer(cur, dups))) {
      body.scrollTop = top;
      const tray = $('#tray-scroll');
      if (tray) tray.scrollTop = trayTop;
    }
    // The shared-sleeves glow fades in or out when the tick box changes.
    const glow = $('#drawer .tray-glow');
    if (trayGlow && glow) {
      const on = trayGlow === 'on';
      glow.animate([{ opacity: on ? 0 : 1 }, { opacity: on ? 1 : 0 }], { duration: reduced() ? 1 : 700, easing: EASE });
    }
    trayGlow = null;
  }
}

const emptyBinderFace = () => `<div class="pf pf-R pf-blank pf-empty"><div class="pf-head"></div>
  <div class="pf-grid">${'<div class="pocket empty"></div>'.repeat(BOOK.cols * BOOK.rows)}</div><div class="pf-foot"></div>
  <div class="empty-note"><b>This binder is empty</b><span>Press <i>Edit</i>, then <i>+ Add section</i> in the index to build it.</span></div></div>`;

function renderBinderSwitch() {
  const open = view.binderMenu;
  const spines = binders.list.slice(0, 9).map(b => `<i class="bs-spine${b.id === binders.current ? ' on' : ''}" style="--bh:${binderHue(b.id)}"></i>`).join('');
  return `<button type="button" class="bs-current" data-action="binder-menu" aria-haspopup="listbox" aria-expanded="${open}" title="Your binders" aria-label="Your binders: ${esc(currentBinderName())}">
      <span class="bs-shelf" aria-hidden="true">${spines}${binders.list.length > 9 ? '<i class="bs-more">+</i>' : ''}</span>
      <span class="bs-name">${esc(currentBinderName())}</span><span class="bs-caret" aria-hidden="true">▾</span></button>
    <div class="bs-menu glass" role="listbox" aria-label="Binders"${open ? '' : ' hidden'}>
      <div class="bs-head">Your binders <span>${binders.list.length}</span></div>
      <div class="bs-grid">
      ${binders.list.map(b => `<div class="bs-card${b.id === binders.current ? ' on' : ''}" style="--bh:${binderHue(b.id)}">
        <button type="button" class="bs-item${b.id === binders.current ? ' on' : ''}" role="option" aria-selected="${b.id === binders.current}" data-action="switch-binder" data-id="${esc(b.id)}" title="${esc(b.name)}">
          <span class="bs-mini" aria-hidden="true"><i class="bs-ring"></i></span>
          <span class="bs-label">${esc(b.name)}</span></button>
        <span class="bs-tools">
          <button type="button" class="bs-tool" data-action="rename-binder" data-id="${esc(b.id)}" title="Rename" aria-label="Rename ${esc(b.name)}">✎</button>
          ${binders.list.length > 1 ? `<button type="button" class="bs-tool bs-del" data-action="delete-binder" data-id="${esc(b.id)}" title="Delete" aria-label="Delete ${esc(b.name)}">✕</button>` : ''}
        </span>
      </div>`).join('')}
        <button type="button" class="bs-item bs-new" data-action="new-binder" title="Create new binder">
          <span class="bs-mini" aria-hidden="true">+</span><span class="bs-label">Create new binder</span></button>
      </div>
    </div>`;
}

function renderTitle(cur) {
  if (!cur) return '';
  const { total, owned } = pageCounts(cur.page);
  return `<div class="bt-name">${esc(cur.page.title)}</div>
    <div class="bt-meta">${[cur.section.title && esc(cur.section.title), cur.total > 1 && `spread ${cur.s + 1} of ${cur.total}`, `${owned}/${total} owned`].filter(Boolean).join(' · ')}</div>`;
}

function renderIndex(list, dups) {
  const first = {};
  list.forEach((sp, n) => { if (!(sp.page.id in first)) first[sp.page.id] = n; });
  const target = view.target;
  const curPage = list[target]?.page.id;
  let h = `<div class="ix-brand"><span class="ix-logo"></span><span class="ix-bname">${esc(currentBinderName())}</span><span class="ix-count">${list.length * 2} pages</span></div>`;
  if (autofill.running) h += `<div class="ix-progress">Finding real cards… ${autofill.done}/${autofill.total}<div class="bar"><i style="transform:scaleX(${autofill.total ? autofill.done / autofill.total : 0})"></i></div></div>`;
  if (autofill.error) h += `<div class="ix-progress i-error">${esc(autofill.error)}</div>`;
  h += `<nav class="ix-list${editMode ? ' ix-editing' : ''}">`;
  if (!list.length && !editMode) h += '<p class="ix-empty">No sections yet.<br>Press <b>Edit</b> to build this binder\'s index.</p>';
  for (const section of state.sections) {
    if (!editMode && !section.pages.length) continue;
    if (section.title || editMode) {
      h += `<div class="ix-section${section.title ? '' : ' untitled'}" data-group="${esc(section.id)}"${editMode ? ' draggable="true"' : ''}>
        ${editMode ? '<span class="ix-grip" aria-hidden="true" title="Drag to reorder"></span>' : ''}<span class="ix-title">${esc(section.title || 'No title')}</span>${editMode
        ? `<button class="ix-tool" data-action="rename-group" data-group="${esc(section.id)}" title="${section.title ? 'Rename title' : 'Give these sections a title'}" aria-label="Rename title ${esc(section.title)}">✎</button>${section.title
          ? `<button class="ix-tool del" data-action="remove-group" data-group="${esc(section.id)}" title="Remove title (its sections stay)" aria-label="Remove title ${esc(section.title)}">✕</button>` : ''}` : ''}</div>`;
    }
    for (const page of section.pages) {
      const n = first[page.id];
      if (n === undefined) continue;
      const col = pageColor(page);
      const st = editMode ? pageStatus(page, section, dups) : null;
      const spreads = list.filter(x => x.page === page).length;
      const active = page.id === curPage;
      h += `<div class="ix-row ${active ? 'current' : ''}"${editMode ? ` draggable="true" data-page="${esc(page.id)}" data-group="${esc(section.id)}"` : ''}>
        ${editMode ? `<span class="ix-grip" aria-hidden="true" title="Drag to reorder"></span>
          <button class="ix-color${col ? '' : ' plain'}" style="--c:${col || 'transparent'}" data-action="ix-color" data-page="${esc(page.id)}" title="Change colour" aria-label="Colour of ${esc(page.title)}" aria-expanded="${view.colorFor === page.id}"></button>` : ''}
        <button class="ix-item" data-action="turn" data-spread="${n}" ${active ? 'aria-current="page"' : ''}>
          ${col ? `<i class="type-dot" style="--c:${col}"></i>` : '<i class="type-dot plain"></i>'}
          <span class="ix-name">${esc(page.title)}</span>
          <span class="ix-pages">${n * 2 + 1}</span>
          ${st ? `<span class="status s-${st}">${STATUS_ICON[st]}</span>` : ''}
        </button>
        ${editMode ? `<span class="ix-tools">
          <button class="ix-tool" data-action="rename-page" data-page="${esc(page.id)}" title="Rename" aria-label="Rename ${esc(page.title)}">✎</button>
          <button class="ix-tool del" data-action="ix-delete" data-page="${esc(page.id)}" title="Delete" aria-label="Delete ${esc(page.title)}">✕</button></span>` : ''}
        ${editMode && view.colorFor === page.id ? colorPalette(page) : ''}
        ${spreads > 1 ? `<span class="ix-sub">${Array.from({ length: spreads }, (_, k) => `<button class="ix-dot ${active && target === n + k ? 'on' : ''}" data-action="turn" data-spread="${n + k}" aria-label="${esc(page.title)} spread ${k + 1}">${k + 1}</button>`).join('')}</span>` : ''}
      </div>`;
    }
    if (editMode) h += `<button class="ix-add" data-action="add-page" data-group="${esc(section.id)}">+ Add section</button>`;
  }
  if (editMode) h += '<button class="ix-add ix-add-title" data-action="add-group">+ Add title</button>';
  h += '</nav>';
  h += `<div class="ix-foot"><button class="glass-btn small" data-action="overview">Overview</button>${editMode ? '<button class="glass-btn small" data-action="settings">Settings</button>' : ''}</div>`;
  return h;
}

// The little colour picker under a section in the index (edit mode).
function colorPalette(page) {
  const cur = pageColor(page);
  const typeCol = page.type ? typeInfo(page.type)?.color : null;
  return `<div class="ix-palette glass" role="dialog" aria-label="Colour of ${esc(page.title)}">
    <div class="ixp-swatches">${SECTION_COLORS.map(c => `<button class="ixp-sw${c === cur ? ' on' : ''}" style="--c:${c}" data-action="set-page-color" data-page="${esc(page.id)}" data-color="${c}" aria-label="${c}"></button>`).join('')}</div>
    <div class="ixp-row">
      <label class="ixp-custom" title="Any colour"><input type="color" data-page="${esc(page.id)}" value="${cur && /^#[0-9a-f]{6}$/i.test(cur) ? cur : '#5ef2ff'}"><span>Custom…</span></label>
      ${page.color ? `<button class="ixp-reset" data-action="set-page-color" data-page="${esc(page.id)}" data-color="">${typeCol ? 'Type colour' : 'No colour'}</button>` : ''}
    </div>
  </div>`;
}

function renderDrawer(cur, dups) {
  if (!cur) {
    return `<div class="dr-head"><div class="dr-kicker">Editing</div><h2>${esc(currentBinderName())}</h2>
      <div class="muted">This binder has no sections yet. Use <b>+ Add section</b> in the index, then add families or cards to it.</div></div>`;
  }
  const { section, page } = cur;
  const col = pageColor(page);
  const L = layoutOf(page);
  const u = page.families.reduce((n, f) => n + units(f), 0);
  const { total, owned } = pageCounts(page);
  const free = L.custom ? 0 : L.spreads * 2 * BOOK.rows - u;
  return `
    <div class="dr-head">
      <div class="dr-kicker">Editing</div>
      <h2>${col ? `<i class="type-dot" style="--c:${col}"></i>` : ''}${esc(page.title)}</h2>
      <div class="muted">${page.families.length} families · ${L.spreads} spread${L.spreads === 1 ? '' : 's'} · ${owned}/${total} owned${free > 0 && page.families.length ? ` · ${free} empty half-row${free === 1 ? '' : 's'}` : ''}</div>
      <div class="dr-actions">
        <button data-action="add-spread">+ Empty spread</button>
        <button data-action="color-arrange" class="color-btn"><i class="cb-dot" aria-hidden="true"></i>Arrange by color</button>
        ${L.custom ? '<button data-action="reset-layout">Reset arrangement</button>' : ''}
        ${section.kind === 'special' ? '<button data-action="rename-page">Rename</button><button data-action="delete-page" class="danger">Delete page</button>' : ''}
      </div>
    </div>
    ${section.kind === 'type' && L.spreads > 1 ? `<div class="banner">This type uses ${L.spreads} spreads. Move families to the bench to fit it on one.</div>` : ''}
    <section class="dr-sec">
      <h3>Spare sleeves <span class="muted">${L.tray.filter(Boolean).length} of ${L.tray.length} used</span></h3>
      <label class="check tray-shared"><input type="checkbox" data-action="toggle-shared-tray"${sharedTrayOn() ? ' checked' : ''}> Shared by the whole binder</label>
      <div class="tray-wrap${sharedTrayOn() ? ' shared' : ''}">
        <div class="tray-scroll" id="tray-scroll" aria-label="Spare sleeves — scroll for more"><div class="tray-grid">${L.tray.map((k, i) => renderSlot(k, 't:' + i)).join('')}</div></div>
        <i class="tray-glow" aria-hidden="true"></i>
      </div>
      <p class="hint">${sharedTrayOn() ? 'Shared: the same 36 sleeves on every page of this binder. ' : 'These sleeves belong to this double page. '}Six at a time: scroll over the sleeves to see the rest. Drag cards between here and the binder. Click an empty pocket to add any card. Hover a card for ✓ owned and ✕ remove.</p>
    </section>
    <section class="dr-sec">
      <h3>On this page <button class="small" data-action="new-fam" data-list="families">+ Family</button></h3>
      ${page.families.map((f, i) => renderFamilyRow(f, page, section, dups, 'families', i, page.families.length)).join('') || '<p class="muted">No families yet.</p>'}
    </section>
    <section class="dr-sec">
      <h3>Bench <span class="muted">candidates</span> <button class="small" data-action="new-fam" data-list="bench">+ Candidate</button></h3>
      ${page.bench.map((f, i) => renderFamilyRow(f, page, section, dups, 'bench', i, page.bench.length)).join('') || '<p class="muted">Empty.</p>'}
    </section>`;
}

// ---------- layout: fit the book between index and drawer ----------

const narrow = () => window.innerWidth < 1000;
const wide = () => window.innerWidth >= 1280;

function layoutBook(animate = true) {
  const W = window.innerWidth, H = window.innerHeight;
  const app = $('#app');
  app.classList.toggle('narrow', narrow());
  const leftInset = view.open && !narrow() ? 16 + INDEX_W + 12 : 12;
  const rightInset = editMode && wide() ? DRAWER_W + 28 : 12;
  const side = view.open || view.opening ? ARROW_SPACE : 0; // room for the side arrows
  const closed = !view.open && !view.opening;
  const top = closed ? TOP_SPACE_CLOSED : TOP_SPACE, bottom = closed ? BOTTOM_SPACE_CLOSED : BOTTOM_SPACE;
  const scale = clamp(Math.min((W - leftInset - rightInset - 2 * side) / BOOK.w, (H - top - bottom) / BOOK.h), 0.3, 1.5);
  view.scale = scale;
  let dx = (leftInset - rightInset) / 2;
  if (closed) dx -= (BOOK.spine / 2 + BOOK.pageW / 2) * scale; // closed: the cover sits centred
  const dy = (top - bottom) / 2;
  const scaler = $('#book-scaler');
  scaler.classList.toggle('glide', animate && !reduced());
  scaler.style.transform = `translate(-50%, -50%) translate(${dx}px, ${dy}px) scale(${scale})`;
  const root = document.documentElement.style;
  root.setProperty('--left-inset', leftInset + 'px');
  root.setProperty('--right-inset', rightInset + 'px');
  // Arrows: vertically centred on the binder, just outside its left and right edges.
  const cx = W / 2 + dx, cy = H / 2 + dy, half = BOOK.w * scale / 2;
  root.setProperty('--arrow-l', (cx - half - ARROW_SPACE / 2) + 'px');
  root.setProperty('--arrow-r', (cx + half + ARROW_SPACE / 2) + 'px');
  root.setProperty('--arrow-y', cy + 'px');
  // Closed binder: previous / next binder arrows beside the cover.
  const coverX = cx + (BOOK.spine / 2 + BOOK.pageW / 2) * scale, coverHalf = BOOK.pageW * scale / 2;
  root.setProperty('--barrow-l', (coverX - coverHalf - 64) + 'px');
  root.setProperty('--barrow-r', (coverX + coverHalf + 64) + 'px');
}

let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => layoutBook(false), 60);
});

// ---------- opening the binder ----------

async function openBinder() {
  if (view.open || view.opening) return;
  view.opening = true;
  const app = $('#app');
  const cover = $('#cover');
  app.classList.add('opening');
  layoutBook(true);
  const left = $('#pages .page-l');
  if (reduced()) {
    await Promise.all([
      cover.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 350, fill: 'forwards' }).finished,
      left.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 350, fill: 'forwards' }).finished,
    ]);
  } else {
    const r = cover.getBoundingClientRect();
    setTimeout(() => burst(r.left, r.top + r.height / 2, r.height), 260);
    const swing = cover.animate([
      { transform: 'rotateY(0deg)' },
      { transform: 'rotateY(-25deg) translateZ(12px)', offset: 0.2 },
      { transform: 'rotateY(-180deg)' },
    ], { duration: 1400, easing: 'cubic-bezier(.5,.05,.2,1)', fill: 'forwards' });
    cover.querySelector('.front').animate([{ opacity: 1 }, { opacity: 1, offset: 0.45 }, { opacity: 0.85 }], { duration: 1400, fill: 'forwards' });
    left.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 600, delay: 800, easing: EASE, fill: 'forwards' });
    await swing.finished;
    await cover.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 500, easing: EASE, fill: 'forwards' }).finished;
  }
  cover.remove();
  view.open = true;
  view.opening = false;
  app.classList.remove('closed', 'opening');
  app.classList.add('open');
  layoutBook(true);
  render();
}

// The opening in reverse: a cover appears over the left page and swings shut.
async function closeBinder() {
  if (!view.open) return;
  const app = $('#app');
  hideTooltip();
  view.open = false;
  view.closing = true;
  app.classList.remove('open');
  app.classList.add('closing');
  $('#book').insertAdjacentHTML('beforeend', coverHtml());
  const cover = $('#cover');
  const left = $('#pages .page-l');
  layoutBook(true); // glide back to the closed position while the cover swings
  if (reduced()) {
    await Promise.all([cover.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, fill: 'forwards' }).finished,
      left.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: 'forwards' }).finished]);
  } else {
    cover.style.transform = 'rotateY(-180deg)';
    await cover.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: EASE, fill: 'forwards' }).finished;
    left.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 500, delay: 420, easing: EASE, fill: 'forwards' });
    await cover.animate([
      { transform: 'rotateY(-180deg)' },
      { transform: 'rotateY(-25deg) translateZ(12px)', offset: 0.8 },
      { transform: 'rotateY(0deg)' },
    ], { duration: 1150, easing: 'cubic-bezier(.5,.05,.2,1)', fill: 'forwards' }).finished;
  }
  cover.getAnimations().forEach(a => a.cancel());
  cover.style.transform = '';
  left.getAnimations().forEach(a => a.cancel());
  app.classList.remove('closing');
  app.classList.add('closed');
  view.closing = false;
}

let switchingBinder = false;
const binderIndex = id => binders.list.findIndex(b => b.id === id);
// Close the open binder, slide it away (next binder: it leaves to the left and the new one comes
// in from the right; previous: the other way), then open the new one unless `open` is false.
async function switchBinder(id, { open = true } = {}) {
  if (switchingBinder || !binders.list.some(b => b.id === id)) return;
  view.binderMenu = false;
  if (id === binders.current) { render(); return; }
  switchingBinder = true;
  const dir = binderIndex(id) > binderIndex(binders.current) ? 1 : -1;
  const app = $('#app');
  app.classList.add('switching');
  render();
  try {
    hideTooltip();
    if (cardFocus) await closeFocus();
    if (editMode) setEditMode(false);
    while (view.turning || view.opening || view.closing) await new Promise(r => setTimeout(r, 80));
    if (view.open) {
      await closeBinder();
      await new Promise(r => setTimeout(r, reduced() ? 0 : 160)); // settle in the centre for a beat
    }
    const ghost = ghostBinder();
    useBinder(id);
    Object.assign(view, { spread: 0, target: 0, queued: null });
    lastHtml.L = lastHtml.R = null;
    render();
    await slideBinders(ghost, dir);
    if (open) await openBinder();
  } finally {
    switchingBinder = false;
    app.classList.remove('switching');
    render();
  }
  checkNewSets(); // fill the new binder's pockets with cards
}
function stepBinder(d) {
  const next = binders.list[binderIndex(binders.current) + d];
  if (next && !view.open && !view.opening && !view.closing) switchBinder(next.id, { open: false });
}

// A still copy of the closed binder that slides away while the real one comes in with the new binder.
function ghostBinder() {
  const book = $('#book');
  const ghost = book.cloneNode(true);
  ghost.removeAttribute('id');
  ghost.classList.add('book-ghost');
  ghost.setAttribute('aria-hidden', 'true');
  ghost.querySelectorAll('[id]').forEach(el => { el.dataset.ghostId = el.id; });
  const t = getComputedStyle(book).transform;
  ghost.style.transform = t === 'none' ? '' : t;
  ghost.dataset.base = t === 'none' ? '' : t;
  book.after(ghost);
  return ghost;
}

async function slideBinders(ghost, dir) {
  const book = $('#book');
  if (reduced()) {
    await Promise.all([
      ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 240, fill: 'forwards' }).finished,
      book.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, delay: 120, fill: 'backwards' }).finished,
    ]);
    ghost.remove();
    return;
  }
  // Far enough (in the binder's own units) to leave the screen, wherever the binder sits.
  const D = (window.innerWidth * 0.5 + BOOK.pageW * view.scale * 1.2) / view.scale;
  const base = ghost.dataset.base || '';
  const at = (x, z, ry) => `perspective(2200px) translate3d(${x}px, 0, ${z}px) rotateY(${ry}deg)`;
  const out = ghost.animate([
    { transform: `${base} ${at(0, 0, 0)}`, opacity: 1 },
    { transform: `${base} ${at(-dir * D * 0.06, -30, dir * 7)}`, opacity: 1, offset: 0.22 },
    { transform: `${base} ${at(-dir * D, -360, dir * 38)}`, opacity: 0 },
  ], { duration: 760, easing: 'cubic-bezier(.5,.02,.72,.3)', fill: 'forwards' });
  // Added on top of the closed binder's gentle float, so it carries on without a jump.
  const inOpts = { duration: 980, delay: 330, easing: 'cubic-bezier(.16,.84,.3,1)', fill: 'backwards' };
  const inn = book.animate([
    { transform: at(dir * D, -360, dir * 38) },
    { transform: at(dir * D * 0.05, -24, dir * 5), offset: 0.72 },
    { transform: at(0, 0, 0) },
  ], { ...inOpts, composite: 'add' });
  const fade = book.animate([{ opacity: 0 }, { opacity: 1, offset: 0.5 }, { opacity: 1 }], inOpts);
  setTimeout(() => slideSparks(dir), 380);
  await Promise.all([out.finished, inn.finished, fade.finished]);
  ghost.remove();
}

// A few sparks drift off the trailing edge as the binders pass.
function slideSparks(dir) {
  const cover = $('#cover');
  if (!cover) return;
  const r = cover.getBoundingClientRect();
  const fx = $('#fx');
  for (let i = 0; i < 22; i++) {
    const p = document.createElement('i');
    p.className = 'spark' + (i % 3 === 0 ? ' violet' : '');
    const x = window.innerWidth / 2 + dir * (r.width * (0.2 + Math.random() * 0.4));
    p.style.left = x + 'px';
    p.style.top = (r.top + r.height * (0.15 + Math.random() * 0.7)) + 'px';
    fx.appendChild(p);
    const tx = dir * (60 + Math.random() * 200), ty = (Math.random() - 0.5) * 90;
    p.animate([{ transform: 'translate(-50%,-50%) scale(.2)', opacity: 0 },
      { transform: `translate(calc(-50% + ${tx * 0.3}px), calc(-50% + ${ty * 0.3}px)) scale(${0.6 + Math.random()})`, opacity: 0.9, offset: 0.25 },
      { transform: `translate(calc(-50% + ${tx}px), calc(-50% + ${ty}px)) scale(.1)`, opacity: 0 }],
    { duration: 900 + Math.random() * 600, delay: Math.random() * 250, easing: 'cubic-bezier(.15,.7,.3,1)' }).finished.then(() => p.remove());
  }
}

// Delete a binder after asking; the open one is closed and another opened first.
async function deleteBinderFlow(id) {
  const b = binders.list.find(x => x.id === id);
  if (!b || binders.list.length < 2 || switchingBinder) return;
  const cards = id === binders.current ? Object.values(state.pockets || {}).filter(p => p.card).length : null;
  if (!confirm(`Delete the binder "${b.name}"${cards ? ` and its ${cards} cards` : ''}? This can't be undone.`)) return;
  if (id === binders.current) {
    view.binderMenu = false;
    await switchBinder(binders.list.find(x => x.id !== id).id);
  }
  deleteBinder(id);
  render();
}

// Light spilling out of the spine as the cover opens.
function burst(x, y, h) {
  const fx = $('#fx');
  const bloom = document.createElement('i');
  bloom.className = 'bloom';
  bloom.style.left = x + 'px';
  bloom.style.top = y + 'px';
  fx.appendChild(bloom);
  bloom.animate([{ transform: 'translate(-50%,-50%) scale(.2)', opacity: 0 }, { transform: 'translate(-50%,-50%) scale(1)', opacity: 0.9, offset: 0.35 },
    { transform: 'translate(-50%,-50%) scale(1.6)', opacity: 0 }], { duration: 1600, easing: EASE }).finished.then(() => bloom.remove());
  for (let i = 0; i < 46; i++) {
    const p = document.createElement('i');
    p.className = 'spark' + (i % 3 === 0 ? ' violet' : '');
    p.style.left = x + 'px';
    p.style.top = (y + (Math.random() - 0.5) * h * 0.8) + 'px';
    fx.appendChild(p);
    const ang = (Math.random() - 0.5) * Math.PI * 1.1;
    const dist = 120 + Math.random() * 380;
    const tx = Math.cos(ang) * dist * (Math.random() < 0.7 ? 1 : -1), ty = Math.sin(ang) * dist - 60;
    const s = 0.5 + Math.random() * 1.3;
    p.animate([{ transform: 'translate(-50%,-50%) scale(.2)', opacity: 0 },
      { transform: `translate(calc(-50% + ${tx * 0.25}px), calc(-50% + ${ty * 0.25}px)) scale(${s})`, opacity: 1, offset: 0.2 },
      { transform: `translate(calc(-50% + ${tx}px), calc(-50% + ${ty}px)) scale(.1)`, opacity: 0 }],
    { duration: 1100 + Math.random() * 900, delay: Math.random() * 300, easing: 'cubic-bezier(.15,.7,.3,1)' }).finished.then(() => p.remove());
  }
}

// ---------- page turning ----------
//
// view.target is the single source of truth for where the binder is heading. Every request
// (arrows, keys, index, swipe) sets it immediately; the index, title and arrow states read
// it, and finished animations never move it back to an older page.

function turnBy(d) { turnTo(view.target + d); }

function goToPage(id) {
  const n = spreadList().findIndex(x => x.page.id === id);
  if (n >= 0) turnTo(n);
}

async function turnTo(target) {
  const list = spreadList();
  target = clamp(target, 0, list.length - 1);
  if (!view.open) { view.spread = view.target = target; render(); return; }
  view.target = target;
  if (view.turning) { // latest request wins; the turn in progress hurries so the next one follows sooner
    view.queued = target;
    if (!swipe) hurryTurn();
    render();
    return;
  }
  if (target === view.spread) { render(); return; }
  view.turning = true;
  hideTooltip();
  render();
  try {
    if (reduced()) await fadeTurn(list, target);
    else await flipLeaves(list, view.spread, target);
  } catch (e) { console.error(e); }
  finishTurn(list, target);
}

// Called once the pages on screen show spread `landed`. Starts any queued turn straight away,
// without letting the index fall back to the intermediate page.
function finishTurn(list, landed) {
  // Both pages show the landed spread before the leaves go, so a queued turn that starts right
  // away never flashes the page from before.
  lastHtml.L = lastHtml.R = null; // the leaves may have put another page underneath
  setHtml($('#pages .page-l .pf-holder'), 'L', pageFace(list[landed], 'L', landed));
  setHtml($('#pages .page-r .pf-holder'), 'R', pageFace(list[landed], 'R', landed));
  $('#leaves').innerHTML = '';
  turnAnims = [];
  document.querySelectorAll('#pages .under-shade').forEach(el => { el.style.opacity = ''; el.getAnimations().forEach(a => a.cancel()); });
  view.spread = landed;
  view.turning = false;
  currentPage = list[landed].page.id;
  const q = view.queued;
  view.queued = null;
  if (q != null && q !== landed) { turnTo(q); return; }
  view.target = landed;
  render();
}

// Builds the leaf stack for a turn. `target` null means there is no page that way (first/last
// page): a single leaf that can only lift a little and fall back.
function prepareLeaves(list, from, target, fwd, n) {
  const pages = $('#pages');
  if (target != null) {
    // What lies underneath once the leaves have turned.
    if (fwd) pages.querySelector('.page-r .pf-holder').innerHTML = pageFace(list[target], 'R', target);
    else pages.querySelector('.page-l .pf-holder').innerHTML = pageFace(list[target], 'L', target);
  }
  // Leaf i shows spread step(i) on its front and step(i + 1) on its back, so a riffle flashes
  // real pages in between: after leaf i lands, its back and the next leaf's front form spread step(i + 1).
  const step = i => from + Math.round((target - from) * i / n);
  const leaves = [];
  for (let i = 0; i < n; i++) {
    const front = pageFace(list[step(i)], fwd ? 'R' : 'L', step(i));
    const back = target == null ? blankFace(fwd ? 'L' : 'R') : pageFace(list[step(i + 1)], fwd ? 'L' : 'R', step(i + 1));
    leaves.push(`<div class="leaf ${fwd ? 'leaf-fwd' : 'leaf-back'}" style="z-index:${n - i}">
      <div class="face front">${front}<i class="shade"></i></div>
      <div class="face back">${back}<i class="shade"></i></div>
      <i class="edge"></i></div>`);
  }
  const box = $('#leaves');
  box.innerHTML = leaves.join('');
  return [...box.children];
}

// Animations of the turn in progress, so another click can hurry them along.
let turnAnims = [];
function hurryTurn() {
  for (const a of turnAnims) if (a.playState !== 'finished' && a.playbackRate < 2.2) a.updatePlaybackRate(2.2);
}

// One leaf for a single turn; a quick riffle of up to 5 leaves for a jump.
async function flipLeaves(list, from, target) {
  const fwd = target > from;
  const n = Math.min(Math.abs(target - from), 5);
  const pages = $('#pages');
  const leaves = prepareLeaves(list, from, target, fwd, n);
  const dur = n === 1 ? 820 : 520;
  const stagger = n === 1 ? 0 : 95;
  const sign = fwd ? -1 : 1;
  const opts = delay => ({ duration: dur, delay, easing: TURN_EASE, fill: 'both' });
  const all = [];
  const anims = leaves.map((leaf, i) => {
    const delay = i * stagger;
    all.push(leaf.querySelector('.front .shade').animate([{ opacity: 0 }, { opacity: 0.55, offset: 0.5 }, { opacity: 0.55 }], opts(delay)));
    all.push(leaf.querySelector('.back .shade').animate([{ opacity: 0.6 }, { opacity: 0.6, offset: 0.5 }, { opacity: 0 }], opts(delay)));
    all.push(leaf.querySelector('.edge').animate([{ opacity: 0 }, { opacity: 1, offset: 0.45 }, { opacity: 0 }], opts(delay)));
    const a = leaf.animate([
      { transform: 'rotateY(0deg)' },
      { transform: `rotateY(${sign * 90}deg) scale(1.02)`, offset: 0.5 },
      { transform: `rotateY(${sign * 180}deg)` },
    ], opts(delay));
    all.push(a);
    return a;
  });
  // Depth: the page being uncovered starts in the leaf's shadow; the landing side darkens as it arrives.
  const total = dur + stagger * (n - 1);
  all.push(pages.querySelector(fwd ? '.page-r .under-shade' : '.page-l .under-shade')
    .animate([{ opacity: 0.55 }, { opacity: 0 }], { duration: total, easing: TURN_EASE }));
  all.push(pages.querySelector(fwd ? '.page-l .under-shade' : '.page-r .under-shade')
    .animate([{ opacity: 0 }, { opacity: 0, offset: 0.45 }, { opacity: 0.35, offset: 0.8 }, { opacity: 0 }], { duration: total, easing: TURN_EASE }));
  turnAnims = all;
  if (view.queued != null) hurryTurn(); // more clicks already waiting
  // Once past vertical, a leaf belongs to the other stack: bring it to the top. Checked every frame
  // against the animation itself, so it stays right when the turn is hurried.
  const flipped = new Set();
  const restack = () => {
    anims.forEach((a, i) => {
      if (flipped.has(i)) return;
      const t = a.effect.getComputedTiming();
      if (a.playState === 'finished' || (t.progress != null && t.progress >= 0.5 && a.currentTime >= i * stagger)) { leaves[i].style.zIndex = 100 + i; flipped.add(i); }
    });
    if (flipped.size < anims.length && turnAnims === all) requestAnimationFrame(restack);
  };
  requestAnimationFrame(restack);
  await Promise.all(anims.map(a => a.finished));
}

async function fadeTurn(list, target) {
  const pages = $('#pages');
  await pages.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' }).finished;
  pages.querySelector('.page-l .pf-holder').innerHTML = pageFace(list[target], 'L', target);
  pages.querySelector('.page-r .pf-holder').innerHTML = pageFace(list[target], 'R', target);
  await pages.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, fill: 'forwards' }).finished;
}

// ---------- drag / swipe to turn ----------
//
// Press on the binder and drag sideways: the page follows the pointer (the grabbed point tracks the
// cursor as the leaf rotates around the spine). Release past 30% of a page, or with a quick flick,
// to complete the turn; otherwise it springs back. A press that barely moves stays a click.

const SWIPE_START = 8;      // px of sideways movement before a press becomes a swipe
const SWIPE_COMMIT = 0.3;   // fraction of the on-screen page width
const SWIPE_FLICK = 0.45;   // px per ms
let press = null;           // pointer is down, not yet a swipe
let swipe = null;           // active swipe
let swallowClick = false;

function leafLook(angle) {
  const r = angle * Math.PI / 180;
  return {
    front: 0.55 * Math.min(1, angle / 90),
    back: angle <= 90 ? 0.6 : 0.6 * (1 - (angle - 90) / 90),
    edge: Math.sin(r),
    uncover: 0.55 * (1 - angle / 180),
    land: angle > 90 ? 0.35 * Math.sin(r) : 0,
  };
}

function applyLook(s, angle) {
  const look = leafLook(angle);
  s.leaf.style.transform = `rotateY(${s.sign * angle}deg)`;
  s.frontShade.style.opacity = look.front;
  s.backShade.style.opacity = look.back;
  s.edge.style.opacity = look.edge;
  s.uncover.style.opacity = s.ok ? look.uncover : 0;
  s.land.style.opacity = look.land;
}

document.addEventListener('pointerdown', e => {
  if (!view.open || view.opening || editMode || cardFocus || modal || view.turning || swipe) return;
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  if (!e.target.closest('#book') || e.target.closest('button')) return;
  press = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp };
});

document.addEventListener('pointermove', e => {
  if (swipe && e.pointerId === swipe.id) { moveSwipe(e); return; }
  if (!press || e.pointerId !== press.id) return;
  const dx = e.clientX - press.x, dy = e.clientY - press.y;
  if (Math.abs(dx) >= SWIPE_START && Math.abs(dx) > Math.abs(dy) * 1.2) beginSwipe(e, dx);
  else if (Math.abs(dy) > 30) press = null; // a vertical gesture is not a page turn
});

document.addEventListener('pointerup', e => endPointer(e, false));
document.addEventListener('pointercancel', e => endPointer(e, true));

// The release that ends a swipe must not also count as a click on a card.
document.addEventListener('click', e => {
  if (!swallowClick) return;
  swallowClick = false;
  e.stopPropagation();
  e.preventDefault();
}, true);

function beginSwipe(e, dx) {
  const p = press;
  press = null;
  if (view.turning || !view.open) return;
  const list = spreadList();
  const fwd = dx < 0; // right-to-left = next page
  const target = view.spread + (fwd ? 1 : -1);
  const ok = target >= 0 && target < list.length;
  hideTooltip();
  const rect = $('#pages').getBoundingClientRect();
  const scale = rect.width / BOOK.w;
  const pageW = BOOK.pageW * scale;
  const hingeX = rect.left + (BOOK.pageW + BOOK.spine / 2) * scale;
  view.turning = true;
  document.body.classList.add('swiping');
  $('#book').setPointerCapture?.(e.pointerId);
  const s = swipe = {
    id: p.id, x0: p.x, fwd, ok, target, list, pageW, angle: 0, sign: fwd ? -1 : 1,
    // How far from the spine the page was grabbed; clamped so a grab near the spine isn't hypersensitive.
    grab: clamp(Math.abs(p.x - hingeX) / pageW, 0.35, 1),
    samples: [{ x: p.x, t: p.t }],
  };
  if (!reduced()) {
    const [leaf] = prepareLeaves(list, view.spread, ok ? target : null, fwd, 1);
    Object.assign(s, {
      leaf, frontShade: leaf.querySelector('.front .shade'), backShade: leaf.querySelector('.back .shade'), edge: leaf.querySelector('.edge'),
      uncover: $(fwd ? '#pages .page-r .under-shade' : '#pages .page-l .under-shade'),
      land: $(fwd ? '#pages .page-l .under-shade' : '#pages .page-r .under-shade'),
    });
  }
  moveSwipe(e);
}

let swipeRaf = 0;
function moveSwipe(e) {
  const s = swipe;
  const travel = (e.clientX - s.x0) * (s.fwd ? -1 : 1); // positive = moving the way of the turn
  s.travel = travel;
  s.samples.push({ x: e.clientX, t: e.timeStamp });
  if (s.samples.length > 8) s.samples.shift();
  if (!s.ok) {
    // No page that way: rubber-band resistance, the leaf lifts a little and no further.
    s.angle = 24 * (1 - Math.exp(-Math.max(0, travel) / (s.pageW * 0.55)));
  } else {
    const c = clamp(1 - travel / (s.grab * s.pageW), -1, 1);
    s.angle = Math.acos(c) * 180 / Math.PI;
  }
  if (s.leaf && !swipeRaf) swipeRaf = requestAnimationFrame(() => { swipeRaf = 0; if (swipe === s) applyLook(s, s.angle); });
}

async function endPointer(e, cancelled) {
  if (press && e.pointerId === press.id) press = null; // never became a swipe: a normal click follows
  if (!swipe || e.pointerId !== swipe.id) return;
  const s = swipe;
  swipe = null;
  cancelAnimationFrame(swipeRaf);
  swipeRaf = 0;
  document.body.classList.remove('swiping');
  swallowClick = true;
  setTimeout(() => { swallowClick = false; }, 0);
  // Velocity over the last ~100 ms, in the direction of the turn.
  const last = s.samples[s.samples.length - 1];
  const ref = s.samples.find(p => last.t - p.t <= 100) || s.samples[0];
  const v = last.t > ref.t ? ((last.x - ref.x) / (last.t - ref.t)) * (s.fwd ? -1 : 1) : 0;
  const commit = !cancelled && s.ok && s.travel > 0 && (s.travel > SWIPE_COMMIT * s.pageW || v > SWIPE_FLICK);
  if (commit && view.queued == null) { view.target = s.target; render(); }
  if (!s.leaf) { // reduced motion: no live leaf, just fade if it's a turn
    view.turning = false;
    if (commit) { view.target = view.spread; turnTo(s.target); } else finishTurn(s.list, view.spread);
    return;
  }
  await settleLeaf(s, commit);
  finishTurn(s.list, commit ? s.target : view.spread);
}

// From wherever the drag left it: finish the turn, or spring back with a touch of overshoot.
async function settleLeaf(s, commit) {
  applyLook(s, s.angle);
  const to = commit ? 180 : 0;
  const remaining = Math.abs(to - s.angle) / 180;
  const duration = commit ? clamp(240 + 560 * remaining, 280, 760) : clamp(260 + 420 * remaining, 300, 620);
  const easing = commit ? 'cubic-bezier(.2,.75,.25,1)' : 'cubic-bezier(.3,1.35,.5,1)';
  const a = leafLook(s.angle), b = leafLook(to);
  const opts = { duration, easing, fill: 'forwards' };
  const fade = (el, from, end) => el.animate([{ opacity: from }, { opacity: end }], { duration, easing: 'cubic-bezier(.2,.75,.25,1)', fill: 'forwards' });
  fade(s.frontShade, a.front, b.front);
  fade(s.backShade, a.back, b.back);
  fade(s.edge, a.edge, 0);
  fade(s.uncover, s.ok ? a.uncover : 0, 0);
  fade(s.land, a.land, 0);
  await s.leaf.animate([{ transform: `rotateY(${s.sign * s.angle}deg)` }, { transform: `rotateY(${s.sign * to}deg)` }], opts).finished;
}

// ---------- edit mode ----------

function setEditMode(on) {
  editMode = on;
  document.body.classList.toggle('editing', on);
  const btn = $('#edit-toggle');
  btn.setAttribute('aria-pressed', String(on));
  btn.querySelector('.et-label').textContent = on ? 'Done' : 'Edit';
  btn.querySelector('.et-icon').textContent = on ? '✓' : '✎';
  hideTooltip();
  layoutBook(true);
}

// ---------- light / dark theme ----------

const currentTheme = () => document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
const themeLabel = () => currentTheme() === 'light' ? 'Switch to dark theme' : 'Switch to light theme';

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem('binder-theme', theme);
  $('#theme-toggle')?.setAttribute('aria-label', themeLabel());
}

// The new theme spreads out in a circle from the toggle button.
function switchTheme(btn) {
  const next = currentTheme() === 'light' ? 'dark' : 'light';
  if (!document.startViewTransition || reduced()) { setTheme(next); return; }
  hideTooltip();
  const r = btn.getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const vt = document.startViewTransition(() => setTheme(next));
  vt.ready.then(() => {
    document.documentElement.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
      { duration: 750, easing: EASE, pseudoElement: '::view-transition-new(root)' });
  }).catch(() => {});
}

// ---------- hover tooltip with prices ----------

// Prices come from prices.js, written by the "update-card-prices" Claude Code skill (Cardmarket
// trend, EUR, raw). Nothing is fetched on hover. Missing prices show "— no data", never a guess.
const PRICE_LANGS = [
  { id: 'en', label: 'English', flag: '<svg viewBox="0 0 60 30"><rect width="60" height="30" fill="#012169"/><path d="M0,0 60,30M60,0 0,30" stroke="#fff" stroke-width="6"/><path d="M0,0 60,30M60,0 0,30" stroke="#C8102E" stroke-width="2.4"/><path d="M30,0v30M0,15h60" stroke="#fff" stroke-width="10"/><path d="M30,0v30M0,15h60" stroke="#C8102E" stroke-width="6"/></svg>' },
  { id: 'ja', label: 'Japanese', flag: '<svg viewBox="0 0 30 20"><rect width="30" height="20" fill="#fff"/><circle cx="15" cy="10" r="6" fill="#BC002D"/></svg>' },
  { id: 'zh', label: 'Chinese', flag: '<svg viewBox="0 0 30 20"><rect width="30" height="20" fill="#DE2910"/><polygon fill="#FFDE00" points="5,1.6 5.9,4.2 8.6,4.2 6.4,5.8 7.2,8.4 5,6.8 2.8,8.4 3.6,5.8 1.4,4.2 4.1,4.2"/></svg>' },
  { id: 'es', label: 'Spanish', flag: '<svg viewBox="0 0 30 20"><rect width="30" height="20" fill="#AA151B"/><rect y="5" width="30" height="10" fill="#F1BF00"/></svg>' },
];
const PRICE_DATA = typeof CARD_PRICES !== 'undefined' ? CARD_PRICES : null;
const eurFmt = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' });
function agoText(date) {
  const days = Math.max(0, Math.floor((Date.now() - Date.parse(date)) / 86400000));
  return days === 0 ? 'updated today' : days === 1 ? 'updated yesterday' : `updated ${days} days ago`;
}

// One row per language: { value, note, old, approx, link, site }.
// Links open the card's listing filtered to that language where the site allows it
// (Cardmarket language ids: 1 English, 4 Spanish, 7 Japanese). Chinese: PriceCharting search, no price.
const CM_PRODUCT = (id, lang) => `https://www.cardmarket.com/en/Pokemon/Products?idProduct=${id}&language=${lang}`;
function pricesFor(card) {
  const meta = PRICE_DATA?.meta;
  const e = card && PRICE_DATA?.cards[card.id];
  const fresh = meta?.priceDate;
  const row = (lang, extra) => ({ ...lang, value: null, note: 'no data', ...extra });
  return PRICE_LANGS.map(lang => {
    if (lang.id === 'zh') {
      return row(lang, card?.name ? { site: 'PriceCharting', link: `https://www.pricecharting.com/search-products?type=prices&q=${encodeURIComponent(card.name + ' chinese')}` } : {});
    }
    if (!e) return row(lang);
    if (lang.id === 'en') {
      const link = e.p ? { site: 'Cardmarket', link: CM_PRODUCT(e.p, 1) } : {};
      return e.en !== undefined
        ? row(lang, { value: e.en, date: e.enD || fresh, old: !!e.enD, approx: e.ord ? 'Matched to this print by Cardmarket product order' : '', ...link })
        : row(lang, link);
    }
    if (lang.id === 'ja') {
      const link = e.jp ? { site: 'Cardmarket', link: CM_PRODUCT(e.jp, 7) } : {};
      return e.ja !== undefined
        ? row(lang, { value: e.ja, date: e.jaD || fresh, old: !!e.jaD, approx: e.jx ? `Japanese print ${e.jid} matched by artwork (rarity or HP differ)` : '', title: `Japanese print ${e.jid}`, ...link })
        : row(lang, link);
    }
    if (lang.id === 'es' && e.es && e.p) return row(lang, { note: 'no Spanish-only price', site: 'Cardmarket', link: CM_PRODUCT(e.p, 4) });
    return row(lang);
  });
}

function priceRows(key, card) {
  if (!PRICE_DATA) {
    return '<div class="prices"><div class="price-src">No price data yet. Ask Claude to “update card prices”.</div></div>';
  }
  if (!card) return '<div class="prices"><div class="price-src">Pick a card for this pocket to see its prices.</div></div>';
  const rows = pricesFor(card).map(r => {
    const link = r.link ? ` · <a href="${esc(r.link)}" target="_blank" rel="noopener" title="Open on ${r.site}, ${r.label} copies">${r.site} ↗</a>` : '';
    const value = r.value !== null
      ? `<b${r.approx ? ` class="approx" title="${esc(r.approx)}"` : ''}>${r.approx ? '≈ ' : ''}${eurFmt.format(r.value)}</b>
         <small class="${r.old ? 'old' : ''}">${r.old ? 'old · ' : ''}${agoText(r.date)}${link}</small>`
      : `<b class="nd">—</b><small>${esc(r.note)}${link}</small>`;
    return `<div class="price"${r.title ? ` title="${esc(r.title)}"` : ''}><span class="flag" title="${r.label}">${r.flag}</span><span class="pl">${r.label}</span><span class="pv">${value}</span></div>`;
  }).join('');
  return `<div class="prices">${rows}<div class="price-src">Cardmarket trend · EUR · raw · all languages pooled per print</div></div>`;
}

function pocketInfo(key) {
  const parts = pocketParts(key);
  if (!parts) return null;
  const pk = state.pockets[key] || {};
  const name = parts.fam ? displayName(parts.card) : pk.card?.name || 'Extra card';
  const sub = pk.card ? [pk.card.name !== name ? pk.card.name : null, pk.card.set, pk.card.rarity].filter(Boolean).join(' · ') : parts.fam ? 'Artwork only, no card picked' : '';
  return { parts, pk, name, sub, family: parts.fam?.name || 'Extra card' };
}

let tipTimer = null, tipFor = null, tipHide = null;
// The tooltip stays open while the pointer travels from the card into it (to click a price link).
const scheduleTipHide = () => { clearTimeout(tipHide); tipHide = setTimeout(hideTooltip, 220); };
document.addEventListener('pointerover', e => {
  if (e.target.closest?.('#tooltip')) { clearTimeout(tipHide); return; }
  const p = e.target.closest?.('#pages .pocket[data-key]'); // not the spare sleeves
  if (p && p === tipFor) { clearTimeout(tipHide); return; }
  if (!p || view.turning || dragFrom || cardFocus || e.pointerType === 'touch') return;
  tipFor = p;
  clearTimeout(tipTimer);
  tipTimer = setTimeout(() => showTooltip(p), 260);
});
document.addEventListener('pointerout', e => {
  if (!tipFor) return;
  const to = e.relatedTarget;
  if (to && (tipFor.contains(to) || to.closest?.('#tooltip'))) return;
  if (e.target.closest?.('.pocket') !== tipFor && !e.target.closest?.('#tooltip')) return;
  scheduleTipHide();
});
document.addEventListener('pointerdown', e => { if (!e.target.closest?.('#tooltip')) hideTooltip(); }, true);

function showTooltip(p) {
  if (!document.body.contains(p)) return;
  const info = pocketInfo(p.dataset.key);
  if (!info) return;
  const tip = $('#tooltip');
  tip.innerHTML = `<div class="tt-name">${esc(info.name)}</div>${info.sub ? `<div class="tt-sub">${esc(info.sub)}</div>` : ''}${priceRows(p.dataset.key, info.pk.card)}`;
  const r = p.getBoundingClientRect();
  const below = r.top < 190;
  tip.style.left = clamp(r.left + r.width / 2, 130, window.innerWidth - 130) + 'px';
  tip.style.top = (below ? r.bottom + 10 : r.top - 10) + 'px';
  tip.classList.toggle('below', below);
  tip.classList.add('show');
}
function hideTooltip() {
  clearTimeout(tipTimer);
  clearTimeout(tipHide);
  tipFor = null;
  $('#tooltip')?.classList.remove('show');
}

// ---------- card focus view ----------

let cardFocus = null; // { list, i } while a card is shown large

function focusList() {
  const out = [];
  spreadList().forEach((sp, n) => {
    for (const side of ['L', 'R']) {
      for (let r = 0; r < BOOK.rows; r++) {
        for (let c = 0; c < BOOK.cols; c++) {
          const i = sp.s * 2 * BOOK.cols * BOOK.rows + r * 2 * BOOK.cols + (side === 'L' ? c : c + BOOK.cols);
          const key = sp.slots[i];
          if (key && pocketParts(key)) out.push({ key, spread: n, slot: 's:' + i });
        }
      }
    }
  });
  return out;
}

// A database result in the big view: no pocket, just the card.
function dbFocusInfo(r) {
  const card = { id: r.id, img: r.image || null, name: r.name, set: r.set, rarity: r.rarity, tier: r.tier };
  return { card, name: r.name, sub: [r.set, '#' + localNo(r), r.rarity].filter(Boolean).join(' · '), family: 'Card database' };
}

function focusCardHtml(item) {
  if (item.r) {
    const info = dbFocusInfo(item.r);
    const low = scanUrl(info.card, 'low');
    return { info, media: `${low ? `<img class="fc-low" src="${esc(low)}" alt="">` : ''}${scanImg(info.card, 'high', 'big', 'class="fc-high" decoding="async"') || '<div class="noscan big">No scan online yet</div>'}` };
  }
  const info = pocketInfo(item.key);
  const card = info.pk.card;
  const low = card ? scanUrl(card, 'low') : null;
  const art = !card && info.parts.fam ? pokemonNow(cardSpecies(info.parts.card))?.img : null;
  const media = card
    ? `${low ? `<img class="fc-low" src="${esc(low)}" alt="">` : ''}${scanImg(card, 'high', 'big', 'class="fc-high" decoding="async"') || '<div class="noscan big">No scan online yet</div>'}`
    : `<div class="fc-art">${art ? `<img src="${esc(art)}" alt="">` : ''}<span>${esc(info.name)}</span><small>No card picked yet</small></div>`;
  return { media, info };
}

// The sharp scan fades in over the small one once it has loaded (and isn't a card-back stand-in).
function revealHighRes(root) {
  root.querySelectorAll('img.fc-high').forEach(img => {
    const done = () => { if (img.naturalWidth && !isCardBack(img)) img.classList.add('ready'); };
    if (img.complete) done();
    img.addEventListener('load', done);
  });
}

function renderFocusInner(item) {
  const { media, info } = focusCardHtml(item);
  if (item.r) {
    return {
      card: `<div class="fc-tilt"><div class="fc-media">${media}</div><i class="fc-glare"></i></div>`,
      caption: `<div class="fc-name">${esc(info.name)}</div><div class="fc-sub">${esc(info.sub)}</div>
        <div class="fc-family">${esc(info.family)}</div>${priceRows(null, info.card)}`,
    };
  }
  return {
    card: `<div class="fc-tilt"><div class="fc-media">${media}</div><i class="fc-glare"></i></div>`,
    caption: `<div class="fc-name">${esc(info.name)}</div>${info.sub ? `<div class="fc-sub">${esc(info.sub)}</div>` : ''}
      <div class="fc-family">${esc(info.family)}${info.pk.owned ? ' · <span class="owned-pill">✓ Owned</span>' : ''}</div>${priceRows(item.key, info.pk.card)}`,
  };
}

function openFocus(pocketEl) {
  if (cardFocus || view.turning || !view.open) return;
  const list = focusList();
  const i = list.findIndex(x => x.key === pocketEl.dataset.key && x.spread === view.spread);
  if (i < 0) return;
  showFocus({ list, i }, pocketEl, pocketEl.querySelector('.card-face'));
}

// Database menu: the big view steps through the current (filtered) results.
const dbFocusList = () => (modal?.results || []).map((r, i) => ({ r, i }));
function openDbFocus(tile) {
  if (cardFocus) return;
  const list = dbFocusList();
  const i = Number(tile.dataset.i);
  if (!list[i]) return;
  showFocus({ list, i, db: true }, tile, tile.querySelector('.pk-art'));
}

function showFocus(focusState, sourceEl, fromEl) {
  hideTooltip();
  cardFocus = focusState;
  const { list, i } = focusState;
  const { card, caption } = renderFocusInner(list[i]);
  const root = $('#focus-root');
  root.innerHTML = `<div class="focus" role="dialog" aria-modal="true" aria-label="Card view">
    <div class="focus-backdrop" data-focus="close"></div>
    <button class="focus-nav prev glass-btn" data-focus="prev" aria-label="Previous card">‹</button>
    <div class="focus-center"><div class="focus-card">${card}</div><div class="focus-caption glass">${caption}</div></div>
    <button class="focus-nav next glass-btn" data-focus="next" aria-label="Next card">›</button>
    <button class="focus-close glass-btn" data-focus="close" aria-label="Close">✕</button>
  </div>`;
  const cardEl = root.querySelector('.focus-card');
  revealHighRes(cardEl);
  const from = fromEl.getBoundingClientRect();
  const to = cardEl.getBoundingClientRect();
  sourceEl.classList.add('focus-source');
  root.querySelector('.focus-backdrop').animate([{ opacity: 0 }, { opacity: 1 }], { duration: 420, easing: EASE, fill: 'both' });
  for (const el of root.querySelectorAll('.focus-nav, .focus-close, .focus-caption')) {
    el.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 380, delay: 220, easing: EASE, fill: 'both' });
  }
  if (reduced()) cardEl.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 250, fill: 'both' });
  else {
    cardEl.animate([
      { transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})` },
      { transform: 'none' },
    ], { duration: 560, easing: EASE, fill: 'both' });
  }
  root.querySelector('.focus-close').focus({ preventScroll: true });
  bindTilt(cardEl);
}

async function focusStep(d) {
  if (!cardFocus || cardFocus.switching) return;
  const j = cardFocus.i + d;
  const root = $('#focus-root');
  const cardEl = root.querySelector('.focus-card');
  if (cardFocus.db && j >= cardFocus.list.length && modal?.feed && !modal.done) {
    // At the end of what's loaded: fetch the next page of results, then carry on.
    cardFocus.switching = true;
    await loadMoreCards();
    cardFocus.list = dbFocusList();
    cardFocus.switching = false;
  }
  if (j < 0 || j >= cardFocus.list.length) {
    cardEl.animate([{ transform: 'none' }, { transform: `translateX(${d * 14}px)` }, { transform: 'none' }], { duration: 260, easing: EASE });
    return;
  }
  cardFocus.switching = true;
  const item = cardFocus.list[j];
  if (!cardFocus.db && item.spread !== view.spread) turnTo(item.spread); // the binder turns behind the blur
  const caption = root.querySelector('.focus-caption');
  const out = reduced() ? [{ opacity: 1 }, { opacity: 0 }] : [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateX(${-d * 70}px) rotateY(${-d * 12}deg)` }];
  await Promise.all([cardEl.animate(out, { duration: 200, easing: 'ease-in', fill: 'forwards' }).finished,
    caption.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' }).finished]);
  cardFocus.i = j;
  const next = renderFocusInner(item);
  cardEl.innerHTML = next.card;
  caption.innerHTML = next.caption;
  revealHighRes(cardEl);
  const inn = reduced() ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: `translateX(${d * 70}px) rotateY(${d * 12}deg)` }, { opacity: 1, transform: 'none' }];
  cardEl.getAnimations().forEach(a => a.cancel());
  caption.getAnimations().forEach(a => a.cancel());
  await Promise.all([cardEl.animate(inn, { duration: 320, easing: EASE }).finished,
    caption.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300 }).finished]);
  cardFocus.switching = false;
}

async function closeFocus() {
  if (!cardFocus || cardFocus.closing) return;
  cardFocus.closing = true;
  const root = $('#focus-root');
  const cardEl = root.querySelector('.focus-card');
  const item = cardFocus.list[cardFocus.i];
  let target = null, targetFace = null;
  if (cardFocus.db) {
    target = document.querySelector(`#pk-grid .pk-tile[data-i="${item.i}"]`);
    target?.scrollIntoView({ block: 'nearest' });
    targetFace = target?.querySelector('.pk-art');
  } else if (!view.turning && item.spread === view.spread) {
    target = document.querySelector(`#pages .pocket[data-slot="${item.slot}"]`);
    targetFace = target?.querySelector('.card-face');
  }
  const fade = [{ opacity: 1 }, { opacity: 0 }];
  const tasks = [root.querySelector('.focus-backdrop').animate(fade, { duration: 380, easing: EASE, fill: 'forwards' }).finished];
  for (const el of root.querySelectorAll('.focus-nav, .focus-close, .focus-caption')) tasks.push(el.animate(fade, { duration: 180, fill: 'forwards' }).finished);
  cardEl.getAnimations().forEach(a => a.cancel());
  if (targetFace && !reduced()) {
    const to = targetFace.getBoundingClientRect();
    const from = cardEl.getBoundingClientRect();
    tasks.push(cardEl.animate([{ transform: 'none' },
      { transform: `translate(${to.left - from.left}px, ${to.top - from.top}px) scale(${to.width / from.width}, ${to.height / from.height})` }],
    { duration: 480, easing: EASE, fill: 'forwards' }).finished);
  } else {
    tasks.push(cardEl.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.92)' }], { duration: 260, easing: EASE, fill: 'forwards' }).finished);
  }
  await Promise.all(tasks);
  document.querySelectorAll('.focus-source').forEach(el => el.classList.remove('focus-source'));
  root.innerHTML = '';
  const back = target || (cardFocus.db ? null : document.querySelector('#pages .pocket[data-key]'));
  cardFocus = null;
  back?.focus({ preventScroll: true });
}

// Subtle 3D tilt and glare that follow the pointer.
function bindTilt(cardEl) {
  if (reduced()) return;
  let raf = 0, px = 0.5, py = 0.5;
  const apply = () => {
    raf = 0;
    const tilt = cardEl.querySelector('.fc-tilt');
    if (!tilt) return;
    tilt.style.transform = `rotateX(${(0.5 - py) * 12}deg) rotateY(${(px - 0.5) * 16}deg)`;
    tilt.style.setProperty('--mx', (px * 100).toFixed(1) + '%');
    tilt.style.setProperty('--my', (py * 100).toFixed(1) + '%');
  };
  cardEl.addEventListener('pointermove', e => {
    const r = cardEl.getBoundingClientRect();
    px = (e.clientX - r.left) / r.width;
    py = (e.clientY - r.top) / r.height;
    cardEl.classList.add('tilting');
    if (!raf) raf = requestAnimationFrame(apply);
  });
  cardEl.addEventListener('pointerleave', () => {
    cardEl.classList.remove('tilting');
    px = py = 0.5;
    if (!raf) raf = requestAnimationFrame(apply);
  });
}

document.addEventListener('click', e => {
  const el = e.target.closest('[data-focus]');
  if (!el) return;
  e.preventDefault();
  const what = el.dataset.focus;
  if (what === 'close') closeFocus();
  else focusStep(what === 'next' ? 1 : -1);
});

// ---------- keyboard ----------

document.addEventListener('keydown', e => {
  if (e.target.matches?.('input, textarea, select')) return;
  if (cardFocus) {
    if (e.key === 'Escape') { e.preventDefault(); closeFocus(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); focusStep(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); focusStep(-1); }
    return;
  }
  if (modal) return;
  if (!view.open) {
    if ((e.key === 'Enter' || e.key === ' ') && e.target === document.body) { e.preventDefault(); openBinder(); }
    else if (e.key === 'ArrowRight' && !view.opening) { e.preventDefault(); stepBinder(1); }
    else if (e.key === 'ArrowLeft' && !view.opening) { e.preventDefault(); stepBinder(-1); }
    return;
  }
  if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); turnBy(1); }
  else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); turnBy(-1); }
  else if (e.key === 'Home') { e.preventDefault(); turnTo(0); }
  else if (e.key === 'End') { e.preventDefault(); turnTo(Infinity); }
  else if (e.key === 'Enter' && e.target.matches?.('#pages .pocket[data-key]')) { e.preventDefault(); actions.pocket(e.target); render(); }
});

// ---------- index: drag sections to reorder (edit mode) ----------

let ixDrag = null; // { type: 'page' | 'group', id } being dragged; the index isn't re-rendered meanwhile
function ixDropSpot(e) {
  if (ixDrag?.type === 'group') return groupDropSpot(e);
  const row = e.target.closest?.('#index .ix-row[data-page]');
  if (row) {
    const r = row.getBoundingClientRect();
    if (e.clientY < r.top + r.height / 2) return { el: row, cls: 'ix-drop-before', group: row.dataset.group, before: row.dataset.page };
    let next = row.nextElementSibling;
    while (next && !next.matches('.ix-row[data-page], .ix-add, .ix-section')) next = next.nextElementSibling;
    return { el: row, cls: 'ix-drop-after', group: row.dataset.group, before: next?.matches('.ix-row') ? next.dataset.page : null };
  }
  const head = e.target.closest?.('#index .ix-section[data-group]');
  if (head) {
    const g = state.sections.find(x => x.id === head.dataset.group);
    return { el: head, cls: 'ix-drop-after', group: head.dataset.group, before: g?.pages[0]?.id || null };
  }
  const add = e.target.closest?.('#index .ix-add[data-group]');
  if (add) return { el: add, cls: 'ix-drop-before', group: add.dataset.group, before: null };
  return null;
}
// A title (with its sections) goes before another title, after it, or to the end of the index.
function groupDropSpot(e) {
  const after = id => state.sections[state.sections.findIndex(g => g.id === id) + 1]?.id || null;
  const head = e.target.closest?.('#index .ix-section[data-group]');
  if (head) {
    const r = head.getBoundingClientRect();
    return e.clientY < r.top + r.height / 2
      ? { el: head, cls: 'ix-drop-before', before: head.dataset.group }
      : { el: head, cls: 'ix-drop-after', before: after(head.dataset.group) };
  }
  const row = e.target.closest?.('#index .ix-row[data-group], #index .ix-add[data-group]');
  if (row) return { el: row, cls: 'ix-drop-after', before: after(row.dataset.group) };
  const end = e.target.closest?.('#index .ix-add-title');
  if (end) return { el: end, cls: 'ix-drop-before', before: null };
  return null;
}
const clearIxMarks = () => document.querySelectorAll('.ix-drop-before, .ix-drop-after, .ix-dragging').forEach(x => x.classList.remove('ix-drop-before', 'ix-drop-after', 'ix-dragging'));
document.addEventListener('dragstart', e => {
  const row = e.target.closest?.('#index .ix-row[draggable="true"]');
  const head = !row && e.target.closest?.('#index .ix-section[draggable="true"]');
  if ((!row && !head) || !editMode) return;
  ixDrag = row ? { type: 'page', id: row.dataset.page } : { type: 'group', id: head.dataset.group };
  hideTooltip();
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', ixDrag.type + ':' + ixDrag.id);
  const el = row || head;
  requestAnimationFrame(() => el.classList.add('ix-dragging'));
});
document.addEventListener('dragover', e => {
  if (!ixDrag) return;
  const spot = ixDropSpot(e);
  if (!spot) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  if (!spot.el.classList.contains(spot.cls)) {
    document.querySelectorAll('.ix-drop-before, .ix-drop-after').forEach(x => x.classList.remove('ix-drop-before', 'ix-drop-after'));
    spot.el.classList.add(spot.cls);
  }
});
document.addEventListener('drop', e => {
  if (!ixDrag) return;
  const spot = ixDropSpot(e);
  e.preventDefault();
  const drag = ixDrag;
  ixDrag = null;
  clearIxMarks();
  if (spot && spot.before !== drag.id) {
    if (drag.type === 'group') moveGroup(drag.id, spot.before);
    else moveSection(drag.id, spot.group, spot.before);
  }
  render();
});
document.addEventListener('dragend', () => {
  if (!ixDrag) return;
  ixDrag = null;
  clearIxMarks();
  render();
});

function setPageColor(id, color) {
  const found = findPage(id);
  if (!found) return;
  if (color) found.page.color = color;
  else delete found.page.color;
  view.colorFor = null;
  lastHtml.L = lastHtml.R = null;
  save();
}
// "Custom…" colour: the browser's colour picker.
document.addEventListener('change', e => {
  if (!e.target.matches?.('.ix-palette input[type="color"]')) return;
  setPageColor(e.target.dataset.page, e.target.value);
  render();
});
document.addEventListener('click', e => {
  if (view.colorFor && !e.target.closest('.ix-palette, .ix-color')) { view.colorFor = null; render(); }
}, true);

// Capture phase: runs before the click re-renders the selector (which would detach the target).
document.addEventListener('click', e => {
  if (view.binderMenu && !e.target.closest('#binder-switch')) { view.binderMenu = false; render(); }
}, true);

// ---------- actions used by the view ----------

Object.assign(actions, {
  'open-binder': () => openBinder(),
  turn: el => turnTo(Number(el.dataset.spread)),
  'turn-prev': () => turnBy(-1),
  'turn-next': () => turnBy(1),
  'toggle-edit': () => setEditMode(!editMode),
  'toggle-theme': el => switchTheme(el),
  'toggle-index': () => { view.indexOpen = !view.indexOpen; $('#app').classList.toggle('index-open', view.indexOpen); },
  overview: () => { modal = { kind: 'overview' }; },
  'db-card': el => openDbFocus(el),
  'binder-menu': () => { view.binderMenu = !view.binderMenu; },
  'ix-color': el => {
    view.colorFor = view.colorFor === el.dataset.page ? null : el.dataset.page;
    if (view.colorFor) setTimeout(() => $('#index .ix-palette')?.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' }), 0);
  },
  'set-page-color': el => setPageColor(el.dataset.page, el.dataset.color),
  'switch-binder': el => { switchBinder(el.dataset.id); },
  'binder-prev': () => stepBinder(-1),
  'binder-next': () => stepBinder(1),
  'rename-binder': el => {
    const b = binders.list.find(x => x.id === el.dataset.id);
    if (!b) return;
    view.binderMenu = false;
    modal = { kind: 'text', title: 'Rename binder', label: 'Binder name', value: b.name, op: 'rename-binder', id: b.id };
  },
  'delete-binder': el => deleteBinderFlow(el.dataset.id),
  'new-binder': () => { view.binderMenu = false; modal = { kind: 'text', title: 'Create new binder', label: 'Binder name', op: 'new-binder' }; },
  go: el => { modal = null; goToPage(el.dataset.page); },
});

// ---------- ambience: slow drifting motes ----------

function buildMotes() {
  if (reduced()) return;
  const box = document.querySelector('#ambience .motes');
  let html = '';
  for (let i = 0; i < 34; i++) {
    const size = 1 + Math.random() * 2.4;
    html += `<i style="left:${(Math.random() * 100).toFixed(2)}%;top:${(Math.random() * 100).toFixed(2)}%;width:${size.toFixed(1)}px;height:${size.toFixed(1)}px;` +
      `animation-duration:${(18 + Math.random() * 26).toFixed(1)}s;animation-delay:${(-Math.random() * 40).toFixed(1)}s;` +
      `--dx:${((Math.random() - 0.5) * 120).toFixed(0)}px;--dy:${(-60 - Math.random() * 160).toFixed(0)}px;--o:${(0.25 + Math.random() * 0.55).toFixed(2)}"></i>`;
  }
  box.innerHTML = html;
}

// ---------- boot ----------

render();
checkNewSets();
