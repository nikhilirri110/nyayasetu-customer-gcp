"""Verify the fictional Meridian data room against ground-truth.json.

Checks that every doc referenced in ground-truth.json exists, that every exact_quote
(<= 40 words) appears verbatim in its document after whitespace normalization, and
that every data-room contract meets the 1,200-word floor.

Run: PYTHONIOENCODING=utf-8 python demo/meridian/verify.py
"""

from __future__ import annotations

import email
import json
import os
import re
import sys

from docx import Document

HERE = os.path.dirname(os.path.abspath(__file__))

CONTRACTS = {
    "data-room/02-commercial/kestrel-master-services-agreement.docx",
    "data-room/02-commercial/kestrel-supply-agreement.docx",
    "data-room/02-commercial/orion-distribution-agreement.docx",
    "data-room/02-commercial/vantage-software-license.docx",
    "data-room/02-commercial/northwind-customer-agreement.docx",
    "data-room/02-commercial/brightline-reseller-agreement.docx",
    "data-room/02-commercial/caspian-joint-development-agreement.docx",
    "data-room/03-finance/fsnb-credit-agreement.docx",
    "data-room/03-finance/escrow-agreement-draft.docx",
    "data-room/04-employment/ceo-employment-agreement.docx",
    "data-room/04-employment/key-employee-retention-plan.docx",
    "data-room/05-real-estate/dayton-facility-lease.docx",
    "data-room/06-ip/inbound-patent-license-from-tessellate.docx",
}


def normalize(s: str) -> str:
    s = s.replace("’", "'").replace("‘", "'").replace("“", '"').replace("”", '"')
    s = s.replace("–", "-").replace("—", "-").replace(" ", " ")
    return re.sub(r"\s+", " ", s).strip()


def docx_text(path: str) -> str:
    doc = Document(path)
    parts: list[str] = []
    for sec in doc.sections:
        parts.extend(p.text for p in sec.header.paragraphs)
    parts.extend(p.text for p in doc.paragraphs)
    for t in doc.tables:
        for row in t.rows:
            parts.append(" | ".join(c.text for c in row.cells))
    return "\n".join(parts)


def eml_text(path: str) -> str:
    with open(path, "rb") as f:
        msg = email.message_from_bytes(f.read())
    body = msg.get_payload(decode=True).decode("ascii")
    return f"Subject: {msg['Subject']}\nFrom: {msg['From']}\nDate: {msg['Date']}\n\n{body}"


def load(rel: str) -> str:
    path = os.path.join(HERE, rel)
    if not os.path.exists(path):
        raise FileNotFoundError(rel)
    return eml_text(path) if rel.endswith(".eml") else docx_text(path)


def main() -> int:
    with open(os.path.join(HERE, "ground-truth.json"), encoding="utf-8") as f:
        gt = json.load(f)

    failures: list[str] = []
    cache: dict[str, str] = {}

    def text(rel: str) -> str:
        if rel not in cache:
            cache[rel] = normalize(load(rel))
        return cache[rel]

    entries = gt["issues"] + gt["incoming_updates"]
    for item in entries:
        quote = normalize(item["exact_quote"])
        n_words = len(quote.split())
        ok_len = n_words <= 40
        try:
            found = quote in text(item["doc_file"])
        except FileNotFoundError:
            found = False
        status = "PASS" if (found and ok_len) else "FAIL"
        print(f"[{status}] {item['id']:<36} {item['doc_file']} s{item['section']} ({n_words}w)")
        if not found:
            failures.append(f"quote not found: {item['id']}")
        if not ok_len:
            failures.append(f"quote > 40 words: {item['id']}")

    for d in gt["no_issue_docs"]:
        try:
            text(d["doc_file"])
            print(f"[PASS] exists (no-issue doc)                 {d['doc_file']}")
        except FileNotFoundError:
            failures.append(f"missing no-issue doc: {d['doc_file']}")

    print()
    for rel in sorted(CONTRACTS):
        wc = len(text(rel).split())
        ok = 1200 <= wc <= 3500
        print(f"[{'PASS' if ok else 'FAIL'}] {wc:>5} words  {rel}")
        if not ok:
            failures.append(f"word count out of range: {rel} ({wc})")

    for extra in ("playbook/meridian-buyer-diligence-playbook.md", "data-room/00-index.md"):
        if not os.path.exists(os.path.join(HERE, extra)):
            failures.append(f"missing {extra}")

    print()
    if failures:
        print(f"FAILED ({len(failures)}):")
        for f_ in failures:
            print("  -", f_)
        return 1
    print(f"OK: {len(entries)} quotes verified, {len(gt['no_issue_docs'])} no-issue docs present, "
          f"{len(CONTRACTS)} contracts within 1,200-3,500 words.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
