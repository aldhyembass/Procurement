#!/usr/bin/env python3
"""Bundle the built Vite app and Excel JSON data into a single offline HTML file."""

from __future__ import annotations

import base64
import gzip
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
OUT_FILE = ROOT / "Procurement_Preview.html"


def inline_latin_font(css: str) -> str:
    latin_fonts = list((DIST / "assets").glob("inter-latin-wght-normal-*.woff2"))
    latin_b64 = ""
    if latin_fonts:
        latin_b64 = base64.b64encode(latin_fonts[0].read_bytes()).decode("ascii")

    def replace_face(match: re.Match[str]) -> str:
        block = match.group(0)
        if "inter-latin-wght-normal-" in block and latin_b64:
            return re.sub(
                r"url\([^)]*inter-latin-wght-normal-[^)]*\)",
                f"url(data:font/woff2;base64,{latin_b64})",
                block,
            )
        # Drop non-Latin subsets so the standalone file has zero broken relative font URLs.
        if "font-family:Inter Variable" in block or "font-family:'Inter Variable'" in block or "font-family:\"Inter Variable\"" in block:
            return ""
        return block

    return re.sub(r"@font-face\s*\{[^}]*\}", replace_face, css)


def gz_b64(path: Path) -> str:
    compressed = gzip.compress(path.read_bytes(), compresslevel=9)
    return base64.b64encode(compressed).decode("ascii")


def main() -> None:
    css_files = sorted((DIST / "assets").glob("index-*.css"))
    js_files = sorted((DIST / "assets").glob("index-*.js"))
    if not css_files or not js_files:
        raise FileNotFoundError("dist/assets bundle not found. Run 'npm run build' first.")

    css = inline_latin_font(css_files[0].read_text(encoding="utf-8"))
    js_raw = js_files[0].read_text(encoding="utf-8")
    if re.search(r"\bimport\.meta\b", js_raw):
        raise RuntimeError(
            "Standalone build aborted: dist bundle contains 'import.meta', which fails inside a classic <script> tag."
        )
    if re.search(r"\bexport\s*\{", js_raw) or re.search(r"(?:^|[;\n])\s*export\s+", js_raw):
        raise RuntimeError(
            "Standalone build aborted: dist bundle contains ES module 'export' syntax, which fails inside a classic <script> tag."
        )
    js = re.sub(r"</script", r"<\\/script", js_raw, flags=re.IGNORECASE)
    mitra_gz = gz_b64(DIST / "data" / "mitra.json")
    khs_gz = gz_b64(DIST / "data" / "khs.json")
    pid_gz = gz_b64(DIST / "data" / "pid.json")
    naker_gz = gz_b64(DIST / "data" / "naker.json")
    sap_gz = gz_b64(DIST / "data" / "sap.json")

    bootstrap = f"""
(function () {{
  const EMBEDDED = {{
    mitra: "{mitra_gz}",
    khs: "{khs_gz}",
    pid: "{pid_gz}",
    naker: "{naker_gz}",
    sap: "{sap_gz}"
  }};

  async function decodeGzipBase64(b64) {{
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {{
      bytes[i] = bin.charCodeAt(i);
    }}
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    return new Response(stream).text();
  }}

  const origFetch = window.fetch ? window.fetch.bind(window) : null;
  window.fetch = async function (input, init) {{
    const url = typeof input === "string" ? input : (input && input.url ? input.url : "");
    if (url.includes("data/mitra.json")) {{
      const text = await decodeGzipBase64(EMBEDDED.mitra);
      return new Response(text, {{ status: 200, headers: {{ "Content-Type": "application/json" }} }});
    }}
    if (url.includes("data/khs.json")) {{
      const text = await decodeGzipBase64(EMBEDDED.khs);
      return new Response(text, {{ status: 200, headers: {{ "Content-Type": "application/json" }} }});
    }}
    if (url.includes("data/pid.json")) {{
      const text = await decodeGzipBase64(EMBEDDED.pid);
      return new Response(text, {{ status: 200, headers: {{ "Content-Type": "application/json" }} }});
    }}
    if (url.includes("data/naker.json")) {{
      const text = await decodeGzipBase64(EMBEDDED.naker);
      return new Response(text, {{ status: 200, headers: {{ "Content-Type": "application/json" }} }});
    }}
    if (url.includes("data/sap.json")) {{
      const text = await decodeGzipBase64(EMBEDDED.sap);
      return new Response(text, {{ status: 200, headers: {{ "Content-Type": "application/json" }} }});
    }}
    if (origFetch) return origFetch(input, init);
    throw new Error("Offline fetch unsupported for: " + url);
  }};
}})();
""".strip()

    html = f"""<!doctype html>
<html lang="id" data-theme="light">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Procurement | Overview</title>
    <link
      rel="icon"
      type="image/svg+xml"
      href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%231F6F5C' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M3 18L9 6L13 13L16 9L21 18Z'/%3E%3C/svg%3E"
    />
    <meta
      name="description"
      content="Standalone offline prototype aplikasi Procurement PT. Telkom Akses (Overview, OSP-FO Penetapan, Data Mitra, dan Kontrak Harga Satuan)."
    />
    <style>{css}</style>
  </head>
  <body>
    <a class="skip-link" href="#main-content">Lewati ke konten utama</a>
    <div id="app" class="app-shell">
      <aside id="sidebar" class="sidebar" aria-label="Sidebar navigasi"></aside>
      <div class="main-column">
        <header id="topbar" class="topbar"></header>
        <main id="main-content" class="page-content" tabindex="-1"></main>
      </div>
    </div>

    <dialog id="mobile-nav-drawer" class="drawer-dialog" aria-label="Menu navigasi">
      <div class="drawer-sheet" id="mobile-drawer-sheet"></div>
    </dialog>

    <div class="toast-region" id="toast-region" role="status" aria-live="polite"></div>
    <script>{bootstrap}</script>
    <script>{js}</script>
  </body>
</html>
"""

    OUT_FILE.write_text(html, encoding="utf-8")

    # Verify every embedded <script> block parses cleanly as a classic non-module script.
    node_check = (
        "const fs = require('fs');"
        "const html = fs.readFileSync(process.argv[1], 'utf8');"
        "const scripts = [...html.matchAll(/<script[^>]*>([\\s\\S]*?)<\\/script>/gi)];"
        "if (scripts.length < 2) throw new Error('Expected at least 2 inline scripts, got ' + scripts.length);"
        "scripts.forEach((m, i) => {"
        "  try { new Function(m[1]); }"
        "  catch (err) { throw new Error('Script #' + i + ' failed classic parse: ' + err.name + ': ' + err.message); }"
        "});"
        "console.log('Standalone classic-script parse OK (' + scripts.length + ' scripts)');"
    )
    proc = subprocess.run(
        ["node", "-e", node_check, str(OUT_FILE)],
        capture_output=True,
        text=True,
        check=False,
    )
    if proc.returncode != 0:
        raise RuntimeError(
            f"Standalone classic-script syntax check failed:\n{proc.stderr or proc.stdout}"
        )
    print(proc.stdout.strip())
    print(f"Wrote {OUT_FILE} ({OUT_FILE.stat().st_size / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
