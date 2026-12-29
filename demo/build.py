"""Put the whole page into one file, docs/index.html, that also opens without a server.

    python demo/build.py            # Python only, no packages

Words live in web/page.html, colors and layout in web/style.css. Numbers in double braces come
from results.json.
"""

import base64
import json
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
WEB = HERE / "web"
SCRIPTS = ["vendor/three", "tooth", "surface", "predict", "stage", "scenes", "results", "main"]


def font(match: re.Match) -> str:
    data = base64.b64encode((WEB / match[1]).read_bytes()).decode()
    return f"url(data:font/woff2;base64,{data})"


def build() -> str:
    results = json.loads((HERE / "results.json").read_text())
    code = {name: (WEB / f"{name}.js").read_text() for name in SCRIPTS}
    ours = "\n".join(code[name] for name in SCRIPTS[2:])
    parts = {
        "style": re.sub(r"url\((fonts/[^)]+)\)", font, (WEB / "style.css").read_text()),
        "script": "\n".join(
            [
                code["vendor/three"],
                "(() => {",
                '"use strict";',
                code["tooth"],
                f"const RESULTS = {json.dumps(results)};",
                ours,
                "})();",
            ]
        ).replace("</script", "<\\/script"),
    }

    def fill(match: re.Match) -> str:
        name, _, form = match[1].partition(":")
        if name in parts:
            return parts[name]
        value = results
        for key in name.split("."):
            value = value[key]
        return format(value, form)

    return re.sub(r"\{\{([\w.]+(?::[^}]+)?)\}\}", fill, (WEB / "page.html").read_text())


if __name__ == "__main__":
    page = HERE.parent / "docs" / "index.html"
    page.write_text(build())
    print(f"{page.name}: {page.stat().st_size / 1e6:.2f} MB")
