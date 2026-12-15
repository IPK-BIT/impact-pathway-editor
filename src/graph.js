// ---------- graph: layout, SVG rendering, interaction ----------
const G = {
  COLW: 214, GAP: 92, PADX: 28, TOP: 70, PAD: 10, LINE: 17, VGAP: 14, FONT_PX: 13,
  FAMILY: '"Helvetica Neue", Helvetica, Arial, sans-serif',
};
const STAGE_COLORS = {
  inputs:     { fill: '#f1f3f5', stroke: '#c3cad1', head: '#5f6b76' },
  activities: { fill: '#eef2f8', stroke: '#b5c3d8', head: '#4f6788' },
  outputs:    { fill: '#edf5f2', stroke: '#a9cbbf', head: '#3f7865' },
  outcomes:   { fill: '#fcefe8', stroke: '#e7b49b', head: '#c0622f' },
  impacts:    { fill: '#d0673a', stroke: '#b4542b', head: '#c0622f', text: '#ffffff', sub: '#fde3d6' },
};
const STAGE_ICON = { inputs: '→', activities: '⚙', outputs: '◆', outcomes: '◎', impacts: '✷' };

const measureCtx = document.createElement('canvas').getContext('2d');
function textWidth(t, px = G.FONT_PX, weight = '') { measureCtx.font = `${weight} ${px}px ${G.FAMILY}`; return measureCtx.measureText(t).width; }
function wrap(text, maxW, px = G.FONT_PX) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = []; let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (textWidth(t, px) <= maxW || !cur) cur = t; else { lines.push(cur); cur = w; }
    // hard-break very long words
    while (textWidth(cur, px) > maxW && cur.length > 4) {
      let k = cur.length - 1; while (k > 1 && textWidth(cur.slice(0, k) + '-', px) > maxW) k--;
      lines.push(cur.slice(0, k) + '-'); cur = cur.slice(k);
    }
  }
  if (cur) lines.push(cur);
  return lines;
}
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function nodeSubline(stage, n) {
  const bits = [];
  if (stage === 'inputs' && n.kind) bits.push(n.kind);
  if (stage === 'outputs' && n.output_kinds) bits.push(n.output_kinds.join(', '));
  if (stage === 'outcomes' && n.change_in) bits.push(n.change_in);
  if ((stage === 'outcomes' || stage === 'impacts') && n.impact_area) bits.push(n.impact_area.replace(/_/g, ' '));
  if (stage === 'impacts' && n.timeframe) bits.push(n.timeframe + '-term');
  const ni = (n.indicators || []).length, ne = (n.evidence || []).length;
  const counts = [];
  if (ni) counts.push(`${ni} ind.`);
  if (ne) counts.push(`${ne} ev.`);
  return { meta: bits.join(' · '), counts: counts.join(' · ') };
}

function computeLayout(d) {
  const nodes = {};
  const cols = {};
  const innerW = G.COLW - 2 * G.PAD;
  let maxH = 0;
  STAGES.forEach((st, ci) => {
    const x = G.PADX + ci * (G.COLW + G.GAP);
    let y = 0;
    const list = [];
    for (const n of d.pathway[st]) {
      const lines = n.description ? wrap(n.description, innerW) : [];
      const sub = nodeSubline(st, n);
      const subLines = sub.meta ? wrap(sub.meta, innerW - (sub.counts ? textWidth(sub.counts, 10.5) + 8 : 0), 10.5) : [];
      const subH = (sub.meta || sub.counts) ? Math.max(1, subLines.length) * 13 + 6 : 0;
      const h = G.PAD * 2 + Math.max(1, lines.length) * G.LINE + subH;
      const box = { id: n.id, stage: st, x, y, w: G.COLW, h, lines, sub, subLines, node: n };
      list.push(box);
      y += h + G.VGAP;
    }
    const colH = Math.max(0, y - G.VGAP);
    cols[st] = { x, h: colH, list };
    maxH = Math.max(maxH, colH);
  });
  maxH = Math.max(maxH, 120);
  for (const st of STAGES) {
    const off = G.TOP + (maxH - cols[st].h) / 2;
    for (const b of cols[st].list) { b.y += off; nodes[b.id] = b; }
  }
  const width = G.PADX * 2 + STAGES.length * G.COLW + (STAGES.length - 1) * G.GAP;
  const height = G.TOP + maxH + 70;
  // edges with spread anchor points
  const edges = [];
  for (const st of STAGES.slice(0, -1)) for (const n of d.pathway[st]) for (const t of n.contributes_to || []) {
    if (nodes[n.id] && nodes[t] && nodes[t].stage === NEXT[st]) edges.push({ from: n.id, to: t });
  }
  const outs = {}, ins = {};
  for (const e of edges) { (outs[e.from] = outs[e.from] || []).push(e); (ins[e.to] = ins[e.to] || []).push(e); }
  const spread = (b, list, key, other) => {
    list.sort((a, c) => (nodes[a[other]].y + nodes[a[other]].h / 2) - (nodes[c[other]].y + nodes[c[other]].h / 2));
    const k = list.length, step = k > 1 ? Math.min(9, (b.h - 14) / (k - 1)) : 0;
    list.forEach((e, i) => (e[key] = b.y + b.h / 2 + (i - (k - 1) / 2) * step));
  };
  for (const id in outs) spread(nodes[id], outs[id], 'y1', 'to');
  for (const id in ins) spread(nodes[id], ins[id], 'y2', 'from');
  return { nodes, cols, edges, width, height, maxH };
}

function edgePath(L, e) {
  const a = L.nodes[e.from], b = L.nodes[e.to];
  const x1 = a.x + a.w, x2 = b.x, dx = (x2 - x1) * 0.5;
  return `M${x1},${e.y1} C${x1 + dx},${e.y1} ${x2 - dx},${e.y2} ${x2},${e.y2}`;
}

// Render the whole graph as an SVG string. forExport drops UI-only elements and adds a title.
function renderSvg(d, L, opts = {}) {
  const exp = !!opts.forExport;
  const titleH = exp ? 44 : 0;
  const W = L.width, H = L.height + titleH - (exp ? 46 : 0);
  const o = [];
  o.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W * (opts.scale || 1)}" height="${H * (opts.scale || 1)}" viewBox="0 0 ${W} ${H}" font-family='${G.FAMILY}'>`);
  o.push(`<style>
    .edge{fill:none;stroke:#9aa5b1;stroke-width:1.3;opacity:.85}
    .edge-hit{fill:none;stroke:transparent;stroke-width:10;cursor:pointer}
    .node{cursor:pointer}
    .node text{pointer-events:none}
    .dim{opacity:.22}
    .hl .edge,.edge.hl{stroke:#d0673a;stroke-width:2;opacity:1}
    .sel rect.box{stroke:#1f2933;stroke-width:2.2}
    .port{fill:#fff;stroke:#8a96a3;stroke-width:1.4;cursor:crosshair;opacity:0}
    .node:hover .port,.port.show{opacity:1}
    .port:hover{fill:#d0673a;stroke:#d0673a}
    .addbtn{cursor:pointer}
    .addbtn:hover rect{fill:#fdf0ea;stroke:#d0673a}
    .droptarget rect.box{stroke:#d0673a;stroke-width:2.5;stroke-dasharray:4 3}
    .badlink rect.box{opacity:.5}
  </style>`);
  o.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="#ffffff" class="bg"/>`);
  o.push(`<g transform="translate(0,${titleH})">`);
  if (exp) {
    const t = d.service_activity_metadata.title || 'Impact pathway';
    o.push(`<text x="${G.PADX}" y="-14" font-size="20" font-weight="600" fill="#1f2933">${esc(t)}</text>`);
  }
  // column headers
  STAGES.forEach(st => {
    const x = L.cols[st].x, c = STAGE_COLORS[st];
    o.push(`<text x="${x}" y="32" font-size="19" font-weight="600" fill="${c.head}">${STAGE_ICON[st]} ${STAGE_LABEL[st]}</text>`);
    o.push(`<line x1="${x}" x2="${x + G.COLW}" y1="44" y2="44" stroke="${c.stroke}" stroke-width="2"/>`);
  });
  // edges
  o.push('<g class="edges">');
  for (const e of L.edges) {
    const p = edgePath(L, e);
    o.push(`<path class="edge" d="${p}" data-from="${esc(e.from)}" data-to="${esc(e.to)}"/>`);
    if (!exp) o.push(`<path class="edge-hit" d="${p}" data-from="${esc(e.from)}" data-to="${esc(e.to)}"/>`);
  }
  o.push('</g>');
  // nodes
  o.push('<g class="nodes">');
  for (const id in L.nodes) {
    const b = L.nodes[id], c = STAGE_COLORS[b.stage];
    const tc = c.text || '#1f2933', sc = c.sub || '#5f6b76';
    o.push(`<g class="node" data-id="${esc(id)}" transform="translate(${b.x},${b.y})">`);
    o.push(`<rect class="box" width="${b.w}" height="${b.h}" rx="4" fill="${c.fill}" stroke="${c.stroke}" stroke-width="1.2"/>`);
    if (b.lines.length) {
      b.lines.forEach((ln, i) => o.push(`<text x="${G.PAD}" y="${G.PAD + 13 + i * G.LINE}" font-size="${G.FONT_PX}" fill="${tc}">${esc(ln)}</text>`));
    } else {
      o.push(`<text x="${G.PAD}" y="${G.PAD + 13}" font-size="${G.FONT_PX}" fill="${tc}" font-style="italic" opacity=".6">(no description)</text>`);
    }
    if (b.sub.meta || b.sub.counts) {
      const sy = G.PAD + Math.max(1, b.lines.length) * G.LINE + 10;
      b.subLines.forEach((ln, i) => o.push(`<text x="${G.PAD}" y="${sy + i * 13}" font-size="10.5" fill="${sc}">${esc(ln)}</text>`));
      if (b.sub.counts) o.push(`<text x="${b.w - G.PAD}" y="${sy}" font-size="10.5" fill="${sc}" text-anchor="end">${esc(b.sub.counts)}</text>`);
    }
    if (!exp && NEXT[b.stage]) o.push(`<circle class="port" cx="${b.w}" cy="${b.h / 2}" r="6" data-port="${esc(id)}"/>`);
    o.push('</g>');
  }
  o.push('</g>');
  // add buttons
  if (!exp) {
    STAGES.forEach(st => {
      const col = L.cols[st];
      const last = col.list[col.list.length - 1];
      const y = last ? last.y + last.h + 12 : G.TOP + L.maxH / 2 - 15;
      o.push(`<g class="addbtn" data-add="${st}" transform="translate(${col.x},${y})"><rect width="${G.COLW}" height="28" rx="4" fill="#fff" stroke="#c9d0d6" stroke-dasharray="4 3"/><text x="${G.COLW / 2}" y="18.5" text-anchor="middle" font-size="12.5" fill="#6b7682">+ Add ${STAGE_SINGULAR[st]}</text></g>`);
    });
  }
  o.push('</g></svg>');
  return o.join('\n');
}

// ---------- live view ----------
const view = { zoom: 1, layout: null, hover: null, drag: null };
const canvasEl = () => document.getElementById('canvas');

function drawGraph() {
  view.layout = computeLayout(doc);
  const L = view.layout;
  const host = canvasEl();
  const sx = host.scrollLeft, sy = host.scrollTop;
  host.innerHTML = renderSvg(doc, L);
  const svg = host.querySelector('svg');
  svg.setAttribute('width', L.width * view.zoom);
  svg.setAttribute('height', L.height * view.zoom);
  host.scrollLeft = sx; host.scrollTop = sy;
  applyHighlight();
  document.getElementById('zoomLabel').textContent = Math.round(view.zoom * 100) + '%';
}

// Highlight the selected/hovered entry with everything up- and downstream of it.
function connectedSet(id) {
  const set = new Set([id]);
  const preds = {};
  for (const st of STAGES) for (const n of doc.pathway[st]) for (const t of n.contributes_to || []) (preds[t] = preds[t] || []).push(n.id);
  const down = [id], up = [id];
  while (down.length) { const x = down.pop(); const f = findNode(x); for (const t of (f && f.node.contributes_to) || []) if (!set.has(t)) { set.add(t); down.push(t); } }
  const seenUp = new Set([id]);
  while (up.length) { const x = up.pop(); for (const p of preds[x] || []) if (!seenUp.has(p)) { seenUp.add(p); set.add(p); up.push(p); } }
  return set;
}
function applyHighlight() {
  const svg = canvasEl().querySelector('svg');
  if (!svg) return;
  const focus = view.hover || (state.sel && state.sel.kind === 'node' ? state.sel.id : null);
  const set = focus && findNode(focus) ? connectedSet(focus) : null;
  svg.querySelectorAll('.node').forEach(g => {
    g.classList.toggle('dim', !!set && !set.has(g.dataset.id));
    g.classList.toggle('sel', !!state.sel && state.sel.kind === 'node' && state.sel.id === g.dataset.id);
  });
  svg.querySelectorAll('path.edge').forEach(p => {
    const on = set && set.has(p.dataset.from) && set.has(p.dataset.to);
    const selEdge = state.sel && state.sel.kind === 'edge' && state.sel.from === p.dataset.from && state.sel.to === p.dataset.to;
    p.classList.toggle('dim', !!set && !on);
    p.classList.toggle('hl', !!on || !!selEdge);
  });
}

function svgPoint(evt) {
  const svg = canvasEl().querySelector('svg');
  const r = svg.getBoundingClientRect();
  return { x: (evt.clientX - r.left) / view.zoom, y: (evt.clientY - r.top) / view.zoom };
}

function initGraphEvents() {
  const host = canvasEl();
  host.addEventListener('mouseover', e => {
    const g = e.target.closest('.node');
    const id = g ? g.dataset.id : null;
    if (id !== view.hover && !view.drag) { view.hover = id; applyHighlight(); scheduleTip(id); }
  });
  host.addEventListener('mouseleave', () => { if (!view.drag) { view.hover = null; applyHighlight(); scheduleTip(null); } });
  host.addEventListener('scroll', () => scheduleTip(null));

  host.addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    scheduleTip(null);
    const port = e.target.closest('[data-port]');
    const g = e.target.closest('.node');
    if (port) {
      e.preventDefault();
      view.drag = { type: 'link', from: port.dataset.port, start: svgPoint(e) };
      return;
    }
    if (g) {
      e.preventDefault();
      view.drag = { type: 'move', id: g.dataset.id, start: svgPoint(e), el: g, moved: false };
    }
  });
  window.addEventListener('mousemove', e => {
    const d = view.drag;
    if (!d) return;
    const p = svgPoint(e);
    const svg = canvasEl().querySelector('svg');
    if (d.type === 'link') {
      const a = view.layout.nodes[d.from];
      if (!d.temp) {
        d.temp = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        d.temp.setAttribute('class', 'edge hl');
        d.temp.setAttribute('stroke-dasharray', '5 4');
        svg.querySelector('.edges').appendChild(d.temp);
      }
      const x1 = a.x + a.w, y1 = a.y + a.h / 2, dx = (p.x - x1) / 2;
      d.temp.setAttribute('d', `M${x1},${y1 + 44 * 0} C${x1 + dx},${y1} ${p.x - dx},${p.y} ${p.x},${p.y}`);
      svg.querySelectorAll('.node').forEach(g => g.classList.remove('droptarget'));
      const t = nodeAt(p);
      if (t && t.stage === NEXT[a.stage]) svg.querySelector(`.node[data-id="${CSS.escape(t.id)}"]`).classList.add('droptarget');
    } else if (d.type === 'move') {
      const dy = p.y - d.start.y;
      if (!d.moved && Math.abs(dy) < 5) return;
      d.moved = true;
      const b = view.layout.nodes[d.id];
      d.el.setAttribute('transform', `translate(${b.x},${b.y + dy})`);
      d.el.style.opacity = .8;
      d.dropY = b.y + b.h / 2 + dy;
    }
  });
  window.addEventListener('mouseup', e => {
    const d = view.drag;
    if (!d) return;
    view.drag = null;
    if (d.type === 'link') {
      if (d.temp) d.temp.remove();
      const t = nodeAt(svgPoint(e));
      const a = view.layout.nodes[d.from];
      if (t && t.stage === NEXT[a.stage]) {
        const exists = (a.node.contributes_to || []).includes(t.id);
        mutate(() => (exists ? ops.unlink(d.from, t.id) : ops.link(d.from, t.id)));
        toast(exists ? `Removed link ${d.from} → ${t.id}` : `Linked ${d.from} → ${t.id}`);
      } else drawGraph();
    } else if (d.type === 'move') {
      if (!d.moved) { select({ kind: 'node', id: d.id }); return; }
      const col = view.layout.cols[view.layout.nodes[d.id].stage].list.filter(b => b.id !== d.id);
      let idx = col.findIndex(b => d.dropY < b.y + b.h / 2);
      if (idx < 0) idx = col.length;
      mutate(() => ops.move(d.id, idx));
    }
  });
  host.addEventListener('click', e => {
    const add = e.target.closest('[data-add]');
    if (add) { addNodeUI(add.dataset.add); return; }
    const hit = e.target.closest('.edge-hit');
    if (hit) { select({ kind: 'edge', from: hit.dataset.from, to: hit.dataset.to }); return; }
    if (!e.target.closest('.node') && e.target.closest('svg')) select(null);
  });
  host.addEventListener('dblclick', e => {
    const g = e.target.closest('.node');
    if (g) { setPanel('inspector', true); select({ kind: 'node', id: g.dataset.id }); setTimeout(() => { const t = document.querySelector('#tab-selection textarea'); if (t) t.focus(); }, 0); }
  });
  host.addEventListener('wheel', e => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    setZoom(view.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
  }, { passive: false });
}
// ---------- hover card with indicators and evidence ----------
let tipTimer = null;
function scheduleTip(id) {
  clearTimeout(tipTimer);
  const tip = document.getElementById('tip');
  if (!id) { tip.hidden = true; return; }
  tipTimer = setTimeout(() => showTip(id), tip.hidden ? 350 : 60);
}
function showTip(id) {
  const f = findNode(id), b = view.layout && view.layout.nodes[id];
  const tip = document.getElementById('tip');
  if (!f || !b || view.drag) { tip.hidden = true; return; }
  const n = f.node;
  const row = (label, val) => (val ? `<div class="tip-row"><span>${esc(label)}</span>${esc(val)}</div>` : '');
  const out = [`<div class="tip-head"><span class="tip-stage">${STAGE_SINGULAR[f.stage]} · ${esc(n.id)}</span></div>`,
    `<div class="tip-desc">${esc(n.description || '(no description)')}</div>`];
  if (f.stage === 'inputs') out.push(row(fieldLabel(f.stage, 'kind'), n.kind));
  if (n.output_kinds) out.push(row(fieldLabel(f.stage, 'output_kinds'), n.output_kinds.join(', ')));
  out.push(row(fieldLabel(f.stage, 'change_in'), n.change_in), row(fieldLabel(f.stage, 'impact_area'), n.impact_area && n.impact_area.replace(/_/g, ' ')), row(fieldLabel(f.stage, 'timeframe'), n.timeframe));
  if (f.stage !== 'inputs') {
    const inds = n.indicators || [], evs = n.evidence || [];
    out.push(`<div class="tip-sec">${esc(fieldLabel(f.stage, 'indicators'))} (${inds.length})</div>`);
    if (!inds.length) out.push('<div class="tip-none">none yet</div>');
    const nice = v => v && String(v).replace(/_/g, ' ');
    const name = r => { const i = inds.find(x => x.id === r); return i ? i.name || r : r; };
    for (const i of inds) {
      const meta = [i.type, i.unit].filter(Boolean).join(' · ');
      const data = evs.filter(e => (e.indicator_ref || []).includes(i.id)).map(e => e.description).filter(Boolean);
      out.push(`<div class="tip-item"><strong>${esc(i.name || '(unnamed)')}</strong>${meta ? `<div class="tip-meta">${esc(meta)}</div>` : ''}${data.length ? `<div class="tip-meta">data: ${esc(data.join('; '))}</div>` : ''}${i.limitations ? `<div class="tip-meta tip-lim">limits: ${esc(i.limitations)}</div>` : ''}</div>`);
    }
    out.push(`<div class="tip-sec">${esc(fieldLabel(f.stage, 'evidence'))} (${evs.length})</div>`);
    if (!evs.length) out.push('<div class="tip-none">none yet</div>');
    for (const e of evs) {
      const meta = [nice(e.collection_method), nice(e.availability), e.effort && `effort ${e.effort}`].filter(Boolean).join(' · ');
      const refs = (e.indicator_ref || []).map(name);
      out.push(`<div class="tip-item">${esc(e.description || '(no description)')}${e.type ? ` <span class="tip-meta">· ${esc(nice(e.type))}</span>` : ''}${refs.length ? `<div class="tip-meta">for: ${esc(refs.join('; '))}</div>` : ''}${e.data_source ? `<div class="tip-meta">source: ${esc(e.data_source)}</div>` : ''}${meta ? `<div class="tip-meta">${esc(meta)}</div>` : ''}${e.limitations ? `<div class="tip-meta tip-lim">limits: ${esc(e.limitations)}</div>` : ''}${e.link ? `<div class="tip-meta">${esc(e.link)}</div>` : ''}</div>`);
    }
  }
  tip.innerHTML = out.join('');
  tip.hidden = false;
  // place next to the box, on whichever side has room
  const wrapR = document.getElementById('canvasWrap').getBoundingClientRect();
  const svgR = canvasEl().querySelector('svg').getBoundingClientRect();
  const left = svgR.left - wrapR.left + (b.x + b.w) * view.zoom + 12;
  const right = svgR.left - wrapR.left + b.x * view.zoom - 12;
  const tw = tip.offsetWidth, th = tip.offsetHeight;
  tip.style.left = (left + tw < wrapR.width - 8 ? left : Math.max(8, right - tw)) + 'px';
  const top = svgR.top - wrapR.top + b.y * view.zoom;
  tip.style.top = Math.max(8, Math.min(top, wrapR.height - th - 30)) + 'px';
}

function nodeAt(p) {
  for (const id in view.layout.nodes) {
    const b = view.layout.nodes[id];
    if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) return b;
  }
  return null;
}
function setZoom(z) { view.zoom = Math.max(0.3, Math.min(2.5, z)); drawGraph(); }
function zoomFit() {
  const host = canvasEl();
  const L = view.layout || computeLayout(doc);
  setZoom(Math.min((host.clientWidth - 10) / L.width, (host.clientHeight - 10) / L.height, 1.5));
}
function scrollToNode(id) {
  const b = view.layout && view.layout.nodes[id];
  if (!b) return;
  const host = canvasEl();
  const cx = (b.x + b.w / 2) * view.zoom, cy = (b.y + b.h / 2) * view.zoom;
  if (cx < host.scrollLeft || cx > host.scrollLeft + host.clientWidth || cy < host.scrollTop || cy > host.scrollTop + host.clientHeight) {
    host.scrollTo({ left: cx - host.clientWidth / 2, top: cy - host.clientHeight / 2, behavior: 'smooth' });
  }
}

// ---------- export ----------
function download(name, blobOrText, type) {
  const blob = blobOrText instanceof Blob ? blobOrText : new Blob([blobOrText], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function baseName() { return (doc.service_activity_metadata.id || doc.service_activity_metadata.title || 'pathway').toString().replace(/[^\w.-]+/g, '_'); }
function exportSvg() {
  const L = computeLayout(doc);
  download(baseName() + '.svg', renderSvg(doc, L, { forExport: true }), 'image/svg+xml');
}
function exportPng(scale = 2) {
  const L = computeLayout(doc);
  const svgText = renderSvg(doc, L, { forExport: true });
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas');
    c.width = img.width * scale; c.height = img.height * scale;
    const ctx = c.getContext('2d');
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0);
    c.toBlob(b => download(baseName() + '.png', b), 'image/png');
  };
  img.onerror = () => toast('PNG export failed in this browser; try SVG export instead.');
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgText);
}
