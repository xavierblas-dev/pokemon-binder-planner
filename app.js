// Pokémon Binder Planner — plain JS, no build step. State lives in localStorage.

const STATE_KEY = 'binder-planner-state-v1';
const CACHE_KEY = 'binder-planner-cache-v1';
const POKEAPI = 'https://pokeapi.co/api/v2';
const TCGDEX = 'https://api.tcgdex.net/v2/en';

// Several binders: a small registry plus one saved plan per binder. The first binder keeps the
// original storage key, so existing plans carry over untouched.
const BINDERS_KEY = 'binder-planner-binders-v1';
let binders = loadJSON(BINDERS_KEY);
if (!binders?.list?.length) binders = { current: 'main', list: [{ id: 'main', name: 'Pokémon Binder' }] };
if (!binders.list.some(b => b.id === binders.current)) binders.current = binders.list[0].id;
const stateKeyFor = id => (id === 'main' ? STATE_KEY : `${STATE_KEY}:${id}`);
function loadBinderState(id) {
  const st = loadJSON(stateKeyFor(id)) || (id === 'main' ? buildSeed() : buildEmptyBinder());
  st.settings ||= { binderPockets: 360, requireMega: true };
  st.settings.tiers ||= ['sar', 'ar', 'fa', 'sp', 'ex', 'rare', 'any'];
  return st;
}
// A new binder: an empty index (you add its sections yourself) and no cards.
function buildEmptyBinder() {
  const st = buildSeed();
  st.sections = [{ id: 'main', title: '', kind: 'special', pages: [] }];
  return st;
}
let state = loadBinderState(binders.current);
let cache = loadJSON(CACHE_KEY) || { pokemon: {}, species: {}, chains: {} };
let currentPage = decodeURIComponent(location.hash.slice(1)) || 'overview';
let modal = null; // { kind, ... }

function loadJSON(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}
function save() { trayMemo = null; placeMemo = null; localStorage.setItem(stateKeyFor(binders.current), JSON.stringify(state)); }
function saveBinders() { localStorage.setItem(BINDERS_KEY, JSON.stringify(binders)); }
const currentBinderName = () => binders.list.find(b => b.id === binders.current)?.name || 'Binder';
function renameBinder(id, name) {
  const b = binders.list.find(x => x.id === id);
  if (b && name) { b.name = name; saveBinders(); }
}
// Remove a binder that is not the open one (book.js switches away first).
function deleteBinder(id) {
  if (id === binders.current || binders.list.length < 2) return;
  binders.list = binders.list.filter(b => b.id !== id);
  saveBinders();
  localStorage.removeItem(stateKeyFor(id));
}

// Switch the data over to another binder (book.js animates around this).
function useBinder(id) {
  save();
  binders.current = id;
  saveBinders();
  state = loadBinderState(id);
  for (const k in valCache) delete valCache[k];
  autoTried.clear();
  if (undo) { clearTimeout(undo.timer); undo = null; }
  modal = null;
  currentPage = state.sections.flatMap(s => s.pages)[0]?.id || 'overview';
}
let cacheTimer = null;
function saveCache() {
  clearTimeout(cacheTimer);
  cacheTimer = setTimeout(() => localStorage.setItem(CACHE_KEY, JSON.stringify(cache)), 500);
}

// ---------- helpers ----------

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cardKey = c => (typeof c === 'string' ? c : c.label);
const cardSpecies = c => (typeof c === 'string' ? c : c.species);
const isMegaName = n => /-mega(-[xyz])?$/.test(n);
const pocketId = (fam, card) => `${fam.id}::${cardKey(card)}`;
const typeInfo = id => TYPES.find(t => t.id === id);
// A section's colour: the one picked in the index, else its type's colour (none for plain sections).
const pageColor = page => page?.color || (page?.type ? typeInfo(page.type)?.color : null) || null;
const SECTION_COLORS = ['#ff5a5f', '#ff8a3d', '#ffc23d', '#f4e04d', '#a3e635', '#3fe0a0', '#2dd4bf', '#5ef2ff',
  '#60a5fa', '#4f7cff', '#818cf8', '#a58bff', '#c084fc', '#f472b6', '#fb7185', '#b08968', '#94a3b8', '#e6eaf2'];

const SPECIAL_NAMES = {
  'nidoran-f': 'Nidoran♀', 'nidoran-m': 'Nidoran♂', 'type-null': 'Type: Null', 'ho-oh': 'Ho-Oh',
  'porygon-z': 'Porygon-Z', 'jangmo-o': 'Jangmo-o', 'hakamo-o': 'Hakamo-o', 'kommo-o': 'Kommo-o',
  'mr-mime': 'Mr. Mime', 'mime-jr': 'Mime Jr.', 'flabebe': 'Flabébé',
  'calyrex-ice': 'Ice Rider Calyrex', 'calyrex-shadow': 'Shadow Rider Calyrex',
  'kyurem-black': 'Black Kyurem', 'kyurem-white': 'White Kyurem',
  'urshifu-single-strike': 'Urshifu (Single Strike)', 'urshifu-rapid-strike': 'Urshifu (Rapid Strike)',
  'meowstic-male': 'Meowstic ♂', 'meowstic-female': 'Meowstic ♀',
  'meowstic-male-mega': 'Mega Meowstic ♂', 'meowstic-female-mega': 'Mega Meowstic ♀',
};
const REGIONS = { galar: 'Galarian', alola: 'Alolan', hisui: 'Hisuian', paldea: 'Paldean' };
const title = s => s.split('-').map(w => w[0].toUpperCase() + w.slice(1)).join(' ').replace(/^Tapu /, 'Tapu ');
const hyphenSpecies = /^(tapu-\w+|wo-chien|chien-pao|ting-lu|chi-yu)$/;

function displayName(card) {
  if (typeof card !== 'string') return card.label;
  if (SPECIAL_NAMES[card]) return SPECIAL_NAMES[card];
  if (hyphenSpecies.test(card)) return title(card).replace(/ /g, '-').replace(/^Tapu-/, 'Tapu ');
  let m = card.match(/^(.*)-mega(?:-([xyz]))?$/);
  if (m) return `Mega ${displayName(m[1])}${m[2] ? ' ' + m[2].toUpperCase() : ''}`;
  m = card.match(/^(.*)-(galar|alola|hisui|paldea)$/);
  if (m) return `${REGIONS[m[2]]} ${displayName(m[1])}`;
  m = card.match(/^(.*)-primal$/);
  if (m) return `Primal ${displayName(m[1])}`;
  m = card.match(/^(.*)-origin$/);
  if (m) return `${displayName(m[1])} (Origin)`;
  return title(card);
}

// ---------- API with cache + concurrency limit ----------

const inflight = {};
let active = 0;
const queue = [];
function limited(fn) {
  return new Promise((resolve, reject) => {
    queue.push({ fn, resolve, reject });
    pump();
  });
}
function pump() {
  while (active < 6 && queue.length) {
    const { fn, resolve, reject } = queue.shift();
    active++;
    fn().then(resolve, reject).finally(() => { active--; pump(); });
  }
}
async function getJSON(url) {
  const r = await limited(() => fetch(url));
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.json();
}
function once(key, fn) {
  if (!inflight[key]) inflight[key] = fn().finally(() => setTimeout(() => delete inflight[key], 0));
  return inflight[key];
}

// Pokémon form → { img, types, species }. Falls back to species default variety, then to base form.
function getPokemon(name) {
  if (cache.pokemon[name]) return Promise.resolve(cache.pokemon[name]);
  return once('p:' + name, async () => {
    let data;
    try {
      data = await getJSON(`${POKEAPI}/pokemon/${name}`);
    } catch {
      try {
        const sp = await getJSON(`${POKEAPI}/pokemon-species/${name}`);
        const def = sp.varieties.find(v => v.is_default) || sp.varieties[0];
        data = await getJSON(def.pokemon.url);
      } catch {
        const base = name.replace(/-(mega(-[xyz])?|galar|alola|hisui|paldea|primal|origin)$/, '');
        if (base !== name) {
          const b = await getPokemon(base);
          cache.pokemon[name] = { ...b, fallback: true };
          saveCache();
          return cache.pokemon[name];
        }
        cache.pokemon[name] = { missing: true, types: [], img: null, species: name };
        saveCache();
        return cache.pokemon[name];
      }
    }
    const art = data.sprites?.other?.['official-artwork']?.front_default || data.sprites?.front_default;
    cache.pokemon[name] = { img: art, types: data.types.map(t => t.type.name), species: data.species.name };
    saveCache();
    return cache.pokemon[name];
  });
}

function getSpecies(name) {
  if (cache.species[name]) return Promise.resolve(cache.species[name]);
  return once('s:' + name, async () => {
    const sp = await getJSON(`${POKEAPI}/pokemon-species/${name}`);
    cache.species[name] = { chain: sp.evolution_chain?.url, legendary: sp.is_legendary, mythical: sp.is_mythical };
    saveCache();
    return cache.species[name];
  });
}

function getChain(url) {
  if (cache.chains[url]) return Promise.resolve(cache.chains[url]);
  return once('c:' + url, async () => {
    const data = await getJSON(url);
    const members = [];
    const walk = (node, d) => {
      members.push({ name: node.species.name, depth: d });
      return Math.max(d, ...node.evolves_to.map(n => walk(n, d + 1)));
    };
    const depth = walk(data.chain, 1);
    cache.chains[url] = { depth, base: data.chain.species.name, members };
    saveCache();
    return cache.chains[url];
  });
}

// ---------- rendering scheduler ----------

let renderQueued = false;
function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    // Re-rendering mid-drag would destroy the card being dragged; try again after the drop.
    if (dragFrom) { setTimeout(scheduleRender, 250); return; }
    render({ keepModal: true });
  });
}
function want(promise) { promise.then(scheduleRender, scheduleRender); }

function pokemonNow(name) {
  const p = cache.pokemon[name];
  if (!p) want(getPokemon(name));
  return p;
}

// ---------- layout ----------

// A spread is 3 rows × 6 pockets (two 3×3 pages). Families of ≤3 cards take half a row
// (one page), families of 4–6 take a full row. Bigger families split into extra rows.
// Each binder has its own grid: `cols` × `rows` pockets per page (3 × 3 unless chosen otherwise).
const GRID_SIZES = [
  { id: '2x2', cols: 2, rows: 2, label: '2 × 2', hint: '4 per page · big cards' },
  { id: '3x3', cols: 3, rows: 3, label: '3 × 3', hint: '9 per page · standard' },
  { id: '3x4', cols: 3, rows: 4, label: '3 × 4', hint: '12 per page · tall' },
  { id: '4x4', cols: 4, rows: 4, label: '4 × 4', hint: '16 per page · compact' },
];
const gridOf = st => ({ cols: st?.settings?.grid?.cols || 3, rows: st?.settings?.grid?.rows || 3 });
const G = () => gridOf(state);
const perSpread = () => 2 * G().cols * G().rows;
// Pockets of one spread in reading order: the left page row by row, then the right page.
function spreadOrder(s) {
  const { cols, rows } = G(), out = [];
  for (const c0 of [0, cols]) for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out.push(s * 2 * cols * rows + r * 2 * cols + c0 + c);
  return out;
}

function chunks(fam) {
  const w = 2 * G().cols, out = [];
  for (let i = 0; i < fam.cards.length; i += w) out.push(fam.cards.slice(i, i + w));
  return out.map((cards, i) => ({ fam, cards, offset: i * w, part: i }));
}

function pack(families) {
  const rows = [];
  for (const fam of families) {
    for (const ch of chunks(fam)) {
      if (ch.cards.length <= G().cols) {
        // Fill the earliest open half-row so short families never strand a gap.
        const open = rows.find(r => r.halves && !r.right);
        if (open) open.right = ch;
        else rows.push({ halves: true, left: ch, right: null });
      } else {
        rows.push({ halves: false, full: ch });
      }
    }
  }
  return rows;
}

function units(fam) { return chunks(fam).reduce((n, ch) => n + (ch.cards.length <= G().cols ? 1 : 2), 0); }

function spreadsOf(page) {
  const rows = pack(page.families);
  const spreads = [];
  const per = G().rows;
  for (let i = 0; i < rows.length; i += per) spreads.push(rows.slice(i, i + per));
  if (!spreads.length) spreads.push([]);
  return spreads;
}

// ---------- validation ----------

const valCache = {};
function validate(fam, page, section) {
  const key = JSON.stringify([fam.cards, page.type, state.settings.requireMega, section.kind]);
  if (valCache[fam.id]?.key === key) return valCache[fam.id].result;
  if (!valCache[fam.id]?.pending || valCache[fam.id].pendingKey !== key) {
    valCache[fam.id] = { ...(valCache[fam.id] || {}), pending: true, pendingKey: key };
    computeValidation(fam, page, section).then(result => {
      valCache[fam.id] = { key, result };
      scheduleRender();
    }).catch(err => {
      valCache[fam.id] = { key, result: { issues: [{ level: 'info', msg: 'Could not check (offline?) ' + err.message }] } };
      scheduleRender();
    });
  }
  return valCache[fam.id]?.result || null;
}

async function computeValidation(fam, page, section) {
  const issues = [];
  const pokes = await Promise.all(fam.cards.map(c => getPokemon(cardSpecies(c))));
  pokes.forEach((p, i) => {
    if (p.missing) issues.push({ level: 'error', msg: `"${cardSpecies(fam.cards[i])}" isn't a known Pokémon name.` });
  });
  if (fam.cards.length > 6) issues.push({ level: 'warn', msg: `${fam.cards.length} cards: needs more than one row.` });

  if (section.kind !== 'type') return { issues };

  const base = pokes.find(p => !p.missing);
  if (!base) return { issues };
  const sp = await getSpecies(base.species);
  const chain = sp.chain ? await getChain(sp.chain) : { depth: 1, base: base.species, members: [{ name: base.species, depth: 1 }] };
  const megasIn = fam.cards.map(cardSpecies).filter(isMegaName);
  const chainNames = new Set(chain.members.map(m => m.name));
  const megasAvail = [...KNOWN_MEGAS].filter(m => chainNames.has(m.replace(/-mega(-[xyz])?$/, '').replace(/-(male|female)$/, '')));

  if (chain.depth === 1) issues.push({ level: 'error', msg: 'Single-stage Pokémon: excluded by the binder rules.' });
  if (chain.depth === 2 && state.settings.requireMega && !megasIn.some(m => KNOWN_MEGAS.has(m))) {
    issues.push({ level: 'error', msg: megasAvail.length
      ? `2-stage family: add the Mega (${megasAvail.map(displayName).join(', ')}) to qualify.`
      : '2-stage family with no official Mega: fails the rule.' });
  }
  megasIn.filter(m => !KNOWN_MEGAS.has(m)).forEach(m => issues.push({ level: 'error', msg: `${displayName(m)} is not an official Mega.` }));
  if (STARTER_BASES.has(chain.base)) issues.push({ level: 'error', msg: 'Starter line: excluded from type pages.' });
  if (sp.legendary || sp.mythical) issues.push({ level: 'error', msg: 'Legendary/Mythical: belongs in its own section.' });

  const types = new Set(pokes.filter(p => !p.fallback).flatMap(p => p.types));
  if (page.type && !types.has(page.type)) issues.push({ level: 'warn', msg: `No card in this family is ${typeInfo(page.type).name}-type.` });

  const have = new Set(pokes.map(p => p.species));
  const missing = chain.members.filter(m => !have.has(m.name)).map(m => displayName(m.name));
  if (missing.length) issues.push({ level: 'info', msg: `Chain also includes: ${missing.join(', ')}.` });
  const missingMegas = megasAvail.filter(m => !megasIn.includes(m));
  if (missingMegas.length && megasIn.length) issues.push({ level: 'info', msg: `Other Megas available: ${missingMegas.map(displayName).join(', ')}.` });

  return { issues, chainBase: chain.base, depth: chain.depth };
}

// Type-page families that share an evolution chain with a family on another type page.
function duplicateIssues() {
  const types = state.sections.find(s => s.kind === 'type');
  if (!types) return {};
  const byBase = {};
  for (const page of types.pages) for (const fam of page.families) {
    const r = valCache[fam.id]?.result;
    if (r?.chainBase) (byBase[r.chainBase] ||= []).push({ fam, page });
  }
  const out = {};
  for (const list of Object.values(byBase)) if (list.length > 1) {
    for (const { fam, page } of list) {
      const others = list.filter(x => x.fam !== fam).map(x => x.page.title);
      out[fam.id] = { level: 'error', msg: `Same family is also on: ${others.join(', ')}.` };
    }
  }
  return out;
}

function familyIssues(fam, page, section, dups) {
  const r = validate(fam, page, section);
  if (!r) return null;
  return dups[fam.id] ? [...r.issues, dups[fam.id]] : r.issues;
}

function worstLevel(issues) {
  if (!issues) return 'pending';
  if (issues.some(i => i.level === 'error')) return 'error';
  if (issues.some(i => i.level === 'warn')) return 'warn';
  return 'ok';
}

function pageStatus(page, section, dups) {
  const levels = page.families.map(f => worstLevel(familyIssues(f, page, section, dups)));
  if (levels.includes('error')) return 'error';
  if (levels.includes('warn')) return 'warn';
  if (levels.includes('pending')) return 'pending';
  return 'ok';
}

// ---------- lookup ----------

function findPage(id) {
  for (const section of state.sections) for (const page of section.pages) if (page.id === id) return { section, page };
  return null;
}
function findFamily(id) {
  for (const section of state.sections) for (const page of section.pages) {
    for (const list of ['families', 'bench']) {
      const i = page[list].findIndex(f => f.id === id);
      if (i >= 0) return { section, page, list, index: i, fam: page[list][i] };
    }
  }
  return null;
}
function pageCounts(page) {
  let total = 0, owned = 0, withCard = 0;
  for (const fam of page.families) for (const c of fam.cards) {
    const pk = state.pockets[pocketId(fam, c)];
    total++;
    if (pk?.owned) owned++;
    if (pk?.card) withCard++;
  }
  return { total, owned, withCard };
}
function newId() { return 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

// ---------- render ----------

const STATUS_ICON = { ok: '✓', warn: '!', error: '✕', pending: '…' };

let notice = null; // { label, timer }: a short message in the toast spot
function notify(label, ms = 6000) {
  if (notice) clearTimeout(notice.timer);
  notice = { label };
  notice.timer = setTimeout(() => { notice = null; render({ keepModal: true }); }, ms);
}

function render({ keepModal = false } = {}) {
  trayMemo = null;
  placeMemo = null;
  const dups = duplicateIssues();
  renderShell(dups); // book.js: index, binder, edit drawer
  if (!keepModal) syncModal();
  const toast = undo ? `<div class="toast">${esc(undo.label)} <button data-action="undo">Undo</button></div>`
    : notice ? `<div class="toast">${esc(notice.label)}</div>` : '';
  const toastRoot = document.getElementById('toast-root');
  if (toastRoot.innerHTML !== toast) toastRoot.innerHTML = toast;
}

function renderNav(dups) {
  let h = `<button class="nav-item ${currentPage === 'overview' ? 'active' : ''}" data-action="go" data-page="overview">Overview</button>`;
  if (autofill.running) h += `<div class="progress">Finding real cards… ${autofill.done}/${autofill.total}<div class="bar"><i style="width:${autofill.total ? 100 * autofill.done / autofill.total : 0}%"></i></div></div>`;
  if (autofill.error) h += `<div class="progress i-error">${esc(autofill.error)}</div>`;
  for (const section of state.sections) {
    h += `<div class="nav-section">${esc(section.title)}</div>`;
    for (const page of section.pages) {
      const st = pageStatus(page, section, dups);
      const t = page.type ? typeInfo(page.type) : null;
      h += `<button class="nav-item ${currentPage === page.id ? 'active' : ''}" data-action="go" data-page="${page.id}">
        ${t ? `<span class="dot" style="background:${t.color}"></span>` : ''}${esc(page.title)}
        <span class="status s-${st}">${STATUS_ICON[st]}</span></button>`;
    }
    if (section.kind === 'special') h += `<button class="nav-item add" data-action="add-page">+ New special page</button>`;
  }
  return h;
}

function renderOverview(dups) {
  let totalPockets = 0, totalOwned = 0, totalSpreads = 0, totalCards = 0;
  let rowsHtml = '';
  for (const section of state.sections) {
    rowsHtml += `<tr class="sec"><td colspan="6">${esc(section.title)}</td></tr>`;
    for (const page of section.pages) {
      const sp = layoutOf(page).spreads;
      const u = page.families.reduce((n, f) => n + units(f), 0);
      const { total, owned, withCard } = pageCounts(page);
      const st = pageStatus(page, section, dups);
      totalPockets += total; totalOwned += owned; totalSpreads += sp; totalCards += withCard;
      rowsHtml += `<tr data-action="go" data-page="${page.id}" class="clickable">
        <td>${esc(page.title)}</td><td>${page.families.length}</td><td>${u}/${sp * 2 * G().rows}</td><td>${sp}</td>
        <td>${owned}/${total}</td><td><span class="status s-${st}">${STATUS_ICON[st]}</span></td></tr>`;
    }
  }
  const spreadsPerBinder = Math.max(1, Math.floor(state.settings.binderPockets / perSpread()));
  const binders = Math.ceil(totalSpreads / spreadsPerBinder);
  const pct = totalPockets ? Math.round(100 * totalOwned / totalPockets) : 0;
  return `
    <div class="modal-head"><h2>Binder overview</h2><span class="spacer"></span><button data-action="close-modal" aria-label="Close">✕</button></div>
    <div class="tiles">
      <div class="tile"><b>${totalOwned}/${totalPockets}</b><span>cards owned (${pct}%)</span></div>
      <div class="tile"><b>${totalCards}/${totalPockets}</b><span>pockets with a real card picked</span></div>
      <div class="tile"><b>${totalSpreads}</b><span>double-page spreads</span></div>
      <div class="tile"><b>${binders}</b><span>binder${binders === 1 ? '' : 's'} of ${state.settings.binderPockets} pockets</span></div>
    </div>
    <p class="hint">"Slots" counts half-rows: one page row holds a family of up to 3 cards, and a family of 4–6 takes a full row across both pages. A spread has 6 half-rows.</p>
    <table class="overview"><thead><tr><th>Page</th><th>Families</th><th>Slots</th><th>Spreads</th><th>Owned</th><th>Rules</th></tr></thead>
    <tbody>${rowsHtml}</tbody></table>`;
}

const tierLabel = id => RARITY_TIERS.find(t => t.id === id)?.label || '';

// ---------- free arrangement (drag & drop) + extra-card tray ----------

// A page's pockets in slot order. Each spread is 18 slots: 3 rows × 6 columns,
// columns 0–2 on the left page and 3–5 on the right page.
const TRAY_SIZE = 36;
const isExtra = key => key.startsWith('x:');

function defaultSlots(page) {
  const slots = [];
  const { cols, rows: nRows } = G();
  for (const rows of spreadsOf(page)) {
    for (let r = 0; r < nRows; r++) {
      const row = rows[r];
      const cells = Array(2 * cols).fill(null);
      if (row?.halves) {
        row.left?.cards.forEach((c, i) => { cells[i] = pocketId(row.left.fam, c); });
        row.right?.cards.forEach((c, i) => { cells[cols + i] = pocketId(row.right.fam, c); });
      } else if (row) {
        row.full.cards.forEach((c, i) => { cells[i] = pocketId(row.full.fam, c); });
      }
      slots.push(...cells);
    }
  }
  return slots;
}

// Until you drag something, a page follows the family order automatically. After that the
// arrangement is stored; cards added to families later go into the first free pocket.
// Spare sleeves are per double page, or (ticked in edit mode) one shared set for the whole binder.
// While shared, a card in the shared sleeves is shown there and nowhere else.
const sharedTrayOn = () => !!state.settings?.sharedTray;
let trayMemo = null;
function sharedTray() {
  if (trayMemo) return trayMemo;
  const famKeys = new Set();
  for (const section of state.sections) for (const page of section.pages) for (const f of page.families) for (const c of f.cards) famKeys.add(pocketId(f, c));
  const out = (state.sharedTray || []).map(k => (k && (isExtra(k) ? state.pockets[k]?.card : famKeys.has(k)) ? k : null));
  while (out.length < TRAY_SIZE) out.push(null);
  return (trayMemo = out);
}

// Where every family card lives. A family card belongs on its own page until it is placed
// somewhere else (dragged, or moved by "Arrange by color"); the first placement found wins.
let placeMemo = null;
function placement() {
  if (placeMemo) return placeMemo;
  const home = new Map(), owner = new Map();
  for (const section of state.sections) for (const page of section.pages) for (const f of page.families) for (const c of f.cards) home.set(pocketId(f, c), page.id);
  if (sharedTrayOn()) for (const k of state.sharedTray || []) if (k && home.has(k) && !owner.has(k)) owner.set(k, '#shared');
  for (const section of state.sections) for (const page of section.pages) {
    if (!page.layout) continue;
    for (const k of [...page.layout.slots, ...page.layout.tray]) if (k && home.has(k) && !owner.has(k)) owner.set(k, page.id);
  }
  return (placeMemo = { home, owner });
}

function layoutOf(page) {
  const per = perSpread();
  const shared = sharedTrayOn() ? sharedTray() : null;
  const { home, owner } = placement();
  const mine = k => (owner.get(k) ?? home.get(k)) === page.id;
  if (!page.layout) {
    const own = Array(TRAY_SIZE).fill(null);
    return { slots: defaultSlots(page).map(k => (k && mine(k) ? k : null)), tray: shared || own, ownTray: own, spreads: spreadsOf(page).length, custom: false };
  }
  const seen = new Set();
  const keep = k => {
    if (!k || seen.has(k)) return null;
    const ok = isExtra(k) ? !!state.pockets[k]?.card : home.has(k) && mine(k);
    if (ok) seen.add(k);
    return ok ? k : null;
  };
  const slots = page.layout.slots.map(keep);
  const ownTray = page.layout.tray.map(keep);
  while (ownTray.length < TRAY_SIZE) ownTray.push(null); // older plans had 6 spare sleeves
  for (const f of page.families) for (const c of f.cards) {
    const k = pocketId(f, c);
    if (seen.has(k) || owner.has(k)) continue; // placed here already, or living elsewhere
    const i = slots.indexOf(null);
    slots[i < 0 ? slots.length : i] = k;
  }
  const last = slots.reduce((m, k, i) => (k ? i : m), -1);
  const spreads = Math.max(1, Math.ceil((last + 1) / per), page.layout.spreads || 0);
  while (slots.length < spreads * per) slots.push(null);
  return { slots, tray: shared || ownTray, ownTray, spreads, custom: true };
}

// Store the page's arrangement. The returned tray is the one on screen (shared or the page's own).
function materialize(page) {
  const { slots, ownTray, spreads } = layoutOf(page);
  page.layout = { slots, tray: ownTray, spreads };
  placeMemo = null;
  if (!sharedTrayOn()) return page.layout;
  state.sharedTray = sharedTray();
  return { slots: page.layout.slots, tray: state.sharedTray, spreads };
}
// Remove a pocket key from every arrangement (page slots, page sleeves, shared sleeves).
function unplace(key) {
  for (const section of state.sections) for (const page of section.pages) {
    if (!page.layout) continue;
    page.layout.slots = page.layout.slots.map(k => (k === key ? null : k));
    page.layout.tray = page.layout.tray.map(k => (k === key ? null : k));
  }
  if (state.sharedTray) state.sharedTray = state.sharedTray.map(k => (k === key ? null : k));
  trayMemo = null;
  placeMemo = null;
}

// Change the grid of the open binder. Hand-arranged pages keep their cards in reading order;
// whatever no longer fits goes onto new double pages of the same section (nothing is removed).
function changeGrid(cols, rows) {
  const g = G();
  if (g.cols === cols && g.rows === rows) return;
  const kept = [];
  for (const section of state.sections) for (const page of section.pages) {
    if (!page.layout) continue;
    const L = layoutOf(page);
    const keys = [];
    for (let sp = 0; sp < L.spreads; sp++) for (const i of spreadOrder(sp)) if (L.slots[i]) keys.push(L.slots[i]);
    kept.push({ page, keys, tray: L.ownTray });
  }
  state.settings.grid = { cols, rows };
  for (const { page, keys, tray } of kept) {
    const per = perSpread();
    const spreads = Math.max(1, Math.ceil(keys.length / per));
    const slots = Array(spreads * per).fill(null);
    const order = Array.from({ length: spreads }, (_, sp) => spreadOrder(sp)).flat();
    keys.forEach((k, j) => { slots[order[j]] = k; });
    page.layout = { slots, tray, spreads };
  }
  placeMemo = null;
  trayMemo = null;
  for (const k in valCache) delete valCache[k];
}

const parseSlot = s => ({ area: s[0] === 't' ? 'tray' : 'slots', i: Number(s.slice(2)) });

// Swap the contents of two pockets (moving into an empty pocket is a swap with nothing).
function moveCard(page, from, to) {
  const L = materialize(page);
  const a = L[from.area][from.i] ?? null;
  L[from.area][from.i] = L[to.area][to.i] ?? null;
  L[to.area][to.i] = a;
}

// Family pocket key "famId::card" → { fam, card }; extra cards have no family.
function pocketParts(key) {
  if (!key || isExtra(key)) return { fam: null, card: null };
  const i = key.indexOf('::');
  const f = findFamily(key.slice(0, i));
  const card = f?.fam.cards.find(c => cardKey(c) === key.slice(i + 2));
  return card === undefined ? null : { fam: f.fam, card };
}

function renderSlot(key, slot) {
  const parts = key && pocketParts(key);
  if (!parts) return `<div class="pocket empty" data-slot="${slot}" data-action="empty-slot" aria-label="Empty pocket"></div>`;
  const { fam, card } = parts;
  const pk = state.pockets[key] || {};
  const species = fam ? cardSpecies(card) : null;
  const p = species ? pokemonNow(species) : null;
  const label = fam ? displayName(card) : pk.card?.name || 'Extra card';
  const tip = pk.card ? `${label} · ${pk.card.name} · ${pk.card.set || pk.card.id}${pk.card.rarity ? ' · ' + pk.card.rarity : ''}` : label;
  const scan = pk.card ? scanUrl(pk.card, 'low') : null;
  const pending = pk.card && !scan;
  const isFirst = fam && cardKey(fam.cards[0]) === cardKey(card);
  return `<div class="pocket ${pk.owned ? 'owned' : ''} ${scan ? 'has-card' : ''} ${pending ? 'pending' : ''}" draggable="false" tabindex="0" data-slot="${slot}" data-action="pocket" data-key="${esc(key)}" aria-label="${esc(tip)}">
    <div class="card-face">
      ${scan ? scanImg(pk.card, 'low', 'pocket', 'loading="lazy" decoding="async" draggable="false"')
        : p?.img ? `<img class="art" loading="lazy" draggable="false" src="${esc(p.img)}" alt="">` : `<div class="noimg">${p?.missing ? '?' : '…'}</div>`}
      ${pk.card ? `<div class="pending-card"><b>${esc(pk.card.name)}</b>${esc(pk.card.set || '')}<br><i>no scan online yet</i></div>` : ''}
      <div class="pname">${esc(label)}</div>
      ${species && isMegaName(species) && !pk.card ? '<span class="badge mega">MEGA</span>' : ''}
      ${pk.card && tierLabel(pk.card.tier) ? `<span class="badge tier t-${pk.card.tier}">${tierLabel(pk.card.tier)}</span>` : ''}
      <i class="holo"></i><i class="shine"></i>
    </div>
    ${isFirst ? `<div class="fam-tag">${esc(fam.name)}</div>` : ''}
    ${fam ? '' : '<div class="fam-tag extra-tag">Extra</div>'}
    <button class="own-toggle ${pk.owned ? 'on' : ''}" data-action="toggle-own" data-key="${esc(key)}" title="${pk.owned ? 'Owned (click to unmark)' : 'Mark as owned'}">✓</button>
    <button class="del-toggle" data-action="delete-card" data-key="${esc(key)}" title="Remove this card">✕</button>
  </div>`;
}

function renderSpread(slots, s, total) {
  const left = [], right = [];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 6; c++) {
      const i = s * perSpread() + r * 6 + c;
      (c < 3 ? left : right).push(renderSlot(slots[i], 's:' + i));
    }
  }
  return `<div class="spread-wrap"><div class="spread-label">Spread ${s + 1}${total > 1 ? ` of ${total}` : ''}</div>
    <div class="spread"><div class="page">${left.join('')}</div><div class="page">${right.join('')}</div></div></div>`;
}

function renderTray(tray) {
  return `<div class="tray">
    <div class="tray-title">Extra cards</div>
    <div class="tray-grid">${tray.map((k, i) => renderSlot(k, 't:' + i)).join('')}</div>
    <p class="tray-hint">Drag cards between here and the binder. Click an empty pocket to add any card.</p>
  </div>`;
}

function renderIssues(issues) {
  if (!issues) return '<div class="issues"><span class="i-pending">Checking…</span></div>';
  if (!issues.length) return '<div class="issues"><span class="i-ok">✓ Meets the rules</span></div>';
  return `<div class="issues">${issues.map(i => `<div class="i-${i.level}">${esc(i.msg)}</div>`).join('')}</div>`;
}

function renderFamilyRow(fam, page, section, dups, list, i, len) {
  const issues = list === 'families' ? familyIssues(fam, page, section, dups) : validate(fam, page, section)?.issues;
  const u = units(fam);
  return `<div class="fam-row">
    <div class="fam-head">
      <span class="status s-${worstLevel(issues)}">${STATUS_ICON[worstLevel(issues)]}</span>
      <b>${esc(fam.name)}</b> <span class="muted">${fam.cards.length} card${fam.cards.length === 1 ? '' : 's'} · ${u === 1 ? 'half row' : u === 2 ? 'full row' : u + ' half-rows'}</span>
      <span class="spacer"></span>
      ${list === 'families' ? `
        <button data-action="move" data-fam="${fam.id}" data-dir="-1" ${i === 0 ? 'disabled' : ''} title="Move up">↑</button>
        <button data-action="move" data-fam="${fam.id}" data-dir="1" ${i === len - 1 ? 'disabled' : ''} title="Move down">↓</button>
        <button data-action="to-bench" data-fam="${fam.id}">Bench</button>` : `
        <button data-action="from-bench" data-fam="${fam.id}">Add to page</button>`}
      <button data-action="edit-fam" data-fam="${fam.id}">Edit</button>
    </div>
    <div class="chips">${fam.cards.map(c => `<span class="chip ${isMegaName(cardSpecies(c)) ? 'mega' : ''}">${esc(displayName(c))}</span>`).join('')}</div>
    ${fam.note ? `<div class="note">${esc(fam.note)}</div>` : ''}
    ${renderIssues(issues)}
  </div>`;
}

function renderPage(dups) {
  const found = findPage(currentPage);
  if (!found) { currentPage = 'overview'; return renderOverview(dups); }
  const { section, page } = found;
  const t = page.type ? typeInfo(page.type) : null;
  const L = layoutOf(page);
  const u = page.families.reduce((n, f) => n + units(f), 0);
  const { total, owned } = pageCounts(page);
  const free = L.custom ? 0 : L.spreads * 2 * G().rows - u;
  return `
    <div class="page-head" style="--accent:${t ? t.color : '#888'}">
      <h1>${t ? `<span class="dot big" style="background:${t.color}"></span>` : ''}${esc(page.title)}</h1>
      <span class="muted">${page.families.length} families · ${L.spreads} spread${L.spreads === 1 ? '' : 's'} · ${owned}/${total} owned${free > 0 && page.families.length ? ` · ${free} empty half-row${free === 1 ? '' : 's'}` : ''}</span>
      <span class="spacer"></span>
      <button data-action="add-spread">+ Empty spread</button>
      ${L.custom ? '<button data-action="reset-layout">Reset arrangement</button>' : ''}
      ${section.kind === 'special' ? `<button data-action="rename-page">Rename</button><button data-action="delete-page" class="danger">Delete page</button>` : ''}
    </div>
    ${section.kind === 'type' && L.spreads > 1 ? `<div class="banner">This type uses ${L.spreads} spreads. Move families to the bench to fit it on one.</div>` : ''}
    <div class="binder-area">
      <div class="spreads">${Array.from({ length: L.spreads }, (_, n) => renderSpread(L.slots, n, L.spreads)).join('')}</div>
      ${renderTray(L.tray)}
    </div>
    <div class="cols">
      <div>
        <h2>On this page <button class="small" data-action="new-fam" data-list="families">+ Family</button></h2>
        ${page.families.map((f, i) => renderFamilyRow(f, page, section, dups, 'families', i, page.families.length)).join('') || '<p class="muted">No families yet.</p>'}
      </div>
      <div>
        <h2>Bench <span class="muted">(candidates, not in the binder)</span> <button class="small" data-action="new-fam" data-list="bench">+ Candidate</button></h2>
        ${page.bench.map((f, i) => renderFamilyRow(f, page, section, dups, 'bench', i, page.bench.length)).join('') || '<p class="muted">Empty.</p>'}
      </div>
    </div>`;
}

// ---------- modals ----------

function renderModalInner() {
  return {
    pocket: renderPocketModal, db: renderPocketModal, family: renderFamilyModal, settings: renderSettingsModal, text: renderTextModal, color: renderColorModal,
    overview: () => renderOverview(duplicateIssues()),
  }[modal.kind]();
}

const isPicker = m => !!m && (m.kind === 'pocket' || m.kind === 'db');

// A dialog's frame (backdrop + window, with their entrance animations) is created once when it
// opens. Later renders only patch its content, so clicking inside never makes it blink.
let shownModal = null, shownModalInner = '';
function syncModal() {
  const root = document.getElementById('modal-root');
  if (!modal) {
    if (shownModal) {
      const closing = shownModal;
      shownModal = null;
      closing._io?.disconnect();
      if (isPicker(closing)) { pq.ctrl?.abort(); clearTimeout(pq.timer); }
      const box = root.querySelector('.modal'), bd = root.querySelector('.backdrop');
      if (closing.kind === 'db' && box && !reduced()) {
        // The Database menu leaves the way it arrived.
        root.style.pointerEvents = 'none';
        Promise.all([
          box.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(14px) scale(.985)' }], { duration: 260, easing: 'ease-in', fill: 'forwards' }).finished,
          bd.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: 'forwards' }).finished,
        ]).then(() => { if (!shownModal) root.innerHTML = ''; root.style.pointerEvents = ''; });
      } else root.innerHTML = '';
    }
    return;
  }
  if (modal !== shownModal) {
    const inner = renderModalInner();
    root.style.pointerEvents = '';
    root.innerHTML = `<div class="backdrop${isPicker(modal) ? ' picker-backdrop' : ''}" data-action="close-modal">
      <div class="modal${isPicker(modal) ? ' picker' : ''}${modal.kind === 'db' ? ' db' : ''}" data-stop>${inner}</div></div>`;
    shownModal = modal;
    shownModalInner = inner;
    if (isPicker(modal)) {
      ac.open = false; ac.items = []; ac.active = -1;
      loadNameIndex().catch(() => {});
      mountPicker(modal);
      document.getElementById('pk-q')?.focus({ preventScroll: true });
    } else {
      // the autofocus attribute only works once per page load, so focus by hand
      const first = root.querySelector('[autofocus]');
      first?.focus({ preventScroll: true });
      if (first?.select && first.value) first.select(); // renaming: typing replaces the old name
    }
    return;
  }
  if (isPicker(modal)) { updatePicker(); return; }
  const inner = renderModalInner();
  if (inner !== shownModalInner) {
    shownModalInner = inner;
    root.querySelector('.modal').innerHTML = inner;
  }
}

// ---------- card picker (edit mode: choose the card for a pocket) ----------
//
// The window is built once when it opens; afterwards only its parts are patched (no flicker).
// Cards are fetched from TCGdex with the filters as query parameters, a page at a time:
//   • a set is chosen        → that set (one request), sorted locally
//   • a name/number is typed → the matching cards (one request), sorted locally
//   • only type / rarity     → walk sets newest→oldest (or a server-side name sort), page by page
// Nothing is fetched until a filter is set or something is typed. Requests are debounced,
// cancelled when outdated, cached by URL and time out instead of hanging.

const PICKER_SORTS = [
  { id: 'rarity', label: 'Rarest first', cmp: (a, b) => byPreference(a, b) },
  { id: 'newest', label: 'Newest set', cmp: (a, b) => b.order - a.order || cardNumber(a) - cardNumber(b) },
  { id: 'oldest', label: 'Oldest set', cmp: (a, b) => a.order - b.order || cardNumber(a) - cardNumber(b) },
  { id: 'name', label: 'Name A–Z', cmp: (a, b) => a.name.localeCompare(b.name) || b.order - a.order },
  { id: 'number', label: 'Set & number', cmp: (a, b) => a.set.localeCompare(b.set) || cardNumber(a) - cardNumber(b) },
];
const WALK_SORTS = new Set(['newest', 'oldest', 'name']); // sorts possible without loading everything
const localNo = c => c.id.slice(c.id.lastIndexOf('-') + 1);
const cardNumber = c => { const n = parseInt(localNo(c).replace(/^\D+/, ''), 10); return Number.isFinite(n) ? n : 9999; };
const foldText = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

const CARD_KINDS = [
  { id: 'Grass', label: 'Grass', color: '#5fbd58' }, { id: 'Fire', label: 'Fire', color: '#f0802c' },
  { id: 'Water', label: 'Water', color: '#4a90da' }, { id: 'Lightning', label: 'Lightning', color: '#f4d23c' },
  { id: 'Psychic', label: 'Psychic', color: '#a974bc' }, { id: 'Fighting', label: 'Fighting', color: '#c8692e' },
  { id: 'Darkness', label: 'Darkness', color: '#4c5468' }, { id: 'Metal', label: 'Metal', color: '#8f9cab' },
  { id: 'Fairy', label: 'Fairy', color: '#e895c8' }, { id: 'Dragon', label: 'Dragon', color: '#c6a227' },
  { id: 'Colorless', label: 'Colorless', color: '#cfd4dc' }, { id: 'Trainer', label: 'Trainer', color: '#7b8db3' },
  { id: 'Energy', label: 'Energy', color: '#9b7bff' },
];
const CATEGORY_KINDS = new Set(['Trainer', 'Energy']);
// Rarities with no tier of their own ("Other"), excluding TCG Pocket's diamond/star/crown rarities.
const OTHER_RARITIES = ['Common', 'Uncommon', 'None', 'Promo', 'ACE SPEC Rare', 'Full Art Trainer', 'Futuristic Rare', 'Pikachu Rare', 'RGB Rare'];
const PAGE_SIZE = 48;

// Short labels for the rarity summary ("SAR 4 · AR 6 · SR 12 …"), in display order.
const RARITY_ABBR = [
  ['Special illustration rare', 'SAR'], ['Illustration rare', 'AR'], ['Ultra Rare', 'SR'], ['Shiny Ultra Rare', 'SSR'],
  ['Hyper rare', 'HR'], ['Mega Hyper Rare', 'MHR'], ['Mega Attack Rare', 'MAR'], ['Secret Rare', 'Secret'],
  ['Shiny rare V', 'Shiny V'], ['Shiny rare VMAX', 'Shiny V'], ['Shiny rare', 'Shiny'], ['Radiant Rare', 'Radiant'],
  ['Amazing Rare', 'Amazing'], ['Black White Rare', 'BWR'], ['Rare Holo LV.X', 'LV.X'], ['LEGEND', 'LEGEND'], ['Rare PRIME', 'Prime'],
  ['Classic Collection', 'Classic'], ['RGB Rare', 'RGB'], ['Double rare', 'RR'], ['Holo Rare VSTAR', 'VSTAR'], ['Holo Rare VMAX', 'VMAX'], ['Holo Rare V', 'V'],
  ['Holo Rare', 'Holo'], ['Rare Holo', 'Holo'], ['Rare', 'R'],
];
function summarize(list) {
  const tiers = { all: list.length }, by = new Map();
  for (const c of list) {
    tiers[c.tier] = (tiers[c.tier] || 0) + 1;
    const ab = (RARITY_ABBR.find(([r]) => r === c.rarity) || [c.rarity, null])[1] || 'C/U/other';
    const cur = by.get(ab) || { n: 0, names: new Set() };
    cur.n++;
    cur.names.add(c.rarity || 'Common, Uncommon, Promo or other');
    by.set(ab, cur);
  }
  const order = [...new Set(RARITY_ABBR.map(([, a]) => a)), 'C/U/other'];
  return { tiers, rarities: order.filter(a => by.has(a)).map(a => ({ abbr: a, n: by.get(a).n, title: [...by.get(a).names].join(', ') })) };
}

function pickerDefaults(m) {
  return Object.assign(m, { text: m.query || '', filter: 'all', set: '', sort: m.query ? 'rarity' : 'newest', types: new Set(), results: [], sel: [] });
}
// Multi-select in the card picker: the order of selection is the order of placing.
function togglePick(id) {
  const m = modal;
  if (!m || m.kind !== 'pocket') return;
  const i = m.sel.findIndex(x => x.r.id === id);
  if (i >= 0) m.sel.splice(i, 1);
  else {
    const r = m.results.find(x => x.id === id);
    if (r) m.sel.push({ r });
  }
}
function updateSelection(m) {
  const bar = document.getElementById('pk-selbar');
  if (!bar) return;
  const n = m.sel.length;
  bar.hidden = !n;
  if (n) patchHtml(bar.querySelector('.pk-sel-count'), `<b>${n}</b> selected`);
  document.querySelector('#modal-root .picker')?.classList.toggle('selecting', n > 0);
  const order = new Map(m.sel.map((x, k) => [x.r.id, k + 1]));
  for (const tile of document.querySelectorAll('#pk-grid .pk-tile')) {
    const k = order.get(tile.dataset.id);
    tile.classList.toggle('sel', !!k);
    const badge = tile.querySelector('.pk-sel');
    if (badge && badge.textContent !== (k ? String(k) : '')) badge.textContent = k ? String(k) : '';
    if (badge) badge.setAttribute('aria-pressed', String(!!k));
  }
}
const pickerHasQuery = m => !!(m.text.trim() || m.set || m.filter !== 'all' || m.types.size);
const isWalk = m => { const q = queryOf(m); return !q.name && !q.number && !m.set && !q.set; };

// ---------- understanding the search text ----------
//
// "delta reign kyogre", "Kyogre Delta Reign", "rgb mew", "charizard sar", "kyogre 26", "me06 groudon":
// a set name (or set id), rarity words and a card number are taken out of the text and become
// filters; what is left is the Pokémon / card name.
const RARITY_WORDS = [
  { re: /\b(rgb rare|rgb)\b/, rarities: ['RGB Rare'], label: 'RGB Rare' },
  { re: /\b(special illustration rare|special art rare|sir|sar)\b/, tier: 'sar' },
  { re: /\b(illustration rare|art rare|ir|ar)\b/, tier: 'ar' },
  { re: /\b(hyper rare|hr)\b/, rarities: ['Hyper rare', 'Mega Hyper Rare'], label: 'Hyper rare' },
  { re: /\b(secret rare|secret)\b/, rarities: ['Secret Rare'], label: 'Secret rare' },
  { re: /\b(full art|ultra rare|fa|ur|sr)\b/, tier: 'fa' },
  { re: /\b(promo)\b/, rarities: ['Promo'], label: 'Promo' },
];
let setNameIndex = null; // [{ id, folded name }], longest names first
function setIndex() {
  if (setNameIndex?.n === Object.keys(tcg.sets).length) return setNameIndex.list;
  const list = Object.entries(tcg.sets).filter(([id]) => !POCKET_SET.test(id))
    .map(([id, st]) => ({ id, name: foldText(st.name).replace(/[^a-z0-9.&]+/g, ' ').trim() }))
    .filter(x => x.name).sort((a, b) => b.name.length - a.name.length);
  setNameIndex = { n: Object.keys(tcg.sets).length, list };
  queryMemo.clear(); // earlier readings didn't know these sets yet
  return list;
}
const queryMemo = new Map();
function queryOf(m) {
  const raw = (m.text || '').trim();
  if (m.plain) return { raw, name: raw, number: '', set: '', tier: '', rarities: null, label: raw };
  setIndex();
  if (queryMemo.has(raw)) return queryMemo.get(raw);
  const q = { raw, name: '', number: '', set: '', tier: '', rarities: null, label: raw };
  let t = ' ' + foldText(raw).replace(/[^a-z0-9.&'♀♂-]+/g, ' ').trim() + ' ';
  const words = [];
  for (const r of RARITY_WORDS) {
    const hit = t.match(r.re);
    if (!hit || q.tier || q.rarities) continue;
    t = t.replace(r.re, ' ');
    if (r.tier) q.tier = r.tier; else q.rarities = r.rarities;
    words.push(r.label || tierLabel(r.tier));
  }
  // A set name inside the text (longest match), or a set id such as "me06" / "sv03.5".
  for (const st of setIndex()) {
    const i = t.indexOf(' ' + st.name + ' ');
    if (i < 0) continue;
    const rest = (t.slice(0, i) + ' ' + t.slice(i + st.name.length + 1)).trim();
    // A set name typed on its own ("Deoxys", "Arceus") still searches the name too, as before.
    if (!rest && !q.tier && !q.rarities) break;
    q.set = st.id;
    t = ' ' + rest + ' ';
    break;
  }
  if (!q.set) {
    const tok = t.trim().split(/\s+/).find(w => /\d/.test(w) && tcg.sets[w] && !POCKET_SET.test(w));
    if (tok) { q.set = tok; t = t.replace(' ' + tok + ' ', ' '); }
  }
  const rest = t.trim().split(/\s+/).filter(Boolean);
  // A number next to a name ("kyogre 26", "mew 151" when 151 isn't read as the set).
  const numAt = rest.length > 1 ? rest.findIndex(w => /^\d{1,3}$/.test(w) || (/^[a-z]{1,4}\d{1,3}$/.test(w) && /\d/.test(w) && w.length <= 6 && /^(tg|gg|sv|rc|swsh|sm|xy|bw|h)\d/.test(w))) : -1;
  if (numAt >= 0) q.number = rest.splice(numAt, 1)[0];
  q.name = rest.join(' ');
  if (!q.set && !q.tier && !q.rarities && !q.number) { q.name = raw; } // nothing recognised: the text as typed
  else {
    const nm = q.name ? q.name.replace(/\b\w/g, c => c.toUpperCase()) : '';
    q.label = [nm, q.set && tcg.sets[q.set]?.name, q.number && '#' + q.number, ...words].filter(Boolean).join(' · ');
  }
  if (queryMemo.size > 200) queryMemo.clear();
  queryMemo.set(raw, q);
  return q;
}
// The rarity tier in force: a chip the user picked, else one typed in the search ("sar").
const effFilter = m => (m.filter !== 'all' ? m.filter : queryOf(m).tier || 'all');
const effectiveSort = m => (isWalk(m) && !WALK_SORTS.has(m.sort) ? 'newest' : m.sort);
const looksLikeNumber = t => /^[a-z]{0,4}\d{1,3}$/i.test(t);

function renderPocketModal() {
  // Static frame only; dynamic parts are filled by updatePicker().
  const db = modal.kind === 'db';
  return `
    <div class="pk-top">
      <div class="pk-title"><h2 id="pk-title">${db ? 'Card database' : ''}</h2><span class="muted" id="pk-sub">${db ? 'Every card · view only · click a card to see it large' : ''}</span></div>
      <span class="spacer"></span>
      <button class="pk-close" data-action="close-modal" aria-label="Close">✕</button>
    </div>
    <div class="pk-main">
      ${db ? '' : `<aside class="pk-side">
        <div id="pk-current"></div>
        <label class="check pk-owned" id="pk-owned" hidden><input type="checkbox" data-action="toggle-owned"> I own this card</label>
      </aside>`}
      <section class="pk-content">
        <div class="pk-toolbar">
          <form class="pk-search" data-action="search-cards" role="search">
            <div class="pk-q-wrap">
              <span class="pk-search-icon" aria-hidden="true">⌕</span>
              <input id="pk-q" name="q" autocomplete="off" spellcheck="false" placeholder="Search a Pokémon, card name or number…" aria-label="Search cards"
                role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="pk-ac">
              <div class="pk-ac glass" id="pk-ac" role="listbox" aria-label="Suggestions" hidden></div>
            </div>
            <button type="submit" class="pk-db">Search</button>
          </form>
          <div class="pk-filters">
            <div class="fchips" id="pk-tiers" role="group" aria-label="Rarity">${['all', ...RARITY_TIERS.map(t => t.id)].map(id =>
              `<button type="button" class="fchip" data-action="filter" data-tier="${id}">${id === 'all' ? 'All' : tierLabel(id) || 'Other'} <span class="n"></span></button>`).join('')}</div>
            <label class="pk-select"><span>Set</span><select id="pk-set" data-pk="set"><option value="">All sets</option></select></label>
            <label class="pk-select"><span>Sort</span><select id="pk-sort" data-pk="sort">${PICKER_SORTS.map(s => `<option value="${s.id}">${s.label}</option>`).join('')}</select></label>
            <div class="pk-types" id="pk-types" role="group" aria-label="Card type">
              <span class="pk-types-label">Type</span>
              ${CARD_KINDS.map(k => `<label class="tbox" data-kind="${k.id}" style="--tc:${k.color}">
                <input type="checkbox" data-pk="type" value="${k.id}"><i class="tdot" aria-hidden="true"></i>${k.label}</label>`).join('')}
            </div>
            <span class="spacer"></span>
            <span class="pk-count" id="pk-count" aria-live="polite"></span>
            <button type="button" class="small pk-clear" data-action="pk-clear" id="pk-clear">Clear filters</button>
          </div>
          <div class="pk-summary" id="pk-summary" hidden></div>
        </div>
        <div class="pk-body" id="pk-body">
          <div class="pk-status" id="pk-status"></div>
          <div class="pk-grid" id="pk-grid"></div>
          <div class="pk-empty" id="pk-empty" hidden></div>
          <div class="pk-more" id="pk-more" hidden></div>
        </div>
        ${db ? '' : `<div class="pk-selbar glass" id="pk-selbar" hidden>
          <span class="pk-sel-count"></span>
          <span class="muted">placed in this order, from the sleeve you clicked into the next empty ones</span>
          <span class="spacer"></span>
          <button type="button" class="small" data-action="pk-sel-clear">Clear</button>
          <button type="button" class="pk-add-sel" data-action="pk-add-selected">Add selected</button>
        </div>`}
      </section>
    </div>`;
}

// Set innerHTML only when it actually changed.
function patchHtml(el, html) {
  if (el && el.__html !== html) { el.__html = html; el.innerHTML = html; }
}

function pickerCurrentHtml(fam, card, pk) {
  if (!pk.card) {
    return fam
      ? `<div class="pk-none">No card in this pocket${pk.noAuto ? ' (you chose artwork)' : ''}.<br>Pick one from the list.</div>`
      : '<div class="pk-none">Pick a type, set or rarity, or search a name, then click a card to place it in this pocket.</div>';
  }
  return `<div class="pk-now">
      <div class="pk-now-card">${scanImg(pk.card, 'high', 'big', 'decoding="async"') || '<div class="noscan big">No scan online yet</div>'}</div>
      <div class="pk-now-info">
        <div class="pk-kicker">${pk.card.auto ? 'Picked automatically' : 'Your pick'}</div>
        <b>${esc(pk.card.name)}</b>
        <div class="muted">${esc(pk.card.set || '')} · #${esc(localNo(pk.card))}</div>
        ${pk.card.rarity ? `<span class="t-${pk.card.tier}">${esc(pk.card.rarity)}</span>` : ''}
      </div>
      ${fam ? '<button data-action="clear-card">Show artwork instead</button>' : '<button data-action="remove-extra" class="danger">Remove this card</button>'}
    </div>`;
}

// ---------- fetching ----------

const pq = { cache: new Map(), session: 0, ctrl: null, timer: 0 };

// Raw TCGdex list for one URL; cached (also while in flight), dropped from the cache if it fails.
function fetchCardList(params, signal) {
  const url = `${TCGDEX}/cards?${new URLSearchParams(params)}`;
  if (!pq.cache.has(url)) {
    const p = fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]) }).then(r => {
      if (!r.ok) throw new Error(`TCGdex answered ${r.status}`);
      return r.json();
    });
    pq.cache.set(url, p);
    p.catch(() => pq.cache.delete(url));
  }
  return pq.cache.get(url);
}

// Query parameter sets for the current filters. Pokémon types and Trainer/Energy are different
// fields, so ticking both kinds needs two requests whose results are merged.
function filterParams(m, extra = {}) {
  const base = { ...extra };
  const q = queryOf(m);
  if (q.name) { if (looksLikeNumber(q.name) && !q.number) base.localId = q.name; else base.name = q.name; }
  if (q.number) base.localId = q.number;
  const set = m.set || q.set;
  if (set && !base['set.id']) base['set.id'] = 'eq:' + set;
  const f = effFilter(m);
  if (f !== 'all') {
    const rs = f === 'any' ? OTHER_RARITIES : RARITY_TIERS.find(t => t.id === f).rarities;
    base.rarity = rs.length === 1 ? 'eq:' + rs[0] : rs.join('|');
  } else if (q.rarities) base.rarity = q.rarities.length === 1 ? 'eq:' + q.rarities[0] : q.rarities.join('|');
  const types = [...m.types].filter(k => !CATEGORY_KINDS.has(k));
  const cats = [...m.types].filter(k => CATEGORY_KINDS.has(k));
  const variants = [];
  if (types.length) variants.push({ ...base, types: types.join('|') });
  if (cats.length) variants.push({ ...base, category: cats.join('|') });
  return variants.length ? variants : [base];
}

// TCGdex filters by substring when several values are OR-ed, so check every card exactly here.
function keepCard(m, c) {
  if (!realCard(c)) return false;
  const f = effFilter(m);
  if (f !== 'all' && describe(c).tier !== f) return false;
  const q = queryOf(m);
  const num = q.number || (q.name && looksLikeNumber(q.name) ? q.name : '');
  if (num && cardNumber({ id: c.id }) !== cardNumber({ id: 'x-' + num })) return false;
  if (q.rarities && c.rarity && !q.rarities.includes(c.rarity)) return false;
  return true;
}

async function fetchMerged(m, signal, extra) {
  const lists = await Promise.all(filterParams(m, extra).map(p => fetchCardList(p, signal)));
  const seen = new Set(), out = [];
  // Searched for one exact rarity ("rgb mew"): every result has it, even rarities with no tier of their own.
  const exact = queryOf(m).rarities?.length === 1 && effFilter(m) === 'all' ? queryOf(m).rarities[0] : null;
  for (const c of lists.flat()) {
    if (seen.has(c.id) || !keepCard(m, c)) continue;
    seen.add(c.id);
    const d = describe(c);
    if (exact && !d.rarity) d.rarity = exact;
    out.push(d);
  }
  return out;
}

// A feed hands out cards in pages: next(n) resolves with the next ~n cards.
function listFeed(load) {
  let all = null, pos = 0;
  const f = { done: false, total: null, async next(n) {
    if (!all) { all = await load(); f.total = all.length; }
    const out = all.slice(pos, pos + n);
    pos += out.length;
    f.done = pos >= all.length;
    return out;
  } };
  return f;
}

// Newest→oldest (or oldest→newest), a few sets per request batch; sets that can't contain the
// chosen rarity are skipped.
function walkFeed(m, signal, setIds) {
  let i = 0;
  const buf = [];
  const f = { done: false, total: null, async next(n) {
    const started = performance.now();
    while (buf.length < n && i < setIds.length) {
      const batch = setIds.slice(i, i + 4);
      i += batch.length;
      const lists = await Promise.all(batch.map(id => fetchMerged(m, signal, { 'set.id': 'eq:' + id })));
      for (const l of lists) buf.push(...l.sort((a, b) => cardNumber(a) - cardNumber(b)));
      if (buf.length && performance.now() - started > 900) break; // show what we have; more comes on scroll
    }
    const out = buf.splice(0, n);
    f.done = i >= setIds.length && !buf.length;
    return out;
  } };
  return f;
}

// Server-side name sort with real pagination (for "Name A–Z" without a set or search).
function pagedFeed(m, signal) {
  let page = 1;
  const SIZE = 60;
  const f = { done: false, total: null, async next() {
    const params = filterParams(m, { 'sort:field': 'name', 'sort:order': 'ASC', 'pagination:page': page, 'pagination:itemsPerPage': SIZE });
    const lists = await Promise.all(params.map(p => fetchCardList(p, signal)));
    page++;
    f.done = lists.every(l => l.length < SIZE);
    const seen = new Set();
    return lists.flat().filter(c => !seen.has(c.id) && seen.add(c.id) && keepCard(m, c)).map(describe)
      .sort((a, b) => a.name.localeCompare(b.name));
  } };
  return f;
}

// Up to 3 sets whose name contains the text, most specific first.
function setsNamed(text) {
  const q = foldText(text);
  return Object.entries(tcg.sets).filter(([id, s]) => !POCKET_SET.test(id) && foldText(s.name).includes(q))
    .sort((a, b) => a[1].name.length - b[1].name.length).slice(0, 3).map(([id]) => id);
}

let tierSetsCache = null;
function setsForWalk(m) {
  let ids = Object.entries(tcg.sets).filter(([id]) => !POCKET_SET.test(id)).sort((a, b) => b[1].order - a[1].order).map(([id]) => id);
  const f = effFilter(m);
  if (f !== 'all' && f !== 'any') {
    if (!tierSetsCache) {
      tierSetsCache = {};
      for (const [id, r] of Object.entries(tcg.rarityOf)) (tierSetsCache[r.tier] ||= new Set()).add(setOf(id));
    }
    const has = tierSetsCache[f] || new Set();
    ids = ids.filter(id => has.has(id));
  }
  return effectiveSort(m) === 'oldest' ? ids.reverse() : ids;
}

function makeFeed(m, signal) {
  const sort = effectiveSort(m);
  const cmp = (PICKER_SORTS.find(s => s.id === sort) || PICKER_SORTS[0]).cmp;
  const text = m.text.trim();
  const q = queryOf(m);
  if (m.set || q.set || q.number || (q.name && (q.name.length >= 3 || looksLikeNumber(q.name)))) {
    return listFeed(async () => {
      // Fetched without the rarity chip, so the summary can count every rarity; the chips then
      // filter locally (and instantly).
      const base = { ...m, filter: 'all' };
      // A typed set name ("crown zenith", "legendary") also brings in those sets' cards.
      const named = !m.set && !q.set && !q.tier && !q.rarities && !looksLikeNumber(text) && text.length >= 4 ? setsNamed(text) : [];
      let lists = await Promise.all([fetchMerged(base, signal), ...named.map(id => fetchMerged({ ...base, text: '', set: id }, signal))]);
      // "deoxys rayquaza" might not be "Rayquaza in the Deoxys set" after all: try it as a name.
      if (!lists.flat().length && q.set && !m.set && q.name) {
        lists = [await fetchMerged({ ...base, text: q.raw.replace(/\s+/g, ' '), plain: true }, signal).catch(() => [])];
      }
      const seen = new Set();
      const all = lists.flat().filter(c => !seen.has(c.id) && seen.add(c.id)).sort(cmp);
      m.summary = summarize(all);
      const f = effFilter(m);
      return f === 'all' ? all : all.filter(c => c.tier === f);
    });
  }
  if (sort === 'name' || q.name) return pagedFeed(m, signal);
  return walkFeed(m, signal, setsForWalk(m));
}

// Debounced: typing and fast clicking settle into one request.
function scheduleQuery(delay = 220) {
  clearTimeout(pq.timer);
  if (isPicker(modal)) { modal.pending = true; updatePickerStatus(modal); }
  pq.timer = setTimeout(runQuery, delay);
}

async function runQuery() {
  clearTimeout(pq.timer);
  const m = modal;
  if (!isPicker(m) || !document.getElementById('pk-grid')) return;
  pq.ctrl?.abort();
  const ctrl = pq.ctrl = new AbortController();
  const session = ++pq.session;
  Object.assign(m, { results: [], error: null, pending: false, loading: false, feed: null, done: true, summary: null });
  resetPickerGrid();
  if (!pickerHasQuery(m)) { updatePicker(); return; }
  m.loading = true;
  updatePicker();
  try { await loadTcg(); } catch { /* rarity labels may be missing; cards still load */ }
  if (session !== pq.session) return;
  m.feed = makeFeed(m, ctrl.signal);
  m.done = false;
  m.loading = false;
  await loadMoreCards(session);
}

async function loadMoreCards(session = pq.session) {
  const m = modal;
  const feed = m?.feed;
  if (!feed || feed.busy || m.done || session !== pq.session) return;
  feed.busy = true;
  m.loading = true;
  updatePickerStatus(m);
  try {
    const items = await feed.next(PAGE_SIZE);
    if (session !== pq.session || modal !== m) return; // outdated: a newer query owns the grid
    appendPickerTiles(m, items);
    m.done = feed.done;
  } catch (e) {
    if (session !== pq.session || modal !== m) return;
    if (e.name !== 'AbortError') m.error = e.name === 'TimeoutError' ? 'TCGdex took too long to answer' : e.message;
  } finally {
    feed.busy = false;
    if (session === pq.session && modal === m) {
      m.loading = false;
      updatePicker();
      fillPickerViewport(session);
    }
  }
}

// Keep loading while the "more" marker is on (or near) screen; the observer handles scrolling.
function fillPickerViewport(session) {
  const m = modal, more = document.getElementById('pk-more'), body = document.getElementById('pk-body');
  if (!m || m.done || m.error || !more || !body) return;
  if (more.getBoundingClientRect().top < body.getBoundingClientRect().bottom + 800) setTimeout(() => loadMoreCards(session), 0);
}

// ---------- grid ----------

function resetPickerGrid() {
  const grid = document.getElementById('pk-grid');
  if (grid) grid.innerHTML = '';
  const body = document.getElementById('pk-body');
  if (body) body.scrollTop = 0;
}

const pickerTile = (r, i) => `
    <button type="button" class="pk-tile" data-action="${modal?.kind === 'db' ? 'db-card' : 'pick-card'}" data-id="${esc(r.id)}" data-i="${i}" title="${esc(r.name)} · ${esc(r.set)} #${esc(localNo(r))} · ${esc(r.rarity || 'Common / Uncommon / other')}">
      ${modal?.kind === 'pocket' ? `<span class="pk-sel" role="checkbox" aria-pressed="false" aria-label="Select ${esc(r.name)}" title="Select (to add several at once)" data-action="pk-select" data-id="${esc(r.id)}"></span>` : ''}
      <span class="pk-art">${scanImg({ id: r.id, img: r.image }, 'low', 'small', 'loading="lazy" decoding="async"') || `<span class="noscan"><b>${esc(r.name)}</b>No scan online yet</span>`}</span>
      <span class="pk-cap">
        <span class="pk-name">${esc(r.name)}</span>
        <span class="pk-meta">${tierLabel(r.tier) ? `<b class="t-${r.tier}">${tierLabel(r.tier)}</b>` : ''}<span>${esc(r.set)} · #${esc(localNo(r))}</span></span>
      </span>
    </button>`;

// New pages are appended; existing tiles are never touched.
function appendPickerTiles(m, items) {
  const start = m.results.length;
  m.results.push(...items);
  document.getElementById('pk-grid').insertAdjacentHTML('beforeend', items.map((r, k) => pickerTile(r, start + k)).join(''));
  if (m.kind === 'pocket' && m.sel.length) updateSelection(m);
}

function fillSetOptions(m) {
  const sel = document.getElementById('pk-set');
  if (!sel || sel.options.length > 1 || !Object.keys(tcg.sets).length) return;
  sel.innerHTML = '<option value="">All sets</option>' + Object.entries(tcg.sets).filter(([id]) => !POCKET_SET.test(id))
    .sort((a, b) => b[1].order - a[1].order).map(([id, s]) => `<option value="${esc(id)}">${esc(s.name)}</option>`).join('');
  sel.value = m.set;
}

function updatePickerStatus(m) {
  const count = document.getElementById('pk-count');
  const status = document.getElementById('pk-status');
  const more = document.getElementById('pk-more');
  const empty = document.getElementById('pk-empty');
  if (!count) return;
  const n = m.results.length;
  const busy = m.loading || m.pending;
  const has = pickerHasQuery(m);
  // Exact count when the whole match list is known (set / name search); otherwise "48+" until the end.
  const total = m.feed?.total;
  const shownCount = total != null ? total : n;
  count.innerHTML = !has || (m.error && !n) ? '' : busy && !n ? '<span class="pk-spinner"></span> Loading…'
    : `${shownCount}${total != null || m.done ? '' : '+'} card${shownCount === 1 && (total != null || m.done) ? '' : 's'}${busy ? ' <span class="pk-spinner"></span>' : ''}`;
  patchHtml(status, m.error ? `<span class="i-error">Couldn't load cards (${esc(m.error)}).</span> <button type="button" class="small" data-action="pk-retry">Retry</button>` : '');
  more.hidden = !has || m.done || !!m.error || !n;
  patchHtml(more, m.loading ? '<span class="pk-spinner"></span> Loading more…' : '<button type="button" data-action="pk-more">Load more</button>');
  let emptyHtml = '';
  if (!has) {
    emptyHtml = `<div class="pk-empty-icon">✦</div><b>Pick a type, set or rarity, or search a name</b>
      <span>Filters work on their own. Combine them to narrow it down, e.g. Lightning + AR.</span>
      <div class="row">
        <button type="button" data-action="pk-quick" data-quick="newest-set">Newest set</button>
        <button type="button" data-action="pk-quick" data-quick="sar">Special illustration rares</button>
        <button type="button" data-action="pk-quick" data-quick="ar">Illustration rares</button>
      </div>`;
  } else if (m.done && !n && !busy && !m.error) {
    emptyHtml = `<div class="pk-empty-icon">◌</div><b>No cards found</b><span>No cards match these filters.</span>
      <div class="row"><button type="button" data-action="pk-clear">Clear filters</button></div>`;
  }
  empty.hidden = !emptyHtml;
  if (emptyHtml) patchHtml(empty, emptyHtml);
  document.getElementById('pk-clear').disabled = !has;
  // Rarity summary: only when the whole list for a Pokémon / set is known.
  const sum = document.getElementById('pk-summary');
  const known = m.summary && !busy;
  sum.hidden = !known;
  if (known) {
    const label = m.set ? [tcg.sets[m.set]?.name || m.set, queryOf(m).name].filter(Boolean).join(' · ') : queryOf(m).label;
    patchHtml(sum, `<b>${esc(label)}</b> · ${m.summary.tiers.all} card${m.summary.tiers.all === 1 ? '' : 's'}: `
      + m.summary.rarities.map(r => `<span title="${esc(r.title)}">${esc(r.abbr)} <b>${r.n}</b></span>`).join('<i>·</i>'));
  }
  for (const chip of document.querySelectorAll('#pk-tiers .fchip')) {
    chip.querySelector('.n').textContent = known ? (m.summary.tiers[chip.dataset.tier] || 0) : '';
  }
}

function updatePicker() {
  const m = modal;
  const root = document.querySelector('#modal-root .picker');
  if (!root || !isPicker(m)) return;
  const { fam, card } = pocketParts(m.key) || { fam: null, card: null };
  const pk = (m.key && state.pockets[m.key]) || {};
  if (m.kind === 'pocket') {
    document.getElementById('pk-title').textContent = fam ? displayName(card) : pk.card?.name || 'Add any card';
    document.getElementById('pk-sub').textContent = fam ? fam.name : 'Extra card';
    const owned = document.getElementById('pk-owned');
    owned.hidden = !m.key;
    owned.querySelector('input').checked = !!pk.owned;
    patchHtml(document.getElementById('pk-current'), pickerCurrentHtml(fam, card, pk));
  }
  // Controls mirror the query state.
  const input = document.getElementById('pk-q');
  if (document.activeElement !== input && input.value !== m.text) input.value = m.text;
  fillSetOptions(m);
  const setSel = document.getElementById('pk-set');
  if (setSel.value !== m.set) setSel.value = m.set;
  const sortSel = document.getElementById('pk-sort');
  const walk = isWalk(m);
  for (const o of sortSel.options) o.disabled = walk && !WALK_SORTS.has(o.value);
  sortSel.value = effectiveSort(m);
  for (const chip of document.querySelectorAll('#pk-tiers .fchip')) chip.classList.toggle('on', m.filter === chip.dataset.tier);
  for (const box of document.querySelectorAll('#pk-types .tbox')) {
    const on = m.types.has(box.dataset.kind);
    box.classList.toggle('on', on);
    const cb = box.querySelector('input');
    if (cb.checked !== on) cb.checked = on;
  }
  updatePickerStatus(m);
  const grid = document.getElementById('pk-grid');
  grid.querySelector('.pk-tile.current')?.classList.remove('current');
  if (pk.card) grid.querySelector(`.pk-tile[data-id="${CSS.escape(pk.card.id)}"]`)?.classList.add('current');
  if (m.kind === 'pocket') updateSelection(m);
}

// Called once when the picker window is created.
function mountPicker(m) {
  const body = document.getElementById('pk-body');
  m._io = new IntersectionObserver(entries => {
    if (entries.some(e => e.isIntersecting)) loadMoreCards();
  }, { root: body, rootMargin: '0px 0px 800px 0px' });
  m._io.observe(document.getElementById('pk-more'));
  loadTcg().then(() => { if (modal === m) updatePicker(); }).catch(() => {});
  updatePicker();
  if (pickerHasQuery(m)) runQuery();
}

// Typing and the Set / Sort / Type controls feed the query (debounced).
document.addEventListener('input', e => {
  if (e.target.id !== 'pk-q' || !isPicker(modal)) return;
  modal.text = e.target.value;
  scheduleQuery(380);
});
document.addEventListener('change', e => {
  const which = e.target.dataset?.pk;
  if (!which || !isPicker(modal)) return;
  if (which === 'set') modal.set = e.target.value;
  if (which === 'sort') modal.sort = e.target.value;
  if (which === 'type') {
    modal.types[e.target.checked ? 'add' : 'delete'](e.target.value);
    e.target.closest('.tbox').classList.toggle('on', e.target.checked);
  }
  scheduleQuery(which === 'type' ? 260 : 120);
});

// ---------- picker search autocomplete ----------
//
// Suggests Pokémon (incl. Mega and regional forms) and set names while typing in the picker's
// search bar. ↑/↓ to move, Enter to choose (runs the card search), Tab to complete, Esc to close.

const NAMES_KEY = 'binder-names-v1';
const SPRITE = id => `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${id}.png`;
let nameIndex = null, nameIndexLoading = null;

// Fold for matching, keeping a map from folded positions back to the label (for highlighting).
function foldMap(label) {
  let folded = '';
  const map = [];
  [...label].forEach((ch, i) => {
    const f = foldText(ch);
    for (const c of f) { folded += c; map.push(i); }
  });
  return { folded, map, chars: [...label] };
}

function loadNameIndex() {
  if (nameIndex) return Promise.resolve(nameIndex);
  if (!nameIndexLoading) {
    nameIndexLoading = (async () => {
      let raw = loadJSON(NAMES_KEY);
      if (!raw) {
        const idOf = url => Number(url.split('/').filter(Boolean).pop());
        const [species, pokemon] = await Promise.all([
          getJSON(`${POKEAPI}/pokemon-species?limit=2000`),
          getJSON(`${POKEAPI}/pokemon?limit=2000`),
        ]);
        const base = new Set(species.results.map(s => s.name));
        raw = {
          species: species.results.map(s => [s.name, idOf(s.url)]),
          // Mega and regional forms whose base is a real species (skips cosmetic forms).
          forms: pokemon.results.filter(p => /-(mega(-[xyz])?|alola|galar|hisui|paldea)$/.test(p.name)
            && base.has(p.name.replace(/-(mega(-[xyz])?|alola|galar|hisui|paldea)$/, '').replace(/-(male|female)$/, '')))
            .map(p => [p.name, idOf(p.url)]),
        };
        localStorage.setItem(NAMES_KEY, JSON.stringify(raw));
      }
      const seen = new Set();
      nameIndex = [...raw.species, ...raw.forms].map(([name, id]) => {
        const label = tcgName(name);
        if (seen.has(label)) return null;
        seen.add(label);
        return { label, kind: 'Pokémon', img: SPRITE(id), ...foldMap(label) };
      }).filter(Boolean);
      return nameIndex;
    })();
    nameIndexLoading.catch(() => { nameIndexLoading = null; });
  }
  return nameIndexLoading;
}

function setEntries() {
  return Object.entries(tcg.sets).filter(([id]) => !POCKET_SET.test(id))
    .map(([, s]) => ({ label: s.name, kind: 'Set', logo: s.logo, ...foldMap(s.name) }));
}

// Optimal-string-alignment distance (Levenshtein + adjacent swaps), for typo tolerance.
function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

// Rank: exact > starts with > word starts with > contains > letters in order > close typo.
function suggest(query, limit = 8) {
  const q = foldText(query.trim());
  if (!q) return [];
  const pool = [...(nameIndex || []), ...setEntries()];
  const out = [];
  for (const e of pool) {
    let score = -1, at = -1, positions = null;
    if (e.folded === q) { score = 0; at = 0; }
    else if (e.folded.startsWith(q)) { score = 1; at = 0; }
    else {
      const re = new RegExp(`(^|[\\s\\-.'’:])${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);
      const m = re.exec(e.folded);
      if (m) { score = 2; at = m.index + m[1].length; }
      else if ((at = e.folded.indexOf(q)) >= 0) score = 3;
    }
    if (score < 0 && q.length >= 3) {
      // Subsequence: every typed letter, in order, close together, starting at the start of a word
      // ("chrzd" → Charizard, but "eev" doesn't scatter into "Neo Revelation").
      positions = null;
      for (let s = 0; s < e.folded.length && !positions; s++) {
        if (e.folded[s] !== q[0] || (s > 0 && !/[\s\-.'’:]/.test(e.folded[s - 1]))) continue;
        const pos = [s];
        for (let i = s + 1, j = 1; i < e.folded.length && j < q.length; i++) if (e.folded[i] === q[j]) { pos.push(i); j++; }
        if (pos.length === q.length && pos[pos.length - 1] - s < q.length * 2) positions = pos;
      }
      if (positions) score = 4;
    }
    if (score < 0 && q.length >= 4) {
      // Typos: one wrong / missing / extra / swapped letter (two for longer words) against the name's start.
      const maxD = q.length >= 7 ? 2 : 1;
      let d = Infinity;
      for (const len of [q.length - 1, q.length, q.length + 1]) d = Math.min(d, editDistance(q, e.folded.slice(0, len)));
      if (d <= maxD) { score = 5 + d / 10; positions = Array.from({ length: Math.min(q.length, e.folded.length) }, (_, k) => k); }
    }
    if (score >= 0) out.push({ e, score, at, positions });
  }
  out.sort((a, b) => a.score - b.score || (a.e.kind === b.e.kind ? 0 : a.e.kind === 'Pokémon' ? -1 : 1)
    || a.e.label.length - b.e.label.length || a.e.label.localeCompare(b.e.label));
  return out.slice(0, limit).map(r => ({ ...r.e, hl: r.positions ? r.positions : r.at >= 0 ? Array.from({ length: q.length }, (_, k) => r.at + k) : [] }));
}

function highlight(entry) {
  const marked = new Set(entry.hl.map(i => entry.map[i]));
  return entry.chars.map((c, i) => (marked.has(i) ? `<mark>${esc(c)}</mark>` : esc(c))).join('').replace(/<\/mark><mark>/g, '');
}

const ac = { items: [], active: -1, open: false };

function acRender() {
  const box = document.getElementById('pk-ac');
  const input = document.getElementById('pk-q');
  if (!box || !input) return;
  input.setAttribute('aria-expanded', String(ac.open));
  box.hidden = !ac.open;
  if (!ac.open) { input.removeAttribute('aria-activedescendant'); return; }
  box.innerHTML = ac.items.map((e, i) => `
    <div class="pk-ac-item${i === ac.active ? ' active' : ''}" role="option" id="pk-ac-${i}" data-ac="${i}" aria-selected="${i === ac.active}">
      <span class="pk-ac-icon${e.img || e.logo ? '' : ' glyph'}">${e.img ? `<img src="${esc(e.img)}" alt="" loading="lazy">` : e.logo ? `<img class="logo" src="${esc(e.logo)}.webp" alt="" loading="lazy" onerror="this.parentNode.classList.add('glyph'); this.remove()">` : ''}</span>
      <span class="pk-ac-label">${highlight(e)}</span>
      <span class="pk-ac-kind">${e.kind}</span>
    </div>`).join('');
  if (ac.active >= 0) {
    input.setAttribute('aria-activedescendant', 'pk-ac-' + ac.active);
    box.children[ac.active]?.scrollIntoView({ block: 'nearest' });
  } else input.removeAttribute('aria-activedescendant');
}

function acClose() {
  if (!ac.open) return;
  ac.open = false;
  ac.active = -1;
  acRender();
}

async function acUpdate(value) {
  if (!nameIndex) { try { await loadNameIndex(); } catch { /* sets still work */ } }
  const input = document.getElementById('pk-q');
  if (!input || input.value !== value || document.activeElement !== input) return; // typed on, or left
  ac.items = suggest(value);
  ac.active = -1;
  ac.open = ac.items.length > 0 && !(ac.items.length === 1 && ac.items[0].folded === foldText(value.trim()));
  acRender();
}

function acChoose(i, { search = true } = {}) {
  const entry = ac.items[i];
  const input = document.getElementById('pk-q');
  if (!entry || !input) return;
  acClose();
  if (entry.kind === 'Set') { searchCards(entry.label); return; }
  input.value = entry.label;
  modal.text = entry.label;
  if (search) searchCards(entry.label);
  else scheduleQuery(380);
}

document.addEventListener('input', e => {
  if (e.target.id !== 'pk-q' || !isPicker(modal)) return;
  acUpdate(e.target.value);
});

// Capture phase so Esc/Enter are handled here before the picker (or the app) sees them.
document.addEventListener('keydown', e => {
  if (e.target.id !== 'pk-q' || !isPicker(modal)) return;
  const n = ac.items.length;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (!ac.open) { if (e.target.value.trim() && n) { ac.open = true; acRender(); } else return; }
    e.preventDefault();
    ac.active = e.key === 'ArrowDown' ? (ac.active + 1) % n : (ac.active <= 0 ? n - 1 : ac.active - 1);
    acRender();
  } else if (e.key === 'Enter' && ac.open && ac.active >= 0) {
    e.preventDefault();
    e.stopPropagation();
    acChoose(ac.active);
  } else if (e.key === 'Tab' && ac.open && !e.shiftKey) {
    e.preventDefault();
    acChoose(ac.active >= 0 ? ac.active : 0, { search: false });
  } else if (e.key === 'Escape' && ac.open) {
    e.preventDefault();
    e.stopPropagation(); // close the list, not the picker
    acClose();
  } else if (e.key === 'Enter') {
    acClose(); // plain Enter: search the typed text as before
  }
}, true);

// Pointer: keep focus in the input while choosing; close when focus leaves.
// The list closes on pointerdown, so the release lands on whatever was underneath it (a filter chip,
// a card…). Swallow that one stray click.
let acSwallowClick = false;
document.addEventListener('pointerdown', e => {
  const item = e.target.closest?.('.pk-ac-item');
  if (!item) return;
  e.preventDefault();
  acSwallowClick = true;
  setTimeout(() => { acSwallowClick = false; }, 600);
  acChoose(Number(item.dataset.ac));
});
document.addEventListener('click', e => {
  if (!acSwallowClick) return;
  acSwallowClick = false;
  e.stopPropagation();
  e.preventDefault();
}, true);
document.addEventListener('mousemove', e => {
  const item = e.target.closest?.('.pk-ac-item');
  if (!item || Number(item.dataset.ac) === ac.active) return;
  ac.active = Number(item.dataset.ac);
  for (const el of item.parentElement.children) el.classList.toggle('active', el === item);
});
document.addEventListener('focusout', e => { if (e.target.id === 'pk-q') setTimeout(acClose, 100); });

function cardsToText(cards) {
  return cards.map(c => (typeof c === 'string' ? c : `${c.label} | ${c.species}`)).join('\n');
}
function textToCards(text) {
  return text.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
    if (l.includes('|')) {
      const [label, species] = l.split('|').map(s => s.trim());
      return { label, species: species.toLowerCase() };
    }
    return l.toLowerCase().replace(/\s+/g, '-');
  });
}

function renderFamilyModal() {
  const f = modal.famId ? findFamily(modal.famId) : null;
  const fam = f?.fam || { name: '', cards: [], note: '' };
  const pageOptions = state.sections.flatMap(s => s.pages.map(p => `<option value="${p.id}" ${p.id === (f?.page.id || currentPage) ? 'selected' : ''}>${esc(s.title)} → ${esc(p.title)}</option>`)).join('');
  return `
    <div class="modal-head"><h2>${f ? 'Edit family' : 'New family'}</h2><span class="spacer"></span><button data-action="close-modal">✕</button></div>
    <form class="fam-form" data-action="save-fam">
      <label>Name <input name="name" value="${esc(fam.name)}" required></label>
      <label>Cards, one per line, in pocket order
        <textarea name="cards" rows="7" required placeholder="abra&#10;kadabra&#10;alakazam&#10;alakazam-mega">${esc(cardsToText(fam.cards))}</textarea></label>
      <p class="hint">Use PokéAPI names: <code>gengar-mega</code>, <code>charizard-mega-x</code>, <code>articuno-galar</code>, <code>nidoran-f</code>. For a card that isn't one Pokémon, write <code>Label | pokemon</code>, e.g. <code>Pikachu &amp; Zekrom GX | zekrom</code>.</p>
      <label>Note <input name="note" value="${esc(fam.note || '')}"></label>
      <label>Page <select name="page">${pageOptions}</select></label>
      <div class="row">
        ${f ? '<button type="button" class="danger" data-action="delete-fam">Delete family</button>' : ''}
        <span class="spacer"></span><button type="submit" class="primary">Save</button>
      </div>
    </form>`;
}

function renderSettingsModal() {
  return `
    <div class="modal-head"><h2>Settings</h2><span class="spacer"></span><button data-action="close-modal">✕</button></div>
    <form class="fam-form" data-action="save-settings">
      <label>Pockets per binder <input type="number" name="binderPockets" min="8" step="2" value="${state.settings.binderPockets}"></label>
      <div class="grid-field"><span class="gf-label">Grid of this binder</span>${gridChoices(G())}
        <p class="hint">Changing it keeps every card: anything that no longer fits moves onto new double pages of the same section.</p></div>
      <label class="check"><input type="checkbox" name="requireMega" ${state.settings.requireMega ? 'checked' : ''}> 2-stage families only qualify if they have an official Mega</label>
      <h3>Automatic card picks</h3>
      <p class="hint">Each pocket gets the newest print from the first rarity below that has one. Untick a rarity to skip it.</p>
      ${RARITY_TIERS.map(t => `<label class="check"><input type="checkbox" name="tier-${t.id}" ${state.settings.tiers.includes(t.id) ? 'checked' : ''}>${t.label ? `<b class="t-${t.id}">${t.label}</b> ` : ''}${esc(t.name)}</label>`).join('')}
      <div class="row"><span class="spacer"></span><button type="submit" class="primary">Save</button></div>
    </form>
    <h3>Data</h3>
    <div class="row wrap">
      <button data-action="repick">Re-pick automatic cards</button>
      <button data-action="export">Export JSON</button>
      <button data-action="import">Import JSON</button>
      <button data-action="clear-cache">Clear Pokémon data cache</button>
      <button data-action="reset" class="danger">Reset to starting plan</button>
    </div>
    <p class="hint">Everything is saved in this browser. Export a backup before clearing browser data.</p>`;
}

// Grid size picker: a little page preview per size.
function gridChoices(cur) {
  return `<div class="grid-choices" role="radiogroup" aria-label="Grid size">${GRID_SIZES.map(g => `
    <label class="grid-choice"><input type="radio" name="grid" value="${g.id}"${g.cols === cur.cols && g.rows === cur.rows ? ' checked' : ''}>
      <span class="gc-page" style="--c:${g.cols};--r:${g.rows}">${'<i></i>'.repeat(g.cols * g.rows)}</span>
      <b>${g.label}</b><small>${g.hint}</small></label>`).join('')}</div>`;
}

function renderTextModal() {
  return `
    <div class="modal-head"><h2>${esc(modal.title)}</h2><span class="spacer"></span><button data-action="close-modal">✕</button></div>
    <form class="fam-form" data-action="submit-text">
      <label>${esc(modal.label)} <input name="value" value="${esc(modal.value || '')}" required autofocus></label>
      ${modal.op === 'new-binder' ? `<div class="grid-field"><span class="gf-label">Pockets per page</span>${gridChoices({ cols: 3, rows: 3 })}</div>` : ''}
      <div class="row"><span class="spacer"></span><button type="submit" class="primary">OK</button></div>
    </form>`;
}

// ---------- real TCG cards (TCGdex) ----------

// Auto-pick goes down this list and takes the newest print from the first tier that has one.
const RARITY_TIERS = [
  { id: 'sar', label: 'SAR', name: 'Special Illustration Rare', rarities: ['Special illustration rare'] },
  { id: 'ar', label: 'AR', name: 'Illustration Rare', rarities: ['Illustration rare'] },
  { id: 'fa', label: 'FA', name: 'Full Art, Hyper & Secret Rare', rarities: ['Ultra Rare', 'Hyper rare', 'Mega Hyper Rare', 'Secret Rare', 'Shiny Ultra Rare', 'Mega Attack Rare', 'Shiny rare V', 'Shiny rare VMAX'] },
  { id: 'sp', label: 'SP', name: 'Radiant, Amazing, LV.X, Prime, Legend, Shiny', rarities: ['Amazing Rare', 'Radiant Rare', 'Black White Rare', 'Rare Holo LV.X', 'LEGEND', 'Rare PRIME', 'Shiny rare', 'Classic Collection'] },
  { id: 'ex', label: 'ex', name: 'ex, V, VMAX, VSTAR & Holo', rarities: ['Double rare', 'Holo Rare V', 'Holo Rare VMAX', 'Holo Rare VSTAR', 'Holo Rare', 'Rare Holo'] },
  { id: 'rare', label: 'R', name: 'Rare', rarities: ['Rare'] },
  { id: 'any', label: '', name: 'Any other print (common, uncommon…)', rarities: [] },
];
const TIER_ORDER = Object.fromEntries(RARITY_TIERS.map((t, i) => [t.id, i]));
const POCKET_SET = /^(A\d|B\d|P-[AB])/; // TCG Pocket (digital) sets: not real cards

// How TCG card names spell forms that differ from our display names.
const TCG_NAMES = {
  'dialga-origin': 'Origin Forme Dialga', 'palkia-origin': 'Origin Forme Palkia',
  'urshifu-single-strike': 'Single Strike Urshifu', 'urshifu-rapid-strike': 'Rapid Strike Urshifu',
  'meowstic-male': 'Meowstic', 'meowstic-female': 'Meowstic',
  'meowstic-male-mega': 'Mega Meowstic', 'meowstic-female-mega': 'Mega Meowstic',
  'giratina-origin': 'Giratina',
};
function tcgName(card) {
  if (typeof card !== 'string') return card.label;
  return TCG_NAMES[card] || displayName(card);
}

// Reduce a card name to the Pokémon it shows: "Misty's Gyarados" → "gyarados",
// "M Gengar-EX" → "mega gengar", "Mega Charizard X ex" → "mega charizard x".
function core(name) {
  let s = name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+([♀♂])/g, '$1').trim();
  s = s.replace(/^m (?=\S)/, 'mega ');
  for (let prev; prev !== s;) {
    prev = s;
    s = s.replace(/[\s-]+(ex|gx|v|vmax|vstar|v-union|lv\.x|break|prime|legend|star|δ|☆|◇)$/, '').trim();
    s = s.replace(/^(radiant|shining|dark|light|team [^ ]+'s|[^ ]+'s|(teal|wellspring|hearthflame|cornerstone) mask) /, '');
  }
  return s;
}

// TCGdex is slow to add scans for new sets and some subsets (Shiny Vault, Galarian Gallery,
// Trainer Galleries). Limitless TCG hosts them with the same card numbers, so fall back to it.
const LIMITLESS = 'https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpci';
const LIMITLESS_CODES = {
  me06: 'DLR', 'swsh4.5sv': 'SHF', 'sm3.5': 'SLG', 'sm7.5': 'DRM', 'swsh12.5gg': 'CRZ',
  swsh9tg: 'BRS', swsh10tg: 'ASR', swsh11tg: 'LOR', swsh12tg: 'SIT', mep: 'MEP', svp: 'SVP',
};
// pokemontcg.io's image server, for older sets and subsets neither TCGdex nor Limitless have.
// Every mapping was checked card by card (same name at the same number) against pokemontcg.io's data.
const PTCG_IMAGES = 'https://images.pokemontcg.io';
const PTCG_SETS = {
  'sm3.5': 'sm35', 'sm7.5': 'sm75', 'swsh4.5sv': 'swsh45sv', 'swsh12.5gg': 'swsh12pt5gg',
  swsh9tg: 'swsh9tg', swsh10tg: 'swsh10tg', swsh11tg: 'swsh11tg', swsh12tg: 'swsh12tg',
  me06: 'me6', ecard2: 'ecard2', ecard3: 'ecard3', sm6: 'sm6', sm2: 'sm2', xy8: 'xy8', pl2: 'pl2', cel25: 'cel25',
  smp: 'smp', swshp: 'swshp', svp: 'svp', xyp: 'xyp', hgssp: 'hsp', bog: 'bp', pop6: 'pop6',
  '2011bw': 'mcd11', '2012bw': 'mcd12', '2014xy': 'mcd14', '2015xy': 'mcd15', '2016xy': 'mcd16', '2017sm': 'mcd17',
  '2018sm': 'mcd18', '2019sm': 'mcd19', '2021swsh': 'mcd21', '2022swsh': 'mcd22',
  'tk-ex-latia': 'tk1a', 'tk-ex-latio': 'tk1b', 'tk-ex-p': 'tk2a', 'tk-ex-m': 'tk2b',
};

// Sets where pokemontcg.io drops leading zeros ("1", "H1"); everywhere else it keeps them ("GG01", "SV068").
const PTCG_STRIP_ZEROS = new Set(['me06', 'svp', 'ecard2', 'ecard3']);
// pokemontcg.io's "not found" picture: a 640×892 card back. Treat it as a failed load.
const isCardBack = img => img.naturalWidth === 640 && img.naturalHeight === 892;

// Every place a scan of this card might be, best first. Images fall through the list on error.
function scanUrls(card, size) {
  const urls = [];
  if (card.img) urls.push(`${card.img}/${size === 'high' ? 'high' : 'low'}.webp`);
  // Hand-checked scans for sets the other sources lack (Classic Collections, MEP, McDonald's): scans.js.
  const extra = typeof EXTRA_SCANS !== 'undefined' && EXTRA_SCANS[card.id];
  if (extra) urls.push(size === 'high' ? extra.replace(/\/small$/, '/large').replace(/(\d|[a-z])\.png$/i, '$1_hires.png') : extra);
  const set = setOf(card.id);
  const local = card.id.slice(card.id.lastIndexOf('-') + 1);
  const code = LIMITLESS_CODES[set];
  if (code) {
    const num = /^\d+$/.test(local) ? local.padStart(3, '0') : local;
    urls.push(`${LIMITLESS}/${code}/${code}_${num}_R_EN_${size === 'high' ? 'LG' : 'SM'}.png`);
  }
  const pt = PTCG_SETS[set];
  if (pt) {
    // Exactly one address per card: pokemontcg.io answers a wrong number with a card-back picture,
    // so guessing formats would show a card back. Formats checked against its data.
    const n = PTCG_STRIP_ZEROS.has(set) ? local.toUpperCase().replace(/^([A-Z]*)0+(?=\d)/, '$1') : local;
    urls.push(`${PTCG_IMAGES}/${pt}/${n}${size === 'high' ? '_hires' : ''}.png`);
  }
  return urls;
}
function scanUrl(card, size) { return scanUrls(card, size)[0] || null; }

// <img> that tries each source in turn; `kind` says what to show if none loads.
function scanImg(card, size, kind, attrs = '') {
  const urls = scanUrls(card, size);
  if (!urls.length) return '';
  return `<img ${attrs} src="${esc(urls[0])}" data-alts="${esc(JSON.stringify(urls.slice(1)))}" alt="" onerror="nextScan(this, '${kind}')" onload="if (isCardBack(this)) nextScan(this, '${kind}')">`;
}
function nextScan(img, kind) {
  const alts = JSON.parse(img.dataset.alts || '[]');
  if (alts.length) {
    img.dataset.alts = JSON.stringify(alts.slice(1));
    img.src = alts[0];
    return;
  }
  img.onerror = null;
  img.onload = null;
  if (kind === 'pocket') img.closest('.pocket')?.classList.add('scan-failed');
  else img.replaceWith(Object.assign(document.createElement('div'), { className: kind === 'big' ? 'noscan big' : 'noscan', textContent: 'No scan online yet' }));
}

const tcg = { loading: null, sets: {}, rarityOf: {}, imageOf: {}, byCore: {}, nameSearch: {} };
const setOf = id => id.slice(0, id.lastIndexOf('-'));
const realCard = c => !POCKET_SET.test(setOf(c.id));

function loadTcg() {
  if (!tcg.loading) {
    tcg.loading = (async () => {
      const sets = await getJSON(`${TCGDEX}/sets`);
      sets.forEach((s, i) => { tcg.sets[s.id] = { name: s.name, order: i, logo: s.logo || null }; });
      const jobs = RARITY_TIERS.flatMap(t => t.rarities.map(r => ({ t, r })));
      await Promise.all(jobs.map(async ({ t, r }) => {
        const list = await getJSON(`${TCGDEX}/cards?rarity=eq:${encodeURIComponent(r)}`);
        for (const c of list.filter(realCard)) {
          tcg.rarityOf[c.id] = { tier: t.id, rarity: r };
          if (c.image) tcg.imageOf[c.id] = c.image;
          (tcg.byCore[core(c.name)] ||= []).push(c);
        }
      }));
    })();
    tcg.loading.catch(() => { tcg.loading = null; });
  }
  return tcg.loading;
}

function searchByName(q) {
  const key = q.toLowerCase();
  if (!tcg.nameSearch[key]) {
    tcg.nameSearch[key] = getJSON(`${TCGDEX}/cards?name=${encodeURIComponent(q)}`).then(list => list.filter(realCard));
    tcg.nameSearch[key].catch(() => delete tcg.nameSearch[key]);
  }
  return tcg.nameSearch[key];
}

function describe(c) {
  const r = tcg.rarityOf[c.id] || { tier: 'any', rarity: '' };
  const set = tcg.sets[setOf(c.id)] || { name: setOf(c.id), order: -1 };
  return { id: c.id, name: c.name, image: c.image, tier: r.tier, rarity: r.rarity, set: set.name, order: set.order };
}
// Rarer first, then newest set. A print without a scan yet still counts: it gets a placeholder.
const byPreference = (a, b) => TIER_ORDER[a.tier] - TIER_ORDER[b.tier] || b.order - a.order;

function matchesPocket(cardName, card) {
  const target = core(tcgName(card));
  const got = core(cardName);
  if (got === target) return true;
  // XY-era Megas ("M Charizard-EX") don't say X or Y.
  return /^mega .+ [xyz]$/.test(target) && got === target.slice(0, -2);
}

// All prints of this pocket's Pokémon in the allowed rarities, best first.
async function cardOptions(card, everyPrint = false) {
  await loadTcg();
  const allowed = new Set(state.settings.tiers);
  const target = core(tcgName(card));
  let list = (tcg.byCore[target] || []).concat(/^mega .+ [xyz]$/.test(target) ? tcg.byCore[target.slice(0, -2)] || [] : []);
  list = list.map(describe).filter(c => allowed.has(c.tier));
  if ((!list.length || everyPrint) && allowed.has('any')) {
    // XY-era Megas are printed as "M Gengar-EX", so search that spelling too.
    const queries = [tcgName(card)];
    const mega = target.match(/^mega (.+?)( [xyz])?$/);
    if (mega) queries.push('M ' + mega[1]);
    const found = (await Promise.all(queries.map(searchByName))).flat();
    const seen = new Set(list.map(c => c.id));
    list = list.concat(found.filter(c => !seen.has(c.id) && matchesPocket(c.name, card)).map(describe).filter(c => allowed.has(c.tier)));
  }
  return list.sort(byPreference);
}

// Does this print have a scan we can show? TCGdex scans are known; fallback scans are test-loaded once.
const scanCheck = {};
function imageLoads(url) {
  return scanCheck[url] ||= new Promise(resolve => {
    const im = new Image();
    im.onload = () => resolve(!isCardBack(im));
    im.onerror = () => resolve(false);
    im.src = url;
  });
}
async function hasScan(c) {
  if (c.image) return true;
  for (const url of scanUrls({ id: c.id, img: null }, 'low')) if (await imageLoads(url)) return true;
  return false;
}

function cardRef(c, auto) {
  return { id: c.id, name: c.name, img: c.image || null, tier: c.tier, rarity: c.rarity, set: c.set, auto };
}

// Fill every pocket that has no card yet. Pockets the user cleared on purpose (noAuto) are skipped.
let autofill = { running: false, done: 0, total: 0, error: null };
const autoTried = new Set();
async function runAutofill() {
  if (autofill.running) return;
  const st = state, bid = binders.current; // a binder switch mid-run must not mix plans
  const todo = [];
  for (const section of st.sections) for (const page of section.pages) for (const fam of page.families) {
    for (const c of fam.cards) {
      const id = pocketId(fam, c);
      const pk = st.pockets[id];
      if (!pk?.card && !pk?.noAuto && !autoTried.has(id)) todo.push({ c, id });
    }
  }
  const waiting = Object.values(st.pockets).some(pk => pk.card && !pk.card.img);
  if (!todo.length && !waiting) return;
  autofill = { running: true, done: 0, total: todo.length, error: null };
  scheduleRender();
  // Avoid putting the same print in two pockets (e.g. Reshiram on Rivalry and in the Tao trio).
  const used = new Set(Object.values(st.pockets).map(pk => pk.card?.id).filter(Boolean));
  try {
    await loadTcg();
    await Promise.all(todo.map(async ({ c, id }) => {
      autoTried.add(id);
      try {
        // Best print that has a scan to show; only fall back to a scan-less print if nothing else exists.
        const pick = async options => {
          for (const o of options) {
            // Re-check after the await: another pocket may have taken it meanwhile.
            if (!used.has(o.id) && await hasScan(o) && !used.has(o.id)) { used.add(o.id); return o; }
          }
          return null;
        };
        let options = await cardOptions(c);
        let best = await pick(options);
        if (!best) {
          // None of the fancy prints has a scan anywhere: look at every print of this Pokémon.
          options = await cardOptions(c, true);
          best = await pick(options) || options.find(o => !used.has(o.id)) || options[0];
        }
        if (best && !st.pockets[id]?.card) {
          used.add(best.id);
          st.pockets[id] = { ...(st.pockets[id] || {}), card: cardRef(best, true) };
        }
      } catch { autoTried.delete(id); }
      autofill.done++;
      scheduleRender();
    }));
  } catch (e) {
    autofill.error = 'Card database unreachable: ' + e.message;
  }
  for (const pk of Object.values(st.pockets)) {
    if (pk.card && !pk.card.img && tcg.imageOf[pk.card.id]) pk.card.img = tcg.imageOf[pk.card.id];
  }
  autofill.running = false;
  if (st === state) save(); else if (binders.list.some(b => b.id === bid)) localStorage.setItem(stateKeyFor(bid), JSON.stringify(st));
  scheduleRender();
}

// When a new set is released, automatic picks are redone so its cards can win. Your own picks stay.
async function checkNewSets() {
  try { await loadTcg(); } catch { runAutofill(); return; }
  const newest = Object.entries(tcg.sets).sort((a, b) => b[1].order - a[1].order).find(([id]) => !POCKET_SET.test(id))?.[0];
  if (newest && state.lastSetSeen !== newest) {
    for (const pk of Object.values(state.pockets)) if (pk.card?.auto) pk.card = null;
    autoTried.clear();
    state.lastSetSeen = newest;
    save();
  }
  await Promise.all(Object.values(state.pockets).map(async pk => {
    if (pk.card?.auto && !pk.card.img && !(await hasScan({ id: pk.card.id }))) pk.card = null;
  }));
  autoTried.clear();
  runAutofill();
}

// Search the typed text now (Enter / Search button / a chosen suggestion). An exact set name
// becomes the Set filter instead of a name search.
function searchCards(q) {
  if (!isPicker(modal)) return;
  q = (q || '').trim();
  const set = q && Object.entries(tcg.sets).find(([id, st]) => !POCKET_SET.test(id) && foldText(st.name) === foldText(q));
  if (set) { modal.set = set[0]; modal.text = ''; }
  else modal.text = q;
  const input = document.getElementById('pk-q');
  if (input) input.value = modal.text;
  runQuery();
}

// ---------- card colours ("Arrange by color") ----------
//
// The dominant colour of each card's artwork, worked out once on a small canvas and saved in
// localStorage by card id. TCGdex, Scrydex, pokemontcg.io and the PokéAPI artwork all send
// "Access-Control-Allow-Origin: *", so their pixels can be read; the Limitless CDN doesn't, so
// those scans are read through the images.weserv.nl image proxy (which does).

const COLORS_KEY = 'binder-colors-v1';
let colorCache = loadJSON(COLORS_KEY) || {};
let colorSaveTimer = 0;
const saveColors = () => { clearTimeout(colorSaveTimer); colorSaveTimer = setTimeout(() => localStorage.setItem(COLORS_KEY, JSON.stringify(colorCache)), 300); };
const CORS_OK = /^https:\/\/(assets\.tcgdex\.net|images\.scrydex\.com|images\.pokemontcg\.io|raw\.githubusercontent\.com)\//;
const viaProxy = url => `https://images.weserv.nl/?url=${encodeURIComponent(url.replace(/^https?:\/\//, ''))}&w=200&output=png`;

const COLOR_GROUPS = [
  { id: 'red', label: 'Red', hex: '#e5484d' }, { id: 'orange', label: 'Orange', hex: '#f08c2e' }, { id: 'yellow', label: 'Yellow', hex: '#f2cf3a' },
  { id: 'green', label: 'Green', hex: '#47b866' }, { id: 'teal', label: 'Teal', hex: '#24b5ad' }, { id: 'blue', label: 'Blue', hex: '#3d7fe0' },
  { id: 'purple', label: 'Purple', hex: '#8b5cf6' }, { id: 'pink', label: 'Pink', hex: '#e45bb5' }, { id: 'brown', label: 'Brown', hex: '#8a5a3c' },
  { id: 'white', label: 'White & silver', hex: '#e6eaf2' }, { id: 'grey', label: 'Grey', hex: '#8b93a5' }, { id: 'black', label: 'Dark', hex: '#2a2f3a' },
  { id: 'none', label: 'No artwork', hex: '#4a5060' },
];
const GROUP_INDEX = Object.fromEntries(COLOR_GROUPS.map((g, i) => [g.id, i]));

// What a pocket shows: its card scan, or the Pokémon's artwork when no card is picked.
function colorSource(key) {
  const pk = state.pockets[key];
  if (pk?.card) return { id: pk.card.id, urls: scanUrls(pk.card, 'low'), full: false };
  const parts = pocketParts(key);
  const species = parts?.fam ? cardSpecies(parts.card) : null;
  const img = species ? pokemonNow(species)?.img : null;
  return img ? { id: 'art:' + species, urls: [img], full: true } : null;
}
const FAIL_TTL = 6 * 3600 * 1000; // an unreadable card is tried again after a few hours (or with "Try again")
const colorKnown = id => { const c = colorCache[id]; return !!c && (!c.fail || Date.now() - c.fail < FAIL_TTL); };
const colorOf = key => { const src = colorSource(key); const c = src && colorCache[src.id]; return c && !c.fail ? c : null; };

function loadCorsImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    const t = setTimeout(() => { img.src = ''; reject(new Error('timeout')); }, 15000);
    img.onload = () => { clearTimeout(t); resolve(img); };
    img.onerror = () => { clearTimeout(t); reject(new Error('load failed')); };
    img.src = url;
  });
}

// Dominant colour of the artwork: hue histogram weighted by how colourful each pixel is.
// Card scans: only the art window (inside the frame) is sampled; Pokémon artwork: every opaque pixel.
function analyzeImage(img, full) {
  const W = 60, H = Math.max(1, Math.round(W * img.naturalHeight / img.naturalWidth));
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  cx.drawImage(img, 0, 0, W, H);
  const [x0, x1, y0, y1] = full ? [0, W, 0, H] : [Math.round(W * 0.1), Math.round(W * 0.9), Math.round(H * 0.115), Math.round(H * 0.53)];
  const data = cx.getImageData(x0, y0, x1 - x0, y1 - y0).data; // throws if the image isn't CORS-readable
  const bins = new Float64Array(36);
  let n = 0, wSum = 0, vSum = 0;
  const px = [];
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    const v = mx, sat = mx ? d / mx : 0;
    let h = 0;
    if (d) h = mx === r ? 60 * (((g - b) / d) % 6) : mx === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
    if (h < 0) h += 360;
    const w = sat * v * (d > 0.08 ? 1 : 0.2);
    bins[Math.floor(h / 10) % 36] += w;
    n++; wSum += w; vSum += v;
    px.push(h, sat, v, w);
  }
  if (!n) return null;
  const meanV = vSum / n, colorful = wSum / n;
  if (colorful < 0.11 || meanV < 0.2) {
    const g = meanV > 0.7 ? 'white' : meanV < 0.36 ? 'black' : 'grey';
    const c = Math.round(meanV * 255);
    return { n: 1, h: 0, s: 0, v: +meanV.toFixed(3), g, hex: `rgb(${c},${c},${c})` };
  }
  let best = 0, bestW = -1;
  for (let i = 0; i < 36; i++) {
    const w = bins[(i + 35) % 36] * 0.5 + bins[i] + bins[(i + 1) % 36] * 0.5;
    if (w > bestW) { bestW = w; best = i; }
  }
  // Weighted mean hue / saturation / brightness of the pixels near the winning hue.
  const centre = best * 10 + 5;
  let sx = 0, sy = 0, ss = 0, sv = 0, sw = 0;
  for (let i = 0; i < px.length; i += 4) {
    const dh = Math.abs(((px[i] - centre + 540) % 360) - 180);
    if (dh > 20 || !px[i + 3]) continue;
    const w = px[i + 3];
    sx += Math.cos(px[i] * Math.PI / 180) * w; sy += Math.sin(px[i] * Math.PI / 180) * w;
    ss += px[i + 1] * w; sv += px[i + 2] * w; sw += w;
  }
  const h = (Math.atan2(sy, sx) * 180 / Math.PI + 360) % 360, sat = ss / sw, v = sv / sw;
  return { n: 0, h: +h.toFixed(1), s: +sat.toFixed(3), v: +v.toFixed(3), g: hueGroup(h, sat, v), hex: hsvHex(h, sat, v) };
}
function hueGroup(h, s, v) {
  if (h >= 15 && h < 50 && v < 0.55) return 'brown';
  if (h >= 345 || h < 15) return 'red';
  if (h < 40) return 'orange';
  if (h < 70) return 'yellow';
  if (h < 165) return 'green';
  if (h < 200) return 'teal';
  if (h < 252) return 'blue';
  if (h < 292) return 'purple';
  return 'pink';
}
function hsvHex(h, s, v) {
  const f = k => { const x = (k + h / 60) % 6; return v - v * s * Math.max(0, Math.min(x, 4 - x, 1)); };
  return '#' + [f(5), f(3), f(1)].map(x => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
}

const colorJobs = {};
// Its own small queue, so reading colours never holds up the card / Pokémon data requests.
const colorQ = { active: 0, list: [] };
function colorLimited(fn) {
  return new Promise((resolve, reject) => {
    colorQ.list.push({ fn, resolve, reject });
    colorPump();
  });
}
function colorPump() {
  while (colorQ.active < 8 && colorQ.list.length) {
    const { fn, resolve, reject } = colorQ.list.shift();
    colorQ.active++;
    fn().then(resolve, reject).finally(() => { colorQ.active--; colorPump(); });
  }
}
function computeColor(src) {
  if (colorKnown(src.id)) return Promise.resolve(colorCache[src.id].fail ? null : colorCache[src.id]);
  return (colorJobs[src.id] ||= colorLimited(async () => {
    // Image hosts drop the odd request: each address gets a few tries before moving on.
    for (const url of src.urls) {
      for (const wait of [0, 700, 1800]) {
        if (wait) await new Promise(r => setTimeout(r, wait));
        let img;
        try { img = await loadCorsImage(CORS_OK.test(url) ? url : viaProxy(url)); } catch { continue; }
        if (isCardBack(img)) break;
        try {
          const c = analyzeImage(img, src.full);
          if (c) { colorCache[src.id] = c; saveColors(); return c; }
        } catch { /* unreadable pixels */ }
        break;
      }
    }
    colorCache[src.id] = { fail: Date.now() };
    saveColors();
    return null;
  }).finally(() => { delete colorJobs[src.id]; }));
}

// Pockets (binder slots, not spare sleeves) in the chosen scope, in reading order.
function colorScopePages(scope) {
  return scope === 'binder' ? state.sections.flatMap(g => g.pages) : [findPage(currentPage)?.page].filter(Boolean);
}
function scopeKeys(pages) {
  const keys = [];
  for (const page of pages) {
    const L = layoutOf(page);
    for (let sp = 0; sp < L.spreads; sp++) for (const i of spreadOrder(sp)) if (L.slots[i]) keys.push(L.slots[i]);
  }
  return keys;
}

// Rainbow: by hue from red round to pink, then white → grey → dark, then cards without artwork.
// Group: colour families in a fixed order, each starting on a new row.
function rainbowRank(c) {
  if (!c) return [3, 0, 0];
  if (c.n) return [2, 1 - c.v, 0];
  return [0, (c.h + 15) % 360, 1 - c.v];
}
const byRank = rank => (a, b) => { const x = rank(a.c), y = rank(b.c); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; };

function colorPlan(scope, mode) {
  const pages = colorScopePages(scope);
  const items = scopeKeys(pages).map((k, i) => ({ k, i, c: colorOf(k) }));
  const sorted = [...items].sort(mode === 'group'
    ? (a, b) => GROUP_INDEX[a.c?.g || 'none'] - GROUP_INDEX[b.c?.g || 'none'] || byRank(rainbowRank)(a, b) || a.i - b.i
    : (a, b) => byRank(rainbowRank)(a, b) || a.i - b.i);
  const seq = [];
  const counts = {};
  const { cols } = G();
  let prev = null;
  for (const it of sorted) {
    const g = it.c?.g || 'none';
    counts[g] = (counts[g] || 0) + 1;
    if (mode === 'group' && prev !== null && g !== prev) while (seq.length % cols) seq.push(null);
    prev = g;
    seq.push(it.k);
  }
  // Pour the sequence into the pages in order; the last page grows if a grouped layout needs room.
  const per = perSpread();
  let at = 0;
  const out = pages.map((page, j) => {
    const L = layoutOf(page);
    let spreads = L.spreads;
    if (j === pages.length - 1) spreads = Math.max(spreads, Math.ceil((seq.length - at) / per));
    const slots = Array(spreads * per).fill(null);
    for (let sp = 0; sp < spreads; sp++) for (const i of spreadOrder(sp)) if (at < seq.length) slots[i] = seq[at++];
    return { page, spreads, slots, tray: L.ownTray };
  });
  return { pages: out, total: items.length, missing: items.filter(x => !x.c).length, counts };
}

function applyColorPlan(plan) {
  for (const { page, spreads, slots, tray } of plan.pages) page.layout = { slots, tray, spreads };
  placeMemo = trayMemo = null;
}

// Work out the colours the chosen scope still needs, then build the preview.
async function prepareColorModal(m) {
  const keys = scopeKeys(colorScopePages(m.scope));
  const srcs = new Map();
  for (const k of keys) { const s = colorSource(k); if (s && !colorKnown(s.id)) srcs.set(s.id, s); }
  m.total = srcs.size;
  m.done = 0;
  m.plan = null;
  const run = ++m.run;
  if (srcs.size) render({ keepModal: false });
  await Promise.all([...srcs.values()].map(s => computeColor(s).finally(() => {
    if (modal !== m || m.run !== run) return;
    m.done++;
    if (m.done % 6 === 0 || m.done === m.total) scheduleRender();
  })));
  if (modal !== m || m.run !== run) return;
  m.plan = colorPlan(m.scope, m.mode);
  render();
}

function renderColorModal() {
  const m = modal;
  const page = findPage(currentPage)?.page;
  const opt = (name, value, label, sub) => `<button type="button" class="seg${m[name] === value ? ' on' : ''}" data-action="color-opt" data-name="${name}" data-value="${value}"${m.phase === 'applied' ? ' disabled' : ''}><b>${label}</b><small>${sub}</small></button>`;
  let body;
  if (!m.plan) {
    const pct = m.total ? Math.round(100 * m.done / m.total) : 0;
    body = `<div class="cm-progress"><div class="cm-spin"></div><b>Reading the artwork colours…</b><span>${m.done} of ${m.total} cards · each card is only read once, then remembered</span>
      <div class="bar"><i style="transform:scaleX(${pct / 100})"></i></div></div>`;
  } else {
    const { cols, rows } = G();
    const mini = (slots, sp, side) => {
      let h = '';
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const k = slots[sp * 2 * cols * rows + r * 2 * cols + (side ? cols + c : c)];
        if (!k) { h += '<i class="cm-cell empty"></i>'; continue; }
        const col = colorOf(k), card = state.pockets[k]?.card;
        const img = card ? scanUrl(card, 'low') : null;
        h += `<i class="cm-cell" style="background:${col ? col.hex : '#4a5060'}">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : ''}</i>`;
      }
      return `<span class="cm-page" style="--c:${cols};--r:${rows}">${h}</span>`;
    };
    const spreads = m.plan.pages.flatMap(({ page: pg, spreads: n, slots }) => Array.from({ length: n }, (_, sp) =>
      `<div class="cm-spread"><div class="cm-sp-title">${esc(pg.title)}${n > 1 ? ` <span>${sp + 1}/${n}</span>` : ''}</div><div class="cm-sp">${mini(slots, sp, 0)}${mini(slots, sp, 1)}</div></div>`)).join('');
    const legend = COLOR_GROUPS.filter(g => m.plan.counts[g.id]).map(g => `<span class="cm-chip"><i style="background:${g.hex}"></i>${g.label} <b>${m.plan.counts[g.id]}</b></span>`).join('');
    body = `<div class="cm-legend">${legend}</div>
      ${m.plan.missing ? `<p class="hint">${m.plan.missing} card${m.plan.missing === 1 ? '' : 's'} had no readable artwork (image not online or not loading); they go at the end. ${m.phase === 'applied' ? '' : '<button type="button" class="small" data-action="color-retry">Try again</button>'}</p>` : ''}
      <div class="cm-preview">${spreads || '<p class="muted">No cards to arrange here yet.</p>'}</div>`;
  }
  const applied = m.phase === 'applied';
  return `
    <div class="modal-head"><h2>Arrange by color</h2><span class="spacer"></span><button data-action="close-modal" aria-label="Close">✕</button></div>
    <div class="cm-opts">
      <div class="cm-seg">${opt('mode', 'rainbow', 'Rainbow', 'red → orange → yellow → green → blue → purple, dark last')}${opt('mode', 'group', 'Group by color', 'colour families, each starting on a new row')}</div>
      <div class="cm-seg">${opt('scope', 'section', 'This section', esc(page?.title || '—'))}${opt('scope', 'binder', 'Whole binder', `${state.sections.reduce((n, g) => n + g.pages.length, 0)} sections`)}</div>
    </div>
    <div class="cm-body">${body}</div>
    <div class="row cm-foot">
      ${applied ? `<span class="cm-done">✓ Arranged ${m.plan.total} cards</span>` : `<span class="muted">${m.plan ? `Preview of ${m.plan.total} cards. Spare sleeves are left as they are.` : ''}</span>`}
      <span class="spacer"></span>
      ${applied ? '<button data-action="color-undo">Undo</button><button class="primary" data-action="close-modal">Done</button>'
        : `<button data-action="close-modal">Cancel</button><button class="primary" data-action="color-apply"${m.plan && m.plan.total ? '' : ' disabled'}>Apply</button>`}
    </div>`;
}

// ---------- actions ----------

function openPocket(key, slot) {
  const { fam, card } = pocketParts(key) || {};
  const name = fam ? tcgName(card) : state.pockets[key]?.card?.name || '';
  modal = pickerDefaults({ kind: 'pocket', key, pageId: currentPage, target: slot || null, query: name.replace(/[\s-]+(GX|EX|V|VMAX|VSTAR|ex)$/, '') });
}

// Sleeves of one spread in reading order: the left page row by row, then the right page.

// Put several picked cards into the binder: the first into the sleeve that was clicked, the rest
// into the next empty sleeves (this page, then the following pages). Returns how many didn't fit.
function placeCards(m, cards) {
  const queue = [...cards];
  const startPage = findPage(m.pageId)?.page;
  const start = m.target ? parseSlot(m.target) : null;
  const put = (L, area, i, r) => {
    const key = 'x:' + newId();
    state.pockets[key] = { card: cardRef(r, false) };
    L[area][i] = key;
  };
  // 1. the clicked sleeve
  if (m.key && queue.length) {
    state.pockets[m.key] = { ...(state.pockets[m.key] || {}), card: cardRef(queue.shift(), false), noAuto: false };
  } else if (startPage && start && queue.length) {
    const L = materialize(startPage);
    if (!L[start.area][start.i]) put(L, start.area, start.i, queue.shift());
  }
  if (!startPage || !start) return queue.length;
  // 2. the following empty sleeves
  if (start.area === 'tray') {
    const L = materialize(startPage);
    for (let i = start.i + 1; i < L.tray.length && queue.length; i++) if (!L.tray[i]) put(L, 'tray', i, queue.shift());
    return queue.length;
  }
  const pages = state.sections.flatMap(s => s.pages);
  const from = pages.indexOf(startPage);
  for (let p = from; p < pages.length && queue.length; p++) {
    const L = materialize(pages[p]);
    let order = Array.from({ length: L.spreads }, (_, s) => spreadOrder(s)).flat();
    if (p === from) order = order.slice(order.indexOf(start.i) + 1); // after the clicked sleeve
    for (const i of order) {
      if (!queue.length) break;
      if (!L.slots[i]) put(L, 'slots', i, queue.shift());
    }
  }
  return queue.length;
}

// Cards in a section: picked cards in its family pockets plus its extra cards.
function cardsInPage(page) {
  const L = layoutOf(page);
  const keys = new Set([...page.families.flatMap(f => f.cards.map(c => pocketId(f, c))), ...L.slots, ...L.ownTray].filter(Boolean));
  return [...keys].filter(k => state.pockets[k]?.card).length;
}
// Delete a section of the index; asks first when it holds cards. Undo is offered either way.
function deleteSection(id) {
  const found = findPage(id);
  if (!found) return;
  const { section, page } = found;
  const n = cardsInPage(page);
  if (n && !confirm(`Delete "${page.title}" and the ${n} card${n === 1 ? '' : 's'} in it?`)) return;
  remember(`Deleted "${page.title}".`);
  section.pages = section.pages.filter(p => p !== page);
  save();
}
// Remove an index title: its sections stay where they are, just without a title.
function removeGroup(id) {
  const i = state.sections.findIndex(g => g.id === id);
  const g = state.sections[i];
  if (!g) return;
  const n = g.pages.length;
  if (!confirm(`Remove the title "${g.title || 'Untitled'}"?${n ? ` Its ${n} section${n === 1 ? '' : 's'} stay${n === 1 ? 's' : ''}, without a title.` : ''}`)) return;
  remember(`Removed the title "${g.title}".`);
  if (!n && state.sections.length > 1) state.sections.splice(i, 1);
  else g.title = '';
  // Neighbouring untitled groups of the same kind become one.
  for (let j = state.sections.length - 1; j > 0; j--) {
    const a = state.sections[j - 1], b = state.sections[j];
    if (!a.title && !b.title && a.kind === b.kind) { a.pages.push(...b.pages); state.sections.splice(j, 1); }
  }
  save();
}
// Drag & drop in the index: move a title (with its sections) before another title, or to the end.
function moveGroup(id, beforeId) {
  const g = state.sections.find(x => x.id === id);
  if (!g || id === beforeId) return;
  state.sections = state.sections.filter(x => x !== g);
  const at = beforeId ? state.sections.findIndex(x => x.id === beforeId) : -1;
  state.sections.splice(at < 0 ? state.sections.length : at, 0, g);
  save();
}
// Drag & drop in the index: move a section before another one, or to the end of a group.
function moveSection(id, toGroup, beforeId) {
  const found = findPage(id);
  const group = state.sections.find(g => g.id === toGroup);
  if (!found || !group || id === beforeId) return;
  found.section.pages = found.section.pages.filter(p => p !== found.page);
  const at = beforeId ? group.pages.findIndex(p => p.id === beforeId) : -1;
  group.pages.splice(at < 0 ? group.pages.length : at, 0, found.page);
  save();
}

function moveFamily(famId, toPageId, toList) {
  const f = findFamily(famId);
  f.page[f.list].splice(f.index, 1);
  findPage(toPageId).page[toList].push(f.fam);
}

// One-step undo for deletions: a snapshot of the whole plan, offered for a few seconds.
let undo = null;
let trayGlow = null;
function remember(label) {
  if (undo) clearTimeout(undo.timer);
  undo = { label, snapshot: JSON.stringify(state) };
  undo.timer = setTimeout(() => { undo = null; render({ keepModal: true }); }, 8000);
}

function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

const actions = {
  go: el => { currentPage = el.dataset.page; history.replaceState(null, '', '#' + currentPage); window.scrollTo(0, 0); },
  'close-modal': () => { modal = null; },
  filter: el => { modal.filter = el.dataset.tier; scheduleQuery(200); },
  'pk-clear': () => {
    Object.assign(modal, { text: '', filter: 'all', set: '' });
    modal.types.clear();
    document.getElementById('pk-q').value = '';
    runQuery();
  },
  'pk-retry': () => { modal.error = null; runQuery(); },
  'open-db': () => { modal = pickerDefaults({ kind: 'db', query: '' }); },
  'pk-more': () => loadMoreCards(),
  'pk-quick': el => {
    const q = el.dataset.quick;
    if (q === 'newest-set') {
      modal.set = Object.entries(tcg.sets).filter(([id]) => !POCKET_SET.test(id)).sort((a, b) => b[1].order - a[1].order)[0]?.[0] || '';
      modal.sort = 'number';
    } else modal.filter = q;
    runQuery();
  },
  repick: () => {
    for (const pk of Object.values(state.pockets)) if (pk.card?.auto) pk.card = null;
    autoTried.clear();
    modal = null;
    save();
  },
  settings: () => { modal = { kind: 'settings' }; },
  pocket: el => (editMode ? openPocket(el.dataset.key, el.dataset.slot) : openFocus(el)),
  'empty-slot': el => {
    if (!editMode) return;
    modal = pickerDefaults({ kind: 'pocket', key: null, pageId: currentPage, target: el.dataset.slot, query: '' });
  },
  'toggle-own': el => {
    const key = el.dataset.key;
    state.pockets[key] = { ...(state.pockets[key] || {}), owned: !state.pockets[key]?.owned };
    save();
  },
  'toggle-owned': el => {
    state.pockets[modal.key] = { ...(state.pockets[modal.key] || {}), owned: el.checked };
    save();
  },
  'pk-select': el => togglePick(el.dataset.id),
  'pk-sel-clear': () => { modal.sel = []; },
  'pk-add-selected': () => {
    const m = modal;
    const cards = m.sel.map(x => x.r);
    if (!cards.length) return;
    remember('');
    const left = placeCards(m, cards);
    const added = cards.length - left;
    undo.label = `Added ${added} card${added === 1 ? '' : 's'}.` + (left ? ` ${left} didn't fit: no empty sleeves left after this one.` : '');
    modal = null;
    save();
  },
  'pick-card': (el, e) => {
    // With cards selected (or Ctrl/⌘/Shift held), a click selects instead of placing.
    if (modal.sel?.length || e?.ctrlKey || e?.metaKey || e?.shiftKey) { togglePick(el.dataset.id); return; }
    const r = modal.results.find(x => x.id === el.dataset.id);
    if (!modal.key) {
      // New extra card: create it in the empty pocket that was clicked.
      const key = 'x:' + newId();
      state.pockets[key] = { card: cardRef(r, false) };
      const L = materialize(findPage(modal.pageId).page);
      const { area, i } = parseSlot(modal.target);
      L[area][i] = key;
      modal.key = key;
    } else {
      state.pockets[modal.key] = { ...(state.pockets[modal.key] || {}), card: cardRef(r, false), noAuto: false };
    }
    save();
  },
  'clear-card': () => {
    state.pockets[modal.key] = { ...(state.pockets[modal.key] || {}), card: null, noAuto: true };
    save();
  },
  'delete-card': el => {
    const key = el.dataset.key;
    const parts = pocketParts(key);
    if (!parts) return;
    const label = parts.fam ? displayName(parts.card) : state.pockets[key]?.card?.name || 'card';
    remember(`Removed ${label}${parts.fam ? ` from ${parts.fam.name}` : ''}.`);
    if (parts.fam) {
      // A family card leaves its family; an emptied family is removed too.
      const f = findFamily(parts.fam.id);
      f.fam.cards = f.fam.cards.filter(c => cardKey(c) !== cardKey(parts.card));
      if (!f.fam.cards.length) f.page[f.list].splice(f.index, 1);
    } else {
      unplace(key);
    }
    delete state.pockets[key];
    save();
  },
  'color-arrange': () => {
    modal = { kind: 'color', mode: 'rainbow', scope: 'section', phase: 'preview', run: 0, total: 0, done: 0, plan: null };
    prepareColorModal(modal);
  },
  'color-opt': el => {
    if (modal?.kind !== 'color' || modal.phase === 'applied') return;
    modal[el.dataset.name] = el.dataset.value;
    if (el.dataset.name === 'scope') prepareColorModal(modal);
    else if (modal.plan) modal.plan = colorPlan(modal.scope, modal.mode);
  },
  'color-retry': () => {
    const m = modal;
    if (m?.kind !== 'color') return;
    for (const k of scopeKeys(colorScopePages(m.scope))) { const src = colorSource(k); if (src && colorCache[src.id]?.fail) delete colorCache[src.id]; }
    prepareColorModal(m);
  },
  'color-apply': () => {
    const m = modal;
    if (!m?.plan) return;
    m.snapshot = JSON.stringify(state);
    remember(`Arranged ${m.plan.total} cards by color.`);
    applyColorPlan(m.plan);
    m.phase = 'applied';
    save();
  },
  'color-undo': () => {
    const m = modal;
    if (!m?.snapshot) return;
    state = JSON.parse(m.snapshot);
    placeMemo = trayMemo = null;
    if (undo) { clearTimeout(undo.timer); undo = null; }
    m.snapshot = null;
    m.phase = 'preview';
    m.plan = colorPlan(m.scope, m.mode);
    save();
  },
  'toggle-shared-tray': el => {
    state.settings.sharedTray = el.checked;
    if (el.checked && !state.sharedTray) state.sharedTray = Array(TRAY_SIZE).fill(null);
    trayGlow = el.checked ? 'on' : 'off'; // book.js fades the glow in or out
    save();
  },
  undo: () => {
    if (!undo) return;
    placeMemo = trayMemo = null;
    state = JSON.parse(undo.snapshot);
    clearTimeout(undo.timer);
    undo = null;
    save();
  },
  'remove-extra': () => {
    unplace(modal.key);
    delete state.pockets[modal.key];
    modal = null;
    save();
  },
  'add-spread': () => {
    const L = materialize(findPage(currentPage).page);
    L.spreads += 1;
    save();
  },
  'reset-layout': () => {
    if (!confirm('Put every family card back in its automatic position? Extra cards go to the tray.')) return;
    const page = findPage(currentPage).page;
    const old = layoutOf(page);
    const extras = [...old.ownTray, ...old.slots].filter(k => k && isExtra(k));
    delete page.layout;
    if (extras.length) {
      materialize(page);
      const L = page.layout; // the page's own sleeves, even while the shared ones are shown
      for (const k of extras) {
        const t = L.tray.indexOf(null);
        if (t >= 0) L.tray[t] = k; else L.slots.push(k);
      }
    }
    save();
  },
  move: el => {
    const f = findFamily(el.dataset.fam);
    const j = f.index + Number(el.dataset.dir);
    const list = f.page[f.list];
    [list[f.index], list[j]] = [list[j], list[f.index]];
    save();
  },
  'to-bench': el => { const f = findFamily(el.dataset.fam); moveFamily(f.fam.id, f.page.id, 'bench'); save(); },
  'from-bench': el => { const f = findFamily(el.dataset.fam); moveFamily(f.fam.id, f.page.id, 'families'); save(); },
  'edit-fam': el => { modal = { kind: 'family', famId: el.dataset.fam }; },
  'new-fam': el => { modal = { kind: 'family', famId: null, list: el.dataset.list }; },
  'delete-fam': () => {
    const f = findFamily(modal.famId);
    if (!confirm(`Delete "${f.fam.name}"?`)) return;
    f.page[f.list].splice(f.index, 1);
    modal = null;
    save();
  },
  'add-page': el => { modal = { kind: 'text', title: 'New section', label: 'Section name', op: 'add-page', group: el.dataset.group || null }; },
  'rename-page': el => {
    const id = el.dataset.page || currentPage;
    modal = { kind: 'text', title: 'Rename section', label: 'Section name', value: findPage(id).page.title, op: 'rename-page', pageId: id };
  },
  'rename-group': el => {
    const g = state.sections.find(x => x.id === el.dataset.group);
    if (g) modal = { kind: 'text', title: 'Rename group', label: 'Group name', value: g.title, op: 'rename-group', group: g.id };
  },
  'ix-delete': el => deleteSection(el.dataset.page),
  'add-group': () => { modal = { kind: 'text', title: 'New title', label: 'Title', op: 'add-group' }; },
  'remove-group': el => removeGroup(el.dataset.group),
  'delete-page': () => deleteSection(currentPage),
  export: () => download(`binder-plan-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(state, null, 2)),
  import: () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json';
    input.onchange = async () => {
      try {
        const data = JSON.parse(await input.files[0].text());
        if (!data.sections) throw new Error('not a binder plan file');
        state = data; save(); modal = null; currentPage = 'overview'; render();
      } catch (e) { alert('Import failed: ' + e.message); }
    };
    input.click();
  },
  'clear-cache': () => {
    cache = { pokemon: {}, species: {}, chains: {} };
    localStorage.removeItem(CACHE_KEY);
    for (const k in valCache) delete valCache[k];
  },
  reset: () => {
    if (!confirm('Replace your whole plan, including owned cards, with the starting plan?')) return;
    state = buildSeed(); save(); modal = null; currentPage = 'overview';
    for (const k in valCache) delete valCache[k];
  },
};

const forms = {
  'search-cards': form => searchCards(form.q.value.trim()),
  'save-fam': form => {
    const cards = textToCards(form.cards.value);
    if (!cards.length) return;
    const data = { name: form.name.value.trim(), cards, note: form.note.value.trim() };
    if (modal.famId) {
      const f = findFamily(modal.famId);
      Object.assign(f.fam, data);
      if (form.page.value !== f.page.id) moveFamily(f.fam.id, form.page.value, f.list);
    } else {
      findPage(form.page.value).page[modal.list || 'families'].push({ id: newId(), ...data });
    }
    modal = null;
    save();
  },
  'save-settings': form => {
    const grid = GRID_SIZES.find(x => x.id === form.grid?.value);
    if (grid) changeGrid(grid.cols, grid.rows);
    state.settings.binderPockets = Math.max(8, Number(form.binderPockets.value) || 360);
    state.settings.requireMega = form.requireMega.checked;
    state.settings.tiers = RARITY_TIERS.filter(t => form['tier-' + t.id].checked).map(t => t.id);
    modal = null;
    save();
  },
  'submit-text': form => {
    const value = form.value.value.trim();
    if (modal.op === 'new-binder') {
      const id = 'b' + Date.now().toString(36);
      binders.list.push({ id, name: value });
      saveBinders();
      const st = buildEmptyBinder();
      const grid = GRID_SIZES.find(x => x.id === form.grid?.value) || GRID_SIZES[1];
      st.settings.grid = { cols: grid.cols, rows: grid.rows };
      localStorage.setItem(stateKeyFor(id), JSON.stringify(st));
      modal = null;
      setTimeout(() => switchBinder(id), 0); // after the dialog has closed
      return;
    }
    if (modal.op === 'rename-binder') {
      renameBinder(modal.id, value);
      modal = null;
      return;
    }
    if (modal.op === 'add-page') {
      const id = 'sp-' + newId();
      const group = state.sections.find(g => g.id === modal.group) || state.sections.find(g => g.kind === 'special') || state.sections[state.sections.length - 1];
      group.pages.push({ id, title: value, families: [], bench: [] });
      modal = null;
      save();
      setTimeout(() => goToPage(id), 0); // turn to the new section
      return;
    }
    if (modal.op === 'add-group') {
      state.sections.push({ id: 'g' + newId(), title: value, kind: 'special', pages: [] });
      modal = null;
      save();
      return;
    }
    if (modal.op === 'rename-group') {
      const g = state.sections.find(x => x.id === modal.group);
      if (g) g.title = value;
    } else {
      const found = findPage(modal.pageId || currentPage);
      if (found) found.page.title = value;
    }
    modal = null;
    save();
  },
};

document.addEventListener('click', e => {
  const el = e.target.closest('[data-action]');
  if (!el || el.tagName === 'FORM') return;
  if (el.dataset.action === 'close-modal' && e.target.closest('[data-stop]') && el.classList.contains('backdrop')) return;
  const fn = actions[el.dataset.action];
  if (!fn) return;
  if (el.tagName === 'INPUT') { fn(el); render(); return; }
  e.preventDefault();
  fn(el, e);
  render();
  runAutofill();
});
document.addEventListener('submit', e => {
  const fn = forms[e.target.dataset.action];
  if (!fn) return;
  e.preventDefault();
  fn(e.target);
  render();
  runAutofill();
});
let dragFrom = null;
const clearDragMarks = () => document.querySelectorAll('.drag-over, .dragging').forEach(x => x.classList.remove('drag-over', 'dragging'));
document.addEventListener('dragstart', e => {
  const el = e.target.closest?.('.pocket[data-key]');
  if (!el) return;
  if (!editMode) { e.preventDefault(); return; }
  hideTooltip();
  dragFrom = el.dataset.slot;
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', dragFrom);
  el.classList.add('dragging');
});
document.addEventListener('dragover', e => {
  const el = dragFrom && e.target.closest?.('[data-slot]');
  if (!el) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  if (!el.classList.contains('drag-over')) {
    document.querySelectorAll('.drag-over').forEach(x => x.classList.remove('drag-over'));
    el.classList.add('drag-over');
  }
});
document.addEventListener('drop', e => {
  const el = dragFrom && e.target.closest?.('[data-slot]');
  if (!el) return;
  e.preventDefault();
  dropCard(dragFrom, el.dataset.slot);
  dragFrom = null;
  render();
});
document.addEventListener('dragend', () => { dragFrom = null; clearDragMarks(); });

// Move the card in pocket `from` to pocket `to` on the current page (swapping if `to` is taken).
function dropCard(from, to) {
  if (!from || !to || from === to) return;
  const page = findPage(currentPage).page;
  const L = layoutOf(page);
  const a = parseSlot(from), b = parseSlot(to);
  const homeless = k => k && !isExtra(k) && !page.families.some(f => k.startsWith(f.id + '::'));
  // From the shared sleeves, a family card can only go back onto its own page.
  if ((a.area === 'tray' && b.area === 'slots' && homeless(L.tray[a.i])) || (b.area === 'tray' && a.area === 'slots' && homeless(L.tray[b.i]))) {
    const k = homeless(L.tray[a.i]) ? L.tray[a.i] : L.tray[b.i];
    notify(`${pocketParts(k)?.fam?.name || 'That family'} belongs on another page: it can only go back there.`);
  } else {
    moveCard(page, a, b);
    save();
  }
}

// Dragging cards in edit mode uses pointer events rather than the browser's drag & drop: during a
// native drag Windows swallows the mouse wheel, and here the wheel must keep scrolling the spare
// sleeves while a card is held. The card follows the pointer as a lifted copy.
let cardDrag = null, cardDragSwallow = false;
document.addEventListener('pointerdown', e => {
  if (!editMode || e.button !== 0 || e.pointerType === 'touch' || modal || cardFocus) return;
  const el = e.target.closest?.('.pocket[data-key][data-slot]');
  if (!el || e.target.closest('button')) return;
  cardDrag = { el, slot: el.dataset.slot, x: e.clientX, y: e.clientY, px: e.clientX, py: e.clientY, id: e.pointerId, active: false, raf: 0 };
});
document.addEventListener('pointermove', e => {
  const d = cardDrag;
  if (!d || e.pointerId !== d.id) return;
  d.px = e.clientX;
  d.py = e.clientY;
  if (!d.active) {
    if (Math.hypot(d.px - d.x, d.py - d.y) < 6) return;
    startCardDrag(d);
  }
  if (!d.raf) d.raf = requestAnimationFrame(() => { d.raf = 0; trackCardDrag(d); });
});
document.addEventListener('pointerup', e => { if (cardDrag && e.pointerId === cardDrag.id) endCardDrag(true); });
document.addEventListener('pointercancel', e => { if (cardDrag && e.pointerId === cardDrag.id) endCardDrag(false); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && cardDrag?.active) { e.stopImmediatePropagation(); endCardDrag(false); } }, true);
// Scrolling (wheel over the spare sleeves) moves pockets under a still pointer: re-check the target.
document.addEventListener('scroll', () => { if (cardDrag?.active) trackCardDrag(cardDrag); }, true);
document.addEventListener('click', e => {
  if (!cardDragSwallow) return;
  cardDragSwallow = false;
  e.stopPropagation();
  e.preventDefault();
}, true);

function startCardDrag(d) {
  d.active = true;
  dragFrom = d.slot;
  hideTooltip();
  window.getSelection()?.removeAllRanges();
  const r = d.el.getBoundingClientRect();
  d.dx = d.x - r.left;
  d.dy = d.y - r.top;
  const copy = d.el.cloneNode(true);
  copy.removeAttribute('data-action'); copy.removeAttribute('data-key'); copy.removeAttribute('data-slot'); copy.removeAttribute('tabindex');
  copy.classList.remove('dragging', 'drag-over');
  copy.style.zoom = String(r.width / parseFloat(getComputedStyle(d.el).width) || 1); // a 4×4 / 2×2 pocket keeps its on-screen size
  d.ghost = document.createElement('div');
  d.ghost.className = 'drag-ghost';
  d.ghost.appendChild(copy);
  document.body.appendChild(d.ghost);
  d.el.classList.add('dragging');
  document.body.classList.add('card-dragging');
  d.ghost.animate([{ opacity: 0.6, scale: '0.96' }, { opacity: 1, scale: '1.05' }], { duration: 160, easing: 'ease-out', fill: 'forwards' });
}

function trackCardDrag(d) {
  if (!d.ghost) return;
  d.ghost.style.transform = `translate(${d.px - d.dx}px, ${d.py - d.dy}px) rotate(-2.5deg)`;
  const hit = document.elementFromPoint(d.px, d.py)?.closest('[data-slot]') || null;
  if (hit !== d.over) {
    d.over?.classList.remove('drag-over');
    if (hit && hit.dataset.slot !== d.slot) hit.classList.add('drag-over');
    d.over = hit;
  }
  // Holding a card near the top or bottom edge of the spare sleeves scrolls them too.
  const tray = document.getElementById('tray-scroll');
  if (tray && !d.edgeTimer) {
    const tr = tray.getBoundingClientRect();
    const inside = d.px >= tr.left && d.px <= tr.right;
    const dir = inside && d.py >= tr.top && d.py < tr.top + 28 ? -1 : inside && d.py > tr.bottom - 28 && d.py <= tr.bottom ? 1 : 0;
    if (dir) d.edgeTimer = setTimeout(() => { d.edgeTimer = 0; tray.scrollBy({ top: dir * 120, behavior: 'smooth' }); if (cardDrag === d) trackCardDrag(d); }, 260);
  }
}

function endCardDrag(drop) {
  const d = cardDrag;
  cardDrag = null;
  if (!d || !d.active) return;
  cancelAnimationFrame(d.raf);
  clearTimeout(d.edgeTimer);
  trackCardDrag(d);
  const to = d.over?.dataset.slot;
  const ghost = d.ghost;
  const target = d.over;
  dragFrom = null;
  document.body.classList.remove('card-dragging');
  clearDragMarks();
  cardDragSwallow = true;
  setTimeout(() => { cardDragSwallow = false; }, 0);
  // The lifted copy settles into the pocket it was dropped on (or back where it came from).
  const home = drop && to && to !== d.slot ? target : document.querySelector(`[data-slot="${d.slot}"]`);
  const hr = home?.getBoundingClientRect();
  if (hr && !reducedMotion.matches) {
    const gr = ghost.getBoundingClientRect();
    ghost.animate([{ transform: ghost.style.transform, opacity: 1 }, { transform: `translate(${hr.left}px, ${hr.top}px) rotate(0deg) scale(${hr.width / gr.width * 1.05})`, opacity: 0.4 }],
      { duration: 180, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'forwards' }).finished.then(() => ghost.remove(), () => ghost.remove());
  } else ghost.remove();
  if (drop && to && to !== d.slot) dropCard(d.slot, to);
  render();
}

document.addEventListener('keydown', e => { if (e.key === 'Escape' && modal && !cardFocus) { modal = null; render(); } });
