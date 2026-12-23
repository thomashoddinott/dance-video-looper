# /// script
# requires-python = ">=3.10"
# dependencies = ["pymupdf"]
# ///
"""Pull the highlights and comments for one chapter out of the book PDF.

    uv run docs/learning-ddd/annotations.py 1

Reads book/learning-domain-driven-design.pdf and writes book/chNN-annotations.md,
both next to this script. A chapter runs from the page after the previous
chapter ends, so chapter 1 picks up the front matter and a chapter picks up the
part opener before it.
"""

import re
import sys
from pathlib import Path

import pymupdf

BOOK = Path(__file__).parent / "book"
PDF = BOOK / "learning-domain-driven-design.pdf"


def chapter_ends(toc):
    """Last page of each chapter's own outline entry, keyed by chapter number."""
    ends = {}
    for i, (level, title, _) in enumerate(toc):
        found = re.match(r"Chapter (\d+)\.", title)
        if not found:
            continue
        following = (page for lvl, _, page in toc[i + 1 :] if lvl <= level)
        ends[int(found.group(1))] = next(following, None)
    return {n: (page - 1 if page else None) for n, page in ends.items()}


def chapter_pages(doc, chapter):
    ends = chapter_ends(doc.get_toc())
    if chapter not in ends:
        sys.exit(f"No chapter {chapter} in the outline.")
    first = ends[chapter - 1] + 1 if chapter > 1 else 1
    last = ends[chapter] or doc.page_count
    return first, last, next(t for _, t, _ in doc.get_toc() if t.startswith(f"Chapter {chapter}."))


def unwrap(text):
    text = re.sub(r"(\w)‐ (\w)", r"\1\2", text)  # a word split across lines
    text = re.sub(r"(\w)- (\w)", r"\1-\2", text)  # a hyphenated word split across lines
    return text


def highlighted(page, annot):
    words = page.get_text("words")
    vertices = annot.vertices or []
    lines = []
    for i in range(0, len(vertices), 4):
        quad = pymupdf.Quad(vertices[i : i + 4]).rect
        inside = [
            w[4]
            for w in words
            if pymupdf.Rect(w[:4]).intersect(quad).get_area() > 0.5 * pymupdf.Rect(w[:4]).get_area()
        ]
        lines.append(" ".join(inside))
    return unwrap(" ".join(lines))


def entries(doc, first, last):
    for number in range(first, last + 1):
        page = doc[number - 1]
        for annot in sorted(page.annots(), key=lambda a: (a.rect.y0, a.rect.x0)):
            kind = annot.type[1]
            comment = annot.info.get("content", "").strip()
            if kind == "Highlight":
                yield number, highlighted(page, annot), comment
            elif comment:
                yield number, None, comment


def main():
    if len(sys.argv) != 2 or not sys.argv[1].isdigit():
        sys.exit(__doc__)
    chapter = int(sys.argv[1])
    doc = pymupdf.open(PDF)
    first, last, title = chapter_pages(doc, chapter)
    found = list(entries(doc, first, last))

    out = [f"# {title}", "", f"Annotations on PDF pages {first}–{last}: {len(found)}.", ""]
    for number, text, comment in found:
        if text is None:
            out.append(f"- p.{number} — note: {comment}")
            continue
        out.append(f"- p.{number} — “{text}”")
        if comment:
            out.append(f"  - comment: {comment}")

    target = BOOK / f"ch{chapter:02d}-annotations.md"
    target.write_text("\n".join(out) + "\n")
    print(f"{len(found)} annotations → {target}")


if __name__ == "__main__":
    main()
