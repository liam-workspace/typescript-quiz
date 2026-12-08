"""Assemble the self-contained prototypes: python3 build.py [artifact-output-dir]

Writes web.html and admin.html next to this file. With an output directory, also
writes the same pages without the <html> wrapper, for publishing as artifacts.
Fonts come from the app's installed @fontsource packages.
"""
import base64
import pathlib
import sys

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]
SRC = HERE / "src"


def font(package: str, filename: str) -> str:
    hits = sorted(ROOT.glob(f"node_modules/.pnpm/@fontsource*/node_modules/{package}/files/{filename}"))
    if not hits:
        sys.exit(f"font {filename} not found: run pnpm install")
    return base64.b64encode(hits[-1].read_bytes()).decode()


def fonts() -> str:
    nunito = font("@fontsource-variable/nunito", "nunito-latin-wght-normal.woff2")
    plex = font("@fontsource/ibm-plex-mono", "ibm-plex-mono-latin-600-normal.woff2")
    face = "@font-face{{font-family:'{}';font-weight:{};font-display:swap;src:url(data:font/woff2;base64,{}) format('woff2')}}"
    return face.format("Nunito", "200 1000", nunito) + face.format("Plex Mono", "400 700", plex)


def page(name: str, title: str, faces: str) -> str:
    css = (SRC / "base.css").read_text() + (SRC / f"{name}.css").read_text()
    js = (SRC / "base.js").read_text() + (SRC / f"{name}.js").read_text()
    body = (
        '<div id="proto"><span>Prototype · sample data</span>'
        '<button data-act="screens" data-fk="proto">All screens</button></div>\n'
        '<div id="app"></div>\n<div id="toasts" role="status" aria-live="polite"></div>\n'
    )
    return f"<title>{title}</title>\n<style>{faces}\n{css}</style>\n{body}<script>\n(() => {{\n{js}\n}})()\n</script>\n"


def main() -> None:
    faces = fonts()
    out = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
    for name, title in (("web", "Primary Practice Learner"), ("admin", "Primary Practice Admin")):
        content = page(name, title, faces)
        full = (
            '<!doctype html>\n<html lang="en">\n<meta charset="utf-8">\n'
            '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n'
            + content
        )
        (HERE / f"{name}.html").write_text(full)
        if out:
            out.mkdir(parents=True, exist_ok=True)
            (out / f"{name}.html").write_text(content)
        print(f"{name}.html {len(full) // 1024} KB")


main()
