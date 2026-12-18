# Quick start

The editor shows an impact pathway as a graph with five columns, from inputs on the left to impacts on the right.

![The editor with the Summer School example: the graph on the left, the Details panel on the right.](help/editor.webp)

1. **Start.** Click *New* for an empty pathway, or pick one under *Examples…* to see what a finished one looks like.
2. **Describe the service or activity.** Fill in the *Overview* tab on the right: title, category, type, description and target audience.
3. **Add entries.** Click *+ Add* at the bottom of each column and describe the entry on the right. Every column needs at least one.
4. **Link them.** Drag the ● handle on the right edge of an entry onto an entry in the next column.
5. **Check and save.** The *Check* tab lists what is still missing. *Save YAML* downloads the pathway as a file, which you can open again later with *Open YAML*.

![Hovering over the ? next to Category lists the categories to choose from.](help/tooltip.webp)

Hover over a **?** next to a field to see what it means. Your work is also kept in this browser, but only the saved file is safe if you clear the browser data or switch computers.

Would you rather be interviewed than fill in a form? See *Assistant*.

# What is an impact pathway?

An impact pathway explains step by step how a service or activity leads to a long-term effect. Each stage contributes to the next. The examples below come from the *Summer School* example.

- **Inputs** are the resources you use. *Example: budget, time of trainers, computing infrastructure.*
- **Activities** are what you do with them. *Example: plan and run the multi-day summer school.*
- **Outputs** are what the activities directly produce. *Example: training materials published openly.*
- **Outcomes** are what changes for people because of the outputs. *Example: participants apply what they learned in their own work.*
- **Impacts** are the long-term effects on a community, a research field or society. *Example: researchers analyse and manage their data more competently.*

Activities, outputs, outcomes and impacts can have **indicators** (what you measure) and **evidence** (what shows it, and where the data comes from).

## Common mix-ups

- **Output or outcome?** An output is something you produced. An outcome is a change in what people know or do. That people have access to something or use it is not yet an outcome: ask what changes for them.
- **Output or indicator?** “Number of datasets published” is an indicator. The output is “Datasets published with a DOI”.
- **Indicator or evidence?** “Perceived learning” is an indicator. The post-course survey that supplies the data is the evidence.
- **Two changes in one entry?** Split “participants are satisfied and gain skills” into two entries.
- **Two values in one indicator?** One indicator measures one value with one unit. Split “views and downloads” into “Views” and “Downloads”.

# Using the editor

## Entries

- **Add:** click *+ Add* at the bottom of a column. If an entry in the column before it is selected, the new entry is linked to it. Ids such as `act-2` are assigned automatically.
- **Edit:** click an entry and change it in the *Selection* tab.
- **Delete:** click *Delete* in the *Selection* tab or press the Delete key. The editor asks first.
- **Reorder:** drag an entry up or down. *Tidy* reorders all columns so that fewer links cross.
- **Look closer:** hover over an entry to see its indicators and evidence. Everything connected to it is highlighted.

![Hovering over an output: its indicators and evidence appear, and the entries it is connected to stay highlighted.](help/hover.webp)

## Links

- **Add:** drag the ● handle on the right edge of an entry onto an entry in the next column.
- **Remove:** click the link and press Delete, or drag onto the linked entry again.

![Dragging the handle of an activity onto an output. The entry under the pointer gets a dashed frame.](help/link.webp)

## Indicators and evidence

Add them in the *Selection* tab with *+ indicator* and *+ evidence*. Inputs have neither. An evidence can supply the data for one or more indicators of the same entry: choose them under *Data for Indicators*, or click *+ evidence for it* on an indicator to create an evidence that is already linked.

![An outcome in the Selection tab, with two indicators and one evidence. Click a row to open it.](help/selection.webp)

## Check

The result is shown next to the tab title: *(Valid)* or the number of errors. Click a message to go to its entry.

- **Errors** are violations of the schema, such as a missing required field.
- **Warnings** point out things that are probably not intended.
- **Hints** are suggestions, for example when an output is worded like an indicator. You can ignore them.

![The Check tab with errors, warnings and hints.](help/check.webp)

## Files

- **Open:** click *Open YAML* or drag a file onto the window. Files in an older schema version are updated when they are opened, and *Check* lists every change. Save to keep the changes.
- **Save:** *Save YAML* leaves out empty fields and keeps fields the editor does not know.
- **YAML tab:** edit the pathway as text and apply it.
- **PNG** and **SVG** export the graph as an image.

## Panels and zoom

Show or hide the side panels with *Details* and *Assistant*. Drag the edge of a panel to resize it, and double-click the edge to reset its width. Click the percentage in the toolbar to fit the graph to the window.

# Field reference

All fields of the schema and their allowed values. Fields marked with * are required.

{{fields}}

# Assistant

The assistant is a chat with a language model. It can interview you, suggest entries and indicators, and review your pathway. It is optional: everything else works without it. Open it with *Assistant* in the toolbar and choose in its settings how to connect.

## Which option suits me?

- **Copy & paste with any chat:** needs no API key. *Copy prompt* copies the instructions and your pathway. Paste them into a chat you already use and answer its questions there. Then copy its reply and press Ctrl/Cmd+V in the editor to update the graph.
- **Provided by this site:** only on websites that offer a model of their own, where it may have a different name. Needs no API key.
- **Your own API key:** for Anthropic (Claude), the GWDG Academic Cloud or another OpenAI-compatible server.
- **A local model:** with Ollama or LM Studio on your own computer.

![Copy and paste with any chat: copy the prompt, paste it into a chat, and bring the answer back.](help/assistant.webp)

Except with copy & paste, the assistant can change the graph directly if the model supports it. You can undo all changes of one reply in one step. Check what it suggests: models make mistakes, and small ones make more.

## Where does my data go?

The editor runs in your browser and does not upload your pathway. If you use the assistant, your messages and the whole pathway go to the option you chose:

- **Copy & paste:** to the chat you paste them into.
- **Provided by this site:** through this website to its model provider. *About this provider* in the settings says which one.
- **Your own API key:** directly from your browser to that provider. The key is kept for this browser tab only, unless you tick *Remember*.
- **A local model:** nowhere, they stay on your computer.

The [README](https://github.com/IPK-BIT/impact-pathway-editor#assistant-optional) explains how to set up each provider.

# Keyboard shortcuts

- `Ctrl/Cmd+S`: save as YAML
- `Ctrl/Cmd+Z`: undo
- `Ctrl/Cmd+Shift+Z` or `Ctrl/Cmd+Y`: redo
- `Delete` or `Backspace`: delete the selected entry or link
- `Escape`: clear the selection, or close this help
- `Ctrl/Cmd+V`: import a pathway from a copied chat reply
- `Ctrl/Cmd` + mouse wheel over the graph: zoom
- Double-click an entry: edit its description

Except for saving and zooming, the shortcuts do not apply while you are typing in a field.
