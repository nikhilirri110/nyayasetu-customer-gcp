"""Shared helpers for building the fictional Meridian data room.

Documents are authored in a tiny text DSL and rendered to .docx:

    T: text          -> centered bold title
    C: text          -> centered line
    H: text          -> bold heading paragraph
    TABLE            -> start of a table; following lines are "a | b | c"
    ENDTABLE         -> end of table (first row is the header row)
    (blank line)     -> paragraph break; consecutive lines are joined by spaces

Everything in this data room is fictional.
"""

from __future__ import annotations

import os
import re
import textwrap

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.shared import Pt

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
DATA_ROOM = os.path.join(ROOT, "data-room")

HALCYON = "Halcyon Precision Systems, Inc."
HALCYON_ADDR = "2750 Miamisburg-Centerville Road, Dayton, Ohio 45459"


def _render(doc: Document, dsl: str) -> None:
    text = textwrap.dedent(dsl).strip("\n")
    buf: list[str] = []
    table_rows: list[list[str]] | None = None

    def flush() -> None:
        if buf:
            para = " ".join(s.strip() for s in buf).strip()
            if para:
                doc.add_paragraph(para)
            buf.clear()

    for raw in text.split("\n"):
        line = raw.rstrip()
        s = line.strip()
        if table_rows is not None:
            if s == "ENDTABLE":
                t = doc.add_table(rows=0, cols=len(table_rows[0]))
                t.style = "Table Grid"
                for i, row in enumerate(table_rows):
                    cells = t.add_row().cells
                    for j, val in enumerate(row):
                        cells[j].text = val
                        if i == 0:
                            for r in cells[j].paragraphs[0].runs:
                                r.bold = True
                table_rows = None
            elif s:
                table_rows.append([c.strip() for c in s.split("|")])
            continue
        if s == "TABLE":
            flush()
            table_rows = []
            continue
        if s.startswith(("T:", "C:", "H:")):
            flush()
            kind, body = s[0], s[2:].strip()
            p = doc.add_paragraph()
            run = p.add_run(body)
            if kind in ("T", "H"):
                run.bold = True
            if kind == "T":
                run.font.size = Pt(14)
            if kind in ("T", "C"):
                p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            continue
        if not s:
            flush()
            continue
        buf.append(s)
    flush()


def save_docx(rel_path: str, dsl: str, header: str | None = None, base: str | None = None) -> str:
    """Render DSL text to <base or DATA_ROOM>/<rel_path>."""
    path = os.path.join(base or DATA_ROOM, rel_path)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    doc = Document()
    style = doc.styles["Normal"]
    style.font.name = "Times New Roman"
    style.font.size = Pt(11)
    if header:
        doc.sections[0].header.paragraphs[0].text = header
    _render(doc, dsl)
    doc.save(path)
    return path


def general_provisions(
    art: int,
    a_name: str,
    a_short: str,
    a_addr: str,
    a_attn: str,
    b_name: str,
    b_short: str,
    b_addr: str,
    b_attn: str,
    law: str = "Delaware",
    venue: str = "the state and federal courts located in New Castle County, Delaware",
    jury: bool = True,
) -> str:
    """A standard 'General Provisions' article (roughly 900 words)."""
    n = art
    jury_text = (
        f"\n\n{n}.11 Waiver of Jury Trial. EACH PARTY HEREBY IRREVOCABLY WAIVES, TO THE FULLEST EXTENT "
        "PERMITTED BY APPLICABLE LAW, ANY RIGHT IT MAY HAVE TO A TRIAL BY JURY IN ANY ACTION, SUIT OR "
        "PROCEEDING ARISING OUT OF OR RELATING TO THIS AGREEMENT OR THE TRANSACTIONS CONTEMPLATED HEREBY."
        if jury
        else f"\n\n{n}.11 Remedies Cumulative. Except as otherwise expressly provided herein, the rights and "
        "remedies of the parties under this Agreement are cumulative and are in addition to, and not in "
        "substitution for, any other rights and remedies available at law or in equity or otherwise."
    )
    return f"""
H: ARTICLE {n}. GENERAL PROVISIONS

{n}.1 Notices. All notices, requests, consents, claims, demands, waivers and other communications
hereunder (each, a "Notice") shall be in writing and shall be deemed to have been given (a) when
delivered by hand (with written confirmation of receipt); (b) when received by the addressee if
sent by a nationally recognized overnight courier (receipt requested); (c) on the date sent by
e-mail of a PDF document (with confirmation of transmission) if sent during normal business hours
of the recipient, and on the next Business Day if sent after normal business hours of the
recipient; or (d) on the third day after the date mailed, by certified or registered mail, return
receipt requested, postage prepaid. Notices must be sent to the respective parties at the following
addresses (or at such other address for a party as shall be specified in a Notice given in
accordance with this Section {n}.1):

If to {a_short}: {a_name}, {a_addr}, Attention: {a_attn}.

If to {b_short}: {b_name}, {b_addr}, Attention: {b_attn}.

{n}.2 Entire Agreement. This Agreement, together with all exhibits, schedules and statements of work
attached hereto or entered into pursuant hereto, constitutes the sole and entire agreement of the
parties with respect to the subject matter contained herein, and supersedes all prior and
contemporaneous understandings, agreements, representations and warranties, both written and oral,
with respect to such subject matter. In the event of any inconsistency between the statements made
in the body of this Agreement and any exhibit or schedule, the statements in the body of this
Agreement shall control unless the exhibit or schedule expressly states otherwise.

{n}.3 Amendment and Modification; Waiver. This Agreement may only be amended, modified or supplemented
by an agreement in writing signed by each party hereto. No waiver by any party of any of the
provisions hereof shall be effective unless explicitly set forth in writing and signed by the party
so waiving. No failure to exercise, or delay in exercising, any right, remedy, power or privilege
arising from this Agreement shall operate or be construed as a waiver thereof; nor shall any single
or partial exercise of any right, remedy, power or privilege hereunder preclude any other or further
exercise thereof or the exercise of any other right, remedy, power or privilege.

{n}.4 Severability. If any term or provision of this Agreement is invalid, illegal or unenforceable
in any jurisdiction, such invalidity, illegality or unenforceability shall not affect any other term
or provision of this Agreement or invalidate or render unenforceable such term or provision in any
other jurisdiction. Upon such determination, the parties shall negotiate in good faith to modify
this Agreement so as to effect the original intent of the parties as closely as possible.

{n}.5 Relationship of the Parties. The relationship between the parties is that of independent
contractors. Nothing contained in this Agreement shall be construed as creating any agency,
partnership, joint venture or other form of joint enterprise, employment or fiduciary relationship
between the parties, and neither party shall have authority to contract for or bind the other party
in any manner whatsoever.

{n}.6 No Third-Party Beneficiaries. This Agreement is for the sole benefit of the parties hereto and
their respective successors and permitted assigns, and nothing herein, express or implied, is
intended to or shall confer upon any other person or entity any legal or equitable right, benefit or
remedy of any nature whatsoever under or by reason of this Agreement.

{n}.7 Force Majeure. Neither party shall be liable or responsible to the other party, nor be deemed
to have defaulted under or breached this Agreement, for any failure or delay in fulfilling or
performing any term of this Agreement (other than any obligation to make payments), when and to the
extent such failure or delay is caused by or results from acts beyond the affected party's reasonable
control, including acts of God, flood, fire, earthquake, epidemic, war, terrorism, embargoes,
government order, national or regional emergency, or strikes or labor stoppages (other than those
involving the affected party's own employees). The affected party shall give prompt Notice of such
event and shall use commercially reasonable efforts to end the failure or delay.

{n}.8 Governing Law. This Agreement and all matters arising out of or relating to this Agreement
shall be governed by and construed in accordance with the internal laws of the State of {law},
without giving effect to any choice or conflict of law provision or rule (whether of the State of
{law} or any other jurisdiction) that would cause the application of the laws of any jurisdiction
other than those of the State of {law}.

{n}.9 Submission to Jurisdiction. Any legal suit, action or proceeding arising out of or relating to
this Agreement shall be instituted exclusively in {venue}, and each party irrevocably submits to the
exclusive jurisdiction of such courts in any such suit, action or proceeding and waives any objection
based on improper venue or forum non conveniens.

{n}.10 Headings; Interpretation. The headings in this Agreement are for reference only and shall not
affect the interpretation of this Agreement. For purposes of this Agreement, (a) the words "include,"
"includes" and "including" shall be deemed to be followed by the words "without limitation"; (b) the
word "or" is not exclusive; and (c) the words "herein," "hereof," "hereby," "hereto" and "hereunder"
refer to this Agreement as a whole. References to Sections and Articles refer to the Sections and
Articles of this Agreement unless otherwise stated.{jury_text}

{n}.12 Counterparts. This Agreement may be executed in counterparts, each of which shall be deemed an
original, but all of which together shall be deemed to be one and the same agreement. A signed copy
of this Agreement delivered by e-mail or other means of electronic transmission (including any
electronic signature complying with the U.S. federal ESIGN Act of 2000) shall be deemed to have the
same legal effect as delivery of an original signed copy of this Agreement.
"""


def signatures(intro: str, blocks: list[tuple[str, str, str]]) -> str:
    """blocks: (entity, signer name, title)."""
    out = [f"\n{intro}\n"]
    for entity, name, title in blocks:
        out.append(
            f"""
H: {entity.upper()}

By: /s/ {name}

Name: {name}

Title: {title}
"""
        )
    return "\n".join(out)


def word_count_docx(path: str) -> int:
    return len(re.findall(r"\S+", extract_text(path)))


def extract_text(path: str) -> str:
    doc = Document(path)
    parts: list[str] = []
    for sec in doc.sections:
        for p in sec.header.paragraphs:
            if p.text.strip():
                parts.append(p.text)
    for p in doc.paragraphs:
        parts.append(p.text)
    for t in doc.tables:
        for row in t.rows:
            parts.append(" | ".join(c.text for c in row.cells))
    return "\n".join(parts)
