// Takes the screenshots of the user guide (src/help/*.webp) from the built editor.
//   python3 build.py
//   npm install --prefix /tmp/ipe-shots puppeteer-core
//   NODE_PATH=/tmp/ipe-shots/node_modules node tools/help-screenshots.cjs
// CHROME=/path/to/chrome overrides the browser (default: Google Chrome on macOS).
const path = require('path');
const puppeteer = require('puppeteer-core');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'src', 'help');
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const EXAMPLE = 'training_summer_school';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fs = require('fs');
const widths = {}; // CSS width of each screenshot, so the guide shows it at the size of the real editor

(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 760, deviceScaleFactor: 1.6 });

  // a fresh editor with the example loaded; no toast, the graph fitted to the window
  const fresh = async () => {
    await page.goto('file://' + path.join(ROOT, 'impact-pathway-editor.html'));
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.select('#exampleSelect', EXAMPLE);
    await sleep(300);
    await page.addStyleTag({ content: '#toast{display:none!important} .hint-pop{pointer-events:none}' });
    await page.click('#zoomLabel');
    await page.mouse.move(1, 1);
    await sleep(200);
  };
  const rect = sel => page.$eval(sel, el => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
  const nodeRect = id => rect(`.node[data-id="${id}"]`);
  const union = (...rs) => {
    const x = Math.min(...rs.map(r => r.x)), y = Math.min(...rs.map(r => r.y));
    return { x, y, width: Math.max(...rs.map(r => r.x + r.width)) - x, height: Math.max(...rs.map(r => r.y + r.height)) - y };
  };
  const pad = (r, p) => ({ x: Math.max(0, r.x - p), y: Math.max(0, r.y - p), width: r.width + 2 * p, height: r.height + 2 * p });
  const shot = async (name, clip) => {
    await page.screenshot({ path: path.join(OUT, name + '.webp'), type: 'webp', quality: 78, clip, captureBeyondViewport: false });
    widths[name + '.webp'] = Math.round(clip ? clip.width : page.viewport().width);
    console.log('wrote src/help/' + name + '.webp');
  };
  // a panel, cut off below its last visible content
  const contentClip = async (panel, items) => {
    const r = await rect(panel);
    const bottom = await page.$$eval(items, els => Math.max(...els.filter(e => e.offsetParent).map(e => e.getBoundingClientRect().bottom)));
    return { ...r, height: Math.min(r.height, bottom + 16 - r.y) };
  };
  const ids = async stage => page.evaluate(st => IPE.doc.pathway[st].map(n => n.id), stage);

  // 1. the whole editor (a lower window, so that the graph fills it)
  await page.setViewport({ width: 1280, height: 540, deviceScaleFactor: 1.2 });
  await fresh();
  await shot('editor');
  await page.setViewport({ width: 1280, height: 760, deviceScaleFactor: 1.6 });

  // 2. hovering an entry: its indicators and evidence, and everything connected highlighted
  await fresh();
  const [out1] = await ids('outputs');
  let r = await nodeRect(out1);
  await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2, { steps: 8 });
  await sleep(900);
  await shot('hover', pad(union(await rect('#canvas svg .nodes'), await rect('#tip')), 12));

  // 3. dragging the handle of an activity onto an output
  await fresh();
  const acts = await ids('activities'), outs = await ids('outputs');
  const a = await nodeRect(acts[acts.length - 1]), t = await nodeRect(outs[0]);
  await page.addStyleTag({ content: '#canvas .dim{opacity:1!important}' });
  await page.mouse.move(a.x + a.width, a.y + a.height / 2);
  await sleep(150);
  await page.mouse.down();
  await page.mouse.move(t.x + t.width * 0.4, t.y + t.height * 0.6, { steps: 12 });
  await sleep(150);
  await shot('link', pad(union(a, t), 24));
  await page.mouse.up();

  // 4. an entry in the Selection tab, with an indicator and an evidence opened
  await fresh();
  const outc = await ids('outcomes');
  r = await nodeRect(outc[1]);
  await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
  await sleep(200);
  await page.evaluate(() => document.querySelectorAll('#tab-selection details.card').forEach(d => { d.open = false; }));
  await sleep(100);
  await shot('selection', await contentClip('#inspector', '#tab-selection > *'));

  // 5. the Check tab with an error, a warning and hints
  await fresh();
  await page.evaluate(() => {
    const d = IPE.doc.pathway;
    IPE.mutate(() => {
      delete d.outcomes[0].change_in;                 // hint: outcome without change_in
      d.outputs.push({ id: 'out-9', description: 'Number of participants trained', contributes_to: [] }); // output worded like an indicator, unlinked
      delete IPE.doc.service_activity_metadata.target_audience; // error: required field missing
    });
  });
  await page.click('.tabs button[data-tab="check"]');
  await sleep(200);
  await shot('check', await contentClip('#inspector', '#tab-check > *'));

  // 6. a "?" tooltip next to a field
  await fresh();
  await page.click('.tabs button[data-tab="overview"]');
  await sleep(150);
  const q = await page.$$('#tab-overview .hint-q');
  await q[1].hover(); // Category
  await sleep(150);
  const tab = await rect('#tab-overview'), pop = await rect('.hint-pop');
  await shot('tooltip', { x: pop.x - 8, y: tab.y, width: tab.x + tab.width - pop.x + 8, height: pop.y + pop.height + 16 - tab.y });

  // 7. the assistant panel with copy & paste
  await fresh();
  await page.click('button[data-act="assistant"]');
  await sleep(300);
  await shot('assistant', await contentClip('#assistant', '#asBridge > *'));

  fs.writeFileSync(path.join(OUT, 'widths.json'), JSON.stringify(widths, null, 2) + '\n');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
