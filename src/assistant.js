// ---------- assistant: LLM chat with tools that edit the pathway ----------
// Two kinds of provider:
//  - Anthropic (Claude) through the official TypeScript SDK, loaded on demand from a CDN
//  - any OpenAI-compatible chat completions server (GWDG Academic Cloud, Ollama, LM Studio, ...) through fetch
// The editor itself works offline; only the assistant needs a connection.
const SDK_URL = 'https://esm.sh/@anthropic-ai/sdk@1.18.0';
const MAX_TOOL_ROUNDS = 25;
// Claude models that accept the server-side refusal fallback
const FALLBACK_MODELS = new Set(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-fable-5-2', 'claude-fable-5-1', 'claude-opus-5']);

const PROVIDERS = {
  // Only shown when the editor is served by its backend (server/server.py), which
  // answers api/config. In the downloaded file or on a static site it stays hidden.
  provided: {
    label: 'Provided by this site', kind: 'openai', needsKey: false, hidden: true, fixedUrl: true,
    baseUrl: '', defaultModel: '', models: [], note: '',
  },
  manual: {
    label: 'Copy & paste with any chat (no API key)', kind: 'manual', needsKey: false, defaultModel: '', models: [],
    note: 'Use the skill in a chat you already have access to, e.g. GWDG Chat AI with your Academic Cloud login. You copy a prompt into the chat and paste its answers back into the editor.',
  },
  anthropic: {
    label: 'Anthropic (Claude)', kind: 'anthropic', needsKey: true, keyHint: 'sk-ant-…',
    defaultModel: 'claude-opus-5-5',
    models: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
    note: 'Sent directly from this page to api.anthropic.com. Get a key in the Claude Console (platform.claude.com → API keys).',
  },
  gwdg: {
    label: 'GWDG Academic Cloud (Chat AI)', kind: 'openai', needsKey: true, keyHint: 'API key from the SAIA dashboard',
    baseUrl: 'https://chat-ai.academiccloud.de/v1',
    defaultModel: 'qwen3-30b-a3b-instruct-2507',
    models: ['qwen3-30b-a3b-instruct-2507', 'qwen3.5-397b-a17b', 'qwen3.6-35b-a3b', 'qwen3.8-27b', 'glm-5.3-flash', 'deepseek-v4-flash-0731', 'gemma-4-31b-it', 'eurollm-22b-instruct-2512', 'meta-llama-3.1-8b-instruct'],
    note: 'Open-weight models hosted by GWDG in Germany. API access is arranged through your institution; create a personal API key in the SAIA dashboard. Click ↻ to load the models your key can use. Free accounts have low rate limits.',
  },
  ollama: {
    label: 'Ollama (local)', kind: 'openai', needsKey: false,
    baseUrl: 'http://localhost:11434/v1', defaultModel: 'qwen3',
    models: [],
    note: 'Runs on your own computer; nothing leaves it. Ollama must allow requests from this page: start it with OLLAMA_ORIGINS="*" (e.g. `OLLAMA_ORIGINS="*" ollama serve`). Use a model with tool support, e.g. qwen3 or llama3.1; small models make more mistakes.',
  },
  lmstudio: {
    label: 'LM Studio (local)', kind: 'openai', needsKey: false,
    baseUrl: 'http://localhost:1234/v1', defaultModel: '',
    models: [],
    note: 'Runs on your own computer. In LM Studio, start the local server and turn on “Enable CORS”. Click ↻ to list the loaded models.',
  },
  custom: {
    label: 'Other OpenAI-compatible server', kind: 'openai', needsKey: false, keyHint: 'optional',
    baseUrl: '', defaultModel: '', models: [],
    note: 'Any server with an OpenAI-compatible /chat/completions endpoint (vLLM, llama.cpp server, institutional gateways…). It must allow cross-origin (CORS) requests from browsers.',
  },
};

const asst = {
  settings: loadAsstSettings(),
  messages: [],        // conversation in the native format of convProvider
  convProvider: null,
  lastSentYaml: null,
  busy: false,
  abort: null,
  Anthropic: null,
};

function loadAsstSettings() {
  const raw = JSON.parse(localStorage.getItem('ipe.assistant') || '{}');
  const s = { provider: raw.apiKey ? 'anthropic' : 'manual', effort: 'medium', remember: false, tools: true, autoImport: false, byProvider: {}, ...raw };
  if (!raw.byProvider && (raw.apiKey || raw.model)) s.byProvider.anthropic = { apiKey: raw.apiKey || '', model: raw.model }; // old format
  delete s.apiKey; delete s.model;
  const sessionKeys = JSON.parse(sessionStorage.getItem('ipe.keys') || '{}');
  for (const p of Object.keys(PROVIDERS)) {
    const c = (s.byProvider[p] = s.byProvider[p] || {});
    if (!c.apiKey && sessionKeys[p]) c.apiKey = sessionKeys[p];
    if (!c.model) c.model = PROVIDERS[p].defaultModel;
    if (c.baseUrl == null) c.baseUrl = PROVIDERS[p].baseUrl || '';
  }
  s.explicit = !!raw.provider; // the person chose a provider before
  return s;
}

// Ask the server whether it provides a model. Fails quietly for file:// and static hosting.
async function detectProvided() {
  const s = asst.settings, p = PROVIDERS.provided;
  let conf = null;
  if (/^https?:$/.test(location.protocol)) {
    try {
      const res = await fetch('api/config', { cache: 'no-store', signal: AbortSignal.timeout(4000) });
      if (res.ok && /json/.test(res.headers.get('content-type') || '')) conf = (await res.json()).provided;
    } catch { /* no backend */ }
  }
  if (conf && conf.defaultModel) {
    Object.assign(p, { hidden: false, label: conf.label || p.label, note: conf.note || '', models: conf.models || [], defaultModel: conf.defaultModel });
    const c = s.byProvider.provided;
    c.baseUrl = new URL('api/v1', location.href).href;
    c.apiKey = '';
    // follow the site's default until the person picks a model themselves (and the model still exists)
    if (!c.model || !c.modelChosen || (p.models.length && !p.models.includes(c.model))) { c.model = conf.defaultModel; c.modelChosen = false; }
    if (!s.explicit) { s.provider = 'provided'; if (conf.tools === false) s.tools = false; }
  } else if (s.provider === 'provided') {
    s.provider = 'manual';
  }
}
function saveAsstSettings() {
  const s = JSON.parse(JSON.stringify(asst.settings));
  delete s.explicit;
  const keys = {};
  for (const [p, c] of Object.entries(s.byProvider)) { keys[p] = c.apiKey || ''; if (!s.remember) delete c.apiKey; }
  sessionStorage.setItem('ipe.keys', JSON.stringify(keys));
  localStorage.setItem('ipe.assistant', JSON.stringify(s));
  updateSettingsBar();
}
const cfg = () => asst.settings.byProvider[asst.settings.provider];
const prov = () => PROVIDERS[asst.settings.provider];
function isReady() { if (prov().kind === 'manual') return true; return !!(cfg().model && (!prov().needsKey || cfg().apiKey) && (prov().kind === 'anthropic' || cfg().baseUrl)); }

function systemPrompt(toolsOn = true) {
  return [
    DATA.skill_md.replace(/^---[\s\S]*?---\s*/, ''),
    '\n\n# references/schema.md\n\n' + DATA.schema_md,
    '\n\n# references/index.md\n\n' + DATA.index_md,
    DATA.choices_md ? '\n\n# references/choices.md\n\n' + DATA.choices_md : '',
    `\n\n# You are running inside the Impact Pathway Editor

The person works in a browser-based graph editor that shows the pathway as five columns (inputs → activities → outputs → outcomes → impacts) with links. This changes how you apply the skill above:

- The files and scripts named in the skill are not available here. The schema and the example index are included above. Open a full example with the tool \`get_example\`. Instead of scripts/validate.py, use \`validate_pathway\`. You cannot create or read Excel files here; if someone needs the template, tell them to use the impact-pathway-interview skill elsewhere.
- Every user message starts with an <editor_state> block: the current pathway as YAML (or a note that it has not changed since you last saw it) and the entry the person has selected. The person can edit the graph by hand between messages, so trust the latest state over your memory.
- The pathway in the editor is the partial pathway you keep during the interview. Write each answer into it with the tools as soon as you have it, instead of pasting YAML into the chat. The person sees each change in the graph right away and can undo it.
- Ask before you delete entries the person wrote, or before you replace the whole pathway, unless they asked for it.
- After a series of changes, run \`validate_pathway\` and fix what it reports or tell the person what still needs their input.
- Keep chat replies short: the graph shows the content, so summarise what you changed in a sentence or two and then ask the next question. One question at a time.
- Make the tool calls in the same reply in which you announce a change. Never end a reply with "I'll add …" without making the calls.
- You can make several tool calls in one reply. Add entries in pathway order (inputs before activities, activities before outputs, …), so that the entries you link to already exist. Pass the links when you add an entry: \`receives_from\` with ids from the previous stage, \`contributes_to\` with ids from the next stage.
- Each add_entry result gives the new id. Use it; do not add the same entry again. If you are unsure about the ids, call get_pathway.
- Keep replies short and leave out long explanations, so that they are not cut off.
- Offer choices as references/choices.md describes, but with the tool \`ask_user\` instead of the numbered checklist and the choices block: it shows the same options as a form and returns the answer. One question per call.
- Refer to entries by their description and id, e.g. "Reviewed datasets published with a DOI (out-1)".
- Ids of entries (in-1, act-1, …) and of indicators (ind-1, …) are assigned by the editor. Do not invent or change ids; use the ids that the tools return and that the YAML shows. Link an evidence to its indicators with indicator_ref.
- The editor sets schema_version itself and lifts older files when they are loaded, so you never need scripts/migrate.py here.`,
    toolsOn ? '' : `\n\n# No editing tools in this session

Tool calling is switched off, so you cannot change the pathway yourself and none of the tools named above are available. Offer choices with the numbered checklist and the choices block of references/choices.md; the editor shows the block as a form. Suggest each change in the chat in plain words, so the person can make it in the graph. For bigger changes, you may give a YAML snippet that they can paste into the YAML tab.`,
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
  { name: 'update_entry', description: 'Change fields of an existing entry. Only the given fields change; null removes a field. indicators, evidence, output_kinds and contributes_to are replaced as a whole list: keep the ids of indicators you keep. Entry and indicator ids are assigned by the editor and cannot be changed. To add one indicator or evidence, prefer add_indicator / add_evidence.',
    input_schema: { type: 'object', properties: { id: { type: 'string' }, fields: OBJ }, required: ['id', 'fields'] } },
  { name: 'delete_entry', description: 'Delete an entry and all links to it.', input_schema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
  { name: 'link', description: 'Link an entry to an entry in the next stage (adds `to` to contributes_to of `from`).', input_schema: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' } }, required: ['from', 'to'] } },
  { name: 'unlink', description: 'Remove a link between two entries.', input_schema: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' } }, required: ['from', 'to'] } },
  { name: 'add_indicator', description: 'Append one indicator (one value with one unit) to an activity, output, outcome or impact. name and type are required. Returns the indicator id (ind-N) assigned by the editor. Where its data comes from goes into an evidence: call add_evidence with indicator_ref set to this id.',
    input_schema: { type: 'object', properties: { entry_id: { type: 'string' }, indicator: { type: 'object', properties: {
      name: { type: 'string' }, type: { type: 'string', enum: L.indicator_type }, unit: { type: 'string' },
      limitations: { type: 'string', description: 'Weaknesses of the measure itself.' }, catalog_ref: { type: 'string' } }, required: ['name', 'type'] } }, required: ['entry_id', 'indicator'] } },
  { name: 'add_evidence', description: 'Append one evidence to an activity, output, outcome or impact: the document, survey or data that shows it. If it supplies the data for indicators of the same entry, list their ids in indicator_ref and fill data_source, collection_method, availability and effort.',
    input_schema: { type: 'object', properties: { entry_id: { type: 'string' }, evidence: { type: 'object', properties: {
      indicator_ref: { type: 'array', items: { type: 'string' }, description: 'Ids of indicators of the same entry (ind-N).' },
      description: { type: 'string' }, type: { type: 'string', enum: L.evidence_type }, link: { type: 'string' },
      data_source: { type: 'string' }, collection_method: { type: 'string', enum: L.collection_method }, availability: { type: 'string', enum: L.availability },
      effort: { type: 'string', enum: L.effort }, limitations: { type: 'string', description: 'Weaknesses of the data, e.g. self-reporting.' } }, required: ['description'] } }, required: ['entry_id', 'evidence'] } },
  { name: 'ask_user', description: 'Offer a choice (references/choices.md) as a form the person can click, and wait for the answer, which this tool returns. In this editor, use it instead of writing the numbered checklist and the choices block. Same fields as a choices block. One question per call; put the explanation of the field in your text before the call.',
    input_schema: { type: 'object', properties: {
      question: { type: 'string' },
      options: { type: 'array', items: { type: 'object', properties: {
        value: { type: 'string', description: 'What goes into the pathway (a list value or a suggested text).' },
        label: { type: 'string', description: 'What the person sees; defaults to value.' },
        hint: { type: 'string', description: 'One short line: the value description from the schema, or which example a suggestion comes from.' },
        recommended: { type: 'boolean' } }, required: ['value'] } },
      multi: { type: 'boolean', description: 'true for list fields (purpose, stakeholders, output_kinds) and for picking several suggestions.' },
      ordered: { type: 'boolean', description: 'true only where the order matters (purpose: the first is the main purpose).' },
      other: { type: 'boolean', description: 'false for fixed value lists that allow no other value; default true.' },
    }, required: ['question', 'options'] } },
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
  const DATA_ENUMS = [['collection_method', 'collection_method'], ['availability', 'availability'], ['effort', 'effort']];
  for (const i of [].concat(fields.indicators || [])) {
    if (!i || !i.name || !i.type) problems.push('every indicator needs name and type');
    // data attributes on an indicator are moved to an evidence afterwards (liftIndicators), so check them too
    for (const [k, lst] of [['type', 'indicator_type'], ...DATA_ENUMS]) if (i && i[k] != null && !L[lst].includes(i[k])) problems.push(`indicator ${k} must be one of ${L[lst].join(', ')}`);
  }
  for (const e of [].concat(fields.evidence || [])) {
    for (const [k, lst] of [['type', 'evidence_type'], ...DATA_ENUMS]) if (e && e[k] != null && !L[lst].includes(e[k])) problems.push(`evidence ${k} must be one of ${L[lst].join(', ')}`);
  }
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
    set_metadata: input => {
      const SECTIONS = { service_activity_metadata: KEY_ORDER.meta, assessment_context: KEY_ORDER.ctx };
      let { section, fields } = input;
      // Smaller models sometimes put the fields next to `section`, or leave `section` out.
      if (!isPlainObject(fields)) fields = Object.fromEntries(Object.entries(input).filter(([k]) => !['section', 'fields'].includes(k)));
      const groups = {};
      if (SECTIONS[section]) groups[section] = fields;
      else {
        for (const [k, v] of Object.entries(fields)) {
          const sec = Object.keys(SECTIONS).find(x => SECTIONS[x].includes(k));
          if (!sec) throw new Error(`section must be service_activity_metadata or assessment_context, and ${k} is not a field of either. Fields of service_activity_metadata: ${KEY_ORDER.meta.join(', ')}. Fields of assessment_context: ${KEY_ORDER.ctx.join(', ')}.`);
          (groups[sec] = groups[sec] || {})[k] = v;
        }
      }
      const given = Object.values(groups).flatMap(g => Object.keys(g)).filter(k => k !== 'id');
      if (!given.length) throw new Error('no fields given. Example: {"section": "service_activity_metadata", "fields": {"type": "single_training_course"}}');
      for (const [sec, f] of Object.entries(groups)) {
        if (sec === 'service_activity_metadata') {
          if (f.category != null && !L.category.includes(f.category)) throw new Error(`category must be one of ${L.category.join(', ')}`);
          if (f.type != null && !TYPES[f.type]) throw new Error(`type must be one of ${Object.keys(TYPES).join(', ')}`);
        } else {
          for (const k of ['purpose', 'stakeholders']) for (const v of [].concat(f[k] || [])) if (!L[k].includes(v)) throw new Error(`${k} value ${v} must be one of ${L[k].join(', ')}`);
          if (f.timing != null && !L.timing.includes(f.timing)) throw new Error(`timing must be one of ${L.timing.join(', ')}`);
        }
      }
      for (const [sec, f] of Object.entries(groups)) {
        const target = (doc[sec] = isPlainObject(doc[sec]) ? doc[sec] : {});
        const oldTitle = target.title;
        applyFields(target, f, ['id']);
        if (sec === 'service_activity_metadata') syncMetaId(target, oldTitle);
      }
      return `ok: set ${given.join(', ')}; ${summarizeIssues()}`;
    },
    add_entry: ({ stage, description, fields = {}, contributes_to = [], receives_from = [] }) => {
      if (!STAGES.includes(stage)) throw new Error(`stage must be one of ${STAGES.join(', ')}`);
      checkEnums(fields);
      if (stage === 'inputs' && (fields.indicators || fields.evidence)) throw new Error('inputs have no indicators or evidence');
      // smaller models often add the same entry twice when they lose track of the ids
      const norm = t => String(t || '').trim().toLowerCase().replace(/\s+/g, ' ');
      const dup = doc.pathway[stage].find(x => norm(x.description) === norm(description));
      if (dup) throw new Error(`this ${STAGE_SINGULAR[stage]} already exists as ${dup.id} "${trunc(dup.description, 60)}". Do not add it again; use ${dup.id} (update_entry or link).`);
      const n = ops.addNode(stage, { ...fields, description, contributes_to: undefined });
      const lifted = liftIndicators(doc, [], n);
      const links = [], errs = [];
      for (const t of [...contributes_to, ...receives_from]) {
        try { links.push(linkEither(n.id, t)); } catch (e) { errs.push(e.message); }
      }
      return `added ${STAGE_SINGULAR[stage]} ${n.id} "${trunc(description, 60)}"${links.length ? '; linked ' + links.join(', ') : ''}${indSummary(n)}${lifted.length ? '; ' + lifted.join('; ') : ''}${errs.length ? '; link problems: ' + errs.join('; ') : ''}; ${summarizeIssues()}`;
    },
    update_entry: ({ id, fields }) => {
      const f = findNode(id);
      if (!f) throw new Error(`no entry with id ${id}`);
      checkEnums(fields);
      if (fields.contributes_to) for (const t of fields.contributes_to) { const b = findNode(t); if (!b || b.stage !== NEXT[f.stage]) throw new Error(`contributes_to ${t} is not an id in ${NEXT[f.stage] || '(none: impacts are the last stage)'}`); }
      const oldIndIds = (f.node.indicators || []).map(i => i.id);
      applyFields(f.node, fields, ['id']);
      if ('indicators' in fields && !('evidence' in fields)) {
        // evidence must not point to removed indicators, whose ids may be given to new ones below
        const keep = new Set((f.node.indicators || []).map(i => i && i.id).filter(Boolean));
        const gone = oldIndIds.filter(x => !keep.has(x));
        for (const e of f.node.evidence || []) if (e.indicator_ref) setKey(e, 'indicator_ref', e.indicator_ref.filter(r => !gone.includes(r)));
      }
      const lifted = liftIndicators(doc, [], f.node);
      return `updated ${id}${'id' in fields ? ' (ids are assigned by the editor and cannot be changed)' : ''}${'indicators' in fields ? indSummary(f.node) : ''}${lifted.length ? '; ' + lifted.join('; ') : ''}; ${summarizeIssues()}`;
    },
    delete_entry: ({ id }) => { ops.deleteNode(id); if (state.sel && state.sel.id === id) state.sel = null; return `deleted ${id}; ${summarizeIssues()}`; },
    link: ({ from, to }) => `linked ${linkEither(from, to)}`,
    unlink: ({ from, to }) => { ops.unlink(from, to); return `unlinked ${from} → ${to}`; },
    add_indicator: ({ entry_id, indicator }) => {
      const f = findNode(entry_id);
      if (!f) throw new Error(`no entry with id ${entry_id}`);
      if (f.stage === 'inputs') throw new Error('inputs have no indicators');
      checkEnums({ indicators: [indicator] });
      const ind = ops.addIndicator(f.node, indicator);
      const lifted = liftIndicators(doc, [], f.node); // data_source etc. given here go to an evidence
      return `added indicator ${ind.id} "${ind.name}" to ${entry_id}${lifted.length ? '; ' + lifted.join('; ') : '. Add an evidence with indicator_ref ["' + ind.id + '"] for where its data comes from.'}`;
    },
    add_evidence: ({ entry_id, evidence }) => {
      const f = findNode(entry_id);
      if (!f) throw new Error(`no entry with id ${entry_id}`);
      if (f.stage === 'inputs') throw new Error('inputs have no evidence');
      if (!evidence.description) throw new Error('evidence needs a description');
      checkEnums({ evidence: [evidence] });
      const ev = { ...evidence };
      if (ev.indicator_ref != null) {
        ev.indicator_ref = [].concat(ev.indicator_ref).map(String);
        const own = (f.node.indicators || []).map(i => i.id);
        const bad = ev.indicator_ref.filter(r => !own.includes(r));
        if (bad.length) throw new Error(`indicator_ref ${bad.join(', ')} ${bad.length > 1 ? 'are' : 'is'} not an indicator of ${entry_id}. Its indicators: ${(f.node.indicators || []).map(i => `${i.id} "${i.name}"`).join(', ') || 'none'}`);
        if (!ev.indicator_ref.length) delete ev.indicator_ref;
      }
      f.node.evidence = [...(f.node.evidence || []), ev];
      return `added evidence to ${entry_id}${ev.indicator_ref ? ' for ' + ev.indicator_ref.join(', ') : ''}`;
    },
    select_entry: ({ id }) => { if (!findNode(id)) throw new Error(`no entry with id ${id}`); setTimeout(() => select({ kind: 'node', id }, { scroll: true })); return 'selected'; },
    get_example: ({ name }) => { if (!DATA.examples[name]) throw new Error('unknown example'); return DATA.examples[name]; },
    replace_pathway: ({ yaml }) => {
      const { d, notes } = parseYaml(yaml);
      loadNotes = notes;
      doc = d;
      state.sel = null;
      return `pathway replaced${notes.length ? ` (changed while loading: ${notes.join('; ')})` : ''}; ${summarizeIssues()}`;
    },
  };
  if (!T[name]) throw new Error(`unknown tool ${name}. Available: ${Object.keys(T).join(', ')}`);
  return T[name](checkToolInput(name, input));
}

// Link two entries of neighbouring stages in whichever direction fits, so that an id given in
// contributes_to instead of receives_from (or from/to swapped) still gives the intended link.
function linkEither(a, b) {
  const fa = findNode(a), fb = findNode(b);
  const missing = [fa ? null : a, fb ? null : b].filter(Boolean);
  if (missing.length) throw new Error(`${missing.join(' and ')} ${missing.length > 1 ? 'do' : 'does'} not exist (yet). Add the entry first and use the id its add_entry result returns, then link with the link tool.`);
  if (NEXT[fa.stage] === fb.stage) { ops.link(a, b); return `${a} → ${b}`; }
  if (NEXT[fb.stage] === fa.stage) { ops.link(b, a); return `${b} → ${a}`; }
  throw new Error(`${a} (${fa.stage}) and ${b} (${fb.stage}) are not in neighbouring stages; links only go from one stage to the next: ${STAGES.join(' → ')}`);
}
const indSummary = n => (n.indicators || []).length ? `; indicators: ${n.indicators.map(i => `${i.id} "${trunc(i.name, 40)}"`).join(', ')}` : '';
const isPlainObject = v => v != null && typeof v === 'object' && !Array.isArray(v);
// Check the arguments against the tool's input_schema, so that a slip of the model gives it a
// clear message (that it can act on) instead of a JavaScript error. Fixes obvious slips:
// objects or lists sent as JSON strings, and a single value where a list is expected.
function checkToolInput(name, input) {
  const tool = TOOLS.find(t => t.name === name);
  input = isPlainObject(input) ? { ...input } : {};
  const props = (tool && tool.input_schema.properties) || {};
  const usage = () => `Expected arguments: ${JSON.stringify(Object.fromEntries(Object.entries(props).map(([k, v]) => [k, v.enum ? v.enum.join(' | ') : v.type])))}${tool.input_schema.required ? `; required: ${tool.input_schema.required.join(', ')}` : ''}.`;
  for (const [k, sch] of Object.entries(props)) {
    let v = input[k];
    if (v == null) continue;
    if ((sch.type === 'object' || sch.type === 'array') && typeof v === 'string') {
      try { v = JSON.parse(v); } catch { if (sch.type === 'array') v = [v]; }
    }
    if (sch.type === 'array' && !Array.isArray(v)) v = [v];
    if (sch.type === 'object' && !isPlainObject(v)) throw new Error(`${k} must be an object. ${usage()}`);
    if (sch.type === 'string' && typeof v !== 'string') {
      if (typeof v === 'number' || typeof v === 'boolean') v = String(v);
      else throw new Error(`${k} must be a string. ${usage()}`);
    }
    if (sch.enum && !sch.enum.includes(v)) throw new Error(`${k} must be one of ${sch.enum.join(', ')} (got ${JSON.stringify(v)}). ${usage()}`);
    input[k] = v;
  }
  const missing = ((tool && tool.input_schema.required) || []).filter(k => input[k] == null || input[k] === '');
  // set_metadata also accepts the fields without `fields` and guesses the section (see there)
  if (missing.length && !(name === 'set_metadata' && missing.every(k => k === 'section' || k === 'fields'))) throw new Error(`missing ${missing.join(', ')}. ${usage()}`);
  return input;
}
const READ_ONLY_TOOLS = new Set(['get_pathway', 'validate_pathway', 'get_example', 'select_entry', 'ask_user']);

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
  const s = asst.settings, p = prov(), c = cfg();
  const provSel = h('select', { class: 'full' }, Object.entries(PROVIDERS).filter(([, v]) => !v.hidden).map(([k, v]) => opt(k, v.label, s.provider)));
  provSel.addEventListener('change', () => { s.provider = provSel.value; s.explicit = true; saveAsstSettings(); renderAsSettings(); renderAsEmpty(); });
  host.append(field('Provider', provSel));
  if (p.kind === 'manual') {
    host.append(h('details', { class: 'note' }, h('summary', {}, 'About this option'), h('p', {}, p.note, ' Your pathway goes to whichever chat you paste it into.')));
    updateSettingsBar();
    applyAssistantMode();
    return;
  }

  if (p.kind === 'openai' && !p.fixedUrl) {
    const url = h('input', { type: 'text', value: c.baseUrl, placeholder: 'https://…/v1' });
    url.addEventListener('change', () => { c.baseUrl = url.value.trim().replace(/\/+$/, ''); forgetModels(); saveAsstSettings(); renderAsSettings(); });
    host.append(field('Base URL', url));
  }
  const key = h('input', { type: 'password', value: c.apiKey || '', placeholder: p.keyHint || (p.needsKey ? '' : 'not needed'), autocomplete: 'off' });
  key.addEventListener('change', () => { c.apiKey = key.value.trim(); forgetModels(); saveAsstSettings(); renderAsSettings(); renderAsEmpty(); });
  if (p.needsKey || p.keyHint) host.append(field('API key', key));

  // model: a list (from the server where possible), with a free id as the last resort
  const models = (asst.serverModels && asst.serverModels[s.provider]) || p.models;
  const sel = h('select', { class: 'full' },
    c.model ? null : opt('', models.length ? '— choose a model —' : '— no list yet —', ''),
    models.map(m => opt(m, m, c.model)),
    c.model && !models.includes(c.model) ? opt(c.model, `${c.model} (not in the list)`, c.model) : null,
    opt('__other', 'Other model id…', null));
  const other = h('input', { type: 'text', placeholder: 'model id, e.g. qwen3', hidden: true });
  sel.addEventListener('change', () => {
    if (sel.value === '__other') { other.hidden = false; other.focus(); return; }
    other.hidden = true;
    c.model = sel.value; c.modelChosen = true; saveAsstSettings(); renderAsEmpty();
  });
  other.addEventListener('change', () => { const v = other.value.trim(); if (v) { c.model = v; c.modelChosen = true; saveAsstSettings(); renderAsSettings(); renderAsEmpty(); } });
  const refresh = p.kind === 'openai' ? h('button', { type: 'button', title: 'Load the models available to you from the server', onclick: () => loadModelList(refresh) }, '↻') : null;
  host.append(field('Model', h('div', { style: 'display:flex;gap:4px' }, sel, refresh), other,
    p.kind === 'openai' ? (models.length ? null : 'Click ↻ to load the models from the server, or choose “Other model id…”.') : null));
  // load the list once per session as soon as the connection details are there
  asst.modelsTried = asst.modelsTried || new Set();
  if (refresh && !(asst.serverModels && asst.serverModels[s.provider]) && !asst.modelsTried.has(s.provider) && c.baseUrl && (!p.needsKey || c.apiKey)) {
    asst.modelsTried.add(s.provider);
    setTimeout(() => loadModelList(refresh, true));
  }

  if (p.kind === 'openai') {
    const mt = h('input', { type: 'number', min: 0, step: 1024, value: c.maxTokens ?? DEFAULT_MAX_TOKENS });
    mt.addEventListener('change', () => { c.maxTokens = Math.max(0, parseInt(mt.value, 10) || 0); asst.noLimit = false; saveAsstSettings(); });
    const th = h('select', { class: 'full' }, opt('default', 'model default', c.thinking || 'default'), opt('off', 'off (Qwen3 and similar)', c.thinking || 'default'));
    th.addEventListener('change', () => { c.thinking = th.value; saveAsstSettings(); });
    host.append(h('div', { class: 'row2' },
      field('Max. reply length', mt, 'Tokens per reply, thinking included. 0 = server default.'),
      field('Thinking', th, 'Off makes thinking models answer directly: faster, fewer cut-offs.')));
  }
  if (p.kind === 'anthropic') {
    const effort = h('select', { class: 'full' }, ['low', 'medium', 'high', 'xhigh', 'max'].map(v => opt(v, v, s.effort)));
    effort.addEventListener('change', () => { s.effort = effort.value; saveAsstSettings(); });
    host.append(field('Effort', effort));
  }
  const tools = h('input', { type: 'checkbox', checked: s.tools });
  tools.addEventListener('change', () => { s.tools = tools.checked; saveAsstSettings(); });
  host.append(h('label', { class: 'muted', style: 'display:flex;gap:6px;align-items:center;margin-bottom:6px' }, tools, 'Let the assistant edit the graph (needs a model with tool calling)'));
  const remember = h('input', { type: 'checkbox', checked: s.remember });
  remember.addEventListener('change', () => { s.remember = remember.checked; saveAsstSettings(); });
  if (p.needsKey || p.keyHint) host.append(h('label', { class: 'muted', style: 'display:flex;gap:6px;align-items:center' }, remember, 'Remember API keys in this browser (localStorage). Otherwise they are kept for this tab only.'));
  applyAssistantMode();
  host.append(h('details', { class: 'note' }, h('summary', {}, 'About this provider'),
    h('p', {}, p.note, ' Your pathway is sent along with every message; do not enter data you are not allowed to share with this provider.')));
  updateSettingsBar();
}

// One-line summary of the settings; click to expand or collapse them.
function setSettingsOpen(open) {
  $('asSettings').hidden = !open;
  updateSettingsBar();
}
// The copy & paste mode replaces the chat log and input with step-by-step instructions.
function applyAssistantMode() {
  const manual = prov().kind === 'manual';
  for (const id of ['asLog', 'asQuick', 'asForm']) $(id).hidden = manual;
  $('asNew').hidden = manual;
  $('asBridge').hidden = !manual;
  if (manual) renderBridge();
}
function updateSettingsBar() {
  const bar = $('asSettingsBar');
  if (!bar) return;
  const open = !$('asSettings').hidden;
  const ready = isReady();
  bar.classList.toggle('warn', !ready);
  bar.innerHTML = '';
  bar.append('⚙', h('span', { class: 'sb-main' }, prov().kind === 'manual' ? [h('strong', {}, prov().label)] : ready ? [h('strong', {}, prov().label), ' · ', cfg().model, asst.settings.tools ? '' : ' · chat only'] : 'Settings incomplete: choose a provider, model and key'), open ? '▾' : '▸');
}

function forgetModels() {
  const p = asst.settings.provider;
  if (asst.serverModels) delete asst.serverModels[p];
  if (asst.modelsTried) asst.modelsTried.delete(p);
}
async function loadModelList(btn, quiet = false) {
  const c = cfg();
  btn.disabled = true;
  try {
    const res = await fetch(c.baseUrl + '/models', { headers: c.apiKey ? { Authorization: 'Bearer ' + c.apiKey } : {} });
    if (!res.ok) throw new HttpError(res.status, await res.text());
    const j = await res.json();
    const ids = (j.data || j.models || []).map(m => m.id || m.name).filter(Boolean).sort();
    asst.serverModels = asst.serverModels || {};
    asst.serverModels[asst.settings.provider] = ids;
    if (!c.model && ids.length) { c.model = ids[0]; saveAsstSettings(); }
    renderAsSettings();
    if (!quiet) toast(`${ids.length} models available`);
  } catch (e) {
    if (!quiet) toast('Could not load models: ' + describeOpenAIError(e), 6000);
  } finally { btn.disabled = false; }
}

function renderAsEmpty(force = false) {
  const log = $('asLog');
  if (!force && (asst.messages.length || (log.children.length && !log.querySelector('.as-empty')))) return;
  $('asLog').innerHTML = '';
  const p = prov();
  asLog(h('div', { class: 'as-empty' },
    h('p', {}, 'The assistant follows the impact-pathway-interview skill. It sees the pathway in the editor and, if its model supports tool calling, adds, changes and links entries directly. Every change can be undone (Ctrl/Cmd+Z).'),
    h('p', {}, 'Provider: ', h('strong', {}, p.label), cfg().model ? ` · ${cfg().model}` : ''),
    isReady() ? h('p', {}, 'Pick a starter below or just write.') : h('p', {}, h('strong', {}, 'Complete the settings (⚙) to start.'))));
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
  // A short reminder at the end of the context: smaller models follow it much better than the same
  // rules in the long system prompt.
  const reminder = asst.settings.tools
    ? '\n<reminder>Write everything the person just told you into the pathway now (set_metadata, add_entry, …), including title and description. Then ask exactly one question, explained in plain words. If it has answer options, call ask_user instead of writing a list.</reminder>'
    : '\n<reminder>Ask exactly one question per reply, explained in plain words. Offer answer options as a checklist with a choices block.</reminder>';
  return `<editor_state>\n<selected_entry>${sel}</selected_entry>\n${body}\n</editor_state>${reminder}`;
}

// ---------- provider adapters ----------
// Each adapter turns the conversation into one model response:
//   turn(view) -> { message (native, appended to history), calls: [{id, name, input | parseError}], stop: 'end'|'tool'|'max'|'refusal'|'pause' }
// and wraps tool results in the native format: toolResults(results) -> [messages]
class HttpError extends Error { constructor(status, body) { super(body); this.status = status; } }

const anthropicAdapter = {
  userMessage: (stateText, text) => ({ role: 'user', content: [{ type: 'text', text: stateText }, { type: 'text', text }] }),
  async turn(view) {
    const Anthropic = await loadSdk();
    const client = new Anthropic({ apiKey: cfg().apiKey, dangerouslyAllowBrowser: true });
    const params = {
      model: cfg().model,
      max_tokens: 64000,
      system: systemPrompt(asst.settings.tools),
      messages: asst.messages,
      output_config: { effort: asst.settings.effort },
      cache_control: { type: 'ephemeral' },
    };
    if (asst.settings.tools) params.tools = TOOLS;
    if (FALLBACK_MODELS.has(params.model)) { params.betas = ['server-side-fallback-2026-07-01']; params.fallbacks = 'default'; }
    const stream = client.beta.messages.stream(params);
    asst.abort = () => stream.abort();
    let text = '';
    for await (const ev of stream) {
      if (ev.type === 'content_block_start' && ev.content_block.type === 'text') { view.newBubble(); text = ''; }
      else if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') { text += ev.delta.text; view.text(text); }
    }
    const msg = await stream.finalMessage();
    const stop = { end_turn: 'end', tool_use: 'tool', max_tokens: 'max', refusal: 'refusal', pause_turn: 'pause' }[msg.stop_reason] || 'end';
    return { message: { role: 'assistant', content: msg.content }, stop, calls: msg.content.filter(b => b.type === 'tool_use').map(b => ({ id: b.id, name: b.name, input: b.input })) };
  },
  toolResults: rs => [{ role: 'user', content: rs.map(r => ({ type: 'tool_result', tool_use_id: r.id, content: r.content, ...(r.isError ? { is_error: true } : {}) })) }],
  describeError(e) {
    const A = asst.Anthropic;
    if (!A) return `Could not load the Anthropic SDK from ${SDK_URL}. Are you online? (${e.message})`;
    if (e instanceof A.APIUserAbortError) return 'Stopped.';
    if (e instanceof A.AuthenticationError) return 'The API key was rejected (401). Check it in the settings.';
    if (e instanceof A.PermissionDeniedError) return `Permission denied (403): ${e.message}`;
    if (e instanceof A.NotFoundError) return `Model or endpoint not found (404). Check the model id. ${e.message}`;
    if (e instanceof A.RateLimitError) return 'Rate limit reached (429). Wait a moment and try again.';
    if (e instanceof A.BadRequestError) return `Bad request (400): ${e.message}`;
    if (e instanceof A.APIConnectionError) return `Could not reach the API: ${e.message}`;
    if (e instanceof A.APIError) return `API error ${e.status ?? ''}: ${e.message}`;
    return `Error: ${e.message}`;
  },
};

const OPENAI_TOOLS = TOOLS.map(t => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.input_schema } }));
// Reasoning models on some servers put their thinking into the text; do not show or resend it.
const stripThink = s => s.replace(/<think>[\s\S]*?(<\/think>|$)/g, '').replace(/^\s+/, '');

const DEFAULT_MAX_TOKENS = 16384;
const openaiAdapter = {
  userMessage: (stateText, text) => ({ role: 'user', content: `${stateText}\n\n${text}` }),
  async turn(view) {
    const c = cfg();
    const ctrl = new AbortController();
    asst.abort = () => ctrl.abort();
    const body = { model: c.model, stream: true, messages: [{ role: 'system', content: systemPrompt(asst.settings.tools) }, ...asst.messages] };
    if (asst.settings.tools) body.tools = OPENAI_TOOLS;
    // Without max_tokens many servers and gateways use a small default, which thinking models use up
    // before they answer. 0 = leave it to the server.
    const limit = c.maxTokens ?? DEFAULT_MAX_TOKENS;
    if (limit > 0 && !asst.noLimit) body.max_tokens = limit;
    if (c.thinking === 'off') body.chat_template_kwargs = { enable_thinking: false }; // Qwen3 & co. on vLLM / SGLang
    const headers = { 'Content-Type': 'application/json' };
    if (c.apiKey) headers.Authorization = 'Bearer ' + c.apiKey;
    const post = () => fetch(c.baseUrl + '/chat/completions', { method: 'POST', headers, body: JSON.stringify(body), signal: ctrl.signal });
    let res = await post();
    let err = res.status === 400 ? await res.text() : null;
    let siteErr = null; try { siteErr = err && JSON.parse(err).error; } catch { /* not JSON */ }
    if (siteErr && siteErr.code === 'model_not_offered' && asst.settings.provider === 'provided' && siteErr.default && siteErr.default !== body.model) {
      // the site no longer offers this model (its provider changed the list): switch to the current default
      Object.assign(PROVIDERS.provided, { models: siteErr.models || [], defaultModel: siteErr.default });
      asLog(h('div', { class: 'msg note' }, `The model ${body.model} is not offered here any more; switched to ${siteErr.default}.`));
      c.model = body.model = siteErr.default; c.modelChosen = false;
      saveAsstSettings(); renderAsSettings();
      res = await post();
      err = res.status === 400 ? await res.text() : null;
    }
    if (err && body.max_tokens && /max_tokens|max_completion_tokens|context length|maximum context|too large|exceed/i.test(err)) {
      // a limit above what the model allows (context length) is an error on some servers: retry without it
      asst.noLimit = true;
      delete body.max_tokens;
      res = await post();
      err = res.status === 400 ? await res.text() : null;
    }
    if (err != null) throw new HttpError(400, err);
    if (!res.ok) throw new HttpError(res.status, await res.text());
    let raw = '', finish = null, started = false, reasoning = '';
    const calls = [];
    const handle = j => {
      if (j.error) throw new HttpError(j.error.code || 500, j.error.message || JSON.stringify(j.error));
      const ch = j.choices && j.choices[0];
      if (!ch) return;
      const d = ch.delta || ch.message || {};
      const r = d.reasoning_content ?? d.reasoning;
      if (typeof r === 'string' && r) { reasoning += r; view.thinking(reasoning); }
      if (d.content) {
        raw += d.content;
        const think = /<think>([\s\S]*?)(<\/think>|$)/.exec(raw);
        if (think && !reasoning) view.thinking(think[1]);
        const shown = stripThink(raw);
        if (shown) { if (!started) { view.newBubble(); started = true; } view.text(shown); }
      }
      for (const tc of d.tool_calls || []) {
        const k = tc.index ?? calls.length;
        const cl = (calls[k] = calls[k] || { id: '', name: '', args: '' });
        if (tc.id) cl.id = tc.id;
        const fn = tc.function || {};
        if (fn.name) cl.name = !cl.name ? fn.name : fn.name === cl.name ? cl.name : cl.name + fn.name;
        if (fn.arguments != null) cl.args += typeof fn.arguments === 'string' ? fn.arguments : JSON.stringify(fn.arguments);
      }
      if (ch.finish_reason) finish = ch.finish_reason;
    };
    const ctype = res.headers.get('content-type') || '';
    if (!ctype.includes('event-stream')) handle(await res.json()); // server ignored stream: true
    else {
      const reader = res.body.getReader(), dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
          if (!line.startsWith('data:')) continue;
          const data = line.slice(5).trim();
          if (!data || data === '[DONE]') continue;
          let j; try { j = JSON.parse(data); } catch { continue; }
          handle(j);
        }
      }
    }
    const content = stripThink(raw);
    const tcs = calls.filter(Boolean).map((cl, k) => ({ ...cl, id: cl.id || `call_${Date.now()}_${k}` }));
    const message = { role: 'assistant', content };
    if (tcs.length) message.tool_calls = tcs.map(cl => ({ id: cl.id, type: 'function', function: { name: cl.name, arguments: cl.args || '{}' } }));
    const parsed = tcs.map(cl => { try { return { id: cl.id, name: cl.name, input: JSON.parse(cl.args || '{}') }; } catch { return { id: cl.id, name: cl.name, parseError: true }; } });
    const thought = reasoning.length || ((/<think>([\s\S]*?)(<\/think>|$)/.exec(raw) || [])[1] || '').length;
    return { message, calls: parsed, stop: tcs.length ? 'tool' : finish === 'length' ? 'max' : 'end', thoughtOnly: !content && thought > 0, thought };
  },
  toolResults: rs => rs.map(r => ({ role: 'tool', tool_call_id: r.id, content: r.isError ? 'Error: ' + r.content : r.content })),
  describeError: e => describeOpenAIError(e),
};
function describeOpenAIError(e) {
  const base = cfg().baseUrl;
  if (e.name === 'AbortError') return 'Stopped.';
  if (e instanceof HttpError) {
    let detail = e.message;
    try { const j = JSON.parse(e.message); detail = (j.error && (j.error.message || j.error)) || j.message || j.detail || e.message; } catch { /* plain text */ }
    detail = String(typeof detail === 'object' ? JSON.stringify(detail) : detail).slice(0, 300);
    if (e.status === 401 || e.status === 403) return `The server rejected the API key (${e.status}). ${detail}`;
    if (e.status === 404) return `Not found (404): check the base URL and the model id. ${detail}`;
    if (e.status === 429) return `Rate limit reached (429). Wait a moment and try again. ${detail}`;
    if (e.status === 400 && /chat_template_kwargs|enable_thinking/i.test(detail)) return `This server does not accept switching thinking off. Set “Thinking” back to “model default” in ⚙. (${detail})`;
    if (e.status === 400 && asst.settings.tools && /tool|function/i.test(detail)) return `This model or server does not seem to support tool calling. Choose another model, or untick “Let the assistant edit the graph” in the settings. (${detail})`;
    return `Server error ${e.status}: ${detail}`;
  }
  if (e instanceof TypeError) return `Could not reach ${base}. Is the server running and does it allow requests from browsers (CORS)? See the note in the settings.`;
  return `Error: ${e.message}`;
}

async function loadSdk() {
  if (!asst.Anthropic) asst.Anthropic = (await import(SDK_URL)).default;
  return asst.Anthropic;
}

// ---------- conversation loop ----------
async function sendUser(text) {
  text = (text || '').trim();
  if (text && asst.pendingAsk) { $('asInput').value = ''; asst.pendingAsk.answer(text); return; } // answers the open question
  if (!text || asst.busy || prov().kind === 'manual') return;
  document.querySelectorAll('#asLog .ask.suggest:not(.done), #asLog .ask.inline:not(.done)').forEach(f => closeAsk(f));
  if (!isReady()) { setSettingsOpen(true); toast('Complete the assistant settings first'); return; }
  setSettingsOpen(false);
  if (asst.messages.length && asst.convProvider !== asst.settings.provider) {
    asst.messages = []; asst.lastSentYaml = null;
    asLog(h('div', { class: 'msg note' }, 'Provider changed, so a new conversation starts here.'));
  }
  if (!asst.messages.length && $('asLog').querySelector('.as-empty')) $('asLog').innerHTML = '';
  asst.convProvider = asst.settings.provider;
  const ad = prov().kind === 'anthropic' ? anthropicAdapter : openaiAdapter;
  $('asInput').value = '';
  asLog(h('div', { class: 'msg user' }, text));
  const turnStart = asst.messages.length;
  asst.messages.push(ad.userMessage(editorStateBlock(), text));
  setBusy(true);
  let snapshotTaken = false;
  let bubble = null, thinkEl = null, lastText = '';
  const view = {
    newBubble: () => { bubble = asLog(h('div', { class: 'msg assistant' })); },
    thinking: t => {
      if (!thinkEl) { thinkEl = asLog(h('details', { class: 'msg thinking' }, h('summary', {}, ''), h('div', { class: 'think-body' }))); }
      thinkEl.firstChild.textContent = `Thinking… (${Math.round(t.length / 4)} tokens)`;
      thinkEl.lastChild.textContent = t.length > 4000 ? '…' + t.slice(-4000) : t;
      $('asLog').scrollTop = $('asLog').scrollHeight;
    },
    text: t => { lastText = t; if (!bubble) view.newBubble(); bubble.innerHTML = renderMarkdown(displayText(t)); $('asLog').scrollTop = $('asLog').scrollHeight; },
  };
  try {
    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      bubble = null; thinkEl = null;
      const r = await ad.turn(view);
      if (thinkEl) thinkEl.firstChild.textContent = `Thought for about ${Math.round(r.thought / 4)} tokens`;
      asst.abort = null;
      asst.messages.push(r.message);
      if (r.stop === 'refusal') { asLog(h('div', { class: 'msg note' }, 'The model declined to continue this request.')); break; }
      if (r.stop === 'max') asLog(h('div', { class: 'msg note' }, r.thoughtOnly
        ? 'The model used up its output limit while thinking, before it answered. Raise “Max. reply length” in ⚙, switch “Thinking” off, or choose an instruct (non-thinking) model.'
        : 'The reply hit the output limit and was cut off.' + (prov().kind === 'openai' ? ' You can raise “Max. reply length” in ⚙.' : '')));
      if (r.stop === 'pause') continue;
      // choices blocks (references/choices.md) become forms; a plain list at the end of a
      // question is offered as checkboxes when there is no block
      const blocks = parseChoices(lastText);
      blocks.forEach(b => offerForm(b, 'inline'));
      if (!r.calls.length) {
        const items = !blocks.length && r.stop === 'end' ? listChoices(lastText) : null;
        if (items) offerChoices(items);
        break;
      }
      lastText = '';

      const results = [];
      let changed = false;
      for (const c of r.calls) {
        const ro = READ_ONLY_TOOLS.has(c.name);
        if (!ro && !snapshotTaken) { checkpoint(); snapshotTaken = true; }
        try {
          if (c.parseError) throw new Error('the tool arguments were not valid JSON; send them again');
          if (c.name === 'ask_user') {
            if (changed) { emitChange({ full: true, fromAssistant: true }); asst.lastSentYaml = null; changed = false; }
            results.push({ id: c.id, content: await askUser(checkToolInput(c.name, c.input)) });
            continue;
          }
          const out = String(runTool(c.name, c.input));
          if (!ro) changed = true;
          results.push({ id: c.id, content: out });
          asLog(h('div', { class: 'msg tool' }, `⚙ ${c.name}${toolLabel(c.input)} → ${out.split('\n')[0].slice(0, 90)}`));
        } catch (e) {
          results.push({ id: c.id, content: e.message, isError: true });
          asLog(h('div', { class: 'msg tool err' }, `⚙ ${c.name}${toolLabel(c.input)} → ${e.message}`));
        }
      }
      if (changed) { emitChange({ full: true, fromAssistant: true }); asst.lastSentYaml = null; }
      asst.messages.push(...ad.toolResults(results));
      if (asst.stopAfterTools) { asst.stopAfterTools = false; break; }
      if (round === MAX_TOOL_ROUNDS - 1) asLog(h('div', { class: 'msg note' }, 'Stopped after many tool calls in one turn. Send a message to continue.'));
    }
  } catch (e) {
    asLog(h('div', { class: 'msg tool err' }, ad.describeError(e)));
    // Drop the unfinished turn from the history so the conversation stays well-formed.
    asst.messages.length = turnStart;
    asst.lastSentYaml = null;
    if (snapshotTaken) asLog(h('div', { class: 'msg note' }, 'Changes the assistant made before the interruption are kept; use Undo to revert them.'));
  } finally {
    asst.abort = null;
    setBusy(false);
  }
}
// ---------- clickable answers ----------
// Choices follow the skill's references/choices.md: {question, multi, ordered, other, options:
// [{value, label, hint, recommended}]}. They come from the ask_user tool or from a ```choices block
// in a reply; both are shown with the same form.
function normChoice(c) {
  c = c || {};
  const options = [].concat(c.options || []).map(o => {
    if (o == null || typeof o !== 'object') return { value: String(o ?? ''), label: String(o ?? '') };
    const value = String(o.value ?? o.label ?? o.name ?? '');
    return { value, label: String(o.label ?? value), hint: o.hint ?? o.description, recommended: o.recommended === true };
  }).filter(o => o.value.trim()).slice(0, 25);
  const flag = v => v === true || v === 'true';
  return { question: c.question || null, options, multi: flag(c.multi ?? c.multiple), ordered: flag(c.ordered), other: c.other !== false && c.other !== 'false' };
}
const answerText = picked => picked.map(o => o.value === o.label ? o.value : `${o.value} (${o.label})`).join(', ');

// ask_user: shows the question with options and resolves with the answer, which goes back to the
// model as the tool result. Typing into the normal input also answers it.
function askUser(input) {
  const spec = normChoice(input);
  if (!spec.options.length) throw new Error('options must contain at least one option with a value or label');
  const yamlBefore = toYaml();
  return new Promise(resolve => {
    const done = (answer, shown) => {
      asst.pendingAsk = null; asst.abort = null;
      closeAsk(form);
      if (shown) asLog(h('div', { class: 'msg user' }, shown));
      $('asStatus').textContent = 'working…';
      $('asSend').disabled = true;
      const changed = toYaml() !== yamlBefore ? `\n\nThe person changed the pathway while answering:\n${editorStateBlock()}` : '';
      resolve(answer + changed);
    };
    const form = choiceForm(spec, (picked, own) => done(
      `The person chose: ${answerText(picked) || '(none of the options)'}${spec.ordered && picked.length > 1 ? ' (in this order)' : ''}${own ? `; own answer: ${own}` : ''}`,
      [...picked.map(o => o.label), own].filter(Boolean).join('\n')));
    asLog(form);
    asst.pendingAsk = { answer: text => done(`The person answered in their own words: ${text}`, text) };
    asst.abort = () => { asst.stopAfterTools = true; done('The person stopped the conversation here without answering.', null); };
    $('asStatus').textContent = 'waiting for your answer';
    $('asSend').disabled = false;
  });
}
// The options as radio buttons (one answer: a click sends it) or checkboxes (with the order of
// ticking shown when it matters), plus a free answer where allowed.
function choiceForm(spec, onAnswer, cls = '') {
  const name = 'ask' + Math.random().toString(36).slice(2);
  const other = spec.other ? h('input', { type: 'text', placeholder: spec.multi ? 'Something else (optional)…' : 'Or write your own answer…' }) : null;
  const send = h('button', { type: 'button', class: 'primary' }, 'Send');
  const inputs = [], ranks = [];
  let order = [];
  const showRanks = () => ranks.forEach((r, i) => { const k = order.indexOf(i); r.textContent = k >= 0 ? String(k + 1) : ''; });
  const list = h('div', { class: 'ask-opts' }, spec.options.map((o, i) => {
    const inp = h('input', { type: spec.multi ? 'checkbox' : 'radio', name });
    const rank = h('span', { class: 'ask-rank' });
    inputs.push(inp); ranks.push(rank);
    inp.addEventListener('change', () => {
      if (!spec.multi) return submit();
      order = inp.checked ? [...order, i] : order.filter(x => x !== i);
      if (spec.ordered) showRanks();
    });
    return h('label', { class: 'ask-opt' + (o.recommended ? ' rec' : '') }, inp, spec.ordered ? rank : null,
      h('span', {}, o.label, o.recommended ? h('span', { class: 'ask-recommended' }, ' recommended') : null, o.hint ? h('span', { class: 'muted' }, ' — ' + o.hint) : null));
  }));
  const submit = () => {
    const idx = spec.multi ? order : inputs.map((x, i) => (x.checked ? i : -1)).filter(i => i >= 0);
    const picked = idx.map(i => spec.options[i]);
    const own = other ? other.value.trim() : '';
    if (!picked.length && !own) { (other || send).focus(); return; }
    onAnswer(picked, own);
  };
  send.addEventListener('click', submit);
  if (other) other.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); submit(); } });
  return h('div', { class: 'ask ' + cls }, spec.question ? h('div', { class: 'ask-q' }, spec.question) : null,
    spec.multi ? h('div', { class: 'muted ask-hint' }, spec.ordered ? 'Select all that apply, the most important first.' : 'Select all that apply.') : null,
    list, (spec.multi || other) ? h('div', { class: 'ask-row' }, other, send) : null);
}
function closeAsk(form) {
  form.classList.add('done');
  form.querySelectorAll('input, button').forEach(x => (x.disabled = true));
}
// Forms that answer with a normal message (choices blocks, list fallback).
function offerForm(spec, cls) {
  const form = choiceForm(spec, (picked, own) => {
    closeAsk(form);
    sendUser([answerText(picked) + (spec.ordered && picked.length > 1 ? ' (in this order)' : ''), own].filter(Boolean).join('; '));
  }, cls);
  asLog(form);
  return form;
}

// ```choices blocks of the skill (references/choices.md) in a reply.
const CHOICES_RE = /```choices[^\n]*\n([\s\S]*?)(```|$)/g;
function parseChoices(text) {
  const out = [];
  for (const m of String(text || '').matchAll(CHOICES_RE)) {
    if (m[2] !== '```') continue; // unfinished
    try { const spec = normChoice(JSON.parse(m[1])); if (spec.options.length) out.push(spec); } catch { /* not valid JSON: leave the text as it is */ }
  }
  return out;
}
// What the reply shows: without the block, and without the checklist that duplicates it.
function displayText(t) {
  if (!/```choices/.test(t)) return t;
  return t.replace(CHOICES_RE, '').replace(/^\s*[-*]\s*\[[ xX]?\]\s.*$\n?/gm, '').replace(/^.*reply with the numbers.*$\n?/gim, '').replace(/\n{3,}/g, '\n\n').trim();
}

// A list of short items at the end of a reply that asks a question: offered as checkboxes.
function listChoices(text) {
  const lines = String(text || '').trim().split('\n');
  const item = /^(\s*)(?:[-*•]|\d+[.)])\s+(.+)$/;
  let i = lines.length - 1;
  while (i >= 0 && !item.test(lines[i]) && lines.length - 1 - i < 4) i--; // up to 3 lines after the list
  if (i < 0 || !item.test(lines[i])) return null;
  const indent = item.exec(lines[i])[1].length;
  const items = [];
  for (; i >= 0; i--) {
    const m = item.exec(lines[i]);
    if (m) { if (m[1].length === indent) items.unshift(m[2]); continue; }
    if (!lines[i].trim() || /^\s{2,}\S/.test(lines[i])) continue;
    break;
  }
  const question = lines.slice(Math.max(0, i - 2)).join(' ').includes('?') || lines.slice(-3).join(' ').includes('?');
  const clean = items.map(t => t.replace(/\*\*|__|`/g, '').replace(/^\[[ xX]?\]\s*/, '').trim());
  // a list of questions ("What is your target audience?") is not a list of answers
  if (clean.filter(t => /\?\s*(\(.*\))?\s*$|\?\s/.test(t)).length >= clean.length / 2) return null;
  if (!question || clean.length < 2 || clean.length > 15 || clean.some(t => t.length > 160)) return null;
  return clean;
}
function offerChoices(items) {
  const form = offerForm(normChoice({ multi: true, options: items }), 'suggest');
  form.prepend(h('div', { class: 'muted ask-hint' }, 'Pick from the list above, or type an answer below.'));
}

function toolLabel(input) {
  if (!input) return '';
  const k = input.id || input.entry_id || (input.from && `${input.from}→${input.to}`) || input.stage || input.section || input.name;
  return k ? ` ${k}` : '';
}
function setBusy(b) {
  asst.busy = b;
  $('asSend').disabled = b;
  $('asStop').hidden = !b;
  $('asStatus').textContent = b ? 'working…' : '';
}

async function initAssistant() {
  await detectProvided();
  renderAsSettings();
  setSettingsOpen(!isReady());
  initBridge();
  renderQuick();
  renderAsEmpty();
  $('asSettingsBar').addEventListener('click', () => setSettingsOpen($('asSettings').hidden));
  $('asNew').addEventListener('click', () => { if (asst.busy) return; asst.messages = []; asst.lastSentYaml = null; renderAsEmpty(true); });
  $('asStop').addEventListener('click', () => { if (asst.abort) asst.abort(); });
  $('asForm').addEventListener('submit', e => { e.preventDefault(); sendUser($('asInput').value); });
  $('asInput').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendUser($('asInput').value); } });
}
