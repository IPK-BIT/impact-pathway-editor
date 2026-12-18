// ---------- help: the user guide (src/help.md) in a dialog; the field reference comes from the schema ----------
// Which value list belongs to a field; null for free text
function fieldValues(section, key) {
  if (key === 'type') return { 'indicator (shared)': L.indicator_type, 'evidence (shared)': L.evidence_type }[section] || null;
  return L[NODE_ENUMS[key] || key] || null;
}
function helpFields() {
  const title = s => s.replace(' (shared)', '').replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
  const valueList = (label, items) => h('details', {}, h('summary', {}, label), h('ul', {}, items.map(([v, text]) => h('li', {}, h('code', {}, v), text ? ': ' + text : ''))));
  return Object.entries(S.fields).map(([section, fields]) => h('details', { class: 'card' },
    h('summary', {}, h('span', { class: 'sum-text' }, title(section)), h('span', { class: 'muted' }, `${Object.keys(fields).length} field${Object.keys(fields).length > 1 ? 's' : ''}`)),
    h('div', { class: 'card-body' }, Object.entries(fields).map(([key, f]) => {
      const values = fieldValues(section, key), desc = values ? listDescOf(values) : {};
      const isType = section === 'service_activity_metadata' && key === 'type';
      return h('div', { class: 'help-field' },
        h('div', {}, h('strong', {}, fieldLabel(section, key)), isRequired(section, key) ? h('span', { class: 'req', title: 'required' }, '*') : null, ' ', h('code', {}, key)),
        h('div', {}, f.description),
        values ? valueList(`${values.length} allowed values`, values.map(v => [v, desc[v]])) : null,
        isType ? L.category.map(c => [c, Object.entries(TYPES).filter(([, t]) => t.category === c)]).filter(([, ts]) => ts.length)
          .map(([c, ts]) => valueList(`Types in ${c} (${ts.length})`, ts.map(([t, x]) => [t, x.description]))) : null);
    }))));
}
// renderMarkdown has one heading level and no links, which is all the chat needs; the guide adds links
// and screenshots: ![caption](help/name.webp), embedded by build.py from src/help/
const helpImage = (alt, name) => {
  const img = DATA.help_images && DATA.help_images[name];
  if (!img) return '';
  return `<figure class="help-shot"><img src="${img.src}" alt="${alt}"${img.width ? ` width="${img.width}"` : ''}>${alt ? `<figcaption>${alt}</figcaption>` : ''}</figure>`;
};
const helpMarkdown = md => renderMarkdown(md).replace(/<p>!\[([^\]]*)\]\(help\/([\w.-]+)\)<\/p>/g, (_, alt, name) => helpImage(alt, name))
  .replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');

const helpOpen = () => document.getElementById('help').open;
function openHelp() {
  const dlg = document.getElementById('help');
  if (dlg.open) return;
  if (!dlg.dataset.ready) { buildHelp(dlg); dlg.dataset.ready = '1'; }
  dlg.showModal();
}
function buildHelp(dlg) {
  const nav = dlg.querySelector('nav'), body = dlg.querySelector('.help-body');
  const sections = DATA.help_md.replace(/\r\n/g, '\n').split(/^# /m).slice(1).map(s => {
    const nl = s.indexOf('\n');
    return { title: s.slice(0, nl).trim(), md: s.slice(nl + 1) };
  });
  const show = i => {
    const { title, md } = sections[i];
    const [before, after] = md.split('{{fields}}');
    const part = text => { const el = h('div', {}); el.innerHTML = helpMarkdown(text); return el; };
    body.replaceChildren(h('h2', {}, title), part(before), ...(after === undefined ? [] : [...helpFields(), part(after)]));
    body.scrollTop = 0;
    [...nav.children].forEach((b, j) => { b.classList.toggle('active', i === j); b.setAttribute('aria-current', i === j ? 'page' : 'false'); });
  };
  nav.append(...sections.map((s, i) => h('button', { type: 'button', onclick: () => show(i) }, s.title)));
  dlg.querySelector('.panel-close').addEventListener('click', () => dlg.close());
  // a click on the backdrop has the dialog itself as its target
  dlg.addEventListener('mousedown', e => { if (e.target === dlg) dlg.close(); });
  show(0);
}

