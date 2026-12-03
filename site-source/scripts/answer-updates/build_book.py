"""يعيد بناء كتاب الأجوبة المفهرس من ملف البيانات نفسه الذي يستعمله الموقع."""
from argparse import ArgumentParser
from collections import defaultdict
from datetime import date
from functools import lru_cache
import json
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory

from docx import Document
from docx.enum.style import WD_STYLE_TYPE
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.shared import Pt
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from PIL import ImageFont, features

SCRIPTS = Path(__file__).resolve().parent
CATEGORIES = (
    ("fiqh", "الأجوبة الفقهية"),
    ("political", "الأجوبة السياسية"),
    ("thought", "الأجوبة الفكرية"),
    ("misc", "الأجوبة المتفرقة"),
)
ARABIC_DIGITS = str.maketrans("0123456789", "٠١٢٣٤٥٦٧٨٩")
INVALID_XML = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]")


def element(tag, **attributes):
    node = OxmlElement(f"w:{tag}")
    for key, value in attributes.items():
        node.set(qn(f"w:{key}"), str(value))
    return node


def style_run(run, size, *, bold=False, color=None, rtl=True):
    props = run._r.get_or_add_rPr()
    if bold:
        props.append(element("b", val=1))
        props.append(element("bCs", val=1))
    if color:
        props.append(element("color", val=color))
    props.append(element("sz", val=size))
    props.append(element("szCs", val=size))
    props.append(element("rtl", val=int(rtl)))


@lru_cache(maxsize=2)
def index_font(bold):
    name = "Tajawal-Bold.ttf" if bold else "Tajawal-Regular.ttf"
    return ImageFont.truetype(str(SCRIPTS / name), size=92)


def width_at(text, half_points, *, bold=False):
    options = {"direction": "rtl"} if features.check_feature("raqm") else {}
    return index_font(bold).getlength(text, **options) * half_points / 184


def add_index_entry(doc, answer, number, anchor, line_width):
    paragraph = doc.add_paragraph(style="Index Entry")
    counter = str(number).translate(ARABIC_DIGITS) + ".\u00a0"
    title = " ".join(answer["title"].split())
    day = answer["date"]
    space = width_at(counter, 23, bold=True) + width_at(day, 18) + 20
    available = max(1, line_width - space)
    size = min(23, max(2, int(23 * available / max(1, width_at(title, 23)))))

    style_run(paragraph.add_run(counter), 23, bold=True, color="273746")
    hyperlink = element("hyperlink", anchor=anchor)
    run = paragraph.add_run(title)
    style_run(run, size, color="24394A")
    hyperlink.append(run._r)
    paragraph._p.append(hyperlink)
    style_run(paragraph.add_run("\u200f\u2002\u200f"), size)
    day = "\u200e" + day.replace("-", "\u2060-\u2060") + "\u200e"
    style_run(paragraph.add_run(day), 18, color="616972", rtl=False)


def add_answer(doc, answer, index, anchor):
    heading = doc.add_paragraph(style="Heading 1")
    heading.paragraph_format.keep_with_next = True
    if index == 1:
        heading.paragraph_format.page_break_before = True
    else:
        border = element("pBdr")
        border.append(element("top", val="single", sz=5, space=9, color="9CA9B2"))
        heading._p.get_or_add_pPr().insert_element_before(border, "w:spacing", "w:jc")
    heading._p.append(element("bookmarkStart", id=index, name=anchor))
    heading.add_run(answer["title"])
    heading._p.append(element("bookmarkEnd", id=index))

    published = doc.add_paragraph(answer["date"], style="Answer Date")
    published.paragraph_format.keep_with_next = True
    for source_line in answer["body"].strip("\r\n").splitlines():
        # Split first so form feeds and other source line breaks survive XML cleanup.
        line = INVALID_XML.sub("", source_line)
        doc.add_paragraph(line, style="Normal" if line.strip() else "Source Blank")


def set_arabic_fonts(style, name, *, bold=False):
    style.font.name = name
    style.font.bold = bold
    properties = style._element.get_or_add_rPr()
    fonts = properties.rFonts
    fonts.set(qn("w:cs"), name)
    properties.append(element("szCs", val=round(style.font.size.pt * 2)))
    properties.append(element("bCs", val=int(bold)))


def format_style(style, size, *, alignment, bold=False, line_spacing=1.5, after=5):
    style.font.size = Pt(size)
    set_arabic_fonts(style, "Tajawal", bold=bold)
    style.paragraph_format.alignment = alignment
    style.paragraph_format.line_spacing = line_spacing
    style.paragraph_format.space_after = Pt(after)
    style._element.get_or_add_pPr().append(element("bidi", val=1))


def book_layout():
    # يُنشأ الغلاف والفهرس والرأس والتذييل من عناصر Word القياسية.
    doc = Document()
    doc.core_properties.title = "أجوبة الأمير العالم"
    section = doc.sections[0]
    section.page_width, section.page_height = Pt(612), Pt(792)
    section.left_margin = section.right_margin = Pt(67)
    section.top_margin, section.bottom_margin = Pt(74), Pt(45)
    section.header_distance, section.footer_distance = Pt(25), Pt(27)
    section.different_first_page_header_footer = True

    justify = WD_ALIGN_PARAGRAPH.JUSTIFY
    center = WD_ALIGN_PARAGRAPH.CENTER
    right = WD_ALIGN_PARAGRAPH.RIGHT
    format_style(doc.styles["Normal"], 13, alignment=justify, line_spacing=1.18, after=0)
    format_style(doc.styles["Heading 1"], 16, alignment=center, bold=True, after=5)
    format_style(doc.styles["Heading 2"], 17, alignment=right, bold=True, after=6)
    for name, size, alignment, bold, spacing, after in (
        ("Index Entry", 11.5, right, False, 1.13, 3),
        ("Answer Date", 11, center, True, 1.2, 10),
        ("Source Blank", 8, justify, False, 1.05, 0),
    ):
        style = doc.styles.add_style(name, WD_STYLE_TYPE.PARAGRAPH)
        format_style(style, size, alignment=alignment, bold=bold, line_spacing=spacing, after=after)
    doc.styles["Index Entry"].paragraph_format.keep_together = True

    title = doc.add_paragraph()
    title.alignment = center
    title.paragraph_format.space_before = Pt(192)
    style_run(title.add_run("أجوبة الأمير العالم"), 74, bold=True, color="273B30")
    subtitle = doc.add_paragraph()
    subtitle.alignment = center
    style_run(subtitle.add_run("عطاء بن خليل أبو الرشتة"), 42, bold=False, color="273B30")
    style_run(subtitle.add_run(" حفظه الله"), 30, color="58634F")
    doc.add_page_break()

    heading = doc.add_paragraph("فهرس الأجوبة", style="Heading 1")
    heading.paragraph_format.keep_with_next = True
    header = section.header.paragraphs[0]
    header.alignment = center
    header.paragraph_format.line_spacing = 1
    style_run(header.add_run("أجوبة الأمير العالم"), 26, bold=True, color="344638")
    header.add_run().add_break()
    style_run(header.add_run("عطاء بن خليل أبو الرشتة"), 21, color="344638")
    style_run(header.add_run(" حفظه الله"), 16, color="58634F")
    footer = section.footer.paragraphs[0]
    footer.alignment = center
    field = element("fldSimple", instr="PAGE")
    footer._p.append(field)
    return doc


def build_document(data_path, docx_path):
    answers = json.loads(data_path.read_text(encoding='utf-8'))
    if not answers:
        raise ValueError("The answers dataset is empty")
    for answer in answers:
        date.fromisoformat(answer["date"])
        answer["title"] = INVALID_XML.sub("", answer["title"])
        if not answer["title"].strip() or not INVALID_XML.sub("", answer["body"]).strip():
            raise ValueError(f"Answer {answer['id']} is missing its title or text")

    answers.sort(key=lambda answer: answer["date"], reverse=True)
    doc = book_layout()
    section = doc.sections[0]
    line_width = section.page_width.pt - section.left_margin.pt - section.right_margin.pt
    grouped = defaultdict(list)
    categories = dict(CATEGORIES)
    for index, answer in enumerate(answers, 1):
        category = answer.get("category")
        grouped[category if category in categories else "misc"].append((f"answer_{index}", answer))
    for category, label in CATEGORIES:
        if not grouped[category]:
            continue
        heading = doc.add_paragraph(label, style="Heading 2")
        heading.paragraph_format.keep_with_next = True
        for number, (anchor, answer) in enumerate(grouped[category], 1):
            add_index_entry(doc, answer, number, anchor, line_width)
    for index, answer in enumerate(answers, 1):
        add_answer(doc, answer, index, f"answer_{index}")
    doc.save(docx_path)
    return len(answers)


def build_book(data_path, output):
    with TemporaryDirectory(prefix=".answer-book-", dir=output.parent) as workspace:
        directory = Path(workspace)
        source = directory / "Ajwibat-Al-Amir.docx"
        count = build_document(data_path, source)
        subprocess.run(
            ["soffice", f"-env:UserInstallation={(directory / 'profile').as_uri()}",
             "--headless", "--convert-to",
             'pdf:writer_pdf_Export:{"UseTaggedPDF":{"type":"boolean","value":"false"}}',
             "--outdir", str(directory), str(source)],
            check=True,
            timeout=960,
        )
        rendered = source.with_suffix(".pdf")
        with rendered.open("rb") as stream:
            if stream.read(5) != b"%PDF-":
                raise ValueError("LibreOffice did not create a valid PDF")
            stream.seek(-16, 2)
            if not stream.read().strip().endswith(b"%%EOF"):
                raise ValueError("LibreOffice produced an incomplete PDF")
        rendered.replace(output)
        print(f"Generated the book from {count} complete answers.")


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, required=True)
    parser.add_argument("--output", type=Path, default=Path("Ajwibat-Al-Amir.pdf"))
    arguments = parser.parse_args()
    build_book(arguments.data.resolve(), arguments.output.resolve())
