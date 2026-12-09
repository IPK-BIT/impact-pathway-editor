#!/usr/bin/env python3
"""Build the single-file Impact Pathway Editor.

Inlines the CSS, the JavaScript sources, js-yaml and the skill's references
(schema.json, schema.md, index.md, SKILL.md and all example YAML files) into
impact-pathway-editor.html, which can then be opened directly from disk.

Usage: python3 build.py [path/to/impact-pathway-interview]
Run it again whenever the schema, the skill text or the examples change.
"""
import json
import pathlib
import sys

HERE = pathlib.Path(__file__).resolve().parent
SKILL = pathlib.Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else HERE.parent / "impact-pathway-interview"
SRC = HERE / "src"
JS_ORDER = ["core.js", "graph.js", "inspector.js", "assistant.js", "main.js"]


def read(p):
    return pathlib.Path(p).read_text(encoding="utf-8")


def script_safe(text):
    # keep embedded text from closing the surrounding <script> element
    return text.replace("</script", "<\\/script").replace("</SCRIPT", "<\\/SCRIPT")


def main():
    ref = SKILL / "references"
    examples = {p.stem: read(p) for p in sorted((ref / "examples").glob("*.y*ml"))}
    data = {
        "schema": json.loads(read(ref / "schema.json")),
        "schema_md": read(ref / "schema.md"),
        "index_md": read(ref / "index.md"),
        "skill_md": read(SKILL / "SKILL.md"),
        "examples": examples,
    }
    app = "(function () {\n'use strict';\n" + "\n".join(read(SRC / f) for f in JS_ORDER) + "\n})();"
    html = read(SRC / "template.html")
    for marker, value in [
        ("/*__STYLE__*/", read(SRC / "style.css")),
        ("/*__JSYAML__*/", script_safe(read(HERE / "vendor" / "js-yaml.min.js"))),
        ("/*__DATA__*/", script_safe(json.dumps(data, ensure_ascii=False))),
        ("/*__APP__*/", script_safe(app)),
    ]:
        assert marker in html, marker
        html = html.replace(marker, value, 1)
    out = HERE / "impact-pathway-editor.html"
    out.write_text(html, encoding="utf-8")
    print(f"wrote {out} ({len(html) // 1024} KB, {len(examples)} examples)")


if __name__ == "__main__":
    main()
