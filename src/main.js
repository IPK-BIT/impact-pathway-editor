// ---------- main: wiring ----------
function toast(msg, ms = 2600) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), ms);
}

onChange(info => {
  try { localStorage.setItem('ipe.doc', JSON.stringify(doc)); } catch (e) { /* storage full or disabled */ }
  document.getElementById('docTitle').textContent = doc.service_activity_metadata.title ? '· ' + doc.service_activity_metadata.title : '';
  if (state.sel && state.sel.kind === 'node' && !findNode(state.sel.id)) state.sel = null;
  drawGraph();
  updateCheckStatus();
  if (!info.keepInspector || state.tab === 'check' || state.tab === 'yaml') renderTab();
});

function loadText(text, label) {
  try {
    const { d, notes } = parseYaml(text);
    loadNotes = notes;
    state.sel = null;
    replaceDoc(d);
    setTab('overview');
    zoomFit();
    toast(`Loaded ${label}` + (notes.length ? ` · ${notes.length} change${notes.length > 1 ? 's' : ''} while loading, e.g. ${notes[0]} (list under Check)` : ''), notes.length ? 6000 : 2600);
  } catch (e) {
    toast('Could not read YAML: ' + e.message, 5000);
  }
}
function openFile(file) {
  const r = new FileReader();
  r.onload = () => loadText(r.result, file.name);
  r.readAsText(file);
}
function saveYaml() {
  const errs = validate().filter(x => x.level === 'error').length;
  download(baseName() + '.yaml', toYaml(), 'text/yaml');
  if (errs) toast(`Saved. Note: ${errs} schema error${errs > 1 ? 's' : ''} remain (see Check).`, 4000);
}

function initToolbar() {
  const actions = {
    new: () => { if (confirm('Start an empty pathway? (The current one can be restored with Undo.)')) { state.sel = null; loadNotes = []; replaceDoc(emptyDoc()); setTab('overview'); } },
    open: () => document.getElementById('fileInput').click(),
    save: saveYaml,
    png: () => exportPng(),
    svg: exportSvg,
    undo, redo,
    arrange: () => { mutate(() => ops.arrange()); toast('Entries reordered to reduce crossings'); },
    zoomin: () => setZoom(view.zoom * 1.15),
    zoomout: () => setZoom(view.zoom / 1.15),
    zoomfit: zoomFit,
    help: openHelp,
    details: () => setPanel('inspector', document.getElementById('inspector').hidden),
    assistant: () => {
      const open = document.getElementById('assistant').hidden;
      setPanel('assistant', open);
      if (open) document.getElementById('asInput').focus();
    },
  };
  document.querySelectorAll('[data-act]').forEach(b => b.addEventListener('click', () => actions[b.dataset.act]()));
  document.getElementById('fileInput').addEventListener('change', e => { if (e.target.files[0]) openFile(e.target.files[0]); e.target.value = ''; });
  const ex = document.getElementById('exampleSelect');
  // show each example by its title, sorted by title; the file name stays the value
  const exampleTitle = name => {
    try { return (jsyaml.load(DATA.examples[name]).service_activity_metadata || {}).title || name; } catch { return name; }
  };
  const examples = Object.keys(DATA.examples).map(name => ({ name, title: String(exampleTitle(name)) }))
    .sort((a, b) => a.title.localeCompare(b.title));
  for (const e of examples) ex.append(h('option', { value: e.name, title: e.name + '.yaml' }, e.title));
  ex.addEventListener('change', () => {
    const e = examples.find(x => x.name === ex.value);
    if (e) loadText(DATA.examples[e.name], `example “${e.title}”`);
    ex.value = '';
  });
  document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab)));
  document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => setPanel(b.dataset.close, false)));

  // drag & drop a YAML file anywhere
  window.addEventListener('dragover', e => { e.preventDefault(); document.body.classList.add('dragover'); });
  window.addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('dragover'); });
  window.addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('dragover'); const f = e.dataTransfer.files[0]; if (f) openFile(f); });

  window.addEventListener('keydown', e => {
    if (helpOpen()) return; // the dialog covers the editor; Escape closes it
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); saveYaml(); return; }
    if (typing) return;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { if (state.sel && state.sel.kind !== 'meta') { e.preventDefault(); deleteSelected(); } }
    if (e.key === 'Escape') select(null);
  });
}

// ---------- side panels: show/hide and resize ----------
const PANELS = { inspector: { toggle: 'detailsToggle', width: 390, min: 260 }, assistant: { toggle: 'assistantToggle', width: 400, min: 280 } };
const panelState = (() => {
  const saved = JSON.parse(localStorage.getItem('ipe.layout') || '{}');
  const st = {};
  for (const [k, p] of Object.entries(PANELS)) st[k] = { width: p.width, open: k === 'inspector' || localStorage.getItem('ipe.assistantOpen') === '1', ...(saved[k] || {}) };
  return st;
})();
function applyPanels() {
  for (const k of Object.keys(PANELS)) {
    const el = document.getElementById(k), st = panelState[k];
    el.hidden = !st.open;
    el.style.width = st.width + 'px';
    document.querySelector(`.resizer[data-panel="${k}"]`).hidden = !st.open;
    document.getElementById(PANELS[k].toggle).classList.toggle('on', st.open);
  }
}
function savePanels() { localStorage.setItem('ipe.layout', JSON.stringify(panelState)); }
function setPanel(k, open) {
  if (panelState[k].open === open) return;
  panelState[k].open = open;
  applyPanels(); savePanels();
}
function initPanels() {
  applyPanels();
  let drag = null;
  document.querySelectorAll('.resizer').forEach(r => {
    r.addEventListener('mousedown', e => {
      e.preventDefault();
      const k = r.dataset.panel;
      drag = { k, r, x0: e.clientX, w0: document.getElementById(k).offsetWidth };
      r.classList.add('active'); document.body.classList.add('resizing');
    });
    r.addEventListener('dblclick', () => { panelState[r.dataset.panel].width = PANELS[r.dataset.panel].width; applyPanels(); savePanels(); });
  });
  window.addEventListener('mousemove', e => {
    if (!drag) return;
    // keep at least 320 px for the graph
    const others = Object.keys(PANELS).filter(k => k !== drag.k && panelState[k].open).reduce((a, k) => a + document.getElementById(k).offsetWidth, 0);
    const max = Math.max(PANELS[drag.k].min, window.innerWidth - others - 320);
    panelState[drag.k].width = Math.round(Math.max(PANELS[drag.k].min, Math.min(max, drag.w0 - (e.clientX - drag.x0))));
    document.getElementById(drag.k).style.width = panelState[drag.k].width + 'px';
  });
  window.addEventListener('mouseup', () => {
    if (!drag) return;
    drag.r.classList.remove('active'); document.body.classList.remove('resizing');
    drag = null; savePanels();
  });
}

function boot() {
  initPanels();
  document.getElementById('appVersion').textContent = DATA.version || '';
  initToolbar();
  initGraphEvents();
  initAssistant().catch(e => console.error(e));
  let restored = false;
  const saved = localStorage.getItem('ipe.doc');
  if (saved) {
    try { const d = JSON.parse(saved); loadNotes = normalizeDoc(d); doc = d; restored = true; } catch (e) { /* ignore broken autosave */ }
  }
  if (!restored) { const first = Object.keys(DATA.examples).find(k => k.includes('summer')) || Object.keys(DATA.examples)[0]; const { d } = parseYaml(DATA.examples[first]); doc = d; }
  emitChange({ full: true });
  renderBridge();
  setTab('overview');
  requestAnimationFrame(zoomFit);
  if (restored) toast('Restored your last pathway from this browser' + (loadNotes.length ? ` · ${loadNotes[0]} (list under Check)` : ''));
}
// handle for the browser console and for tests
window.IPE = { get doc() { return doc; }, ops, mutate, validate, toYaml, parseYaml, loadText, runTool, renderMarkdown, renderSvg, computeLayout, select, undo, redo, addNodeUI, exportPng, exportSvg, bridgePrompt, extractPathway, importFromChat, asst, sendUser, isReady, cfg };
boot();
