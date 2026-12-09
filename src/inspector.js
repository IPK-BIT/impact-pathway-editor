// ---------- inspector: forms for the selection, overview (metadata), check, YAML ----------
const state = { sel: null, tab: 'overview' };

function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return el;
}
const opt = (v, label, cur) => h('option', { value: v, selected: v === cur ? 'selected' : null }, label ?? v);

function field(label, control, help, required) {
  return h('div', { class: 'field' }, h('label', {}, label, required ? h('span', { class: 'req', title: 'required' }, '*') : null), control, help ? h('div', { class: 'help' }, help) : null);
}
// key identifies the field for undo merging
function textInput(obj, key, uid, { multiline = false, rows = 3, placeholder = '', onCommit } = {}) {
  const el = h(multiline ? 'textarea' : 'input', { type: multiline ? null : 'text', rows: multiline ? rows : null, placeholder, value: obj[key] ?? '' });
  el.addEventListener('input', () => mutate(() => setKey(obj, key, el.value), { key: uid + '.' + key, keepInspector: true }));
  if (onCommit) el.addEventListener('change', onCommit);
  return el;
}
function selectInput(obj, key, uid, values, { emptyLabel = '—' } = {}) {
  const cur = obj[key];
  const el = h('select', { class: 'full' }, opt('', emptyLabel, cur ?? ''), values.map(v => opt(v, v, cur)));
  if (cur != null && !values.includes(cur)) el.append(opt(cur, `${cur} (not in list)`, cur));
  el.addEventListener('change', () => mutate(() => setKey(obj, key, el.value), { key: uid + '.' + key, keepInspector: true }));
  return el;
}
// Ordered list of values, either from a fixed list or free text. The first one can be marked as main.
function chipList(obj, key, uid, values, { markFirst = false, placeholder = 'add…' } = {}) {
  const wrapEl = h('div', { class: 'chips' });
  const render = () => {
    wrapEl.innerHTML = '';
    const cur = obj[key] || [];
    cur.forEach((v, i) => {
      const bad = values && !values.includes(v);
      wrapEl.append(h('span', { class: 'chip' + (markFirst && i === 0 ? ' main' : ''), title: markFirst && i === 0 ? 'main (first)' : bad ? 'not in the value list' : '' },
        (bad ? '⚠ ' : '') + v,
        markFirst && i > 0 ? h('button', { title: 'make main (move first)', onclick: () => { mutate(() => { const a = [...cur]; a.splice(i, 1); a.unshift(v); obj[key] = a; }, { keepInspector: true }); render(); } }, '↑') : null,
        h('button', { title: 'remove', onclick: () => { mutate(() => setKey(obj, key, cur.filter((_, j) => j !== i)), { keepInspector: true }); render(); } }, '×')));
    });
    if (values) {
      const left = values.filter(v => !cur.includes(v));
      if (left.length) {
        const s = h('select', {}, opt('', '+ add'), left.map(v => opt(v)));
        s.addEventListener('change', () => { if (s.value) { mutate(() => (obj[key] = [...cur, s.value]), { keepInspector: true }); render(); } });
        wrapEl.append(s);
      }
    } else {
      const inp = h('input', { type: 'text', placeholder, size: 14 });
      inp.addEventListener('keydown', e => {
        if (e.key === 'Enter' && inp.value.trim()) { e.preventDefault(); const v = inp.value.trim(); mutate(() => (obj[key] = [...cur, v]), { keepInspector: true }); render(); wrapEl.querySelector('input').focus(); }
      });
      wrapEl.append(inp);
    }
  };
  render();
  return wrapEl;
}

// ---------- tabs ----------
function setTab(t) {
  state.tab = t;
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === t));
  document.querySelectorAll('.tab').forEach(el => el.classList.toggle('active', el.id === 'tab-' + t));
  renderTab(t);
}
function renderTab(t = state.tab) {
  if (t === 'selection') renderSelection();
  else if (t === 'overview') renderOverview();
  else if (t === 'check') renderCheck();
  else if (t === 'yaml') renderYamlTab();
}

function select(sel, opts = {}) {
  state.sel = sel;
  applyHighlight();
  if (sel && sel.kind === 'meta') setTab('overview');
  else if (sel) { setTab('selection'); if (sel.kind === 'node' && opts.scroll) scrollToNode(sel.id); }
  else if (state.tab === 'selection') renderSelection();
}

// ---------- selection tab ----------
function renderSelection() {
  const host = document.getElementById('tab-selection');
  host.innerHTML = '';
  const sel = state.sel;
  if (sel && sel.kind === 'edge') {
    const a = findNode(sel.from), b = findNode(sel.to);
    if (!a || !b) { state.sel = null; return renderSelection(); }
    host.append(
      h('h3', { class: 'sec' }, 'Link'),
      h('p', {}, h('code', {}, sel.from), ' ', trunc(a.node.description, 80)),
      h('p', { class: 'muted' }, 'contributes to'),
      h('p', {}, h('code', {}, sel.to), ' ', trunc(b.node.description, 80)),
      h('button', { class: 'danger', onclick: () => { mutate(() => ops.unlink(sel.from, sel.to)); select(null); } }, 'Remove link'));
    return;
  }
  const f = sel && sel.kind === 'node' ? findNode(sel.id) : null;
  if (!f) {
    host.append(h('p', { class: 'empty-note' }, 'Select an entry in the graph to edit it, or use “+ Add” at the bottom of a column.'));
    return;
  }
  renderNodeForm(host, f.stage, f.node);
}

function renderNodeForm(host, stage, n) {
  const sec = SCHEMA_SECTION[stage];
  const uid = 'node:' + n.id;
  const c = STAGE_COLORS[stage];
  const arr = doc.pathway[stage];
  const idx = arr.indexOf(n);
  host.append(h('div', { class: 'ins-head' },
    h('span', { class: 'stage-pill', style: `background:${c.fill};color:${c.text ? '#fff' : c.head};border:1px solid ${c.stroke}` }, STAGE_SINGULAR[stage]),
    h('code', {}, n.id),
    h('div', { class: 'actions' },
      h('button', { title: 'Move up', disabled: idx === 0, onclick: () => mutate(() => ops.move(n.id, idx - 1)) }, '↑'),
      h('button', { title: 'Move down', disabled: idx === arr.length - 1, onclick: () => mutate(() => ops.move(n.id, idx + 1)) }, '↓'),
      h('button', { class: 'danger', title: 'Delete this entry (Delete key)', onclick: () => deleteSelected() }, 'Delete'))));

  host.append(field('Description', textInput(n, 'description', uid, { multiline: true }), fieldHelp(sec, 'description'), true));

  const idInp = h('input', { type: 'text', value: n.id });
  idInp.addEventListener('change', () => {
    try { const nid = mutate(() => ops.renameId(n.id, idInp.value)); state.sel = { kind: 'node', id: nid }; renderSelection(); }
    catch (e) { toast(e.message); idInp.value = n.id; }
  });
  const fieldsRow = [];
  for (const k of STAGE_FIELDS[stage]) {
    if (k === 'output_kinds') fieldsRow.push(field('Output kinds', chipList(n, k, uid, L.output_kinds), fieldHelp(sec, k), true));
    else fieldsRow.push(field(k.replace(/_/g, ' '), selectInput(n, k, uid, L[NODE_ENUMS[k]]), fieldHelp(sec, k), isRequired(sec, k)));
  }
  host.append(...fieldsRow);
  host.append(field('id', idInp, 'Used for links. Renaming updates all links.'));

  // links
  if (PREV[stage]) host.append(linkList('Receives from', PREV[stage], n, 'in'));
  if (NEXT[stage]) host.append(linkList('Contributes to', NEXT[stage], n, 'out'));

  if (stage !== 'inputs') {
    // indicators
    host.append(h('h3', { class: 'sec' }, `Indicators (${(n.indicators || []).length})`,
      h('button', { onclick: () => { mutate(() => (n.indicators = [...(n.indicators || []), { name: '', type: 'quantitative' }])); openLast = 'ind'; renderSelection(); } }, '+ indicator')));
    if (!(n.indicators || []).length) host.append(h('p', { class: 'empty-note' }, fieldHelp(sec, 'indicators')));
    (n.indicators || []).forEach((ind, i) => host.append(indicatorCard(n, ind, i, uid)));
    // evidence
    host.append(h('h3', { class: 'sec' }, `Evidence (${(n.evidence || []).length})`,
      h('button', { onclick: () => { mutate(() => (n.evidence = [...(n.evidence || []), { description: '' }])); openLast = 'ev'; renderSelection(); } }, '+ evidence')));
    if (!(n.evidence || []).length) host.append(h('p', { class: 'empty-note' }, fieldHelp(sec, 'evidence')));
    (n.evidence || []).forEach((ev, i) => host.append(evidenceCard(n, ev, i, uid)));
  }
  // unknown keys are kept and shown
  const known = new Set([...KEY_ORDER.node]);
  const extra = Object.fromEntries(Object.entries(n).filter(([k]) => !known.has(k)));
  if (Object.keys(extra).length) host.append(h('h3', { class: 'sec' }, 'Other fields (kept on save)'), h('pre', { class: 'extra' }, jsyaml.dump(extra)));
  // local issues
  const issues = validate().filter(x => x.id === n.id);
  if (issues.length) {
    host.append(h('h3', { class: 'sec' }, 'Check'));
    issues.forEach(x => host.append(issueEl(x, false)));
  }
  openLast = null;
}
let openLast = null;

function linkList(title, otherStage, n, dir) {
  const box = h('div', { class: 'linklist' });
  const others = doc.pathway[otherStage];
  if (!others.length) box.append(h('div', { class: 'empty-note', style: 'padding:6px 8px' }, `No ${otherStage} yet.`));
  for (const o of others) {
    const on = dir === 'out' ? (n.contributes_to || []).includes(o.id) : (o.contributes_to || []).includes(n.id);
    const cb = h('input', { type: 'checkbox', checked: on });
    cb.addEventListener('change', () => {
      const [a, b] = dir === 'out' ? [n.id, o.id] : [o.id, n.id];
      mutate(() => (cb.checked ? ops.link(a, b) : ops.unlink(a, b)), { keepInspector: true });
    });
    box.append(h('label', {}, cb, h('span', {}, h('code', {}, o.id), ' ', trunc(o.description, 70))));
  }
  // dangling references
  if (dir === 'out') for (const t of n.contributes_to || []) if (!others.some(o => o.id === t)) {
    box.append(h('label', { style: 'color:var(--err)' }, h('button', { onclick: () => { mutate(() => ops.unlink(n.id, t)); renderSelection(); } }, '×'), ` unknown id ${t}`));
  }
  return h('div', {}, h('h3', { class: 'sec' }, title + ` (${otherStage})`), box);
}

function indicatorCard(n, ind, i, uid) {
  const id = `${uid}.ind${i}`;
  const isLast = openLast === 'ind' && i === n.indicators.length - 1;
  const sum = h('span', { class: 'sum-text' }, ind.name || '(unnamed indicator)');
  const card = h('details', { class: 'card', open: isLast },
    h('summary', {}, sum, h('span', { class: 'muted' }, ind.type || ''),
      h('button', { title: 'remove indicator', onclick: e => { e.preventDefault(); mutate(() => setKey(n, 'indicators', n.indicators.filter((_, j) => j !== i))); renderSelection(); } }, '×')),
    h('div', { class: 'card-body' },
      field('Name', (() => { const el = textInput(ind, 'name', id); el.addEventListener('input', () => (sum.textContent = el.value || '(unnamed indicator)')); return el; })(), null, true),
      h('div', { class: 'row2' },
        field('Type', selectInput(ind, 'type', id, L.indicator_type), null, true),
        field('Unit', textInput(ind, 'unit', id))),
      field('Data source', textInput(ind, 'data_source', id), fieldHelp('indicator (shared)', 'data_source')),
      h('div', { class: 'row2' },
        field('Collection method', selectInput(ind, 'collection_method', id, L.collection_method)),
        field('Availability', selectInput(ind, 'availability', id, L.availability))),
      h('div', { class: 'row2' },
        field('Effort', selectInput(ind, 'effort', id, L.effort)),
        field('Catalogue ref.', textInput(ind, 'catalog_ref', id))),
      field('Limitations', textInput(ind, 'limitations', id, { multiline: true, rows: 2 }), fieldHelp('indicator (shared)', 'limitations'))));
  return card;
}
function evidenceCard(n, ev, i, uid) {
  const id = `${uid}.ev${i}`;
  const isLast = openLast === 'ev' && i === n.evidence.length - 1;
  const sum = h('span', { class: 'sum-text' }, ev.description || '(no description)');
  return h('details', { class: 'card', open: isLast },
    h('summary', {}, sum, h('span', { class: 'muted' }, ev.type || ''),
      h('button', { title: 'remove evidence', onclick: e => { e.preventDefault(); mutate(() => setKey(n, 'evidence', n.evidence.filter((_, j) => j !== i))); renderSelection(); } }, '×')),
    h('div', { class: 'card-body' },
      field('Description', (() => { const el = textInput(ev, 'description', id, { multiline: true, rows: 2 }); el.addEventListener('input', () => (sum.textContent = el.value || '(no description)')); return el; })(), fieldHelp('evidence (shared)', 'description'), true),
      field('Type', selectInput(ev, 'type', id, L.evidence_type)),
      field('Link', textInput(ev, 'link', id, { placeholder: 'https://…' }))));
}

function addNodeUI(stage) {
  let n;
  mutate(() => {
    const fields = {};
    if (stage === 'inputs') fields.kind = undefined;
    n = ops.addNode(stage, fields);
    // convenience: link from the selected entry if it sits in the previous column
    const s = state.sel && state.sel.kind === 'node' ? findNode(state.sel.id) : null;
    if (s && NEXT[s.stage] === stage) ops.link(s.node.id, n.id);
  });
  select({ kind: 'node', id: n.id }, { scroll: true });
  setTimeout(() => { const t = document.querySelector('#tab-selection textarea'); if (t) t.focus(); }, 0);
}
function deleteSelected() {
  const s = state.sel;
  if (!s) return;
  if (s.kind === 'node') { mutate(() => ops.deleteNode(s.id)); toast(`Deleted ${s.id} (Undo with Ctrl/Cmd+Z)`); select(null); }
  else if (s.kind === 'edge') { mutate(() => ops.unlink(s.from, s.to)); select(null); }
}

// ---------- overview tab (service_activity_metadata + assessment_context) ----------
function renderOverview() {
  const host = document.getElementById('tab-overview');
  host.innerHTML = '';
  const m = doc.service_activity_metadata, c = doc.assessment_context;
  const sm = 'service_activity_metadata', sc = 'assessment_context';
  host.append(h('h3', { class: 'sec' }, 'Service or activity'));
  host.append(field('Title', textInput(m, 'title', 'meta'), fieldHelp(sm, 'title'), true));
  const catSel = selectInput(m, 'category', 'meta', L.category);
  catSel.addEventListener('change', () => renderOverview());
  const types = Object.keys(TYPES).filter(t => !m.category || TYPES[t].category === m.category);
  const typeSel = h('select', { class: 'full' }, opt('', '—', m.type ?? ''), types.map(t => opt(t, `${t} (${TYPES[t].rhythm})`, m.type)));
  if (m.type && !types.includes(m.type)) typeSel.append(opt(m.type, `${m.type} (does not match category)`, m.type));
  typeSel.addEventListener('change', () => { mutate(() => { setKey(m, 'type', typeSel.value); if (typeSel.value && !m.category) m.category = TYPES[typeSel.value].category; }, { keepInspector: true }); renderOverview(); });
  host.append(h('div', { class: 'row2' }, field('Category', catSel, null, true), field('Type', typeSel, null, true)));
  host.append(h('div', { class: 'help', style: 'margin:-6px 0 10px' }, fieldHelp(sm, 'type')));
  host.append(field('Description', textInput(m, 'description', 'meta', { multiline: true }), fieldHelp(sm, 'description'), true));
  host.append(field('Target audience', textInput(m, 'target_audience', 'meta'), fieldHelp(sm, 'target_audience'), true));
  host.append(h('div', { class: 'row2' },
    field('id', textInput(m, 'id', 'meta', { placeholder: 'no spaces' }), null, true),
    field('Language', textInput(m, 'language', 'meta', { placeholder: 'en' }), null, true)));
  host.append(field('License (of this entry)', textInput(m, 'license', 'meta', { placeholder: 'e.g. CC-BY-4.0' }), fieldHelp(sm, 'license')));

  host.append(h('h3', { class: 'sec' }, 'Assessment context'));
  host.append(field('Purpose', chipList(c, 'purpose', 'ctx', L.purpose, { markFirst: true }), fieldHelp(sc, 'purpose')));
  host.append(field('Stakeholders', chipList(c, 'stakeholders', 'ctx', L.stakeholders), fieldHelp(sc, 'stakeholders')));
  host.append(h('div', { class: 'row2' },
    field('Timing', selectInput(c, 'timing', 'ctx', L.timing)),
    field('Domain', textInput(c, 'domain', 'ctx'))));
  host.append(field('Infrastructure', textInput(c, 'infrastructure', 'ctx'), fieldHelp(sc, 'infrastructure')));
  host.append(field('Key actors', chipList(c, 'key_actors', 'ctx', null, { placeholder: 'type + Enter' }), fieldHelp(sc, 'key_actors')));
  const issues = validate().filter(x => x.id === '@meta');
  if (issues.length) { host.append(h('h3', { class: 'sec' }, 'Check')); issues.forEach(x => host.append(issueEl(x, false))); }
}

// ---------- check tab ----------
function issueEl(x, clickable = true) {
  const el = h('div', { class: `issue ${x.level}${clickable && x.id ? ' clickable' : ''}` }, h('span', { class: 'lvl' }, x.level), h('span', {}, x.msg));
  if (clickable && x.id) el.addEventListener('click', () => (x.id === '@meta' ? select({ kind: 'meta' }) : select({ kind: 'node', id: x.id }, { scroll: true })));
  return el;
}
function renderCheck() {
  const host = document.getElementById('tab-check');
  host.innerHTML = '';
  const issues = validate();
  const cnt = l => issues.filter(x => x.level === l).length;
  host.append(h('p', {}, h('strong', {}, cnt('error') ? 'NOT VALID' : 'VALID'), ` · ${cnt('error')} errors, ${cnt('warning')} warnings, ${cnt('hint')} hints`));
  host.append(h('p', { class: 'muted' }, 'Errors and warnings follow scripts/validate.py. Hints are editor suggestions based on the interview rules of the skill; they are not schema violations.'));
  for (const lvl of ['error', 'warning', 'hint']) issues.filter(x => x.level === lvl).forEach(x => host.append(issueEl(x)));
}
function updateBadge() {
  const issues = validate();
  const e = issues.filter(x => x.level === 'error').length, w = issues.filter(x => x.level === 'warning').length;
  const b = document.getElementById('checkBadge');
  b.textContent = e ? `✕ ${e} error${e > 1 ? 's' : ''}${w ? `, ${w} warn.` : ''}` : w ? `✓ valid · ${w} warn.` : '✓ valid';
  b.className = 'badge ' + (e ? 'bad' : 'ok');
}

// ---------- YAML tab ----------
function renderYamlTab() {
  const host = document.getElementById('tab-yaml');
  host.innerHTML = '';
  const ta = h('textarea', { id: 'yamlText', spellcheck: 'false' });
  ta.value = toYaml();
  const apply = h('button', { class: 'primary', onclick: () => {
    try { const { d, notes } = parseYaml(ta.value); replaceDoc(d); toast('YAML applied' + (notes.length ? ` (added ids: ${notes.join(', ')})` : '')); }
    catch (e) { toast('YAML error: ' + e.message); }
  } }, 'Apply changes');
  const copy = h('button', { onclick: () => navigator.clipboard.writeText(ta.value).then(() => toast('Copied')) }, 'Copy');
  host.append(h('div', { style: 'display:flex;gap:6px;margin-bottom:8px' }, apply, copy, h('span', { class: 'muted', style: 'align-self:center' }, 'Edit the YAML directly, then apply.')), ta);
}
