// Paneles de arte (2 huecos) y vista limpia. Cargar después de book.js.
(() => {
  const KEY = 'binder-panels';
  let panels = {};
  try { panels = JSON.parse(localStorage.getItem(KEY)) || {}; } catch {}
  const pid = page => binders.current + '/' + page;
  const store = () => {
    try { localStorage.setItem(KEY, JSON.stringify(panels)); }
    catch { alert('No queda espacio en el navegador. Quita algún panel.'); }
  };

  const basePageFace = pageFace;
  pageFace = function (sp, side, n) {
    const html = basePageFace(sp, side, n);
    const mine = sp && panels[pid(sp.page.id)];
    if (!mine) return html;
    const t = document.createElement('template');
    t.innerHTML = html;
    const { cols } = BOOK;
    const cells = [...t.content.querySelector('.pf-grid').children];
    cells.forEach((el, k) => { el.style.gridArea = `${Math.floor(k / cols) + 1} / ${k % cols + 1}`; });
    cells.forEach((el, k) => {
      const slot = el.dataset.slot, src = mine[slot];
      if (!src) return;
      const c = k % cols, start = c === cols - 1 ? c - 1 : c;
      const pair = [cells[k - c + start], cells[k - c + start + 1]];
      // nunca tapa una carta ni otro panel
      if (pair.some(p => !p?.parentNode || !p.classList.contains("empty"))) return;
      const panel = document.createElement('div');
      panel.className = 'art-panel';
      panel.dataset.panel = slot;
      panel.style.gridArea = `${Math.floor(k / cols) + 1} / ${start + 1} / auto / span 2`;
      const img = new Image();
      img.src = src; img.alt = ''; img.draggable = false;
      panel.append(img);
      pair[0].before(panel);
      pair.forEach(p => p.remove());
    });
    return t.innerHTML;
  };

  // Arrastrar una imagen desde el PC a un hueco vacío (en modo edición)
  const target = e => document.body.classList.contains('editing')
    && [...e.dataTransfer.types].includes('Files')
    && e.target.closest?.('#book .pocket.empty[data-slot]');
  addEventListener('dragover', e => {
    if (target(e)) { e.preventDefault(); e.stopPropagation(); }
  }, true);
  addEventListener('drop', async e => {
    const el = target(e);
    if (!el) return;
    e.preventDefault(); e.stopPropagation();
    const file = e.dataTransfer.files[0], slot = el.dataset.slot, page = pid(currentPage);
    if (!file?.type.startsWith('image/')) return;
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 900 / bmp.width);
    const cv = Object.assign(document.createElement('canvas'), { width: bmp.width * k, height: bmp.height * k });
    cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
    (panels[page] ||= {})[slot] = cv.toDataURL('image/jpeg', .85);
    store(); render();
  }, true);

  // Doble clic en un panel (en modo edición) para quitarlo
  addEventListener('dblclick', e => {
    const el = e.target.closest?.('.art-panel');
    if (!el || !document.body.classList.contains('editing')) return;
    delete panels[pid(currentPage)]?.[el.dataset.panel];
    store(); render();
  });

  const btn = document.createElement('button');
  btn.id = 'clean-toggle';
  btn.textContent = 'Vista limpia';
  btn.setAttribute('aria-pressed', 'false');
  btn.onclick = () => btn.setAttribute('aria-pressed', document.body.classList.toggle('clean'));
  document.body.append(btn);

  render();
})();