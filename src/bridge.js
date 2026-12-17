// ---------- bridge: use the skill in any chat by copy & paste (no API key) ----------
// The person copies a prompt into a chat they already have (GWDG Chat AI, claude.ai, ChatGPT, ...).
// The chat ends each reply that changes the pathway with one YAML block. Pasting that reply
// anywhere in the editor (or switching back to the tab, with auto-import) updates the graph.
const bridge = { lastCopied: null, lastSeen: null, log: [] };

const CHAT_LINKS = [
  ['GWDG Chat AI', 'https://chat-ai.academiccloud.de/', 'free with an Academic Cloud login'],
  ['claude.ai', 'https://claude.ai/', ''],
  ['ChatGPT', 'https://chatgpt.com/', ''],
];

function bridgePrompt(starter) {
  const skill = DATA.skill_md.replace(/^---[\s\S]*?---\s*/, '');
  const examples = pickExamples().map(([k, y]) => `## examples/${k}.yaml\n\n\`\`\`yaml\n${y.trim()}\n\`\`\``).join('\n\n');
  const sel = state.sel && state.sel.kind === 'node' && findNode(state.sel.id);
  const empty = STAGES.every(st => !doc.pathway[st].length);
  return `# How we work together

You help me build an impact pathway by following the skill "impact-pathway-interview" below. I work in the "Impact Pathway Editor", a graph editor that shows the pathway as five columns (inputs → activities → outputs → outcomes → impacts). You cannot see the editor: I copy the YAML you write into it, and when I change the graph myself, I paste the new version back to you.

Rules for this conversation:
- Follow the interview rules of the skill: one question at a time, allowed values only, watch for the common mix-ups.
- Whenever your reply changes the pathway, end it with the complete current pathway in exactly one \`\`\`yaml code block: schema_version: "${S.version}" (in quotes) and all three blocks (service_activity_metadata, assessment_context, pathway) with every entry, including the ones that did not change. Never write a partial pathway and never more than one YAML block in a reply. If nothing changed, write no YAML block.
- Before you write the YAML, check it against the schema: required fields, allowed values, and contributes_to only pointing to ids in the next stage.
- Keep existing ids. Give new entries the next free id of their stage: in-N, act-N, out-N, oc-N, im-N. New indicators get the next free ind-N (unique in the file); evidence points to its indicators with indicator_ref.
- The files and scripts named in the skill are not available here. The schema, the example index and the example pathways are included below. Instead of running scripts/validate.py, check the rules yourself; the editor also checks the pathway when I import it. You cannot create Excel files here.
- Keep your replies short: summarise what you changed in a sentence or two, then ask the next question.
- Offer choices as the numbered checklist of references/choices.md. Leave out the \`\`\`choices block: this chat cannot show it as a form.
- Answer in my language. Field names and list values stay in English.

# Skill: impact-pathway-interview

${skill}

# references/schema.md

${DATA.schema_md}

# references/index.md

${DATA.index_md}
${DATA.choices_md ? `
# references/choices.md

${DATA.choices_md}
` : ''}

# Example pathways

The index above lists all examples. To keep this prompt short, only the ${Math.min(MAX_PROMPT_EXAMPLES, Object.keys(DATA.examples).length)} most relevant are included in full here; for the others, use what the index says about them.

${examples}

# The current pathway in my editor

${empty ? 'The editor is still empty apart from these fields:\n\n' : ''}\`\`\`yaml
${toYaml().trim()}
\`\`\`
${sel ? `\nI have selected the entry ${sel.node.id} (${STAGE_SINGULAR[sel.stage]}): "${sel.node.description}".\n` : ''}
# Let's start

${starter}
`;
}

// Examples in the prompt: same category as the pathway first, then the shortest ones.
const MAX_PROMPT_EXAMPLES = 2;
function pickExamples() {
  const cat = doc.service_activity_metadata.category;
  const catOf = y => (y.match(/^\s*category:\s*(\S+)/m) || [])[1];
  const all = Object.entries(DATA.examples);
  const same = all.filter(([, y]) => cat && catOf(y) === cat);
  const rest = all.filter(e => !same.includes(e)).sort((a, b) => a[1].length - b[1].length);
  return [...same, ...rest].slice(0, MAX_PROMPT_EXAMPLES);
}

function updateForChat() {
  return `I changed the pathway in the editor. This is the current version; please continue from it and use it for your next YAML block:

\`\`\`yaml
${toYaml().trim()}
\`\`\``;
}

async function copyText(text) {
  bridge.lastCopied = text;
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    const ta = h('textarea', { style: 'position:fixed;opacity:0' });
    ta.value = text;
    document.body.append(ta); ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

// Find the pathway in a pasted chat reply: the last YAML block that parses into a pathway document.
function extractPathway(text) {
  const blocks = [...text.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map(m => m[1]).reverse();
  const candidates = [...blocks, text];
  const start = text.search(/^(service_activity_metadata|assessment_context|pathway):/m);
  if (start > 0) candidates.push(text.slice(start).replace(/```[\s\S]*$/, ''));
  for (const c of candidates) {
    try {
      const o = jsyaml.load(c);
      if (o && typeof o === 'object' && !Array.isArray(o) && (o.pathway || o.service_activity_metadata)) return o;
    } catch { /* not YAML, try the next candidate */ }
  }
  return null;
}

function diffDocs(a, b) {
  const map = d => { const m = {}; for (const st of STAGES) for (const n of d.pathway[st]) m[n.id] = JSON.stringify(n); return m; };
  const A = map(a), B = map(b);
  const added = Object.keys(B).filter(k => !(k in A));
  const removed = Object.keys(A).filter(k => !(k in B));
  const changed = Object.keys(B).filter(k => k in A && A[k] !== B[k]);
  const meta = JSON.stringify([a.service_activity_metadata, a.assessment_context]) !== JSON.stringify([b.service_activity_metadata, b.assessment_context]);
  return { added, removed, changed, meta };
}
function describeDiff(d) {
  const parts = [];
  if (d.added.length) parts.push(`${d.added.length} added`);
  if (d.changed.length) parts.push(`${d.changed.length} changed`);
  if (d.removed.length) parts.push(`${d.removed.length} removed`);
  if (d.meta) parts.push('overview changed');
  return parts.join(', ') || 'no visible changes';
}

// how: 'paste' | 'box' | 'auto'
function importFromChat(text, how) {
  const o = extractPathway(text || '');
  if (!o) { if (how !== 'auto') toast('No pathway YAML found in the pasted text.'); return false; }
  const clone = x => JSON.parse(JSON.stringify(x));
  // a reply that only contains some of the blocks keeps the others from the editor
  const merged = { ...o,
    schema_version: o.schema_version ?? doc.schema_version,
    service_activity_metadata: o.service_activity_metadata || clone(doc.service_activity_metadata),
    assessment_context: o.assessment_context || clone(doc.assessment_context),
    pathway: o.pathway || clone(doc.pathway) };
  try { normalizeDoc(merged); } catch (e) { toast('Could not use the pasted YAML: ' + e.message); return false; }
  if (toYaml(merged) === toYaml()) { if (how !== 'auto') toast('The pasted pathway is the same as the one in the editor.'); return false; }
  const diff = diffDocs(doc, merged);
  replaceDoc(merged);
  flashNodes([...diff.added, ...diff.changed]);
  const errs = validate().filter(x => x.level === 'error').length;
  const summary = describeDiff(diff) + (errs ? ` · ${errs} schema error${errs > 1 ? 's' : ''} (see Check)` : '');
  bridge.log.unshift({ time: new Date(), summary });
  toast('Imported from chat: ' + summary + ' · Undo with Ctrl/Cmd+Z', 4000);
  renderBridge();
  return true;
}
function flashNodes(ids) {
  const set = new Set(ids);
  document.querySelectorAll('#canvas .node').forEach(g => { if (set.has(g.dataset.id)) g.classList.add('flash'); });
}

async function autoImportFromClipboard() {
  if (prov().kind !== 'manual' || !asst.settings.autoImport || document.hidden) return;
  let text;
  try { text = await navigator.clipboard.readText(); }
  catch (e) {
    asst.settings.autoImport = false; saveAsstSettings(); renderBridge();
    toast('The browser did not allow reading the clipboard, so automatic import is off. Paste with Ctrl/Cmd+V instead.', 6000);
    return;
  }
  if (!text || text === bridge.lastCopied || text === bridge.lastSeen) return;
  bridge.lastSeen = text;
  importFromChat(text, 'auto');
}

function renderBridge() {
  const host = $('asBridge');
  if (!host || prov().kind !== 'manual' || !doc) return; // rendered again once a pathway is loaded
  host.innerHTML = '';
  const starter = h('select', { class: 'full' }, QUICK.map(([l], i) => opt(String(i), l, String(bridge.starter || 0))));
  starter.addEventListener('change', () => (bridge.starter = +starter.value));
  const size = bridgePrompt('').length;
  const copyBtn = h('button', { class: 'primary', onclick: async () => {
    const ok = await copyText(bridgePrompt(QUICK[+starter.value][1]));
    toast(ok ? 'Prompt copied. Paste it into your chat.' : 'Copying failed; please allow clipboard access.');
  } }, 'Copy prompt');

  const box = h('textarea', { rows: 3, placeholder: 'Paste the chat’s reply here (or press Ctrl/Cmd+V anywhere in the editor)' });
  box.addEventListener('paste', e => { e.stopPropagation(); setTimeout(() => { if (importFromChat(box.value, 'box')) box.value = ''; }); });
  box.addEventListener('change', () => { if (box.value.trim() && importFromChat(box.value, 'box')) box.value = ''; });

  const auto = h('input', { type: 'checkbox', checked: !!asst.settings.autoImport });
  auto.addEventListener('change', async () => {
    asst.settings.autoImport = auto.checked; saveAsstSettings();
    if (auto.checked) { try { bridge.lastSeen = await navigator.clipboard.readText(); toast('Automatic import is on.'); } catch { auto.checked = false; asst.settings.autoImport = false; saveAsstSettings(); toast('The browser did not allow reading the clipboard.'); } }
  });

  host.append(
    h('div', { class: 'br-step' }, h('div', { class: 'br-num' }, '1'), h('div', {},
      h('strong', {}, 'Copy the prompt'),
      h('div', { class: 'help' }, `It contains the skill, the schema, the examples and the current pathway (about ${Math.round(size / 1000)}k characters).`),
      h('div', { style: 'display:flex;gap:6px;margin-top:6px' }, starter, copyBtn))),
    h('div', { class: 'br-step' }, h('div', { class: 'br-num' }, '2'), h('div', {},
      h('strong', {}, 'Paste it into a chat'),
      h('div', { class: 'help' }, 'Any chat works, for example ', ...CHAT_LINKS.flatMap(([l, u, n], i) => [i ? ', ' : '', h('a', { href: u, target: '_blank', rel: 'noopener' }, l), n ? ` (${n})` : '']), '. Placing the chat window next to this one works best.'))),
    h('div', { class: 'br-step' }, h('div', { class: 'br-num' }, '3'), h('div', { style: 'flex:1' },
      h('strong', {}, 'Bring the answer back'),
      h('div', { class: 'help' }, 'When a reply ends with a YAML block, copy the reply (or only the block) and press Ctrl/Cmd+V anywhere in the editor. The graph updates and highlights what changed. Undo with Ctrl/Cmd+Z.'),
      box,
      h('label', { class: 'muted', style: 'display:flex;gap:6px;align-items:flex-start;margin-top:6px' }, auto,
        h('span', {}, h('strong', {}, 'Import automatically'), ' when I come back to this tab after copying (the browser asks once for clipboard access).')))),
    h('div', { class: 'br-step' }, h('div', { class: 'br-num' }, '↺'), h('div', {},
      h('strong', {}, 'Changed the graph yourself?'),
      h('div', { class: 'help' }, 'Send the current version to the chat, so it continues from there.'),
      h('button', { style: 'margin-top:6px', onclick: async () => toast((await copyText(updateForChat())) ? 'Copied. Paste it into your chat.' : 'Copying failed.') }, 'Copy update for the chat'))));
  if (bridge.log.length) {
    host.append(h('h3', { class: 'sec' }, 'Imported in this session'),
      ...bridge.log.slice(0, 8).map(e => h('div', { class: 'br-log' }, h('span', { class: 'muted' }, e.time.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })), ' ', e.summary)));
  }
}

function initBridge() {
  // Ctrl/Cmd+V anywhere outside a text field imports a pasted chat reply
  window.addEventListener('paste', e => {
    if (helpOpen()) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) || document.activeElement.isContentEditable) return;
    const text = e.clipboardData && e.clipboardData.getData('text/plain');
    if (!text) return;
    e.preventDefault();
    bridge.lastSeen = text;
    importFromChat(text, 'paste');
  });
  window.addEventListener('focus', () => setTimeout(autoImportFromClipboard, 150));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(autoImportFromClipboard, 150); });
}
