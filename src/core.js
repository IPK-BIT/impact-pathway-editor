// ---------- core: schema, document model, YAML, validation, history ----------
const DATA = window.__IPE_DATA__;
const S = DATA.schema;
const L = S.lists;
const TYPES = S.types;
// one-line description per list value (schema 0.11+, skill "value_descriptions")
const VALUE_DESC = S.value_descriptions || {};
const listDescOf = values => { const k = Object.keys(L).find(x => L[x] === values); return (k && VALUE_DESC[k]) || {}; };
const STAGES = ['inputs', 'activities', 'outputs', 'outcomes', 'impacts'];
const STAGE_LABEL = { inputs: 'Inputs', activities: 'Activities', outputs: 'Outputs', outcomes: 'Outcomes', impacts: 'Impacts' };
const STAGE_SINGULAR = { inputs: 'input', activities: 'activity', outputs: 'output', outcomes: 'outcome', impacts: 'impact' };
const ID_PREFIX = { inputs: 'in', activities: 'act', outputs: 'out', outcomes: 'oc', impacts: 'im' };
const NEXT = { inputs: 'activities', activities: 'outputs', outputs: 'outcomes', outcomes: 'impacts' };
const PREV = { activities: 'inputs', outputs: 'activities', outcomes: 'outputs', impacts: 'outcomes' };
const KEY_ORDER = {
  root: ['schema_version', 'service_activity_metadata', 'assessment_context', 'pathway'],
  meta: ['title', 'category', 'type', 'description', 'target_audience', 'id', 'language', 'license'],
  ctx: ['infrastructure', 'domain', 'purpose', 'timing', 'key_actors', 'stakeholders'],
  node: ['id', 'description', 'kind', 'output_kinds', 'change_in', 'impact_area', 'timeframe', 'indicators', 'evidence', 'contributes_to'],
  indicator: ['id', 'name', 'type', 'unit', 'limitations', 'catalog_ref'],
  evidence: ['indicator_ref', 'description', 'type', 'link', 'data_source', 'collection_method', 'availability', 'effort', 'limitations'],
};
// Which value list constrains which node field
const NODE_ENUMS = { kind: 'input_kind', change_in: 'change_in', impact_area: 'impact_area', timeframe: 'timeframe' };
const STAGE_FIELDS = {
  inputs: ['kind'],
  activities: [],
  outputs: ['output_kinds'],
  outcomes: ['change_in', 'impact_area'],
  impacts: ['impact_area', 'timeframe'],
};
const SCHEMA_SECTION = { inputs: 'inputs', activities: 'activities', outputs: 'outputs', outcomes: 'outcomes', impacts: 'impacts' };

function fieldHelp(section, field) {
  const f = (S.fields[section] || {})[field];
  return f ? f.description : '';
}
// display label of a field, from the skill's schema.json ("label"); falls back to the field name
function fieldLabel(section, field) {
  const f = (S.fields[section] || {})[field];
  return (f && f.label) || field.replace(/_/g, ' ').replace(/^./, ch => ch.toUpperCase());
}
function isRequired(section, field) {
  const f = (S.fields[section] || {})[field];
  return !!f && f.required.startsWith('required');
}

let doc = null;

function emptyDoc() {
  return {
    schema_version: S.version,
    service_activity_metadata: { title: 'New pathway', id: 'new-pathway', language: 'en' },
    assessment_context: {},
    pathway: { inputs: [], activities: [], outputs: [], outcomes: [], impacts: [] },
  };
}

// Migration steps between schema versions, as in the skill's scripts/migrate.py.
// Each step changes the document, records what it did and returns the version it reached.
const MIGRATIONS = {
  '0.9': () => '0.10', // the category fix and missing ids are applied to every file in normalizeDoc

  // 0.10 -> 0.11: indicator ids and the move of the data attributes to evidence happen in
  // liftIndicators, which runs on every load (see normalizeDoc).
  '0.10': () => '0.11',
};

// Where the data of an indicator comes from belongs to an evidence since 0.11.
const IND_DATA = ['data_source', 'collection_method', 'availability', 'effort'];
const indIdsOf = d => new Set(STAGES.flatMap(st => (d.pathway[st] || []).flatMap(n => (n.indicators || []).map(i => i.id).filter(Boolean))));
function nextIndicatorId(used = indIdsOf(doc)) {
  let k = 1;
  while (used.has(`ind-${k}`)) k++;
  return `ind-${k}`;
}
const dataOf = o => Object.fromEntries(IND_DATA.filter(a => o[a] != null && o[a] !== '').map(a => [a, o[a]]));
const sameData = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());

// Port of to_0_11 in the skill's scripts/migrate.py, run on every load and after the assistant
// edits indicators: every indicator gets an id (ind-N, unique in the file), and data_source,
// collection_method, availability and effort move from the indicator to an evidence that points to
// it with indicator_ref: the evidence whose description equals the data source, or the only
// evidence of an entry with one indicator, otherwise a new evidence (shared by the indicators of
// the entry with the same attributes). Also turns a single indicator_ref into a list.
function liftIndicators(d, changes = [], only = null) {
  const used = indIdsOf(d);
  for (const st of STAGES) for (const n of d.pathway[st] || []) {
    if (only && n !== only) continue;
    if (n.indicators != null && !Array.isArray(n.indicators)) n.indicators = [n.indicators];
    if (n.evidence != null && !Array.isArray(n.evidence)) n.evidence = [n.evidence];
    const inds = (n.indicators || []).filter(i => i && typeof i === 'object'), evs = (n.evidence || []).filter(e => e && typeof e === 'object');
    for (const i of inds) {
      if (i.id != null && i.id !== '') { i.id = String(i.id); continue; }
      const id = nextIndicatorId(used); used.add(id);
      const rest = { ...i }; for (const k of Object.keys(i)) delete i[k]; Object.assign(i, { id }, rest);
      changes.push(`${st} ${n.id}: indicator id ${id} added to "${trunc(i.name, 40)}"`);
    }
    const added = new Set();
    for (const i of inds) {
      const attrs = dataOf(i);
      for (const a of IND_DATA) delete i[a];
      if (!Object.keys(attrs).length) continue;
      const src = String(attrs.data_source || '').trim().toLowerCase();
      const free = evs.filter(e => !Object.keys(dataOf(e)).length || sameData(dataOf(e), attrs));
      let target = (src && free.find(e => String(e.description || '').trim().toLowerCase() === src))
        || (inds.length === 1 && evs.length === 1 && free.length ? evs[0] : null)
        || evs.find(e => added.has(e) && sameData(dataOf(e), attrs));
      if (!target) {
        const src = String(attrs.data_source || `Data for ${i.name}`);
        let desc = src.charAt(0).toUpperCase() + src.slice(1);
        // keep descriptions apart (as migrate.py does): the Excel template matches evidence by description
        if (evs.some(e => String(e.description || '').toLowerCase() === desc.toLowerCase())) desc = `${desc} (for ${i.name})`;
        target = { description: desc };
        evs.push(target); added.add(target);
        changes.push(`${st} ${n.id}: new evidence "${trunc(target.description, 40)}" for the data of ${i.id}`);
      } else changes.push(`${st} ${n.id}: data of ${i.id} moved to evidence "${trunc(target.description, 40)}"`);
      target.indicator_ref = [...(target.indicator_ref || []), i.id];
      Object.assign(target, attrs);
    }
    for (const e of evs) {
      if (e.indicator_ref != null && !Array.isArray(e.indicator_ref)) e.indicator_ref = [e.indicator_ref];
      if (e.indicator_ref) e.indicator_ref = e.indicator_ref.map(String);
    }
    if (n.indicators) n.indicators = inds;
    if (evs.length) n.evidence = evs;
  }
  return changes;
}
// "X and Y", "X & Y", "X; Y", "X / Y" usually means two values in one indicator (as in validate.py).
function compoundIndicator(i) {
  const outside = t => { let out = '', depth = 0; for (const ch of String(t ?? '')) { if ('(['.includes(ch)) depth++; else if (')]'.includes(ch) && depth) depth--; else if (!depth) out += ch; } return out; };
  for (const key of ['name', 'unit']) {
    let text = outside(i[key]);
    if (key === 'unit') text = text.replace(/\s?\/\s?/g, ' per '); // in a unit, "/" is a rate ("EUR / user")
    const m = /\s(and|plus|&)\s|\s?\/\s?|;/i.exec(text);
    if (m) return `${key} contains \`${m[0].trim()}\``;
  }
  return null;
}

// Bring a loaded document into the shape the editor works with and lift it to the current
// schema version. Returns a list of the changes made, for the person to see.
function normalizeDoc(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) throw new Error('The file does not contain a YAML mapping.');
  d.service_activity_metadata = d.service_activity_metadata || {};
  d.assessment_context = d.assessment_context || {};
  d.pathway = d.pathway || {};
  const changes = [];
  // schema version: missing means 0.9; an unquoted 0.10 is read by YAML as the number 0.1
  let v = d.schema_version;
  if (typeof v === 'number') {
    const s = Math.abs(v - 0.1) < 1e-9 ? '0.10' : String(v);
    changes.push(`schema_version was written without quotes (YAML read ${v}); now "${s}"`);
    v = s;
  }
  const from = v == null ? '0.9' : String(v);
  for (const st of STAGES) {
    if (!Array.isArray(d.pathway[st])) d.pathway[st] = d.pathway[st] ? [d.pathway[st]] : [];
    d.pathway[st] = d.pathway[st].filter(n => n && typeof n === 'object');
  }
  // every entry needs an id (required since 0.10, and the editor needs them to draw links)
  const used = new Set();
  for (const st of STAGES) for (const n of d.pathway[st]) if (n.id != null) { n.id = String(n.id); used.add(n.id); }
  for (const st of STAGES) for (const n of d.pathway[st]) {
    if (!n.id) {
      n.id = nextId(st, used); used.add(n.id);
      changes.push(`${st}: id ${n.id} added to "${trunc(n.description, 40)}"`);
    }
    if (n.contributes_to != null && !Array.isArray(n.contributes_to)) n.contributes_to = [n.contributes_to];
    if (n.contributes_to) n.contributes_to = n.contributes_to.map(String);
  }
  v = from;
  while (v !== S.version && MIGRATIONS[v]) v = MIGRATIONS[v](d, changes);
  if (from !== v) changes.unshift(`lifted from schema ${from}${d.schema_version == null ? ' (no schema_version)' : ''} to ${v}`);
  d.schema_version = v; // an unknown version is kept as it is; the check reports it
  if (v === S.version) liftIndicators(d, changes);
  const meta = d.service_activity_metadata;
  // like migrate.py, which also repairs files already at the current version
  if (meta.type === 'training_materials' && meta.category === 'training') {
    meta.category = 'training_material';
    changes.push('category training → training_material (type training_materials moved in 0.10)');
  }
  const renamed = (S.renamed_types || {})[meta.type];
  if (renamed) { changes.push(`type ${meta.type} → ${renamed} (renamed)`); meta.type = renamed; }
  if (!meta.id && meta.title) meta.id = slugify(meta.title);
  return changes;
}
// Changes made when the current document was loaded; shown in the Check tab.
let loadNotes = [];

function allIds(d = doc) {
  const s = new Set();
  for (const st of STAGES) for (const n of d.pathway[st]) if (n.id) s.add(n.id);
  return s;
}
function nextId(stage, used = allIds()) {
  let i = 1;
  while (used.has(`${ID_PREFIX[stage]}-${i}`)) i++;
  return `${ID_PREFIX[stage]}-${i}`;
}
function findNode(id, d = doc) {
  for (const st of STAGES) {
    const i = d.pathway[st].findIndex(n => n.id === id);
    if (i >= 0) return { stage: st, node: d.pathway[st][i], index: i };
  }
  return null;
}
function slugify(t) {
  return String(t || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'pathway';
}
// The entry id follows the title until someone gives the file a different id.
function syncMetaId(meta, oldTitle) {
  if (!meta.id || meta.id === slugify(oldTitle)) meta.id = slugify(meta.title);
}
function setKey(obj, key, val) {
  const empty = val === undefined || val === null || val === '' || (Array.isArray(val) && val.length === 0);
  if (empty) delete obj[key]; else obj[key] = val;
}

// ---------- model operations (used by the UI and by the assistant tools) ----------
const ops = {
  addNode(stage, fields = {}) {
    // ids are always assigned by the editor
    const n = { id: nextId(stage) };
    for (const [k, v] of Object.entries(fields)) if (k !== 'id') setKey(n, k, v);
    if (!n.description) n.description = '';
    doc.pathway[stage].push(n);
    return n;
  },
  addIndicator(n, fields = {}) {
    const ind = { id: '', ...fields };
    ind.id = nextIndicatorId(); // ids are always assigned by the editor
    n.indicators = [...(n.indicators || []), ind];
    return ind;
  },
  // also removes the indicator from indicator_ref of the entry's evidence
  deleteIndicator(n, index) {
    const [ind] = n.indicators.splice(index, 1);
    setKey(n, 'indicators', n.indicators);
    if (ind && ind.id) for (const e of n.evidence || []) if (e.indicator_ref) setKey(e, 'indicator_ref', e.indicator_ref.filter(r => r !== ind.id));
  },
  deleteNode(id) {
    const f = findNode(id);
    if (!f) throw new Error(`No entry with id ${id}`);
    doc.pathway[f.stage].splice(f.index, 1);
    for (const st of STAGES) for (const n of doc.pathway[st]) {
      if (n.contributes_to) setKey(n, 'contributes_to', n.contributes_to.filter(t => t !== id));
    }
  },
  link(from, to) {
    const a = findNode(from), b = findNode(to);
    if (!a) throw new Error(`No entry with id ${from}`);
    if (!b) throw new Error(`No entry with id ${to}`);
    if (NEXT[a.stage] !== b.stage) throw new Error(`${STAGE_SINGULAR[a.stage]} ${from} can only link to ${NEXT[a.stage] || 'nothing (impacts are the last stage)'}, not to ${b.stage}`);
    a.node.contributes_to = a.node.contributes_to || [];
    if (!a.node.contributes_to.includes(to)) a.node.contributes_to.push(to);
  },
  unlink(from, to) {
    const a = findNode(from);
    if (!a) throw new Error(`No entry with id ${from}`);
    if (a.node.contributes_to) setKey(a.node, 'contributes_to', a.node.contributes_to.filter(t => t !== to));
  },
  move(id, newIndex) {
    const f = findNode(id);
    const arr = doc.pathway[f.stage];
    arr.splice(f.index, 1);
    arr.splice(Math.max(0, Math.min(arr.length, newIndex)), 0, f.node);
  },
  // barycentre heuristic: order each column by the mean position of its neighbours
  arrange() {
    const pos = () => {
      const p = {};
      for (const st of STAGES) doc.pathway[st].forEach((n, i) => (p[n.id] = i / Math.max(1, doc.pathway[st].length - 1)));
      return p;
    };
    const preds = {};
    for (const st of STAGES) for (const n of doc.pathway[st]) for (const t of n.contributes_to || []) (preds[t] = preds[t] || []).push(n.id);
    const mean = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
    for (let iter = 0; iter < 4; iter++) {
      for (const st of STAGES.slice(1)) {
        const p = pos();
        sortStable(doc.pathway[st], n => mean((preds[n.id] || []).map(x => p[x])), p);
      }
      for (const st of STAGES.slice(0, -1).reverse()) {
        const p = pos();
        sortStable(doc.pathway[st], n => mean((n.contributes_to || []).filter(x => x in p).map(x => p[x])), p);
      }
    }
    function sortStable(arr, keyFn, p) {
      const keyed = arr.map((n, i) => ({ n, k: keyFn(n), i }));
      keyed.forEach(o => { if (o.k === null) o.k = p[o.n.id]; });
      keyed.sort((a, b) => a.k - b.k || a.i - b.i);
      arr.splice(0, arr.length, ...keyed.map(o => o.n));
    }
  },
};

// ---------- YAML ----------
function ordered(obj, order) {
  if (!obj || typeof obj !== 'object') return obj;
  const out = {};
  for (const k of order) if (k in obj && !isEmpty(obj[k])) out[k] = obj[k];
  for (const k of Object.keys(obj)) if (!(k in out) && !order.includes(k) && !isEmpty(obj[k])) out[k] = obj[k];
  return out;
}
function isEmpty(v) { return v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0); }

function toExportObject(d = doc) {
  const out = ordered(d, KEY_ORDER.root);
  out.service_activity_metadata = ordered(d.service_activity_metadata, KEY_ORDER.meta);
  out.assessment_context = ordered(d.assessment_context, KEY_ORDER.ctx);
  if (!Object.keys(out.assessment_context).length) delete out.assessment_context;
  const pw = ordered(d.pathway, STAGES);
  for (const st of STAGES) {
    pw[st] = (d.pathway[st] || []).map(n => {
      const o = ordered(n, KEY_ORDER.node);
      if (o.indicators) o.indicators = o.indicators.map(i => ordered(i, KEY_ORDER.indicator));
      if (o.evidence) o.evidence = o.evidence.map(e => ordered(e, KEY_ORDER.evidence));
      return o;
    });
  }
  out.pathway = pw;
  return out;
}
function toYaml(d = doc) {
  return jsyaml.dump(toExportObject(d), { lineWidth: 100, noRefs: true, sortKeys: false });
}
function parseYaml(text) {
  const d = jsyaml.load(text);
  const notes = normalizeDoc(d);
  return { d, notes };
}

// ---------- validation (port of scripts/validate.py, plus editor hints) ----------
function validate(d = doc) {
  const out = [];
  const err = (msg, id) => out.push({ level: 'error', msg, id });
  const warn = (msg, id) => out.push({ level: 'warning', msg, id });
  const hint = (msg, id) => out.push({ level: 'hint', msg, id });
  const meta = d.service_activity_metadata || {}, ctx = d.assessment_context || {}, pw = d.pathway || {};
  const inList = (v, lst) => v == null || L[lst].includes(v);
  const chk = (where, v, lst, id) => { if (!inList(v, lst)) err(`${where}: \`${v}\` is not one of ${L[lst].join(', ')}`, id); };

  const v = d.schema_version;
  if (v == null) err(`schema_version is missing, so the file follows the 0.9 rules. Saving from the editor writes "${S.version}".`, '@meta');
  else if (typeof v !== 'string') err(`schema_version must be text in quotes, e.g. schema_version: "${S.version}"`, '@meta');
  else if (!(S.supported_versions || [S.version]).includes(v)) {
    const hint = (S.older_versions || {})[v];
    err(`schema_version \`${v}\` is not supported by this editor (current: ${S.version})${hint ? '; ' + hint : ''}`, '@meta');
  }
  for (const [f, spec] of Object.entries(S.fields.service_activity_metadata)) {
    if (spec.required === 'required' && !meta[f]) err(`service_activity_metadata.${f} is required`, '@meta');
  }
  chk('category', meta.category, 'category', '@meta');
  if (meta.type != null) {
    if (!TYPES[meta.type]) {
      const renamed = (S.renamed_types || {})[meta.type];
      err(`type \`${meta.type}\` is not in the type list${renamed ? `; it was renamed to \`${renamed}\`` : ''}`, '@meta');
    }
    else if (meta.category && TYPES[meta.type].category !== meta.category) err(`type \`${meta.type}\` belongs to category \`${TYPES[meta.type].category}\`, not \`${meta.category}\``, '@meta');
  }
  if (meta.id && /\s/.test(String(meta.id))) err('service_activity_metadata.id must not contain spaces', '@meta');
  for (const v of ctx.purpose || []) chk('assessment_context.purpose', v, 'purpose', '@meta');
  for (const v of ctx.stakeholders || []) chk('assessment_context.stakeholders', v, 'stakeholders', '@meta');
  chk('assessment_context.timing', ctx.timing, 'timing', '@meta');

  const ids = {};
  const indIds = new Set();
  for (const st of STAGES) {
    const nodes = pw[st] || [];
    if (!nodes.length) err(`${STAGE_LABEL[st]}: at least one entry is required`);
    for (const n of nodes) {
      const where = `${STAGE_SINGULAR[st]} ${n.id || ''}`.trim();
      const id = n.id;
      if (!n.description) err(`${where}: description is required`, id);
      const idSpec = (S.fields[st] || {}).id;
      if (!n.id) { if (idSpec && idSpec.required === 'required') err(`${where}: id is required`, id); }
      else if (/\s/.test(String(n.id))) err(`${where}: id \`${n.id}\` must not contain spaces`, id);
      if (n.id) { if (n.id in ids) err(`${where}: id \`${n.id}\` is used twice`, id); ids[n.id] = st; }
      if (st === 'inputs') {
        if (!n.kind) err(`${where}: kind is required`, id);
        chk(`${where} kind`, n.kind, 'input_kind', id);
        if ((n.indicators || []).length || (n.evidence || []).length) err(`${where}: inputs have no indicators or evidence`, id);
      }
      if (st === 'outputs') {
        if (!(n.output_kinds || []).length) err(`${where}: output_kinds needs at least one value`, id);
        for (const k of n.output_kinds || []) chk(`${where} output_kinds`, k, 'output_kinds', id);
        if (/^\s*(number|no\.|#|amount|count|percentage|share|rate) of\b|^\s*#/i.test(n.description || '')) hint(`${where}: "${trunc(n.description, 40)}" reads like an indicator. What is the output itself?`, id);
      }
      if (st === 'outcomes') {
        chk(`${where} change_in`, n.change_in, 'change_in', id);
        if (!n.change_in) hint(`${where}: no change_in. What changes, and for whom (knowledge, behavior, practice, policy, collaboration)?`, id);
      }
      if (st === 'impacts') chk(`${where} timeframe`, n.timeframe, 'timeframe', id);
      if (st === 'outcomes' || st === 'impacts') chk(`${where} impact_area`, n.impact_area, 'impact_area', id);
      if ((st === 'outcomes' || st === 'impacts') && /;/.test(n.description || '')) hint(`${where}: the description contains ";" and may mix two changes. Split or narrow it?`, id);
      const nInds = new Set();
      for (const i of n.indicators || []) {
        const nm = i.name || '?';
        if (!i.id) err(`${where}: indicator \`${nm}\` needs an id (e.g. ind-1)`, id);
        else if (indIds.has(i.id)) err(`${where}: indicator id \`${i.id}\` is used twice in the file`, id);
        else { indIds.add(i.id); nInds.add(i.id); }
        if (i.id && /\s/.test(String(i.id))) err(`${where}: indicator id \`${i.id}\` must not contain spaces`, id);
        if (!i.name) err(`${where}: indicator without name`, id);
        if (!i.type) err(`${where}: indicator \`${nm}\` needs type (quantitative or qualitative)`, id);
        chk(`${where} indicator type`, i.type, 'indicator_type', id);
        const moved = IND_DATA.filter(k => k in i);
        if (moved.length) err(`${where}: indicator \`${nm}\` has ${moved.join(', ')}; since 0.11 these belong to an evidence that points to the indicator with indicator_ref`, id);
        const two = compoundIndicator(i);
        if (two) warn(`${where}: indicator \`${trunc(i.name, 50)}\` may measure more than one value (${two}); one indicator = one value with one unit, split it if these are separate counts`, id);
      }
      const referenced = new Set();
      for (const e of n.evidence || []) {
        const ed = trunc(e.description, 40);
        if (!e.description) err(`${where}: evidence without description`, id);
        chk(`${where} evidence type`, e.type, 'evidence_type', id);
        chk(`${where} collection_method`, e.collection_method, 'collection_method', id);
        chk(`${where} availability`, e.availability, 'availability', id);
        chk(`${where} effort`, e.effort, 'effort', id);
        let refs = e.indicator_ref;
        if (refs != null && !Array.isArray(refs)) { err(`${where}: evidence \`${ed}\`: indicator_ref must be a list of indicator ids`, id); refs = [refs]; }
        for (const r of refs || []) {
          if (!nInds.has(r)) err(`${where}: evidence \`${ed}\`: indicator_ref \`${r}\` is not an indicator of this entry`, id);
          referenced.add(r);
        }
      }
      for (const i of n.indicators || []) if (i.id && !referenced.has(i.id)) hint(`${where}: indicator \`${trunc(i.name, 40)}\` has no evidence that says where its data comes from`, id);
      if (st !== 'inputs' && !(n.indicators || []).length && !(n.evidence || []).length) hint(`${where}: no indicator or evidence yet`, id);
    }
  }
  // fields the schema does not know: kept on save, but probably typos or leftovers
  const unknown = (obj, known, where, id, report = hint) => {
    for (const k of Object.keys(obj || {})) if (!known.includes(k)) report(`${where}: field \`${k}\` is not part of the schema (kept on save)`, id);
  };
  unknown(d, KEY_ORDER.root, 'top level', '@meta');
  unknown(meta, KEY_ORDER.meta, 'service_activity_metadata', '@meta');
  unknown(ctx, KEY_ORDER.ctx, 'assessment_context', '@meta');
  for (const st of STAGES) for (const n of pw[st] || []) {
    const where = `${STAGE_SINGULAR[st]} ${n.id || ''}`.trim();
    unknown(n, KEY_ORDER.node, where, n.id);
    // like validate.py: warnings for indicators and evidence (moved data fields are errors above)
    for (const i of n.indicators || []) unknown(i, [...KEY_ORDER.indicator, ...IND_DATA], `${where} indicator \`${trunc(i.name, 30)}\``, n.id, warn);
    for (const e of n.evidence || []) unknown(e, KEY_ORDER.evidence, `${where} evidence \`${trunc(e.description, 30)}\``, n.id, warn);
  }
  for (const st of STAGES.slice(0, -1)) {
    const b = NEXT[st];
    const reached = new Set();
    for (const n of pw[st] || []) {
      for (const t of n.contributes_to || []) {
        if (ids[t] !== b) err(`${STAGE_SINGULAR[st]} ${n.id}: contributes_to \`${t}\` is not an id in ${b}`, n.id);
        reached.add(t);
      }
      if (!(n.contributes_to || []).length && (pw[b] || []).length) warn(`${STAGE_SINGULAR[st]} ${n.id} does not lead to any ${STAGE_SINGULAR[b]}`, n.id);
    }
    for (const n of pw[b] || []) if (n.id && !reached.has(n.id)) warn(`${STAGE_SINGULAR[b]} ${n.id} is not reached from any entry in ${st}`, n.id);
  }
  return out;
}
function trunc(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; }

// ---------- history & change propagation ----------
const history = { undo: [], redo: [], lastKey: null, lastTime: 0 };
const listeners = [];
function onChange(fn) { listeners.push(fn); }
function emitChange(info = {}) { for (const fn of listeners) fn(info); }

// Apply a change to `doc`. Typing in the same field within 1.5 s is merged into one undo step.
function mutate(fn, opts = {}) {
  const snap = JSON.stringify(doc);
  const now = Date.now();
  const merge = opts.key && opts.key === history.lastKey && now - history.lastTime < 1500;
  const result = fn();
  if (!opts.noHistory && !merge) { history.undo.push(snap); if (history.undo.length > 200) history.undo.shift(); history.redo = []; }
  history.lastKey = opts.key || null; history.lastTime = now;
  emitChange(opts);
  return result;
}
function checkpoint() { history.undo.push(JSON.stringify(doc)); history.redo = []; history.lastKey = null; }
function undo() {
  if (!history.undo.length) return;
  history.redo.push(JSON.stringify(doc));
  doc = JSON.parse(history.undo.pop());
  history.lastKey = null;
  emitChange({ full: true });
}
function redo() {
  if (!history.redo.length) return;
  history.undo.push(JSON.stringify(doc));
  doc = JSON.parse(history.redo.pop());
  history.lastKey = null;
  emitChange({ full: true });
}
function replaceDoc(d, opts = {}) {
  if (doc && !opts.noHistory) checkpoint();
  doc = d;
  emitChange({ full: true });
}
