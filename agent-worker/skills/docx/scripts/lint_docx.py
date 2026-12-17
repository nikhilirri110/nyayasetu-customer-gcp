#!/usr/bin/env python3
"""
lint_docx — a pre-delivery check for legal .docx files built by LISA.

    python3 .claude/skills/docx/scripts/lint_docx.py Draft.docx [--json] [--allow-placeholders]

Exit code 0 = clean (warnings allowed), 1 = errors found, 2 = file could not be opened.

ERRORS (must fix before save_to_vault):
  - the document cannot be opened / has no body text
  - the same title paragraph appears more than once
  - hand-typed numbering ("1.", "2.", "(a)") on consecutive plain paragraphs
    instead of real Word numbering
  - drafting residue: TODO, TBD, FIXME, lorem ipsum, "[insert", "xxx", "???",
    "[continue", "..." used as an elision, template notes like "(add more)"
  - empty headings, or a heading immediately followed by another heading
    with no body text in between at the end of the document
  - unbalanced brackets or quotation marks in a paragraph
  - DocuSign-looking anchor tokens (\\s1\\ etc.) appearing more than once
  - a signature line with no name under it

WARNINGS (report to the user, do not block):
  - every [PLACEHOLDER] found (the user must fill these in)
  - very long paragraphs (> 250 words) in a court filing
  - "shall" and "will" both used as the obligation verb (inconsistent drafting)
  - a heading style mix (Heading styles AND manually bolded caps headings)
  - no page numbers in a document over 2 pages worth of text
"""

from __future__ import annotations

import json
import re
import sys
from collections import Counter

try:
    from docx import Document
except Exception as exc:  # pragma: no cover
    print(f"lint_docx: python-docx unavailable: {exc}")
    sys.exit(2)

HAND_NUM = re.compile(r"^\s*(\d{1,3}\.|\(\s*[a-z]\s*\)|\(\s*[ivx]+\s*\)|[a-z]\.)\s+\S", re.I)
RESIDUE = re.compile(
    r"\b(TODO|TBD|FIXME|lorem ipsum|xxx+|\?\?\?|\[insert|\[continue|\[add |\(add more|\[fill in|\[to be (drafted|completed|added)|placeholder text)\b",
    re.I,
)
PLACEHOLDER = re.compile(r"\[([A-Z][A-Z0-9 _\-/'.,&]{1,60})\]")
ANCHOR = re.compile(r"\\[a-z]+\d*(?:_\d+)?\\")
ELLIPSIS_ELISION = re.compile(r"(^|\s)\.\.\.(\s|$)")


def iter_paragraphs(doc):
    for p in doc.paragraphs:
        yield p
    for t in doc.tables:
        for row in t.rows:
            for cell in row.cells:
                for p in cell.paragraphs:
                    yield p


def style_name(p) -> str:
    try:
        return p.style.name or ""
    except Exception:
        return ""


def is_heading(p) -> bool:
    sn = style_name(p)
    if sn.startswith("Heading") or sn == "Title":
        return True
    txt = p.text.strip()
    if txt and len(txt) < 90 and txt == txt.upper() and any(c.isalpha() for c in txt):
        if p.runs and all(r.bold for r in p.runs if r.text.strip()):
            return True
    return False


def has_real_numbering(p) -> bool:
    ppr = p._p.pPr
    if ppr is not None and ppr.numPr is not None:
        return True
    return style_name(p).startswith("List")


def lint(path: str, allow_placeholders: bool = False) -> dict:
    errors: list[str] = []
    warnings: list[str] = []
    try:
        doc = Document(path)
    except Exception as exc:
        return {"file": path, "ok": False, "errors": [f"cannot open document: {exc}"], "warnings": [], "placeholders": []}

    paras = list(iter_paragraphs(doc))
    body_paras = list(doc.paragraphs)
    texts = [p.text for p in paras]
    all_text = "\n".join(texts)
    words = len(all_text.split())
    if words < 30:
        errors.append(f"document body is nearly empty ({words} words)")

    # --- repeated title ---------------------------------------------------
    titles = [p.text.strip() for p in body_paras if style_name(p) == "Title" and p.text.strip()]
    heads = [p.text.strip().upper() for p in body_paras if is_heading(p) and p.text.strip()]
    for t, n in Counter(titles).items():
        if n > 1:
            errors.append(f'title "{t[:60]}" appears {n} times')
    if titles and heads and heads[0] == titles[0].upper() and heads.count(titles[0].upper()) > 1:
        errors.append(f'title "{titles[0][:60]}" is repeated as a heading')

    # --- hand-typed numbering --------------------------------------------
    run = 0
    for p in body_paras:
        if HAND_NUM.match(p.text) and not has_real_numbering(p) and not is_heading(p):
            run += 1
            if run == 2:
                errors.append(
                    f'hand-typed numbering detected near: "{p.text.strip()[:60]}" - use doc.numbered()/List Number so Word numbers the items'
                )
        else:
            run = 0

    # --- residue / placeholders ------------------------------------------
    placeholders: list[str] = []
    for txt in texts:
        m = RESIDUE.search(txt)
        if m:
            errors.append(f'drafting residue "{m.group(0)}" in: "{txt.strip()[:70]}"')
        if ELLIPSIS_ELISION.search(txt) and len(txt.strip()) < 40:
            errors.append(f'elision "..." left in: "{txt.strip()[:70]}"')
        for ph in PLACEHOLDER.findall(txt):
            placeholders.append(f"[{ph}]")

    # --- brackets / quotes balance ---------------------------------------
    for txt in texts:
        if txt.count("(") != txt.count(")") or txt.count("[") != txt.count("]"):
            errors.append(f'unbalanced brackets in: "{txt.strip()[:70]}"')
        if (txt.count("“") != txt.count("”")) or (txt.count('"') % 2 == 1 and "“" not in txt):
            warnings.append(f'possibly unbalanced quotation marks in: "{txt.strip()[:70]}"')

    # --- headings ----------------------------------------------------------
    for i, p in enumerate(body_paras):
        if style_name(p).startswith("Heading") and not p.text.strip():
            errors.append(f"empty heading at paragraph {i + 1}")
    if body_paras and is_heading(body_paras[-1]) and body_paras[-1].text.strip():
        errors.append(f'document ends with a heading and no text: "{body_paras[-1].text.strip()[:60]}"')
    styled = any(style_name(p).startswith("Heading") for p in body_paras)
    manual = sum(1 for p in body_paras if is_heading(p) and not style_name(p).startswith("Heading") and style_name(p) != "Title")
    if styled and manual >= 3:  # a caption's court-name lines are bold caps by design; 3+ means real headings
        warnings.append("mix of Heading styles and manually bolded caps headings - prefer doc.heading() throughout")

    # --- DocuSign anchors --------------------------------------------------
    anchors = ANCHOR.findall(all_text)
    for a, n in Counter(anchors).items():
        if n > 1:
            errors.append(f"DocuSign anchor {a} appears {n} times (must be unique)")

    # --- signature lines ---------------------------------------------------
    for i, p in enumerate(body_paras):
        if re.match(r"^\s*(By:)?\s*_{10,}\s*$", p.text):
            nxt = next((q.text.strip() for q in body_paras[i + 1 : i + 3] if q.text.strip()), "")
            if not nxt:
                errors.append(f"signature line at paragraph {i + 1} has no name beneath it")

    # --- style warnings ----------------------------------------------------
    for p in body_paras:
        if len(p.text.split()) > 250:
            warnings.append(f'very long paragraph ({len(p.text.split())} words): "{p.text.strip()[:60]}"')
    shall = len(re.findall(r"\bshall\b", all_text, re.I))
    will = len(re.findall(r"\bwill\b", all_text, re.I))
    if shall > 3 and will > 3 and abs(shall - will) < max(shall, will):
        warnings.append(f'both "shall" ({shall}) and "will" ({will}) used as obligation verbs - pick one')
    try:
        footer_text = "".join(p.text for s in doc.sections for p in s.footer.paragraphs)
        has_page_field = any(
            "PAGE" in (el.text or "") for s in doc.sections for el in s.footer._element.iter() if el.tag.endswith("instrText")
        )
    except Exception:
        footer_text, has_page_field = "", False
    if words > 900 and not has_page_field:
        warnings.append("no page numbers (doc.header_footer(page_numbers=True)) in a multi-page document")

    uniq_ph = list(dict.fromkeys(placeholders))
    if uniq_ph and not allow_placeholders:
        warnings.append(f"{len(uniq_ph)} placeholder(s) the user must fill: {', '.join(uniq_ph[:12])}{' …' if len(uniq_ph) > 12 else ''}")

    return {
        "file": path,
        "ok": not errors,
        "words": words,
        "paragraphs": len(body_paras),
        "tables": len(doc.tables),
        "errors": errors,
        "warnings": warnings,
        "placeholders": uniq_ph,
    }


def main(argv: list[str]) -> int:
    if not argv or argv[0] in ("-h", "--help"):
        print(__doc__)
        return 0
    as_json = "--json" in argv
    allow_ph = "--allow-placeholders" in argv
    files = [a for a in argv if not a.startswith("--")]
    worst = 0
    for f in files:
        rep = lint(f, allow_placeholders=allow_ph)
        if as_json:
            print(json.dumps(rep, indent=2))
        else:
            status = "OK" if rep["ok"] else "ERRORS"
            print(f"{rep['file']}: {status} ({rep.get('words', 0)} words, {rep.get('paragraphs', 0)} paragraphs, {rep.get('tables', 0)} tables)")
            for e in rep["errors"]:
                print(f"  ERROR   {e}")
            for w in rep["warnings"]:
                print(f"  WARN    {w}")
            if rep["placeholders"]:
                print(f"  FILL-IN {', '.join(rep['placeholders'])}")
        if rep["errors"]:
            worst = max(worst, 2 if any("cannot open" in e for e in rep["errors"]) else 1)
    return worst


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
