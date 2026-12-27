"""Read the actual v24 Pdf2d stream. Its broken ToUnicode map loses Cyrillic."""
import json
from pathlib import Path
import re
import sys

import pypdf


def inspect(file):
    doc = pypdf.PdfReader(file)
    if len(doc.pages) != 1:
        raise ValueError("Ожидался один лист")
    page = doc.pages[0]
    size = [round(float(x) * 25.4 / 72, 2) for x in (page.mediabox.width, page.mediabox.height)]
    if page.rotation or any(abs(x - y) > 2 for x, y in zip(size, (420, 297))):
        raise ValueError("Формат отличается от A3")
    stream = page.get_contents().get_data()
    chunks = re.findall(rb"<([0-9a-fA-F]+)>\s*Tj\b", stream)
    text = bytes.fromhex(b"".join(chunks).decode("ascii")).decode("utf-8")
    return dict(pypdf=pypdf.__version__, page_mm=size, glyphs=text)


if __name__ == "__main__":
    print(json.dumps(inspect(Path(sys.argv[1]))))
