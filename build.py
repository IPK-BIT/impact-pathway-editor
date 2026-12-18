#!/usr/bin/env python3
"""Build the single-file Impact Pathway Editor.

Inlines the CSS, the JavaScript sources, the user guide (src/help.md), js-yaml and the skill's references
(schema.json, schema.md, index.md, SKILL.md and all example YAML files) into
impact-pathway-editor.html, which can then be opened directly from disk.

Usage: python3 build.py [--version VERSION] [path/to/impact-pathway-interview]

By default the skill is taken from the git submodule ./impact-pathway-interview,
or from ../impact-pathway-interview if the submodule is not checked out.
The version shown in the editor defaults to `git describe --tags --always --dirty`.
Run the build again whenever the schema, the skill text or the examples change.
"""
import argparse
import base64
import json
import pathlib
import subprocess

HERE = pathlib.Path(__file__).resolve().parent
SRC = HERE / "src"
SKILL_CANDIDATES = [HERE / "impact-pathway-interview", HERE.parent / "impact-pathway-interview"]
JS_ORDER = ["core.js", "graph.js", "inspector.js", "assistant.js", "bridge.js", "help.js", "main.js"]


def read(p):
    return pathlib.Path(p).read_text(encoding="utf-8")


def script_safe(text):
    # keep embedded text from closing the surrounding <script> element
    return text.replace("</script", "<\\/script").replace("</SCRIPT", "<\\/SCRIPT")


def git_version():
    try:
        out = subprocess.run(["git", "describe", "--tags", "--always", "--dirty"], cwd=HERE,
                             capture_output=True, text=True, check=True)
        return out.stdout.strip() or "dev"
    except (OSError, subprocess.CalledProcessError):
        return "dev"


def find_skill(arg):
    for p in ([pathlib.Path(arg).resolve()] if arg else SKILL_CANDIDATES):
        if (p / "references" / "schema.json").is_file():
            return p
    raise SystemExit("Skill not found. Run `git submodule update --init`, or pass the path to the "
                     "impact-pathway-interview folder.")


def help_images():
    """The screenshots of the user guide (src/help/), as data URIs: the editor stays one file."""
    types = {".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml"}
    folder = SRC / "help"
    widths = json.loads(read(folder / "widths.json")) if (folder / "widths.json").is_file() else {}
    return {p.name: {"src": f"data:{types[p.suffix]};base64," + base64.b64encode(p.read_bytes()).decode("ascii"),
                     "width": widths.get(p.name)}
            for p in sorted(folder.glob("*")) if p.suffix in types}


def main():
    ap = argparse.ArgumentParser(description="Build impact-pathway-editor.html")
    ap.add_argument("skill", nargs="?", help="path to the impact-pathway-interview skill folder")
    ap.add_argument("--version", help="version label shown in the editor")
    args = ap.parse_args()
    skill = find_skill(args.skill)
    version = args.version or git_version()
    ref = skill / "references"
    examples = {p.stem: read(p) for p in sorted((ref / "examples").glob("*.y*ml"))}
    data = {
        "schema": json.loads(read(ref / "schema.json")),
        "schema_md": read(ref / "schema.md"),
        "index_md": read(ref / "index.md"),
        "choices_md": read(ref / "choices.md") if (ref / "choices.md").is_file() else "",
        "skill_md": read(skill / "SKILL.md"),
        "help_md": read(SRC / "help.md"),
        "help_images": help_images(),
        "examples": examples,
        "version": version,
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
    print(f"wrote {out} ({len(html) // 1024} KB, version {version}, {len(examples)} examples from {skill})")


if __name__ == "__main__":
    main()
