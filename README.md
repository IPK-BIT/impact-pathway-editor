# Impact Pathway Editor

A single HTML file for viewing and editing impact pathways (the schema of the
[impact-pathway-interview](https://github.com/IPK-BIT/impact-pathway-interview) skill) as a graph:
inputs → activities → outputs → outcomes → impacts.

## Installation

There is nothing to install.

**Use it online:** open <https://ipk-bit.github.io/impact-pathway-editor/>. This always shows the latest release.
It still runs entirely in your browser. Your pathways are not uploaded anywhere, except to the AI provider
you choose if you use the assistant.

**Or use it offline:**

1. Download **`impact-pathway-editor.html`** from the
   [latest release](https://github.com/IPK-BIT/impact-pathway-editor/releases/latest)
   ([direct link](https://github.com/IPK-BIT/impact-pathway-editor/releases/latest/download/impact-pathway-editor.html)).
2. Open it in a current browser (Chrome, Edge, Firefox or Safari), by double-clicking it or dragging it into a browser window.

The editor runs completely in your browser and needs no server or internet connection. Your work is saved
automatically in the browser. Use *Save YAML* to keep a file. You can also put the HTML file on any static
web host (e.g. GitHub Pages or an intranet server).

The optional AI assistant needs a connection to the model provider you choose (see [Assistant](#assistant-optional)).

## Using the editor

- **Open / save YAML**: *Open…*, drag a file onto the window, or load a built-in example. *Save YAML* writes the file with keys in schema order and empty fields left out. Fields the editor does not know are kept, and *Check* lists them as hints.
- **Schema versions**: the editor follows the schema version of the skill it was built with (see `schema_version` in the skill's `references/schema.json`) and always saves that version. Older files (no `schema_version`, i.e. 0.9) are lifted when they are opened, as the skill's `scripts/migrate.py` does: missing ids are added, and moved or renamed types are fixed. *Check* lists every change; save to keep them.
- **Add entries** with *+ Add* at the bottom of each column. Ids (`in-1`, `act-2`, …) are assigned automatically. The pathway id follows the title.
- **Edit an entry**: click it and edit it on the right (description, kind / output_kinds / change_in / impact_area / timeframe, indicators, evidence). Value lists come from the skill's `schema.json`.
- **Links** are edited in the graph only. Drag the ● handle on the right edge of an entry onto an entry in the next column to link them. Dragging onto an entry that is already linked removes the link. You can also click a link and press Delete.
- **Hover** over an entry to see its indicators and evidence, with everything up- and downstream highlighted.
- **Reorder** entries by dragging them up or down. *Tidy* reorders all columns to reduce crossing links.
- **Check** runs the rules of the skill's `scripts/validate.py` live, plus hints based on the interview rules (an output worded like an indicator, an outcome without `change_in`, `;` in an outcome that may mix two changes, entries without indicators or evidence).
- **YAML tab**: edit the raw YAML and apply it.
- **Export** the graph as PNG (2×) or SVG.
- **Panels**: show or hide the *Details* and *Assistant* panels with the buttons in the toolbar or their ×. Drag the edge of a panel to resize it, and double-click the edge to reset its width. The assistant's settings fold into one line; click it to open them.
- **Undo / redo** with Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z. Save with Ctrl/Cmd+S.

## Assistant (optional)

The *Assistant* panel is a chat with a language model that follows the skill: its system prompt is the skill's
`SKILL.md`, `schema.md` and `index.md`, plus a short section about the editor. The pathway is sent with every
message. If the model supports tool calling, the assistant changes the graph directly (adds, updates, deletes and
links entries, adds indicators and evidence, sets metadata, validates, opens examples). All of its changes in one
turn can be undone in one step. For models without tool calling, untick *Let the assistant edit the graph*; the
assistant then suggests changes in the chat.

### Without an API key: copy & paste with any chat

This is the default. Choose *Copy & paste with any chat (no API key)* in the assistant settings. It works with any
chat you already have access to, for example [GWDG Chat AI](https://chat-ai.academiccloud.de/) with an
Academic Cloud login, claude.ai or ChatGPT.

1. *Copy prompt* copies the skill, the schema, the examples and the current pathway (about 40k characters),
   followed by a starting request such as "Interview me".
2. Paste it into the chat and answer its questions there.
3. Whenever a reply changes the pathway, it ends with one YAML block. Copy the reply, or only that block, and press
   **Ctrl/Cmd+V anywhere in the editor**. The graph updates and highlights the entries that were added or changed.
   Undo with Ctrl/Cmd+Z. With *Import automatically* switched on, it is enough to copy the reply and switch back to
   the editor tab; the browser asks once for permission to read the clipboard.
4. If you change the graph yourself, *Copy update for the chat* copies the current version for the chat, so it
   continues from there.

Pasting a chat reply with Ctrl/Cmd+V works in every mode: the editor uses the last YAML block in the pasted text.
A block that contains only `pathway:` keeps the overview from the editor.

### With an API key or a local model

Choose a provider in ⚙:

| Provider | Where your data goes | Setup |
|---|---|---|
| **Anthropic (Claude)** | api.anthropic.com | API key from the [Claude Console](https://platform.claude.com). Default model: Claude Opus 5.5. |
| **GWDG Academic Cloud (Chat AI)** | GWDG servers in Germany (`https://chat-ai.academiccloud.de/v1`) | Access through your institution; personal API key from the SAIA dashboard. Click ↻ to list the models your key can use. Default model: `qwen3-30b-a3b-instruct-2507`. |
| **Ollama (local)** | stays on your computer | Start Ollama so that it accepts requests from the page: `OLLAMA_ORIGINS="*" ollama serve`. Use a model with tool support, e.g. `qwen3` or `llama3.1`. |
| **LM Studio (local)** | stays on your computer | Start the local server and turn on *Enable CORS*. |
| **Other OpenAI-compatible server** | wherever it runs | Base URL of a `/chat/completions` API (vLLM, llama.cpp server, gateways…). The server must allow CORS. |

API keys are kept for the current tab only, unless you tick *Remember*, which stores them in the browser's
localStorage. Requests go straight from your browser to the provider; there is no server in between. The
Anthropic SDK is loaded from `esm.sh` the first time you use Claude.

Small local models make noticeably more mistakes with the tools than large hosted models. Check the result with *Check*, and use Undo.

## Development

The HTML file is generated. Do not edit it by hand.

```sh
git clone --recurse-submodules git@github.com:IPK-BIT/impact-pathway-editor.git
cd impact-pathway-editor
python3 build.py                 # writes impact-pathway-editor.html
```

- `src/`: sources. `core.js` holds the model, YAML and validation. `graph.js` holds the SVG graph and export. `inspector.js` holds the side panel. `assistant.js` holds the providers and tools. `main.js` wires everything together. `template.html` and `style.css` hold the page and its styles.
- `impact-pathway-interview/`: the skill, as a git submodule. `build.py` embeds its `references/schema.json`, `schema.md`, `index.md`, `SKILL.md` and every `references/examples/*.yaml`. New examples appear in the *Examples* menu after a rebuild. Without the submodule, `build.py` looks for `../impact-pathway-interview`, or takes a path: `python3 build.py path/to/skill`.
- `vendor/js-yaml.min.js`: [js-yaml](https://github.com/nodeca/js-yaml) 4.1.0 (MIT).
- In the browser console, `IPE` gives access to the document and the operations (`IPE.doc`, `IPE.validate()`, `IPE.toYaml()`, …).

To update the skill to its latest version:

```sh
git submodule update --remote impact-pathway-interview
git commit -am "Update skill"
```

### Releasing

Push a version tag:

```sh
git tag v1.0.0
git push origin v1.0.0
```

The *Release* workflow builds the HTML with that version, attaches it to a new GitHub release and then publishes
the latest release to GitHub Pages as `index.html` (<https://ipk-bit.github.io/impact-pathway-editor/>).
Tags with a suffix, such as `v1.1.0-rc.1`, become pre-releases and leave the Pages site unchanged.

One-time setup for GitHub Pages (needs admin rights on the repository):

1. *Settings → Pages → Build and deployment → Source*: choose **GitHub Actions**.
2. *Settings → Environments → github-pages → Deployment branches and tags*: add a rule for tags matching
   **`v*`**. The environment only accepts the default branch otherwise, and the release run starts from a tag.

To publish the latest release again by hand (for example right after enabling Pages), run the
*Publish to GitHub Pages* workflow from the *Actions* tab. It always deploys the release that GitHub marks
as *Latest*.

The *Build* workflow builds the file on every push to `main` and on every pull request, and keeps it as a workflow
artifact. If the skill repository is private, add a repository secret `SUBMODULE_TOKEN` (a token with read access
to the skill repository) so that both workflows can check out the submodule.
