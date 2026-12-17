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
// a '?' that shows a popup at once on hover or keyboard focus (the native title tooltip waits ~1 s);
// the popup sits on <body> with fixed position so the scrolling panel cannot clip it
function hintQ(heading, content) {
  const q = h('span', { class: 'hint-q', tabindex: 0, role: 'button', 'aria-label': heading }, '?');
  let pop = null;
  const show = () => {
    if (pop) return;
    pop = h('div', { class: 'hint-pop', role: 'tooltip' }, h('div', { class: 'hint-pop-head' }, heading), content());
    document.body.append(pop);
    const r = q.getBoundingClientRect(), pw = pop.offsetWidth, ph = pop.offsetHeight, m = 8;
    const left = Math.max(m, Math.min(r.left + r.width / 2 - pw / 2, innerWidth - pw - m));
    const below = r.bottom + 6 + ph <= innerHeight - m;
    pop.style.left = left + 'px';
    pop.style.top = (below ? r.bottom + 6 : Math.max(m, r.top - 6 - ph)) + 'px';
  };
  const hide = () => { pop?.remove(); pop = null; };
  q.addEventListener('mouseenter', show); q.addEventListener('mouseleave', hide);
  q.addEventListener('focus', show); q.addEventListener('blur', hide);
  q.addEventListener('keydown', e => { if (e.key === 'Escape') hide(); });
  q.addEventListener('click', e => e.preventDefault()); // a click on the label must not do anything else
  return q;
}
// adds a '?' with a plain text to the label of a field (nothing if there is no text)
// values: optional list of allowed values, shown with their one-line descriptions under the text
function hinted(fieldEl, heading, text, values) {
  const desc = values ? listDescOf(values) : {};
  if (text || values) fieldEl.querySelector('label').append(hintQ(heading, () => h('div', {},
    text ? h('div', {}, text) : null,
    values ? h('ul', { style: text ? 'margin-top:6px' : null }, values.map(v => h('li', {}, h('strong', {}, v), desc[v] ? ': ' + desc[v] : ''))) : null)));
  return fieldEl;
}
// shows only the values in a select made by selectInput: the '?' next to its label shows their descriptions
function plainOptions(sel, values) {
  for (const o of sel.options) if (o.value && values.includes(o.value)) o.textContent = o.value;
  sel.removeAttribute('title');
  return sel;
}
// field of a schema section with its description (and allowed values) behind a '?' next to the label
function schemaField(section, key, control, { values, required } = {}) {
  if (values && control.tagName === 'SELECT') plainOptions(control, values);
  return hinted(field(fieldLabel(section, key), control, null, required), fieldLabel(section, key), fieldHelp(section, key), values);
}
// '?' for a section heading (nothing if the schema has no description)
function headingHint(section, key) {
  const text = fieldHelp(section, key);
  return text ? hintQ(fieldLabel(section, key), () => h('div', {}, text)) : null;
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
  const desc = listDescOf(values);
  const el = h('select', { class: 'full' }, opt('', emptyLabel, cur ?? ''), values.map(v => opt(v, desc[v] ? `${v} – ${desc[v]}` : v, cur)));
  if (desc[cur]) el.title = desc[cur];
  if (cur != null && !values.includes(cur)) el.append(opt(cur, `${cur} (not in list)`, cur));
  el.addEventListener('change', () => mutate(() => setKey(obj, key, el.value), { key: uid + '.' + key, keepInspector: true }));
  return el;
}
// Ordered list of values, either from a fixed list or free text. The first one can be marked as main.
function chipList(obj, key, uid, values, { markFirst = false, placeholder = 'add…' } = {}) {
  const wrapEl = h('div', { class: 'chips' });
  const desc = values ? listDescOf(values) : {};
  const render = () => {
    wrapEl.innerHTML = '';
    const cur = obj[key] || [];
    cur.forEach((v, i) => {
      const bad = values && !values.includes(v);
      wrapEl.append(h('span', { class: 'chip' + (markFirst && i === 0 ? ' main' : ''), title: [markFirst && i === 0 ? 'main (first)' : bad ? 'not in the value list' : '', desc[v]].filter(Boolean).join(' · ') },
        (bad ? '⚠ ' : '') + v,
        markFirst && i > 0 ? h('button', { title: 'make main (move first)', onclick: () => { mutate(() => { const a = [...cur]; a.splice(i, 1); a.unshift(v); obj[key] = a; }, { keepInspector: true }); render(); } }, '↑') : null,
        h('button', { title: 'remove', onclick: () => { mutate(() => setKey(obj, key, cur.filter((_, j) => j !== i)), { keepInspector: true }); render(); } }, '×')));
    });
    if (values) {
      const left = values.filter(v => !cur.includes(v));
      if (left.length) {
        const s = h('select', {}, opt('', '+ add'), left.map(v => opt(v, desc[v] ? `${v} – ${desc[v]}` : v)));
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
    h('code', { class: 'muted', title: 'Assigned automatically' }, n.id),
    h('div', { class: 'actions' },
      h('button', { title: 'Move up', disabled: idx === 0, onclick: () => mutate(() => ops.move(n.id, idx - 1)) }, '↑'),
      h('button', { title: 'Move down', disabled: idx === arr.length - 1, onclick: () => mutate(() => ops.move(n.id, idx + 1)) }, '↓'),
      h('button', { class: 'danger', title: 'Delete this entry (Delete key)', onclick: () => deleteSelected() }, 'Delete'))));

  host.append(schemaField(sec, 'description', textInput(n, 'description', uid, { multiline: true }), { required: true }));

  for (const k of STAGE_FIELDS[stage]) {
    if (k === 'output_kinds') host.append(schemaField(sec, k, chipList(n, k, uid, L.output_kinds), { values: L.output_kinds, required: true }));
    else host.append(schemaField(sec, k, selectInput(n, k, uid, L[NODE_ENUMS[k]]), { values: L[NODE_ENUMS[k]], required: isRequired(sec, k) }));
  }

  // links are edited in the graph; here they are only listed
  host.append(h('h3', { class: 'sec' }, 'Links', hintQ('Links', () => h('div', {}, 'To add a link, drag the ● handle on the right edge of an entry onto an entry in the next column. To remove one, click the link and press Delete, or drag onto the linked entry again.'))));
  if (PREV[stage]) host.append(linkSummary('Receives from', doc.pathway[PREV[stage]].filter(o => (o.contributes_to || []).includes(n.id))));
  if (NEXT[stage]) host.append(linkSummary('Contributes to', (n.contributes_to || []).map(t => findNode(t) ? findNode(t).node : { id: t, missing: true }), n));

  if (stage !== 'inputs') {
    // indicators
    host.append(h('h3', { class: 'sec' }, `${fieldLabel(sec, 'indicators')} (${(n.indicators || []).length})`, headingHint(sec, 'indicators'),
      h('button', { onclick: () => { mutate(() => ops.addIndicator(n, { name: '', type: 'quantitative' })); openLast = 'ind'; renderSelection(); } }, '+ indicator')));
    (n.indicators || []).forEach((ind, i) => host.append(indicatorCard(n, ind, i, uid)));
    // evidence
    host.append(h('h3', { class: 'sec' }, `${fieldLabel(sec, 'evidence')} (${(n.evidence || []).length})`, headingHint(sec, 'evidence'),
      h('button', { onclick: () => { mutate(() => (n.evidence = [...(n.evidence || []), { description: '' }])); openLast = 'ev'; renderSelection(); } }, '+ evidence')));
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

function linkSummary(title, nodes, owner) {
  const box = h('div', { class: 'linksum' }, h('span', { class: 'muted' }, title + ': '));
  if (!nodes.length) box.append(h('span', { class: 'empty-note' }, 'none'));
  for (const o of nodes) {
    if (o.missing) {
      // a link to an id that does not exist cannot be fixed in the graph, so offer removal here
      box.append(h('span', { class: 'linkchip bad', title: 'This id does not exist in the next column' }, `unknown ${o.id}`,
        h('button', { title: 'remove', onclick: () => mutate(() => ops.unlink(owner.id, o.id)) }, '×')));
    } else {
      box.append(h('a', { class: 'linkchip', href: '#', title: o.description || '', onclick: e => { e.preventDefault(); select({ kind: 'node', id: o.id }, { scroll: true }); } }, trunc(o.description || o.id, 38)));
    }
  }
  return box;
}

const IS = 'indicator (shared)', ES = 'evidence (shared)';
const indLabel = (n, ref) => { const ind = (n.indicators || []).find(x => x.id === ref); return ind ? trunc(ind.name || ref, 34) : ref; };

function indicatorCard(n, ind, i, uid) {
  const id = `${uid}.ind${i}`;
  const isLast = openLast === 'ind' && i === n.indicators.length - 1;
  const sum = h('span', { class: 'sum-text' }, ind.name || '(unnamed indicator)');
  const evs = (n.evidence || []).filter(e => ind.id && (e.indicator_ref || []).includes(ind.id));
  const addEv = () => { mutate(() => (n.evidence = [...(n.evidence || []), { indicator_ref: [ind.id], description: '' }])); openLast = 'ev'; renderSelection(); };
  const card = h('details', { class: 'card', open: isLast },
    h('summary', {}, sum, h('code', { class: 'muted', title: 'Indicator id, assigned automatically' }, ind.id || ''), h('span', { class: 'muted' }, ind.type || ''),
      h('button', { title: 'remove indicator', onclick: e => { e.preventDefault(); mutate(() => ops.deleteIndicator(n, i)); renderSelection(); } }, '×')),
    h('div', { class: 'card-body' },
      schemaField(IS, 'name', (() => { const el = textInput(ind, 'name', id); el.addEventListener('input', () => (sum.textContent = el.value || '(unnamed indicator)')); return el; })(), { required: true }),
      h('div', { class: 'row2' },
        schemaField(IS, 'type', selectInput(ind, 'type', id, L.indicator_type), { values: L.indicator_type, required: true }),
        schemaField(IS, 'unit', textInput(ind, 'unit', id))),
      schemaField(IS, 'limitations', textInput(ind, 'limitations', id, { multiline: true, rows: 2 })),
      schemaField(IS, 'catalog_ref', textInput(ind, 'catalog_ref', id)),
      h('div', { class: 'ind-data' },
        h('span', { class: 'muted' }, 'Data from: '),
        evs.length ? evs.map(e => h('span', { class: 'linkchip', title: e.data_source || '' }, trunc(e.description || '(no description)', 40))) : h('span', { class: 'empty-note' }, 'no evidence yet '),
        h('button', { type: 'button', title: 'Add an evidence that supplies the data for this indicator', onclick: addEv }, '+ evidence for it'))));
  return card;
}
// indicator_ref: the indicators of the same entry this evidence supplies data for
function refChips(n, ev, uid) {
  const wrapEl = h('div', { class: 'chips' });
  const render = () => {
    wrapEl.innerHTML = '';
    const cur = ev.indicator_ref || [];
    const own = (n.indicators || []).filter(i => i.id);
    cur.forEach(r => {
      const bad = !own.some(i => i.id === r);
      wrapEl.append(h('span', { class: 'chip', title: bad ? 'not an indicator of this entry' : r }, (bad ? '⚠ ' : '') + indLabel(n, r),
        h('button', { title: 'remove', onclick: () => { mutate(() => setKey(ev, 'indicator_ref', cur.filter(x => x !== r)), { keepInspector: true }); render(); } }, '×')));
    });
    const left = own.filter(i => !cur.includes(i.id));
    if (left.length) {
      const s = h('select', {}, opt('', '+ indicator'), left.map(i => opt(i.id, `${trunc(i.name || i.id, 40)} (${i.id})`)));
      s.addEventListener('change', () => { if (s.value) { mutate(() => (ev.indicator_ref = [...cur, s.value]), { keepInspector: true }); render(); } });
      wrapEl.append(s);
    } else if (!cur.length) wrapEl.append(h('span', { class: 'empty-note' }, 'no indicators on this entry'));
  };
  render();
  return wrapEl;
}
function evidenceCard(n, ev, i, uid) {
  const id = `${uid}.ev${i}`;
  const isLast = openLast === 'ev' && i === n.evidence.length - 1;
  const sum = h('span', { class: 'sum-text' }, ev.description || '(no description)');
  const refs = (ev.indicator_ref || []).join(', ');
  return h('details', { class: 'card', open: isLast },
    h('summary', {}, sum, refs ? h('code', { class: 'muted', title: 'data for these indicators' }, '→ ' + refs) : null, h('span', { class: 'muted' }, ev.type || ''),
      h('button', { title: 'remove evidence', onclick: e => { e.preventDefault(); mutate(() => setKey(n, 'evidence', n.evidence.filter((_, j) => j !== i))); renderSelection(); } }, '×')),
    h('div', { class: 'card-body' },
      schemaField(ES, 'indicator_ref', refChips(n, ev, id)),
      schemaField(ES, 'description', (() => { const el = textInput(ev, 'description', id, { multiline: true, rows: 2 }); el.addEventListener('input', () => (sum.textContent = el.value || '(no description)')); return el; })(), { required: true }),
      h('div', { class: 'row2' },
        schemaField(ES, 'type', selectInput(ev, 'type', id, L.evidence_type), { values: L.evidence_type }),
        schemaField(ES, 'link', textInput(ev, 'link', id, { placeholder: 'https://…' }))),
      schemaField(ES, 'data_source', textInput(ev, 'data_source', id)),
      h('div', { class: 'row2' },
        schemaField(ES, 'collection_method', selectInput(ev, 'collection_method', id, L.collection_method), { values: L.collection_method }),
        schemaField(ES, 'availability', selectInput(ev, 'availability', id, L.availability), { values: L.availability })),
      schemaField(ES, 'effort', selectInput(ev, 'effort', id, L.effort), { values: L.effort }),
      schemaField(ES, 'limitations', textInput(ev, 'limitations', id, { multiline: true, rows: 2 }))));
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
  if (s.kind === 'node') {
    const f = findNode(s.id);
    const text = f && f.node.description ? ` “${trunc(f.node.description, 80)}”` : '';
    if (!confirm(`Delete ${s.id}${text}? Its links, indicators and evidence are deleted too. (It can be restored with Undo.)`)) return;
    mutate(() => ops.deleteNode(s.id)); toast(`Deleted ${s.id} (Undo with Ctrl/Cmd+Z)`); select(null);
  }
  else if (s.kind === 'edge') { mutate(() => ops.unlink(s.from, s.to)); select(null); }
}

// ---------- overview tab (service_activity_metadata + assessment_context) ----------
function renderOverview() {
  const host = document.getElementById('tab-overview');
  host.innerHTML = '';
  const m = doc.service_activity_metadata, c = doc.assessment_context;
  const sm = 'service_activity_metadata', sc = 'assessment_context';
  host.append(h('h3', { class: 'sec' }, 'Basic Information Of The Service or Activity'));
  const titleInp = h('input', { type: 'text', value: m.title ?? '' });
  const idShow = h('code', {}, m.id || '');
  titleInp.addEventListener('input', () => mutate(() => { const old = m.title; setKey(m, 'title', titleInp.value); syncMetaId(m, old); idShow.textContent = m.id; }, { key: 'meta.title', keepInspector: true }));
  host.append(hinted(field(fieldLabel(sm, 'title'), titleInp), fieldLabel(sm, 'title'), fieldHelp(sm, 'title')));
  const catSel = selectInput(m, 'category', 'meta', L.category);
  plainOptions(catSel, L.category);
  catSel.addEventListener('change', () => {
    // a type from another category no longer fits; clear it so the person picks a matching one
    if (m.type && TYPES[m.type] && TYPES[m.type].category !== m.category) mutate(() => delete m.type, { keepInspector: true });
    renderOverview();
  });
  const types = Object.keys(TYPES).filter(t => !m.category || TYPES[t].category === m.category);
  const typeSel = h('select', { class: 'full' }, opt('', '—', m.type ?? ''), types.map(t => opt(t, t, m.type)));
  if (m.type && !types.includes(m.type)) typeSel.append(opt(m.type, `${m.type} (does not match category)`, m.type));
  typeSel.addEventListener('change', () => { mutate(() => { setKey(m, 'type', typeSel.value); if (typeSel.value && !m.category) m.category = TYPES[typeSel.value].category; }, { keepInspector: true }); renderOverview(); });
  const typeField = field(fieldLabel(sm, 'type'), typeSel);
  // '?' next to the label: hovering shows the types to choose from (those of the chosen category, else all)
  typeField.querySelector('label').append(hintQ('Types', () => h('ul', {}, types.map(t =>
    h('li', {}, h('strong', {}, t), ` (${TYPES[t].rhythm})`, TYPES[t].description ? ': ' + TYPES[t].description : '')))));
  const catField = field(fieldLabel(sm, 'category'), catSel);
  const catDesc = listDescOf(L.category);
  catField.querySelector('label').append(hintQ('Categories', () => h('ul', {}, L.category.map(c =>
    h('li', {}, h('strong', {}, c), catDesc[c] ? ': ' + catDesc[c] : '')))));
  host.append(h('div', { class: 'row2' }, catField, typeField));
  host.append(hinted(field(fieldLabel(sm, 'description'), textInput(m, 'description', 'meta', { multiline: true })), fieldLabel(sm, 'description'), fieldHelp(sm, 'description')));
  host.append(hinted(field(fieldLabel(sm, 'target_audience'), textInput(m, 'target_audience', 'meta')), fieldLabel(sm, 'target_audience'), fieldHelp(sm, 'target_audience')));
  host.append(h('div', { class: 'row2' },
    hinted(field(fieldLabel(sm, 'id'), h('div', { style: 'padding:6px 0' }, idShow)), fieldLabel(sm, 'id'), fieldHelp(sm, 'id') + ' Assigned automatically from the title.'),
    hinted(field(fieldLabel(sm, 'language'), textInput(m, 'language', 'meta', { placeholder: 'en' })), fieldLabel(sm, 'language'), fieldHelp(sm, 'language'))));
  host.append(hinted(field(fieldLabel(sm, 'license'), textInput(m, 'license', 'meta', { placeholder: 'e.g. CC-BY-4.0' })), fieldLabel(sm, 'license'), fieldHelp(sm, 'license')));

  host.append(h('h3', { class: 'sec' }, `Assessment context of the impact pathway (schema ${S.version})`));
  host.append(hinted(field(fieldLabel(sc, 'purpose'), chipList(c, 'purpose', 'ctx', L.purpose, { markFirst: true })), fieldLabel(sc, 'purpose'), fieldHelp(sc, 'purpose'), L.purpose));
  host.append(hinted(field(fieldLabel(sc, 'stakeholders'), chipList(c, 'stakeholders', 'ctx', L.stakeholders)), fieldLabel(sc, 'stakeholders'), fieldHelp(sc, 'stakeholders'), L.stakeholders));
  host.append(h('div', { class: 'row2' },
    hinted(field(fieldLabel(sc, 'timing'), plainOptions(selectInput(c, 'timing', 'ctx', L.timing), L.timing)), fieldLabel(sc, 'timing'), fieldHelp(sc, 'timing'), L.timing),
    hinted(field(fieldLabel(sc, 'domain'), textInput(c, 'domain', 'ctx')), fieldLabel(sc, 'domain'), fieldHelp(sc, 'domain'))));
  host.append(hinted(field(fieldLabel(sc, 'infrastructure'), textInput(c, 'infrastructure', 'ctx')), fieldLabel(sc, 'infrastructure'), fieldHelp(sc, 'infrastructure')));
  host.append(hinted(field(fieldLabel(sc, 'key_actors'), chipList(c, 'key_actors', 'ctx', null, { placeholder: 'type + Enter' })), fieldLabel(sc, 'key_actors'), fieldHelp(sc, 'key_actors')));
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
  if (loadNotes.length) {
    host.append(h('details', { class: 'card', open: true }, h('summary', {}, h('span', { class: 'sum-text' }, `Changed while loading (${loadNotes.length})`)),
      h('div', { class: 'card-body' }, h('ul', { class: 'load-notes' }, loadNotes.map(n => h('li', {}, n))),
        h('p', { class: 'help' }, 'The editor lifted the file to the current schema, as scripts/migrate.py does. Save to keep the changes.'))));
  }
  host.append(h('p', { class: 'muted' }, 'Errors and warnings follow scripts/validate.py. Hints are editor suggestions based on the interview rules of the skill; they are not schema violations.'));
  for (const lvl of ['error', 'warning', 'hint']) issues.filter(x => x.level === lvl).forEach(x => host.append(issueEl(x)));
}
// Validation result shown next to the title of the Check tab
function updateCheckStatus() {
  const issues = validate();
  const cnt = l => issues.filter(x => x.level === l).length;
  const e = cnt('error');
  const el = document.getElementById('checkStatus');
  el.textContent = e ? `(${e} error${e > 1 ? 's' : ''})` : '(Valid)';
  el.className = e ? 'bad' : 'ok';
  el.parentElement.title = `Schema check: ${e} errors, ${cnt('warning')} warnings, ${cnt('hint')} hints`;
}

// ---------- YAML tab ----------
function renderYamlTab() {
  const host = document.getElementById('tab-yaml');
  host.innerHTML = '';
  const ta = h('textarea', { id: 'yamlText', spellcheck: 'false' });
  ta.value = toYaml();
  const apply = h('button', { class: 'primary', onclick: () => {
    try { const { d, notes } = parseYaml(ta.value); loadNotes = notes; replaceDoc(d); toast('YAML applied' + (notes.length ? ` · ${notes.length} change${notes.length > 1 ? 's' : ''} while loading (list under Check)` : '')); }
    catch (e) { toast('YAML error: ' + e.message); }
  } }, 'Apply changes');
  const copy = h('button', { onclick: () => navigator.clipboard.writeText(ta.value).then(() => toast('Copied')) }, 'Copy');
  host.append(h('div', { style: 'display:flex;gap:6px;margin-bottom:8px' }, apply, copy, h('span', { class: 'muted', style: 'align-self:center' }, 'Edit the YAML directly, then apply.')), ta);
}
