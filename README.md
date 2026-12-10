# Impact Pathway Editor

[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.25018283.svg)](https://doi.org/10.5281/zenodo.25018283)

A single HTML file for viewing and editing impact pathways (the schema of the
[impact-pathway-interview](https://github.com/IPK-BIT/impact-pathway-interview) skill) as a graph:
inputs → activities → outputs → outcomes → impacts.

## Installation

There is nothing to install.

**Use it online (recommended):** open **<https://scorpion.bi.denbi.de/impact-pathway/>**. This instance runs on the
de.NBI Cloud and includes the AI assistant, ready to use without an API key: requests go through that site to the
[de.NBI Cloud LLM service](https://llm.bi.denbi.de/) in Bielefeld, and the de.NBI Cloud terms of use apply. The
editor itself runs in your browser; your pathways are only sent to the assistant when you use it. Your own key, a
local model and copy & paste are still available in ⚙.

**Or without the provided assistant:** open <https://ipk-bit.github.io/impact-pathway-editor/>. This always shows the
latest release. It runs entirely in your browser. Your pathways are not uploaded anywhere, except to the AI provider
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

**Or host it with a provided assistant:** the Docker image `ghcr.io/ipk-bit/impact-pathway-editor` serves the
same editor plus a small backend that holds the API key of an inference provider, so users can use the assistant
without a key of their own (see [Hosting with a provided assistant](#hosting-with-a-provided-assistant)).

There is only one build of the editor. When the page is served by that backend, it finds the backend
(`api/config`) and offers *Provided by this site* as an extra provider, selected by default. Opened as a file or
from a static site such as GitHub Pages, it finds no backend and does not show that option.

## Using the editor

- **Open / save YAML**: *Open…*, drag a file onto the window, or load a built-in example. *Save YAML* writes the file with keys in schema order and empty fields left out. Fields the editor does not know are kept, and *Check* lists them as hints.
- **Schema versions**: the editor follows the schema version of the skill it was built with (see `schema_version` in the skill's `references/schema.json`) and always saves that version. Older files (no `schema_version`, i.e. 0.9) are lifted when they are opened, as the skill's `scripts/migrate.py` does: missing ids are added, and moved or renamed types are fixed. *Check* lists every change; save to keep them.
- **Add entries** with *+ Add* at the bottom of each column. Ids (`in-1`, `act-2`, …) are assigned automatically. The pathway id follows the title.
- **Edit an entry**: click it and edit it on the right (description, kind / output_kinds / change_in / impact_area / timeframe, indicators, evidence). Value lists come from the skill's `schema.json`. Indicators get ids (`ind-1`, …) automatically. An evidence says where the data of one or more indicators of the same entry comes from (*Data for indicators*, `data_source`, `collection_method`, `availability`, `effort`); *+ evidence for it* on an indicator creates one that is already linked.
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

When the assistant wants you to choose (a category, a type, suggested outcomes or indicators…), it shows the options as a
small form in the chat: click one option, or tick several and press *Send*; you can always write your own answer instead.
The options come from the skill's `references/choices.md`: with tool calling, the assistant uses the
`ask_user` tool; without it, the model writes a `choices` block, which the editor shows as the same form. Where the order
matters (e.g. the main purpose first), the form numbers the options in the order you tick them. If a model lists options
as plain text at the end of a question, the editor offers them as checkboxes too.

Value lists in the *Details* panel show the one-line description of every value (from the skill's `schema.json`).

### Without an API key: copy & paste with any chat

This is the default (on a hosted instance with a provided assistant, that one is the default). Choose *Copy & paste with any chat (no API key)* in the assistant settings. It works with any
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

For OpenAI-compatible providers, ⚙ also has:

- **Max. reply length** (default 16384 tokens; 0 = server default). Many servers use a small default, which thinking models
  use up before they answer ("The model used up its output limit while thinking"). If the server rejects the value as too
  large for the model, the editor retries without it.
- **Thinking**: *off* asks thinking models such as Qwen3 to answer directly (`chat_template_kwargs.enable_thinking: false`,
  understood by vLLM and SGLang). Replies come faster and are cut off less often. What the model thinks is shown folded
  above its reply.

Small local models make noticeably more mistakes with the tools than large hosted models. Check the result with *Check*, and use Undo. Instruct (non-thinking) models of medium size or larger work best with the tools. The tools catch common slips
(an entry added twice, a link given in the wrong direction) and tell the model what to do instead.

## Hosting with a provided assistant

`server/server.py` (Python standard library only) serves the editor and forwards the assistant's requests to one
OpenAI-compatible inference provider, for example the [de.NBI Cloud LLM service](https://llm.bi.denbi.de/) (as on
<https://scorpion.bi.denbi.de/impact-pathway/>). The API key stays on the server. Users can still pick their own key, a local model or copy & paste in ⚙.

Each release pushes an image to `ghcr.io/ipk-bit/impact-pathway-editor` (tags `1.2.3`, `1.2`, `latest`).

```sh
docker run -d --name impact-pathway-editor -p 8080:8080 \
  -e LLM_BASE_URL=https://llm.bi.denbi.de/v1 \
  -e LLM_API_KEY=… \
  -e LLM_MODELS='qwen3.8*,gemma*' \
  -e LLM_DEFAULT_MODEL='qwen3.8*' \
  -e LLM_LABEL="de.NBI Cloud (provided, no key needed)" \
  -e LLM_NOTE="Requests go through this site to the de.NBI Cloud in Bielefeld. de.NBI Cloud terms of use apply." \
  -e TRUST_PROXY=true \
  ghcr.io/ipk-bit/impact-pathway-editor:latest
```

| Variable | Default | Meaning |
|---|---|---|
| `LLM_BASE_URL` | – | Base URL of the OpenAI-compatible API (the part before `/chat/completions`). Without it the editor is served without a provided assistant. |
| `LLM_API_KEY` | – | Sent as `Authorization: Bearer …` to the provider. |
| `LLM_MODELS` | all models of the provider | Comma-separated model ids users may choose, in this order; `*` is a wildcard, case is ignored, and a pattern without `/` also matches the part after a provider prefix (`qwen3.8*` matches `vllm/Qwen/Qwen3.8-27B`). Other models are refused. |
| `LLM_DEFAULT_MODEL` | first offered model | Model selected for users who have not picked one themselves; may contain `*`, and may list fallbacks (`qwen3.8*,qwen3*`). |
| `LLM_MODELS_REFRESH` | `600` | How often (seconds) the provider's model list is read again; `0` = only at start-up. |
| `LLM_LABEL`, `LLM_NOTE` | generic text | Name of the provider in ⚙, and the note shown under *About this provider*. |
| `LLM_TOOLS` | `true` | `false` if the models do not support tool calling (the assistant then only chats). |
| `LLM_MAX_TOKENS` | `16384` | Upper limit for the length of one reply, thinking included (also used when the editor sends none). |
| `RATE_LIMIT_PER_MINUTE`, `RATE_LIMIT_PER_DAY` | `20`, `500` | Requests per client IP (one chat turn with tools makes several requests). `0` switches a limit off. |
| `TRUST_PROXY` | `false` | Set to `true` behind a reverse proxy, so that the client IP is taken from `X-Forwarded-For`. |
| `PORT` | `8080` | Port inside the container. |
| `MAX_REQUEST_BYTES`, `LLM_TIMEOUT` | `2000000`, `300` | Request size limit and provider timeout (seconds). |

**When the provider's models change**, the backend notices it at the next refresh: wildcards follow renamed or updated
models (`qwen3.8*` matches `qwen3.8-27b-instruct-2512` as well), models that are gone are no longer offered, and the
log says what changed and warns about entries that match nothing. In the editor, users follow the site's default model
until they choose another one in ⚙. If a user's model disappears, the editor switches to the current default on the next
message and says so in the chat. If the provider is unreachable at start-up, the backend offers the names from
`LLM_MODELS` / `LLM_DEFAULT_MODEL` that contain no wildcard.

Things to know before you run it publicly:

- Anyone who can reach the site can use the provided model, within the rate limits. The backend only accepts
  `POST /api/v1/chat/completions` with the allowed models, caps `max_tokens`, and refuses requests from browser pages
  on other sites. Put it behind your usual login (e.g. an SSO proxy) if the provider's terms require you to limit
  access to certain users.
- The backend does not store or log the content of the chats; it logs one line per request (IP, path, status).
- Run it behind a TLS-terminating reverse proxy. It must not buffer responses, so that replies stream (the
  backend sends `X-Accel-Buffering: no` for nginx).
- Without Docker: `python3 build.py && EDITOR_HTML=impact-pathway-editor.html LLM_BASE_URL=… LLM_API_KEY=… python3 server/server.py`.

## Citation

If you use the editor, please cite it (see [`CITATION.cff`](CITATION.cff); GitHub's *Cite this repository* button
gives APA and BibTeX):

> 5th BioHackathon Germany, project 'Developing Reusable Impact Pathways for Research Data Services and Activities'.
> *Impact Pathway Editor*. Zenodo. <https://doi.org/10.5281/zenodo.25018283>

This DOI always points to the latest release. Zenodo gives every release its own DOI as well; to cite the exact
version you used, take that one from the [Zenodo record](https://doi.org/10.5281/zenodo.25018283).

## License

[GNU Affero General Public License v3.0 or later](LICENSE).

## Development

The HTML file is generated. Do not edit it by hand.

```sh
git clone --recurse-submodules git@github.com:IPK-BIT/impact-pathway-editor.git
cd impact-pathway-editor
python3 build.py                 # writes impact-pathway-editor.html
```

- `server/server.py`: the optional backend for hosting with a provided assistant. `Dockerfile` builds the image with it.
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
In parallel it builds the Docker image (amd64 and arm64) and pushes it to `ghcr.io/ipk-bit/impact-pathway-editor`.
Tags with a suffix, such as `v1.1.0-rc.1`, become pre-releases and leave the Pages site and the image tags `latest`
and `1.2` unchanged.

After the first release, make the image public once: on the repository page, open the package
*impact-pathway-editor* under *Packages* → *Package settings* → *Change visibility* → *Public* (otherwise
pulling it needs a login).

One-time setup for GitHub Pages (needs admin rights on the repository):

1. *Settings → Pages → Build and deployment → Source*: choose **GitHub Actions**.
2. *Settings → Environments → github-pages → Deployment branches and tags*: add a rule for tags matching
   **`v*`**. The environment only accepts the default branch otherwise, and the release run starts from a tag.

To publish the latest release again by hand (for example right after enabling Pages), run the
*Publish to GitHub Pages* workflow from the *Actions* tab. It always deploys the release that GitHub marks
as *Latest*.

The *Build* workflow builds the file on every push to `main` and on every pull request, and keeps it as a workflow
artifact. It also checks that the Docker image builds. If the skill repository is private, add a repository secret `SUBMODULE_TOKEN` (a token with read access
to the skill repository) so that both workflows can check out the submodule.
