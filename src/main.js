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
  updateBadge();
  if (!info.keepInspector || state.tab === 'check' || state.tab === 'yaml') renderTab();
});

function loadText(text, label) {
  try {
    const { d, notes } = parseYaml(text);
    state.sel = null;
    replaceDoc(d);
    setTab('overview');
    zoomFit();
    toast(`Loaded ${label}` + (notes.length ? ` · added missing ids: ${notes.join(', ')}` : ''));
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
    new: () => { if (confirm('Start an empty pathway? (The current one can be restored with Undo.)')) { state.sel = null; replaceDoc(emptyDoc()); setTab('overview'); } },
    open: () => document.getElementById('fileInput').click(),
    save: saveYaml,
    png: () => exportPng(),
    svg: exportSvg,
    undo, redo,
    arrange: () => { mutate(() => ops.arrange()); toast('Entries reordered to reduce crossings'); },
    zoomin: () => setZoom(view.zoom * 1.15),
    zoomout: () => setZoom(view.zoom / 1.15),
    zoomfit: zoomFit,
    check: () => setTab('check'),
    assistant: () => {
      const a = document.getElementById('assistant');
      a.hidden = !a.hidden;
      document.getElementById('assistantToggle').classList.toggle('on', !a.hidden);
      localStorage.setItem('ipe.assistantOpen', a.hidden ? '0' : '1');
      if (!a.hidden) document.getElementById('asInput').focus();
    },
  };
  document.querySelectorAll('[data-act]').forEach(b => b.addEventListener('click', () => actions[b.dataset.act]()));
  document.getElementById('fileInput').addEventListener('change', e => { if (e.target.files[0]) openFile(e.target.files[0]); e.target.value = ''; });
  const ex = document.getElementById('exampleSelect');
  for (const name of Object.keys(DATA.examples)) ex.append(h('option', { value: name }, name));
  ex.addEventListener('change', () => { if (ex.value) loadText(DATA.examples[ex.value], ex.value); ex.value = ''; });
  document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab)));
  if (localStorage.getItem('ipe.assistantOpen') === '1') actions.assistant();

  // drag & drop a YAML file anywhere
  window.addEventListener('dragover', e => { e.preventDefault(); document.body.classList.add('dragover'); });
  window.addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('dragover'); });
  window.addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('dragover'); const f = e.dataTransfer.files[0]; if (f) openFile(f); });

  window.addEventListener('keydown', e => {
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

function boot() {
  document.getElementById('appVersion').textContent = DATA.version || '';
  initToolbar();
  initGraphEvents();
  initAssistant();
  let restored = false;
  const saved = localStorage.getItem('ipe.doc');
  if (saved) {
    try { const d = JSON.parse(saved); normalizeDoc(d); doc = d; restored = true; } catch (e) { /* ignore broken autosave */ }
  }
  if (!restored) { const first = Object.keys(DATA.examples).find(k => k.includes('summer')) || Object.keys(DATA.examples)[0]; const { d } = parseYaml(DATA.examples[first]); doc = d; }
  emitChange({ full: true });
  setTab('overview');
  requestAnimationFrame(zoomFit);
  if (restored) toast('Restored your last pathway from this browser');
}
// handle for the browser console and for tests
window.IPE = { get doc() { return doc; }, ops, mutate, validate, toYaml, parseYaml, loadText, runTool, renderMarkdown, renderSvg, computeLayout, select, undo, redo, addNodeUI, exportPng, exportSvg };
boot();
