# Impact Pathway Editor

A single HTML file for viewing and editing impact pathways (schema v0.9 of the
`impact-pathway-interview` skill) as a graph: inputs → activities → outputs → outcomes → impacts.
It needs no server and no install. Open `impact-pathway-editor.html` in a browser, from disk or from any static web host.

## What it does

- **Open / save YAML**: Open…, drag and drop a file onto the window, or load a built-in example. *Save YAML* writes the file with keys in schema order and empty fields left out. Fields the editor does not know are kept.
- **Edit the graph**: *+ Add* at the bottom of each column. Click an entry to edit it on the right: description, kind / output_kinds / change_in / impact_area / timeframe, links, indicators and evidence. Value lists come from `schema.json`.
- **Links**: drag the ● handle on the right edge of an entry onto an entry in the next column. Dragging onto an entry that is already linked removes the link. You can also tick links in the side panel, or click a link and press Delete.
- **Reorder** entries by dragging them up or down. *Tidy* reorders all columns to reduce crossing links.
- Hovering over or selecting an entry highlights everything up- and downstream of it.
- **Check** runs the rules of `scripts/validate.py` live, plus a few hints based on the interview rules (an output worded like an indicator, an outcome without `change_in`, `;` in an outcome that may mix two changes, entries without indicators or evidence).
- **YAML tab**: edit the raw YAML and apply it.
- **Export** the graph as PNG (2×) or SVG.
- **Undo / redo** (Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z). Save with Ctrl/Cmd+S. The current pathway is saved automatically in the browser's localStorage.

## Assistant (optional)

The *Assistant* panel connects to Claude using your own Anthropic API key. Its system prompt is the skill's
`SKILL.md` plus `schema.md` and `index.md`, with a short section that adapts it to the editor. The assistant gets
the current pathway with every message. It can change the pathway through tools (add, update, delete and link
entries, add indicators and evidence, set metadata, validate, open examples), and you see every change in the graph
right away. All of the assistant's changes in one turn form a single undo step.

- The Anthropic SDK is loaded from `esm.sh` the first time you send a message, so the assistant needs internet access. The editor itself works offline.
- The key and the pathway go straight from the browser to `api.anthropic.com`. The key stays in this tab unless you tick *Remember*, which stores it in localStorage.
- The model and effort can be set in ⚙. The default is Claude Opus 5.5 at effort `medium`. For Opus 5.5 and Sonnet 5.5, server-side refusal fallback (`fallbacks: "default"`) is turned on.

## Building

The HTML file is generated. Edit the files in `src/`, then run:

```sh
python3 build.py                      # uses ../impact-pathway-interview
python3 build.py path/to/skill-folder # or another copy of the skill
```

The build inlines `src/*.css|js`, `vendor/js-yaml.min.js` (MIT) and the skill's `references/schema.json`,
`schema.md`, `index.md`, `SKILL.md` and every `references/examples/*.yaml`. Rebuild after changing the schema,
the skill text or the examples, and new examples show up in the Examples menu.

In the browser console, `IPE` gives access to the document and the operations (`IPE.doc`, `IPE.validate()`, `IPE.toYaml()`, …).
