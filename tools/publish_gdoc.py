#!/usr/bin/env python3
"""publish_gdoc.py - publish a markdown file (with local screenshots) as a tab of an existing Google Doc.

  python tools/publish_gdoc.py --doc-id <id> --tab-title "Lab 3 · ..." --markdown docs/WORKSHOP_LAB.md

* Creates the tab (or, with --replace, clears a tab of that title that this script created before).
* Text, headings, tables, code and links go through the fe-google-tools markdown_to_gdocs.py converter.
* `![caption](img/x.png)` lines become real inline images WITHOUT sharing anything publicly: the images
  are imported into a private temporary carrier doc (a .docx converted by Drive), their Google-hosted
  contentUri is reused in the target doc, and the carrier doc is deleted.
Nothing outside the target tab is modified.
"""
from __future__ import annotations

import argparse
import io
import json
import re
import subprocess
import sys
import tempfile
import urllib.request
import uuid
from pathlib import Path

SKILLS = Path.home() / ".vibe/marketplace/plugins/fe-google-tools/skills"
sys.path.insert(0, str(SKILLS / "google-auth/resources"))
from google_api_utils import QUOTA_PROJECT, api_call_with_retry, get_access_token  # noqa: E402

CONVERTER = SKILLS / "google-docs/resources/markdown_to_gdocs.py"
DOCS = "https://docs.googleapis.com/v1/documents"
IMG_RE = re.compile(r"^!\[(?P<alt>[^\]]*)\]\((?P<path>[^)]+)\)\s*$")


def get_doc(doc_id):
    return api_call_with_retry("GET", f"{DOCS}/{doc_id}?includeTabsContent=true")


def tabs(doc):
    out = []

    def walk(ts):
        for t in ts:
            out.append(t)
            walk(t.get("childTabs", []))
    walk(doc.get("tabs", []))
    return out


def tab_body(doc, tab_id):
    for t in tabs(doc):
        if t["tabProperties"]["tabId"] == tab_id:
            return t["documentTab"]["body"]["content"]
    raise SystemExit(f"tab {tab_id} not found")


def para_text(el):
    return "".join(r.get("textRun", {}).get("content", "") for r in el["paragraph"].get("elements", []))


def drive_import_docx(docx_bytes: bytes, name: str) -> str:
    boundary = uuid.uuid4().hex
    meta = json.dumps({"name": name, "mimeType": "application/vnd.google-apps.document"}).encode()
    body = (f"--{boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n".encode() + meta +
            f"\r\n--{boundary}\r\nContent-Type: application/vnd.openxmlformats-officedocument.wordprocessingml.document\r\n\r\n".encode()
            + docx_bytes + f"\r\n--{boundary}--\r\n".encode())
    req = urllib.request.Request("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id",
                                 data=body, method="POST",
                                 headers={"Authorization": f"Bearer {get_access_token()}", "x-goog-user-project": QUOTA_PROJECT,
                                          "Content-Type": f"multipart/related; boundary={boundary}"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.loads(r.read())["id"]


def drive_delete(file_id: str):
    req = urllib.request.Request(f"https://www.googleapis.com/drive/v3/files/{file_id}", method="DELETE",
                                 headers={"Authorization": f"Bearer {get_access_token()}", "x-goog-user-project": QUOTA_PROJECT})
    urllib.request.urlopen(req, timeout=60).read()


LIST_RE = re.compile(r"^\s*([-*]|\d+\.)\s+")


def reflow(src: list[str]) -> list[str]:
    """Join soft-wrapped lines into one line per paragraph / list item; keep code, tables, headings."""
    out, in_code = [], False
    for line in src:
        s = line.strip()
        if s.startswith("```"):
            in_code = not in_code
            out.append(line)
            continue
        joinable = (not in_code and s and not s.startswith(("|", "#", "![")) and not LIST_RE.match(line)
                    and out and out[-1].strip() and not out[-1].strip().startswith(("|", "#", "```", "![")))
        if joinable and not out[-1].rstrip().endswith("  "):
            out[-1] = out[-1].rstrip() + " " + s
        else:
            out.append(line)
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--doc-id", required=True)
    ap.add_argument("--tab-title", required=True)
    ap.add_argument("--markdown", required=True, type=Path)
    ap.add_argument("--index", type=int, help="tab position (default: last)")
    ap.add_argument("--replace", action="store_true", help="clear an existing tab with this title first")
    ap.add_argument("--image-width-pt", type=float, default=468)
    a = ap.parse_args()

    # 1. markdown -> converter input: reflow hard-wrapped paragraphs (the converter makes every
    #    source line its own paragraph) and turn images into placeholders
    images, lines = [], []
    for line in reflow(a.markdown.read_text().splitlines()):
        m = IMG_RE.match(line)
        if m:
            key = f"IMGPLACEHOLDER{len(images):02d}"
            images.append((key, (a.markdown.parent / m.group("path")).resolve(), m.group("alt")))
            lines += [key, "", f"*Figure {len(images)}. {m.group('alt')}*"]
        else:
            lines.append(line)
    tmp_md = Path(tempfile.mkstemp(suffix=".md")[1])
    tmp_md.write_text("\n".join(lines) + "\n")

    # 2. the tab
    doc = get_doc(a.doc_id)
    existing = [t for t in tabs(doc) if t["tabProperties"]["title"] == a.tab_title]
    if existing and not a.replace:
        raise SystemExit(f"tab {a.tab_title!r} already exists; pass --replace to republish it")
    if existing:
        tab_id = existing[0]["tabProperties"]["tabId"]
        body = tab_body(doc, tab_id)
        end = body[-1]["endIndex"]
        if end > 2:
            api_call_with_retry("POST", f"{DOCS}/{a.doc_id}:batchUpdate", data={"requests": [
                {"deleteContentRange": {"range": {"startIndex": 1, "endIndex": end - 1, "tabId": tab_id}}}]})
    else:
        props = {"title": a.tab_title}
        if a.index is not None:
            props["index"] = a.index
        r = api_call_with_retry("POST", f"{DOCS}/{a.doc_id}:batchUpdate",
                                data={"requests": [{"addDocumentTab": {"tabProperties": props}}]})
        tab_id = r["replies"][0]["addDocumentTab"]["tabProperties"]["tabId"]
    print(f"tab {a.tab_title!r} = {tab_id}")

    # 3. text through the converter
    p = subprocess.run([sys.executable, str(CONVERTER), "--input", str(tmp_md), "--doc-id", a.doc_id, "--tab-id", tab_id],
                       capture_output=True, text=True)
    print(p.stdout[-600:], p.stderr[-1500:], sep="\n")
    if p.returncode:
        raise SystemExit("converter failed")

    # 4. images: carrier docx -> Drive import -> contentUri -> insertInlineImage
    if images:
        from docx import Document
        from docx.shared import Inches
        carrier = Document()
        for _, path, _ in images:
            carrier.add_picture(str(path), width=Inches(6.5))
        buf = io.BytesIO()
        carrier.save(buf)
        carrier_id = drive_import_docx(buf.getvalue(), f"tmp-image-carrier-{uuid.uuid4().hex[:6]}")
        try:
            cdoc = api_call_with_retry("GET", f"{DOCS}/{carrier_id}")
            order = []
            for el in cdoc["body"]["content"]:
                for r in el.get("paragraph", {}).get("elements", []):
                    if "inlineObjectElement" in r:
                        order.append(r["inlineObjectElement"]["inlineObjectId"])
            uris = [cdoc["inlineObjects"][oid]["inlineObjectProperties"]["embeddedObject"]["imageProperties"]["contentUri"]
                    for oid in order]
            if len(uris) != len(images):
                raise SystemExit(f"carrier has {len(uris)} images, expected {len(images)}")
            body = tab_body(get_doc(a.doc_id), tab_id)
            spots = {}
            for el in body:
                if "paragraph" in el:
                    t = para_text(el).strip()
                    if t.startswith("IMGPLACEHOLDER"):
                        spots[t] = (el["startIndex"], el["endIndex"])
            reqs = []
            for (key, path, _), uri in sorted(zip(images, uris), key=lambda x: -spots[x[0][0]][0]):
                s, e = spots[key]
                from PIL import Image  # noqa: E402
                w, h = Image.open(path).size
                width = a.image_width_pt
                reqs += [{"deleteContentRange": {"range": {"startIndex": s, "endIndex": e - 1, "tabId": tab_id}}},
                         {"insertInlineImage": {"uri": uri, "location": {"index": s, "tabId": tab_id},
                                                "objectSize": {"width": {"magnitude": width, "unit": "PT"},
                                                               "height": {"magnitude": width * h / w, "unit": "PT"}}}}]
            api_call_with_retry("POST", f"{DOCS}/{a.doc_id}:batchUpdate", data={"requests": reqs})
            print(f"inserted {len(images)} images")
        finally:
            drive_delete(carrier_id)
            print(f"deleted carrier doc {carrier_id}")
    print(f"https://docs.google.com/document/d/{a.doc_id}/edit?tab={tab_id}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
