"""
legal_docx — a thin, opinionated layer over python-docx for court-ready and
deal-ready Word documents.

Why this exists: python-docx alone cannot produce footnotes, real multilevel
numbering, a table of contents, line-numbered pleading paper, or a proper
two-column caption without hand-written OOXML. Every legal document needs
several of those, so this module does the OOXML once, correctly, and gives the
agent a small API that reads like the document it is building.

Usage (from a build script written into the run workspace):

    import sys; sys.path.insert(0, '.claude/skills/docx/scripts')
    from legal_docx import LegalDoc

    doc = LegalDoc(line_spacing=2.0)                       # court filing
    doc.caption(court="SUPERIOR COURT OF CALIFORNIA\\nCOUNTY OF LOS ANGELES",
                plaintiffs=["JANE DOE"], defendants=["ACME CORP."],
                case_no="BC123456", title="DEFENDANT'S NOTICE OF MOTION AND MOTION TO DISMISS",
                extra_right=["Hearing: [DATE]", "Dept.: [DEPT]"])
    doc.heading("MEMORANDUM OF POINTS AND AUTHORITIES", 1)
    doc.heading("I. INTRODUCTION", 2)
    doc.para("Plaintiff's complaint fails to state a claim ...")
    doc.footnote("As the court held in Twombly", "Bell Atl. Corp. v. Twombly, 550 U.S. 544 (2007).")
    doc.numbered("First point.")            # 1.
    doc.numbered("Sub-point.", level=1)     # (a)
    doc.signature_block(name="A. Lawyer", firm="Lawyer LLP", role_line="Attorneys for Defendant")
    doc.certificate_of_service(method="electronic service", served_on=["Counsel for Plaintiff"], date="[DATE]", signer="A. Lawyer")
    doc.save("Motion_to_Dismiss.docx")

Then run:  python3 .claude/skills/docx/scripts/lint_docx.py Motion_to_Dismiss.docx

All measurements are in inches unless the name says otherwise. Everything
here is plain python-docx + lxml; no other dependencies.
"""

from __future__ import annotations

import re
from typing import Sequence

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.opc.constants import RELATIONSHIP_TYPE as RT
from docx.opc.packuri import PackURI
from docx.opc.part import Part
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls, qn
from docx.shared import Inches, Pt, RGBColor

__all__ = ["LegalDoc"]

_W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
_FOOTNOTES_CT = "application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"

_ALIGN = {
    "left": WD_ALIGN_PARAGRAPH.LEFT,
    "center": WD_ALIGN_PARAGRAPH.CENTER,
    "right": WD_ALIGN_PARAGRAPH.RIGHT,
    "justify": WD_ALIGN_PARAGRAPH.JUSTIFY,
}


def petitioner_label_default(label: str, default: str) -> str:
    """Map the US default labels to their Indian counterparts; keep explicit ones."""
    return default if label in ("Plaintiff", "Defendant") else label


def _xml_escape(text: str) -> str:
    return (
        text.replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
    )


class LegalDoc:
    """A Word document with legal-document primitives baked in."""

    def __init__(
        self,
        font: str = "Times New Roman",
        size: float = 12,
        margins_in: float = 1.0,
        line_spacing: float = 1.0,
        first_line_indent_in: float = 0.5,
        justify: bool = True,
        template: str | None = None,
    ) -> None:
        self.doc = Document(template) if template else Document()
        self.font = font
        self.size = size
        self.line_spacing = line_spacing
        self.first_line_indent_in = first_line_indent_in
        self.justify = justify
        self._footnotes: list[tuple[int, str]] = []
        self._placeholders: list[str] = []
        self._title_count = 0
        self._num_abstract_id: int | None = None
        self._current_num_id: int | None = None
        self._last_para = None

        # ---- base styles -------------------------------------------------
        normal = self.doc.styles["Normal"]
        normal.font.name = font
        normal.font.size = Pt(size)
        # East-Asian font name too, or Word falls back to Calibri for some runs.
        rfonts = normal.element.get_or_add_rPr().get_or_add_rFonts()
        for attr in ("w:ascii", "w:hAnsi", "w:eastAsia", "w:cs"):
            rfonts.set(qn(attr), font)
        pf = normal.paragraph_format
        pf.space_after = Pt(0)
        pf.space_before = Pt(0)
        pf.line_spacing = line_spacing

        for s in self.doc.sections:
            s.top_margin = s.bottom_margin = Inches(margins_in)
            s.left_margin = s.right_margin = Inches(margins_in)

        # Real heading styles (so Word's navigation pane + TOC work) restyled to
        # legal house style: black, same font, no coloured theme fonts.
        self._style_heading("Heading 1", bold=True, italic=False, align="center", caps=True, space_before=12, space_after=6)
        self._style_heading("Heading 2", bold=True, italic=False, align="left", caps=False, space_before=12, space_after=6)
        self._style_heading("Heading 3", bold=True, italic=True, align="left", caps=False, space_before=6, space_after=3)
        self._style_heading("Title", bold=True, italic=False, align="center", caps=True, space_before=0, space_after=12, size=size + 2)

    # ------------------------------------------------------------------ styles
    def _style_heading(self, name: str, *, bold: bool, italic: bool, align: str, caps: bool, space_before: float, space_after: float, size: float | None = None) -> None:
        try:
            st = self.doc.styles[name]
        except KeyError:
            return
        st.font.name = self.font
        st.font.size = Pt(size or self.size)
        st.font.bold = bold
        st.font.italic = italic
        st.font.color.rgb = RGBColor(0, 0, 0)
        st.font.all_caps = caps
        rfonts = st.element.get_or_add_rPr().get_or_add_rFonts()
        for attr in ("w:ascii", "w:hAnsi", "w:eastAsia", "w:cs"):
            rfonts.set(qn(attr), self.font)
        # drop theme font references that override rFonts
        for attr in ("w:asciiTheme", "w:hAnsiTheme", "w:eastAsiaTheme", "w:cstheme"):
            if rfonts.get(qn(attr)) is not None:
                del rfonts.attrib[qn(attr)]
        pf = st.paragraph_format
        pf.alignment = _ALIGN[align]
        pf.space_before = Pt(space_before)
        pf.space_after = Pt(space_after)
        pf.keep_with_next = True
        pf.line_spacing = 1.0

    # ------------------------------------------------------------- primitives
    def _p(self, text: str = "", *, style: str | None = None, align: str | None = None, bold: bool = False, italic: bool = False, underline: bool = False, size: float | None = None, indent: bool = False, spacing: float | None = None, left_indent_in: float | None = None, hanging_in: float | None = None, keep_with_next: bool = False):
        p = self.doc.add_paragraph(style=style) if style else self.doc.add_paragraph()
        if text:
            r = p.add_run(text)
            r.bold = bold or None
            r.italic = italic or None
            r.underline = underline or None
            if size:
                r.font.size = Pt(size)
        pf = p.paragraph_format
        if align:
            pf.alignment = _ALIGN[align]
        if indent:
            pf.first_line_indent = Inches(self.first_line_indent_in)
        if left_indent_in is not None:
            pf.left_indent = Inches(left_indent_in)
        if hanging_in is not None:
            pf.first_line_indent = Inches(-hanging_in)
        if spacing is not None:
            pf.line_spacing = spacing
        if keep_with_next:
            pf.keep_with_next = True
        self._last_para = p
        return p

    def title(self, text: str) -> None:
        """Centered bold caps document title. Call at most once."""
        self._title_count += 1
        self._p(text.upper(), style="Title")

    def heading(self, text: str, level: int = 1) -> None:
        """level 1: centered bold caps; 2: left bold; 3: bold italic."""
        level = max(1, min(3, int(level)))
        self._p(text, style=f"Heading {level}")

    def para(self, text: str, *, indent: bool = True, justify: bool | None = None, spacing: float | None = None, bold: bool = False, italic: bool = False, align: str | None = None) -> None:
        """A body paragraph. Text may contain **bold** and *italic* spans.

        Multi-line text (an address block, a "Re:" line, a list of names) is
        never justified: Word would stretch each short line across the page.
        Use address() for address blocks and para() for prose."""
        j = self.justify if justify is None else justify
        if "\n" in text and align is None:
            return self.address(text, indent=indent)
        p = self._p(align=align or ("justify" if j else "left"), indent=indent, spacing=spacing)
        self._add_rich_runs(p, text, bold=bold, italic=italic)

    def address(self, text: str, *, indent: bool = False, bold: bool = False) -> None:
        """Left-aligned, single-spaced block with a line break per line (addresses, cc lists, party blocks)."""
        p = self._p(align="left", indent=indent, spacing=1.0)
        lines = text.split("\n")
        for i, ln in enumerate(lines):
            if i:
                p.add_run().add_break()
            self._add_rich_runs(p, ln, bold=bold)
        p.paragraph_format.space_after = Pt(6)

    def letterhead(self, firm: str, lines: Sequence[str] = ()) -> None:
        """Centered letterhead: firm name in bold caps, then address/contact lines."""
        self._p(firm.upper(), align="center", bold=True, spacing=1.0, size=self.size + 2)
        for ln in lines:
            self._p(ln, align="center", spacing=1.0)
        self._p("", spacing=1.0)

    def letter_opening(self, *, date: str, recipient_lines: Sequence[str], re_line: str | None = None, salutation: str = "Dear Sir or Madam:", delivery_line: str | None = None, confidentiality_line: str | None = None) -> None:
        """Standard letter opening: date, delivery line, recipient block, Re: line, salutation."""
        if confidentiality_line:
            self._p(confidentiality_line, align="left", bold=True, spacing=1.0)
            self._p("", spacing=1.0)
        self._p(date, align="left", spacing=1.0)
        self._p("", spacing=1.0)
        if delivery_line:
            self._p(delivery_line.upper(), align="left", bold=True, spacing=1.0)
            self._p("", spacing=1.0)
        self.address("\n".join(recipient_lines))
        if re_line:
            p = self._p("", align="left", spacing=1.0, left_indent_in=0.5, hanging_in=0.5)
            r = p.add_run("Re:	"); r.bold = True
            r2 = p.add_run(re_line); r2.bold = True
            p.paragraph_format.space_after = Pt(6)
        self._p(salutation, align="left", spacing=1.0)
        self._p("", spacing=1.0)

    def _add_rich_runs(self, p, text: str, *, bold: bool = False, italic: bool = False) -> None:
        # minimal inline markup: **bold**, *italic*, __underline__
        pattern = re.compile(r"(\*\*.+?\*\*|\*.+?\*|__.+?__)")
        for part in pattern.split(text):
            if not part:
                continue
            if part.startswith("**") and part.endswith("**") and len(part) > 4:
                r = p.add_run(part[2:-2]); r.bold = True; r.italic = italic or None
            elif part.startswith("__") and part.endswith("__") and len(part) > 4:
                r = p.add_run(part[2:-2]); r.underline = True; r.bold = bold or None
            elif part.startswith("*") and part.endswith("*") and len(part) > 2:
                r = p.add_run(part[1:-1]); r.italic = True; r.bold = bold or None
            else:
                r = p.add_run(part); r.bold = bold or None; r.italic = italic or None

    def block_quote(self, text: str) -> None:
        p = self._p(align="justify", left_indent_in=1.0, spacing=1.0)
        p.paragraph_format.right_indent = Inches(1.0)
        p.paragraph_format.space_after = Pt(12)
        self._add_rich_runs(p, text)

    def bullet(self, text: str) -> None:
        p = self._p(style="List Bullet")
        self._add_rich_runs(p, text)

    def page_break(self) -> None:
        self.doc.add_page_break()

    def spacer(self, lines: int = 1) -> None:
        for _ in range(lines):
            self._p("")

    def placeholder(self, label: str) -> str:
        """Return a bracketed placeholder and remember it for the final report."""
        token = f"[{label.strip().strip('[]').upper()}]"
        self._placeholders.append(token)
        return token

    @property
    def placeholders(self) -> list[str]:
        return list(dict.fromkeys(self._placeholders))

    # ------------------------------------------------------------- numbering
    def _ensure_numbering(self) -> int:
        """Create one multilevel abstract numbering definition; return its id."""
        if self._num_abstract_id is not None:
            return self._num_abstract_id
        numbering = self.doc.part.numbering_part.element
        existing = [int(a.get(qn("w:abstractNumId"))) for a in numbering.findall(qn("w:abstractNum"))]
        abstract_id = (max(existing) + 1) if existing else 0
        lvls = [
            (0, "decimal", "%1.", 720, 360),
            (1, "lowerLetter", "(%2)", 1440, 360),
            (2, "lowerRoman", "(%3)", 2160, 360),
            (3, "decimal", "%4)", 2880, 360),
        ]
        lvl_xml = "".join(
            f'<w:lvl w:ilvl="{i}"><w:start w:val="1"/><w:numFmt w:val="{fmt}"/>'
            f'<w:lvlText w:val="{txt}"/><w:lvlJc w:val="left"/>'
            f'<w:pPr><w:ind w:left="{left}" w:hanging="{hang}"/></w:pPr>'
            f'<w:rPr><w:rFonts w:ascii="{self.font}" w:hAnsi="{self.font}"/></w:rPr></w:lvl>'
            for i, fmt, txt, left, hang in lvls
        )
        abstract = parse_xml(
            f'<w:abstractNum {nsdecls("w")} w:abstractNumId="{abstract_id}">'
            f'<w:multiLevelType w:val="multilevel"/>{lvl_xml}</w:abstractNum>'
        )
        # abstractNum elements must precede num elements
        nums = numbering.findall(qn("w:num"))
        if nums:
            nums[0].addprevious(abstract)
        else:
            numbering.append(abstract)
        self._num_abstract_id = abstract_id
        return abstract_id

    def _new_num_instance(self) -> int:
        numbering = self.doc.part.numbering_part.element
        abstract_id = self._ensure_numbering()
        existing = [int(n.get(qn("w:numId"))) for n in numbering.findall(qn("w:num"))]
        num_id = (max(existing) + 1) if existing else 1
        overrides = "".join(
            f'<w:lvlOverride w:ilvl="{i}"><w:startOverride w:val="1"/></w:lvlOverride>' for i in range(4)
        )
        num = parse_xml(
            f'<w:num {nsdecls("w")} w:numId="{num_id}"><w:abstractNumId w:val="{abstract_id}"/>{overrides}</w:num>'
        )
        numbering.append(num)
        self._current_num_id = num_id
        return num_id

    def numbered(self, text: str, level: int = 0, *, restart: bool = False, justify: bool | None = None) -> None:
        """Real Word multilevel numbering: level 0 → 1. 2. 3.; 1 → (a); 2 → (i); 3 → 1)."""
        if restart or self._current_num_id is None:
            self._new_num_instance()
        level = max(0, min(3, int(level)))
        j = self.justify if justify is None else justify
        p = self._p(align="justify" if j else "left")
        numpr = p._p.get_or_add_pPr().get_or_add_numPr()  # schema-ordered insert
        numpr.get_or_add_ilvl().val = level
        numpr.get_or_add_numId().val = self._current_num_id
        p.paragraph_format.space_after = Pt(6)
        self._add_rich_runs(p, text)

    def restart_numbering(self) -> None:
        """Start a fresh 1. 2. 3. sequence for the next numbered() call."""
        self._new_num_instance()

    # ---------------------------------------------------------- contract style
    def article(self, number: str, heading: str) -> None:
        """ARTICLE-style major heading, e.g. article("1", "DEFINITIONS")."""
        self._p(f"ARTICLE {number}\n{heading.upper()}".replace("\n", " — "), style="Heading 2", align="center")

    def clause(self, number: str, heading: str | None, text: str, *, indent_in: float = 0.5) -> None:
        """Contract clause: '1.1 Heading. Body text' with a hanging indent."""
        p = self._p(align="justify" if self.justify else "left", left_indent_in=indent_in, hanging_in=indent_in)
        p.paragraph_format.space_after = Pt(6)
        r = p.add_run(f"{number}\t"); r.bold = True
        if heading:
            r2 = p.add_run(f"{heading.rstrip('.')}. "); r2.bold = True
        self._add_rich_runs(p, text)

    def definition(self, term: str, meaning: str) -> None:
        p = self._p(align="justify" if self.justify else "left", left_indent_in=0.5)
        p.paragraph_format.space_after = Pt(6)
        r = p.add_run(f"“{term}”"); r.bold = True
        p.add_run(" ")
        self._add_rich_runs(p, meaning)

    def recital(self, text: str, label: str = "WHEREAS") -> None:
        p = self._p(align="justify" if self.justify else "left")
        p.paragraph_format.space_after = Pt(6)
        r = p.add_run(f"{label}, "); r.bold = False
        self._add_rich_runs(p, text)

    # --------------------------------------------------------------- caption
    _INDIA_COURT = re.compile(
        r"HIGH COURT|SUPREME COURT OF INDIA|TRIBUNAL|NCLT|NCLAT|SESSIONS JUDGE|CIVIL JUDGE|DISTRICT JUDGE|"
        r"METROPOLITAN MAGISTRATE|JUDICIAL MAGISTRATE|COMMERCIAL COURT|FAMILY COURT|CONSUMER|ARBITRAL",
        re.I,
    )

    def cause_title(self, *, court: str, petitioners: Sequence[str], respondents: Sequence[str], case_no: str, title: str, jurisdiction_line: str | None = None, petitioner_label: str = "Petitioner", respondent_label: str = "Respondent", extra_lines: Sequence[str] = (), in_the_matter_of: bool = True) -> None:
        """Indian-style centred cause title (High Courts, Supreme Court, District Courts, tribunals)."""
        for line in court.split("\n"):
            self._p(line.strip().upper(), align="center", bold=True, spacing=1.0)
        if jurisdiction_line:
            self._p(f"({jurisdiction_line.strip().upper()})", align="center", spacing=1.0)
        self._p("", spacing=1.0)
        self._p(case_no, align="center", bold=True, spacing=1.0)
        if in_the_matter_of:
            self._p("", spacing=1.0)
            self._p("IN THE MATTER OF:", align="left", bold=True, spacing=1.0)
        self._p("", spacing=1.0)

        def party_line(name: str, label: str) -> None:
            p = self._p("", spacing=1.0)
            p.paragraph_format.tab_stops.add_tab_stop(Inches(6.0), alignment=_ALIGN["right"])
            p.add_run(f"{name}\t… {label}" if label else name)

        pl = petitioner_label + ("s" if len(petitioners) > 1 and not petitioner_label.endswith("s") else "")
        rl = respondent_label + ("s" if len(respondents) > 1 and not respondent_label.endswith("s") else "")
        for i, n in enumerate(petitioners):
            party_line(n, pl if i == len(petitioners) - 1 else "")
        self._p("VERSUS", align="center", bold=True, spacing=1.0)
        for i, n in enumerate(respondents):
            party_line(n, rl if i == len(respondents) - 1 else "")
        self._p("", spacing=1.0)
        self._p(title.upper(), align="center", bold=True, spacing=1.0)
        for line in extra_lines:
            self._p(line, align="center", spacing=1.0)
        self._p("", spacing=1.0)

    def caption(self, *, court: str, plaintiffs: Sequence[str], defendants: Sequence[str], case_no: str, title: str, judge: str | None = None, extra_right: Sequence[str] = (), plaintiff_label: str = "Plaintiff", defendant_label: str = "Defendant", vs_text: str = "v.", style: str | None = None) -> None:
        """Case caption. style="us" → two-column caption (parties left, case number + title right);
        style="india" → centred Indian cause title. Auto-detected from the court name when omitted."""
        if style is None:
            style = "india" if self._INDIA_COURT.search(court) else "us"
        if style == "india":
            return self.cause_title(
                court=court, petitioners=plaintiffs, respondents=defendants, case_no=case_no, title=title,
                petitioner_label=petitioner_label_default(plaintiff_label, "Petitioner"),
                respondent_label=petitioner_label_default(defendant_label, "Respondent"),
                extra_lines=extra_right,
            )
        for line in court.split("\n"):
            self._p(line.strip().upper(), align="center", bold=True, spacing=1.0)
        self._p("", spacing=1.0)
        table = self.doc.add_table(rows=1, cols=2)
        table.alignment = WD_TABLE_ALIGNMENT.CENTER
        table.autofit = False
        left, right = table.rows[0].cells
        left.width = Inches(3.4)
        right.width = Inches(3.1)
        # borders: right edge of left cell, bottom of left cell
        self._set_cell_borders(left, right_border=True, bottom_border=True)
        self._set_cell_borders(right, bottom_border=False)

        def cell_par(cell, text, *, bold=False, align="left", first=False):
            p = cell.paragraphs[0] if first else cell.add_paragraph()
            p.paragraph_format.line_spacing = 1.0
            p.paragraph_format.alignment = _ALIGN[align]
            if text:
                r = p.add_run(text); r.bold = bold or None
            return p

        first = True
        for i, name in enumerate(plaintiffs):
            cell_par(left, name.upper() + ("," if i < len(plaintiffs) - 1 else ","), first=first); first = False
        pl = plaintiff_label + ("s" if len(plaintiffs) > 1 and not plaintiff_label.endswith("s") else "")
        cell_par(left, f"\t\t{pl},")
        cell_par(left, "")
        cell_par(left, f"\t{vs_text}")
        cell_par(left, "")
        for i, name in enumerate(defendants):
            cell_par(left, name.upper() + ",")
        dl = defendant_label + ("s" if len(defendants) > 1 and not defendant_label.endswith("s") else "")
        cell_par(left, f"\t\t{dl}.")
        cell_par(left, "")

        cell_par(right, f"Case No. {case_no}", first=True)
        if judge:
            cell_par(right, f"Judge: {judge}")
        cell_par(right, "")
        cell_par(right, title.upper(), bold=True)
        for line in extra_right:
            cell_par(right, line)
        self._p("", spacing=1.0)

    @staticmethod
    def _set_cell_borders(cell, *, right_border: bool = False, bottom_border: bool = False) -> None:
        tcpr = cell._tc.get_or_add_tcPr()
        borders = OxmlElement("w:tcBorders")
        for edge in ("top", "left", "bottom", "right"):
            el = OxmlElement(f"w:{edge}")
            on = (edge == "right" and right_border) or (edge == "bottom" and bottom_border)
            el.set(qn("w:val"), "single" if on else "nil")
            if on:
                el.set(qn("w:sz"), "8"); el.set(qn("w:space"), "0"); el.set(qn("w:color"), "000000")
            borders.append(el)
        tcpr.append(borders)

    # ---------------------------------------------------------------- tables
    def table(self, rows: Sequence[Sequence[str]], *, header: bool = True, col_widths_in: Sequence[float] | None = None, style: str = "Table Grid", font_size: float | None = None) -> None:
        if not rows:
            return
        ncols = max(len(r) for r in rows)
        t = self.doc.add_table(rows=0, cols=ncols)
        try:
            t.style = self.doc.styles[style]
        except KeyError:
            pass
        t.alignment = WD_TABLE_ALIGNMENT.CENTER
        if col_widths_in:
            t.autofit = False
            for ci, w in enumerate(col_widths_in[:ncols]):
                t.columns[ci].width = Inches(w)
        for ri, row in enumerate(rows):
            cells = t.add_row().cells
            for ci in range(ncols):
                txt = row[ci] if ci < len(row) else ""
                p = cells[ci].paragraphs[0]
                p.paragraph_format.line_spacing = 1.0
                r = p.add_run(str(txt))
                if header and ri == 0:
                    r.bold = True
                if font_size:
                    r.font.size = Pt(font_size)
                if col_widths_in and ci < len(col_widths_in):
                    cells[ci].width = Inches(col_widths_in[ci])
        self._p("", spacing=1.0)

    # ------------------------------------------------------------- footnotes
    def footnote(self, body_text: str, note_text: str, *, indent: bool = True, justify: bool | None = None) -> None:
        """Add a body paragraph ending in a real Word footnote reference."""
        j = self.justify if justify is None else justify
        p = self._p(align="justify" if j else "left", indent=indent)
        self._add_rich_runs(p, body_text)
        self.footnote_here(p, note_text)

    def footnote_here(self, paragraph, note_text: str) -> None:
        """Append a footnote reference to an existing paragraph."""
        fid = len(self._footnotes) + 1
        self._footnotes.append((fid, note_text))
        run = paragraph.add_run()
        rpr = run._r.get_or_add_rPr()
        va = OxmlElement("w:vertAlign"); va.set(qn("w:val"), "superscript")
        rpr.append(va)
        ref = OxmlElement("w:footnoteReference"); ref.set(qn("w:id"), str(fid))
        run._r.append(ref)

    def _write_footnotes_part(self) -> None:
        if not self._footnotes:
            return
        notes = []
        for fid, text in self._footnotes:
            notes.append(
                f'<w:footnote w:id="{fid}"><w:p><w:pPr><w:spacing w:after="60" w:line="240" w:lineRule="auto"/><w:jc w:val="both"/></w:pPr>'
                f'<w:r><w:rPr><w:rFonts w:ascii="{self.font}" w:hAnsi="{self.font}"/><w:sz w:val="20"/><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteRef/></w:r>'
                f'<w:r><w:rPr><w:rFonts w:ascii="{self.font}" w:hAnsi="{self.font}"/><w:sz w:val="20"/></w:rPr><w:t xml:space="preserve"> {_xml_escape(text)}</w:t></w:r></w:p></w:footnote>'
            )
        xml = (
            f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            f'<w:footnotes {nsdecls("w", "r")}>'
            '<w:footnote w:type="separator" w:id="-1"><w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:separator/></w:r></w:p></w:footnote>'
            '<w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>'
            + "".join(notes)
            + "</w:footnotes>"
        )
        part = Part(PackURI("/word/footnotes.xml"), _FOOTNOTES_CT, xml.encode("utf-8"), self.doc.part.package)
        self.doc.part.relate_to(part, RT.FOOTNOTES)
        # settings: declare the separator footnotes (what Word itself writes)
        settings = self.doc.settings.element
        if settings.find(qn("w:footnotePr")) is None:
            fpr = parse_xml(f'<w:footnotePr {nsdecls("w")}><w:footnote w:id="-1"/><w:footnote w:id="0"/></w:footnotePr>')
            self._insert_setting(settings, fpr)

    # --------------------------------------------------------- page furniture
    def header_footer(self, *, header_text: str | None = None, footer_text: str | None = None, page_numbers: bool = True, page_number_format: str = "{page}") -> None:
        """Header/footer text and centered page numbers. Use '{page} of {pages}' for 'x of y'."""
        for section in self.doc.sections:
            if header_text:
                hp = section.header.paragraphs[0]
                hp.text = header_text
                hp.alignment = WD_ALIGN_PARAGRAPH.RIGHT
                for r in hp.runs:
                    r.font.size = Pt(max(8, self.size - 2))
            fp = section.footer.paragraphs[0]
            fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
            if footer_text:
                r = fp.add_run(footer_text + ("   " if page_numbers else ""))
                r.font.size = Pt(max(8, self.size - 2))
            if page_numbers:
                parts = re.split(r"(\{page\}|\{pages\})", page_number_format)
                for part in parts:
                    if part == "{page}":
                        self._add_field(fp, "PAGE")
                    elif part == "{pages}":
                        self._add_field(fp, "NUMPAGES")
                    elif part:
                        fp.add_run(part)

    @staticmethod
    def _add_field(paragraph, instr: str) -> None:
        run = paragraph.add_run()
        for kind in ("begin", None, "separate", "end"):
            if kind is None:
                it = OxmlElement("w:instrText"); it.set(qn("xml:space"), "preserve"); it.text = f" {instr} "
                run._r.append(it)
                continue
            fc = OxmlElement("w:fldChar"); fc.set(qn("w:fldCharType"), kind)
            run._r.append(fc)
            if kind == "separate":
                t = OxmlElement("w:t"); t.text = "1"
                run._r.append(t)

    def toc(self, title: str = "TABLE OF CONTENTS", levels: str = "1-3") -> None:
        """Insert a Table of Contents field. Word fills it on open (F9 / update fields)."""
        self._p(title, style="Heading 1")
        p = self._p("", spacing=1.0)
        run = p.add_run()
        fc = OxmlElement("w:fldChar"); fc.set(qn("w:fldCharType"), "begin"); fc.set(qn("w:dirty"), "true")
        run._r.append(fc)
        it = OxmlElement("w:instrText"); it.set(qn("xml:space"), "preserve"); it.text = f' TOC \\o "{levels}" \\h \\z \\u '
        run._r.append(it)
        fc2 = OxmlElement("w:fldChar"); fc2.set(qn("w:fldCharType"), "separate")
        run._r.append(fc2)
        t = OxmlElement("w:t"); t.text = "[Right-click and choose Update Field to build the table of contents.]"
        run._r.append(t)
        fc3 = OxmlElement("w:fldChar"); fc3.set(qn("w:fldCharType"), "end")
        run._r.append(fc3)
        # ask Word to update fields on open so the TOC populates automatically
        settings = self.doc.settings.element
        if settings.find(qn("w:updateFields")) is None:
            uf = parse_xml(f'<w:updateFields {nsdecls("w")} w:val="true"/>')
            self._insert_setting(settings, uf)
        self.page_break()

    # Settings children have a fixed schema order; Word rejects files that break
    # it. Insert our few additions before the first "late" element we know of.
    _SETTINGS_LATE = ("w:endnotePr", "w:compat", "w:docVars", "w:rsids", "m:mathPr", "w:attachedSchema",
                      "w:themeFontLang", "w:clrSchemeMapping", "w:doNotIncludeSubdocsInStats", "w:doNotAutoCompressPictures",
                      "w:forceUpgrade", "w:captions", "w:readModeInkLockDown", "w:smartTagType", "sl:schemaLibrary",
                      "w:shapeDefaults", "w:doNotEmbedSmartTags", "w:decimalSymbol", "w:listSeparator")

    @classmethod
    def _insert_setting(cls, settings, el) -> None:
        tag = el.tag
        # updateFields comes after footnotePr/endnotePr but before compat
        late = cls._SETTINGS_LATE
        if tag == qn("w:footnotePr"):
            late = ("w:updateFields",) + late
        for name in late:
            try:
                target = settings.find(qn(name))
            except Exception:
                target = None
            if target is not None:
                target.addprevious(el)
                return
        settings.append(el)

    def line_numbering(self, *, start: int = 1, count_by: int = 1, restart_each_page: bool = True, distance_in: float = 0.25) -> None:
        """Pleading-paper line numbers in the left margin (e.g. California state courts)."""
        for section in self.doc.sections:
            sectpr = section._sectPr
            existing = sectpr.find(qn("w:lnNumType"))
            if existing is not None:
                sectpr.remove(existing)
            ln = OxmlElement("w:lnNumType")
            ln.set(qn("w:countBy"), str(count_by))
            ln.set(qn("w:start"), str(start))
            ln.set(qn("w:distance"), str(int(distance_in * 1440)))
            ln.set(qn("w:restart"), "newPage" if restart_each_page else "continuous")
            # lnNumType must come before pgNumType/cols in sectPr ordering; insert after pgMar if present
            pgmar = sectpr.find(qn("w:pgMar"))
            if pgmar is not None:
                pgmar.addnext(ln)
            else:
                sectpr.append(ln)

    # ------------------------------------------------------- closing sections
    def signature_block(self, *, name: str, title: str | None = None, firm: str | None = None, address_lines: Sequence[str] = (), email: str | None = None, phone: str | None = None, role_line: str | None = None, date_line: bool = True, dated_text: str | None = None, docusign_anchor: str | None = None, docusign_date_anchor: str | None = None, left_indent_in: float = 3.25, keep_together: bool = True) -> None:
        """A signature block. DocuSign anchors, if given, are placed as white 2pt text at the line."""
        self._p("", spacing=1.0)
        if dated_text:
            self._p(dated_text, spacing=1.0, align="left")
            self._p("", spacing=1.0)
        if firm:
            self._p("Respectfully submitted," if role_line and "Attorney" in role_line else "", spacing=1.0, left_indent_in=left_indent_in)
            self._p("", spacing=1.0)
            self._p(firm.upper(), spacing=1.0, left_indent_in=left_indent_in, bold=True)
            self._p("", spacing=1.0)
        sig = self._p("", spacing=1.0, left_indent_in=left_indent_in)
        r = sig.add_run("By: ")
        if docusign_anchor:
            self._hidden_anchor(sig, docusign_anchor)
        sig.add_run("_" * 30)
        self._p(f"{name}" + (f", {title}" if title else ""), spacing=1.0, left_indent_in=left_indent_in)
        for line in address_lines:
            self._p(line, spacing=1.0, left_indent_in=left_indent_in)
        if phone:
            self._p(f"Tel: {phone}", spacing=1.0, left_indent_in=left_indent_in)
        if email:
            self._p(f"Email: {email}", spacing=1.0, left_indent_in=left_indent_in)
        if role_line:
            self._p(role_line, spacing=1.0, left_indent_in=left_indent_in, italic=True)
        if date_line:
            d = self._p("", spacing=1.0, left_indent_in=left_indent_in)
            d.add_run("Date: ")
            if docusign_date_anchor:
                self._hidden_anchor(d, docusign_date_anchor)
            d.add_run("_" * 20)
        if keep_together:
            # keep the block's paragraphs together on one page
            for p in self.doc.paragraphs[-(8 + len(address_lines)):]:
                p.paragraph_format.keep_with_next = True
        self._p("", spacing=1.0)

    @staticmethod
    def _hidden_anchor(paragraph, anchor: str) -> None:
        """DocuSign anchor: plain machine-readable text, white, 2pt (never Word hidden text)."""
        r = paragraph.add_run(anchor)
        r.font.size = Pt(2)
        r.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)

    def certificate_of_service(self, *, method: str, served_on: Sequence[str], date: str, signer: str, title: str = "CERTIFICATE OF SERVICE", document_description: str = "the foregoing document") -> None:
        self.page_break()
        self.heading(title, 1)
        self.para(
            f"I hereby certify that on {date}, I caused a true and correct copy of {document_description} to be served by {method} on the following:"
        )
        for s in served_on:
            self._p(s, spacing=1.0, left_indent_in=1.0)
        self._p("", spacing=1.0)
        self.para("I declare under penalty of perjury that the foregoing is true and correct.")
        self.signature_block(name=signer, date_line=True, keep_together=True)

    def exhibit_list(self, exhibits: Sequence[tuple[str, str]], title: str = "INDEX OF EXHIBITS") -> None:
        self.page_break()
        self.heading(title, 1)
        self.table([["Exhibit", "Description"], *[[f"Exhibit {a}", b] for a, b in exhibits]], header=True, col_widths_in=[1.2, 5.3])

    def verification(self, *, declarant: str, text: str | None = None, state: str | None = None) -> None:
        self.heading("VERIFICATION", 1)
        body = text or (
            f"I, {declarant}, declare under penalty of perjury under the laws of "
            f"{state or self.placeholder('STATE')} that I have read the foregoing and that the facts stated therein are true and correct to the best of my knowledge."
        )
        self.para(body)
        self.signature_block(name=declarant)

    # ------------------------------------------------------------------ save
    def save(self, path: str) -> str:
        self._write_footnotes_part()
        self.doc.save(path)
        return path


def _demo(path: str = "legal_docx_demo.docx") -> str:  # pragma: no cover - manual check
    d = LegalDoc(line_spacing=2.0)
    d.caption(court="SUPERIOR COURT OF THE STATE OF CALIFORNIA\nCOUNTY OF LOS ANGELES", plaintiffs=["Jane Doe"], defendants=["Acme Corp.", "Does 1-10"], case_no="BC123456", title="Defendant's Notice of Motion and Motion to Dismiss", extra_right=["Hearing Date: [DATE]", "Time: [TIME]", "Dept.: [DEPT]"])
    d.line_numbering()
    d.header_footer(footer_text="MOTION TO DISMISS", page_numbers=True)
    d.heading("MEMORANDUM OF POINTS AND AUTHORITIES", 1)
    d.heading("I. INTRODUCTION", 2)
    d.para("Plaintiff's complaint should be dismissed because it fails to allege facts sufficient to state a claim.")
    d.footnote("Courts routinely dismiss such claims.", "See, e.g., [CITATION TO BE VERIFIED].")
    d.heading("II. ARGUMENT", 2)
    d.heading("A. The Complaint Fails to Allege Causation", 3)
    d.numbered("First, the complaint alleges no facts connecting the defendant to the injury.")
    d.numbered("Second, the timeline is internally inconsistent.")
    d.numbered("The alleged injury predates the contract.", level=1)
    d.block_quote("A pleading that offers labels and conclusions will not do.")
    d.table([["Element", "Alleged?", "Where"], ["Duty", "Yes", "¶ 12"], ["Breach", "No", "—"]], col_widths_in=[2, 1.5, 3])
    d.signature_block(name="A. Lawyer", firm="Lawyer LLP", address_lines=["100 Main St.", "Los Angeles, CA 90001"], email="a@lawyer.com", phone="(213) 555-0100", role_line="Attorneys for Defendant Acme Corp.", dated_text="Dated: [DATE]")
    d.certificate_of_service(method="electronic service", served_on=["Counsel for Plaintiff, [NAME], [EMAIL]"], date="[DATE]", signer="A. Lawyer")
    d.exhibit_list([("A", "Contract dated [DATE]"), ("B", "Email chain")])
    return d.save(path)


if __name__ == "__main__":  # pragma: no cover
    import sys
    print("wrote", _demo(sys.argv[1] if len(sys.argv) > 1 else "legal_docx_demo.docx"))
