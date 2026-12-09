// ---------- assistant: Claude chat with tools that edit the pathway ----------
// The Anthropic TypeScript SDK is loaded on demand from a CDN, so the editor itself works offline.
const SDK_URL = 'https://esm.sh/@anthropic-ai/sdk@1.18.0';
const MODELS = [
  ['claude-opus-5-5', 'Claude Opus 5.5'],
  ['claude-sonnet-5-5', 'Claude Sonnet 5.5'],
  ['claude-haiku-5-5', 'Claude Haiku 5.5'],
];
// models that accept the server-side refusal fallback
const FALLBACK_MODELS = new Set(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-fable-5-2', 'claude-fable-5-1', 'claude-opus-5']);
const MAX_TOOL_ROUNDS = 25;

const asst = {
  settings: Object.assign({ model: 'claude-opus-5-5', effort: 'medium', remember: false, apiKey: '' }, JSON.parse(localStorage.getItem('ipe.assistant') || '{}')),
  messages: [],      // API conversation
  lastSentYaml: null,
  busy: false,
  stream: null,
  Anthropic: null,
};
if (!asst.settings.apiKey) asst.settings.apiKey = sessionStorage.getItem('ipe.key') || '';

function saveAsstSettings() {
  const s = { ...asst.settings };
  if (!s.remember) { sessionStorage.setItem('ipe.key', s.apiKey || ''); delete s.apiKey; }
  localStorage.setItem('ipe.assistant', JSON.stringify(s));
}

function systemPrompt() {
  return [
    DATA.skill_md.replace(/^---[\s\S]*?---\s*/, ''),
    '\n\n# references/schema.md\n\n' + DATA.schema_md,
    '\n\n# references/index.md\n\n' + DATA.index_md,
    `\n\n# You are running inside the Impact Pathway Editor

The person works in a browser-based graph editor that shows the pathway as five columns (inputs → activities → outputs → outcomes → impacts) with links. This changes how you apply the skill above:

- The files and scripts named in the skill are not available here. The schema and the example index are included above. Open a full example with the tool \`get_example\`. Instead of scripts/validate.py, use \`validate_pathway\`. You cannot create or read Excel files here; if someone needs the template, tell them to use the impact-pathway-interview skill elsewhere.
- Every user message starts with an <editor_state> block: the current pathway as YAML (or a note that it has not changed since you last saw it) and the entry the person has selected. The person can edit the graph by hand between messages, so trust the latest state over your memory.
- The pathway in the editor is the partial pathway you keep during the interview. Write each answer into it with the tools as soon as you have it, instead of pasting YAML into the chat. The person sees each change in the graph right away and can undo it.
- Ask before you delete entries the person wrote, or before you replace the whole pathway, unless they asked for it.
- After a series of changes, run \`validate_pathway\` and fix what it reports or tell the person what still needs their input.
- Keep chat replies short: the graph shows the content, so summarise what you changed in a sentence or two and then ask the next question. One question at a time.
- Refer to entries by their description and id, e.g. "Reviewed datasets published with a DOI (out-1)".`,
  ].join('');
}

const OBJ = { type: 'object', additionalProperties: true };
const TOOLS = [
  { name: 'get_pathway', description: 'Return the current pathway as YAML. Use it when you need to re-read the state after several changes.', input_schema: { type: 'object', properties: {} } },
  { name: 'validate_pathway', description: 'Check the pathway against the schema (same rules as scripts/validate.py) and return errors, warnings and editor hints.', input_schema: { type: 'object', properties: {} } },
  { name: 'set_metadata', description: 'Set fields of service_activity_metadata or assessment_context. Only the given fields change; set a field to null to remove it. List fields (purpose, stakeholders, key_actors) are replaced as a whole.',
    input_schema: { type: 'object', properties: { section: { type: 'string', enum: ['service_activity_metadata', 'assessment_context'] }, fields: OBJ }, required: ['section', 'fields'] } },
  { name: 'add_entry', description: 'Add an entry to a stage of the pathway. Returns the new id. Optionally link it to existing entries: contributes_to lists ids in the next stage, receives_from lists ids in the previous stage.',
    input_schema: { type: 'object', properties: {
      stage: { type: 'string', enum: STAGES },
      description: { type: 'string' },
      fields: { ...OBJ, description: 'Other fields of the entry, e.g. kind, output_kinds, change_in, impact_area, timeframe, indicators, evidence.' },
      contributes_to: { type: 'array', items: { type: 'string' } },
      receives_from: { type: 'array', items: { type: 'string' } },
    }, required: ['stage', 'description'] } },
  { name: 'update_entry', description: 'Change fields of an existing entry. Only the given fields change; null removes a field. indicators, evidence, output_kinds and contributes_to are replaced as a whole list. Setting id renames the entry and updates all links.',
    input_schema: { type: 'object', properties: { id: { type: 'string' }, fields: OBJ }, required: ['id', 'fields'] } },
  { name: 'delete_entry', description: 'Delete an entry and all links to it.', input_schema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
  { name: 'link', description: 'Link an entry to an entry in the next stage (adds `to` to contributes_to of `from`).', input_schema: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' } }, required: ['from', 'to'] } },
  { name: 'unlink', description: 'Remove a link between two entries.', input_schema: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' } }, required: ['from', 'to'] } },
  { name: 'add_indicator', description: 'Append one indicator to an activity, output, outcome or impact. name and type are required; fill the other fields where you can.',
    input_schema: { type: 'object', properties: { entry_id: { type: 'string' }, indicator: { type: 'object', properties: {
      name: { type: 'string' }, type: { type: 'string', enum: L.indicator_type }, unit: { type: 'string' }, data_source: { type: 'string' },
      collection_method: { type: 'string', enum: L.collection_method }, availability: { type: 'string', enum: L.availability }, effort: { type: 'string', enum: L.effort },
      limitations: { type: 'string' }, catalog_ref: { type: 'string' } }, required: ['name', 'type'] } }, required: ['entry_id', 'indicator'] } },
  { name: 'add_evidence', description: 'Append one evidence object to an activity, output, outcome or impact.',
    input_schema: { type: 'object', properties: { entry_id: { type: 'string' }, evidence: { type: 'object', properties: {
      description: { type: 'string' }, type: { type: 'string', enum: L.evidence_type }, link: { type: 'string' } }, required: ['description'] } }, required: ['entry_id', 'evidence'] } },
  { name: 'select_entry', description: 'Select and scroll to an entry in the graph so the person sees what you are talking about.', input_schema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
  { name: 'get_example', description: 'Return the full YAML of an example pathway from references/examples.', input_schema: { type: 'object', properties: { name: { type: 'string', enum: Object.keys(DATA.examples) } }, required: ['name'] } },
  { name: 'replace_pathway', description: 'Replace the whole document with the given YAML (all three blocks). Only when starting from scratch or when the person asked for it.', input_schema: { type: 'object', properties: { yaml: { type: 'string' } }, required: ['yaml'] } },
];

// Value checks so the model gets a clear error instead of silently writing bad values.
function checkEnums(fields) {
  const problems = [];
  for (const [k, lst] of Object.entries(NODE_ENUMS)) if (fields[k] != null && !L[lst].includes(fields[k])) problems.push(`${k} must be one of ${L[lst].join(', ')}`);
  if (fields.output_kinds != null) {
    if (!Array.isArray(fields.output_kinds)) problems.push('output_kinds must be a list');
    else for (const v of fields.output_kinds) if (!L.output_kinds.includes(v)) problems.push(`output_kinds value ${v} must be one of ${L.output_kinds.join(', ')}`);
  }
  for (const i of fields.indicators || []) {
    if (!i.name || !i.type) problems.push('every indicator needs name and type');
    for (const [k, lst] of [['type', 'indicator_type'], ['collection_method', 'collection_method'], ['availability', 'availability'], ['effort', 'effort']]) if (i[k] != null && !L[lst].includes(i[k])) problems.push(`indicator ${k} must be one of ${L[lst].join(', ')}`);
  }
  for (const e of fields.evidence || []) if (e.type != null && !L.evidence_type.includes(e.type)) problems.push(`evidence type must be one of ${L.evidence_type.join(', ')}`);
  if (problems.length) throw new Error(problems.join('; '));
}
function applyFields(obj, fields, skip = []) {
  for (const [k, v] of Object.entries(fields || {})) if (!skip.includes(k)) setKey(obj, k, v);
}
function summarizeIssues() {
  const v = validate();
  const e = v.filter(x => x.level === 'error').length, w = v.filter(x => x.level === 'warning').length;
  return `pathway now has ${e} errors, ${w} warnings`;
}

function runTool(name, input) {
  const T = {
    get_pathway: () => toYaml(),
    validate_pathway: () => {
      const v = validate();
      return v.length ? v.map(x => `${x.level.toUpperCase()} ${x.msg}`).join('\n') : 'VALID: no errors, warnings or hints';
    },
    set_metadata: ({ section, fields }) => {
      const target = doc[section];
      if (section === 'service_activity_metadata') {
        if (fields.category != null && !L.category.includes(fields.category)) throw new Error(`category must be one of ${L.category.join(', ')}`);
        if (fields.type != null && !TYPES[fields.type]) throw new Error(`type must be one of ${Object.keys(TYPES).join(', ')}`);
      } else {
        for (const k of ['purpose', 'stakeholders']) for (const v of fields[k] || []) if (!L[k].includes(v)) throw new Error(`${k} value ${v} must be one of ${L[k].join(', ')}`);
        if (fields.timing != null && !L.timing.includes(fields.timing)) throw new Error(`timing must be one of ${L.timing.join(', ')}`);
      }
      applyFields(target, fields);
      return `ok; ${summarizeIssues()}`;
    },
    add_entry: ({ stage, description, fields = {}, contributes_to = [], receives_from = [] }) => {
      if (!STAGES.includes(stage)) throw new Error(`stage must be one of ${STAGES.join(', ')}`);
      checkEnums(fields);
      if (stage === 'inputs' && (fields.indicators || fields.evidence)) throw new Error('inputs have no indicators or evidence');
      const n = ops.addNode(stage, { ...fields, description, contributes_to: undefined });
      const errs = [];
      for (const t of contributes_to) try { ops.link(n.id, t); } catch (e) { errs.push(e.message); }
      for (const s of receives_from) try { ops.link(s, n.id); } catch (e) { errs.push(e.message); }
      return `added ${n.id}${errs.length ? '; link problems: ' + errs.join('; ') : ''}; ${summarizeIssues()}`;
    },
    update_entry: ({ id, fields }) => {
      const f = findNode(id);
      if (!f) throw new Error(`no entry with id ${id}`);
      checkEnums(fields);
      if (fields.contributes_to) for (const t of fields.contributes_to) { const b = findNode(t); if (!b || b.stage !== NEXT[f.stage]) throw new Error(`contributes_to ${t} is not an id in ${NEXT[f.stage] || '(none: impacts are the last stage)'}`); }
      applyFields(f.node, fields, ['id']);
      let nid = id;
      if (fields.id && fields.id !== id) nid = ops.renameId(id, fields.id);
      return `updated ${nid}; ${summarizeIssues()}`;
    },
    delete_entry: ({ id }) => { ops.deleteNode(id); if (state.sel && state.sel.id === id) state.sel = null; return `deleted ${id}; ${summarizeIssues()}`; },
    link: ({ from, to }) => { ops.link(from, to); return `linked ${from} → ${to}`; },
    unlink: ({ from, to }) => { ops.unlink(from, to); return `unlinked ${from} → ${to}`; },
    add_indicator: ({ entry_id, indicator }) => {
      const f = findNode(entry_id);
      if (!f) throw new Error(`no entry with id ${entry_id}`);
      if (f.stage === 'inputs') throw new Error('inputs have no indicators');
      checkEnums({ indicators: [indicator] });
      f.node.indicators = [...(f.node.indicators || []), indicator];
      return `added indicator "${indicator.name}" to ${entry_id}`;
    },
    add_evidence: ({ entry_id, evidence }) => {
      const f = findNode(entry_id);
      if (!f) throw new Error(`no entry with id ${entry_id}`);
      if (f.stage === 'inputs') throw new Error('inputs have no evidence');
      if (!evidence.description) throw new Error('evidence needs a description');
      checkEnums({ evidence: [evidence] });
      f.node.evidence = [...(f.node.evidence || []), evidence];
      return `added evidence to ${entry_id}`;
    },
    select_entry: ({ id }) => { if (!findNode(id)) throw new Error(`no entry with id ${id}`); setTimeout(() => select({ kind: 'node', id }, { scroll: true })); return 'selected'; },
    get_example: ({ name }) => { if (!DATA.examples[name]) throw new Error('unknown example'); return DATA.examples[name]; },
    replace_pathway: ({ yaml }) => {
      const { d, notes } = parseYaml(yaml);
      doc = d;
      state.sel = null;
      return `pathway replaced${notes.length ? ` (ids added: ${notes.join(', ')})` : ''}; ${summarizeIssues()}`;
    },
  };
  if (!T[name]) throw new Error(`unknown tool ${name}`);
  return T[name](input || {});
}
const READ_ONLY_TOOLS = new Set(['get_pathway', 'validate_pathway', 'get_example', 'select_entry']);

// ---------- UI ----------
const $ = id => document.getElementById(id);
function asLog(el) { $('asLog').append(el); $('asLog').scrollTop = $('asLog').scrollHeight; return el; }

function renderMarkdown(src) {
  const e = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const inline = s => e(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
  const out = []; let list = null; let para = [];
  const flushP = () => { if (para.length) { out.push('<p>' + para.map(inline).join('<br>') + '</p>'); para = []; } };
  const flushL = () => { if (list) { out.push(`<${list.t}>` + list.items.map(i => `<li>${inline(i)}</li>`).join('') + `</${list.t}>`); list = null; } };
  const lines = src.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (/^```/.test(ln)) {
      flushP(); flushL();
      const buf = []; i++;
      while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]);
      out.push('<pre>' + e(buf.join('\n')) + '</pre>');
      continue;
    }
    let m;
    if ((m = ln.match(/^#{1,6}\s+(.*)/))) { flushP(); flushL(); out.push('<h4>' + inline(m[1]) + '</h4>'); }
    else if ((m = ln.match(/^\s*[-*]\s+(.*)/))) { flushP(); if (!list || list.t !== 'ul') { flushL(); list = { t: 'ul', items: [] }; } list.items.push(m[1]); }
    else if ((m = ln.match(/^\s*\d+[.)]\s+(.*)/))) { flushP(); if (!list || list.t !== 'ol') { flushL(); list = { t: 'ol', items: [] }; } list.items.push(m[1]); }
    else if (!ln.trim()) { flushP(); flushL(); }
    else { flushL(); para.push(ln); }
  }
  flushP(); flushL();
  return out.join('');
}

function renderAsSettings() {
  const host = $('asSettings');
  host.innerHTML = '';
  const s = asst.settings;
  const key = h('input', { type: 'password', value: s.apiKey, placeholder: 'sk-ant-…', autocomplete: 'off' });
  key.addEventListener('change', () => { s.apiKey = key.value.trim(); saveAsstSettings(); renderAsEmpty(); });
  const remember = h('input', { type: 'checkbox', checked: s.remember });
  remember.addEventListener('change', () => { s.remember = remember.checked; saveAsstSettings(); });
  const model = h('select', { class: 'full' }, MODELS.map(([v, l]) => opt(v, l, s.model)));
  if (!MODELS.some(([v]) => v === s.model)) model.append(opt(s.model, s.model, s.model));
  model.append(opt('__custom', 'Other model id…'));
  model.addEventListener('change', () => {
    if (model.value === '__custom') { const v = prompt('Model id', s.model); if (v) s.model = v.trim(); renderAsSettings(); } else s.model = model.value;
    saveAsstSettings();
  });
  const effort = h('select', { class: 'full' }, ['low', 'medium', 'high', 'xhigh', 'max'].map(v => opt(v, v, s.effort)));
  effort.addEventListener('change', () => { s.effort = effort.value; saveAsstSettings(); });
  host.append(
    field('Anthropic API key', key),
    h('label', { class: 'muted', style: 'display:flex;gap:6px;align-items:center;margin:-4px 0 8px' }, remember, 'Remember the key in this browser (localStorage). Otherwise it is kept for this tab only.'),
    h('div', { class: 'row2' }, field('Model', model), field('Effort', effort)),
    h('div', { class: 'note' }, 'The key and your pathway are sent directly from this page to api.anthropic.com, nowhere else. Get a key in the Claude Console (platform.claude.com → API keys). Do not enter confidential data you are not allowed to share with Anthropic.'));
}

function renderAsEmpty() {
  if (asst.messages.length) return;
  $('asLog').innerHTML = '';
  asLog(h('div', { class: 'as-empty' },
    h('p', {}, 'The assistant follows the impact-pathway-interview skill. It sees the pathway in the editor and can add, change and link entries directly. Every change can be undone (Ctrl/Cmd+Z).'),
    asst.settings.apiKey ? h('p', {}, 'Pick a starter below or just write.') : h('p', {}, h('strong', {}, 'Add your Anthropic API key in the settings (⚙) to start.'))));
}

const QUICK = [
  ['Interview me', 'I want to describe the impact of my service or activity. Please interview me (Flow B) and fill in the pathway as we go. If the editor already contains a pathway, start from it.'],
  ['From impact to service', 'I know what impact I want to achieve, but not which service or activity gets me there. Please help me work backwards (Flow A).'],
  ['Review this pathway', 'Please review the current pathway: check it against the schema, look for the common mix-ups (outputs written as indicators, outcomes that are only access or use, entries that mix two changes, indicator vs evidence) and missing links. List the most important problems first; do not change anything yet.'],
  ['Indicators for selection', 'Suggest indicators and evidence for the selected entry. Take suggestions from similar examples first and say where they come from. Ask me before adding them.'],
];
function renderQuick() {
  const host = $('asQuick');
  host.innerHTML = '';
  for (const [label, text] of QUICK) host.append(h('button', { type: 'button', onclick: () => sendUser(text) }, label));
}

function editorStateBlock() {
  const y = toYaml();
  const sel = state.sel && state.sel.kind === 'node' && findNode(state.sel.id) ? `${state.sel.id} (${findNode(state.sel.id).stage})` : 'none';
  const body = y === asst.lastSentYaml ? '<pathway_yaml>unchanged since your last turn</pathway_yaml>' : `<pathway_yaml>\n${y}</pathway_yaml>`;
  asst.lastSentYaml = y;
  return `<editor_state>\n<selected_entry>${sel}</selected_entry>\n${body}\n</editor_state>`;
}

async function loadSdk() {
  if (!asst.Anthropic) asst.Anthropic = (await import(SDK_URL)).default;
  return asst.Anthropic;
}

async function sendUser(text) {
  text = (text || '').trim();
  if (!text || asst.busy) return;
  if (!asst.settings.apiKey) { $('asSettings').hidden = false; toast('Add your Anthropic API key first'); return; }
  if (!asst.messages.length) $('asLog').innerHTML = '';
  $('asInput').value = '';
  asLog(h('div', { class: 'msg user' }, text));
  const turnStart = asst.messages.length;
  asst.messages.push({ role: 'user', content: [{ type: 'text', text: editorStateBlock() }, { type: 'text', text }] });
  setBusy(true);
  let snapshotTaken = false;
  try {
    const Anthropic = await loadSdk();
    const client = new Anthropic({ apiKey: asst.settings.apiKey, dangerouslyAllowBrowser: true });
    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const params = {
        model: asst.settings.model,
        max_tokens: 64000,
        system: systemPrompt(),
        tools: TOOLS,
        messages: asst.messages,
        output_config: { effort: asst.settings.effort },
        cache_control: { type: 'ephemeral' },
      };
      if (FALLBACK_MODELS.has(params.model)) { params.betas = ['server-side-fallback-2026-07-01']; params.fallbacks = 'default'; }
      const stream = client.beta.messages.stream(params);
      asst.stream = stream;
      let bubble = null, textBuf = '';
      for await (const ev of stream) {
        if (ev.type === 'content_block_start' && ev.content_block.type === 'text') { bubble = asLog(h('div', { class: 'msg assistant' })); textBuf = ''; }
        else if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta' && bubble) {
          textBuf += ev.delta.text;
          bubble.innerHTML = renderMarkdown(textBuf);
          $('asLog').scrollTop = $('asLog').scrollHeight;
        }
      }
      const msg = await stream.finalMessage();
      asst.stream = null;
      asst.messages.push({ role: 'assistant', content: msg.content });

      if (msg.stop_reason === 'refusal') { asLog(h('div', { class: 'msg note' }, 'The model declined to continue this request.')); break; }
      if (msg.stop_reason === 'max_tokens') { asLog(h('div', { class: 'msg note' }, 'The reply hit the output limit and was cut off.')); }
      if (msg.stop_reason === 'pause_turn') continue;
      if (msg.stop_reason !== 'tool_use') break;

      const results = [];
      let changed = false;
      for (const b of msg.content.filter(b => b.type === 'tool_use')) {
        const ro = READ_ONLY_TOOLS.has(b.name);
        if (!ro && !snapshotTaken) { checkpoint(); snapshotTaken = true; }
        try {
          const out = runTool(b.name, b.input);
          if (!ro) changed = true;
          results.push({ type: 'tool_result', tool_use_id: b.id, content: String(out) });
          asLog(h('div', { class: 'msg tool' }, `⚙ ${b.name}${toolLabel(b.input)} → ${String(out).split('\n')[0].slice(0, 90)}`));
        } catch (e) {
          results.push({ type: 'tool_result', tool_use_id: b.id, content: 'Error: ' + e.message, is_error: true });
          asLog(h('div', { class: 'msg tool err' }, `⚙ ${b.name}${toolLabel(b.input)} → ${e.message}`));
        }
      }
      if (changed) { emitChange({ full: true, fromAssistant: true }); asst.lastSentYaml = null; }
      asst.messages.push({ role: 'user', content: results });
      if (round === MAX_TOOL_ROUNDS - 1) asLog(h('div', { class: 'msg note' }, 'Stopped after many tool calls in one turn. Send a message to continue.'));
    }
  } catch (e) {
    asst.stream = null;
    reportError(e);
    // Drop the unfinished turn from the API history so the conversation stays well-formed.
    asst.messages.length = turnStart;
    asst.lastSentYaml = null;
    if (snapshotTaken) asLog(h('div', { class: 'msg note' }, 'Changes the assistant made before the interruption are kept; use Undo to revert them.'));
  } finally {
    setBusy(false);
  }
}
function toolLabel(input) {
  if (!input) return '';
  const k = input.id || input.entry_id || (input.from && `${input.from}→${input.to}`) || input.stage || input.section || input.name;
  return k ? ` ${k}` : '';
}
function reportError(e) {
  const A = asst.Anthropic;
  let msg;
  if (!A) msg = `Could not load the Anthropic SDK from ${SDK_URL}. Are you online? (${e.message})`;
  else if (e instanceof A.APIUserAbortError) msg = 'Stopped.';
  else if (e instanceof A.AuthenticationError) msg = 'The API key was rejected (401). Check it in the settings.';
  else if (e instanceof A.PermissionDeniedError) msg = `Permission denied (403): ${e.message}`;
  else if (e instanceof A.NotFoundError) msg = `Model or endpoint not found (404). Check the model id. ${e.message}`;
  else if (e instanceof A.RateLimitError) msg = 'Rate limit reached (429). Wait a moment and try again.';
  else if (e instanceof A.BadRequestError) msg = `Bad request (400): ${e.message}`;
  else if (e instanceof A.APIConnectionError) msg = `Could not reach the API: ${e.message}`;
  else if (e instanceof A.APIError) msg = `API error ${e.status ?? ''}: ${e.message}`;
  else msg = `Error: ${e.message}`;
  asLog(h('div', { class: 'msg tool err' }, msg));
}
function setBusy(b) {
  asst.busy = b;
  $('asSend').disabled = b;
  $('asStop').hidden = !b;
  $('asStatus').textContent = b ? 'working…' : '';
}

function initAssistant() {
  renderAsSettings();
  $('asSettings').hidden = !!asst.settings.apiKey;
  renderQuick();
  renderAsEmpty();
  $('asSettingsBtn').addEventListener('click', () => ($('asSettings').hidden = !$('asSettings').hidden));
  $('asNew').addEventListener('click', () => { if (asst.busy) return; asst.messages = []; asst.lastSentYaml = null; renderAsEmpty(); });
  $('asStop').addEventListener('click', () => { if (asst.stream) asst.stream.abort(); });
  $('asForm').addEventListener('submit', e => { e.preventDefault(); sendUser($('asInput').value); });
  $('asInput').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendUser($('asInput').value); } });
}
