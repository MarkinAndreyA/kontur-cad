"""Локальный поиск в установленной справке КОМПАС v24 и исходниках SDK."""
import argparse
import html
from pathlib import Path
import re
import sqlite3
import tempfile
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parents[1]
DB = ROOT / "knowledge" / "kompas24.sqlite"
HOME = Path(r"C:\Program Files\ASCON\KOMPAS-3D v24 Home")
ARCHIVES = {
    "help": "Help/KOMPAS_ru-RU.zip",
    "sdk": "SDK/Help/KOMPAS_SDK_ru-RU.zip",
    **{lang: f"SDK/Samples/{lang}.zip" for lang in ("Basic", "C++", "CSharp", "Pascal")},
}
CODE = {".cpp", ".h", ".cs", ".pas", ".vb", ".dpr"}


def plain(fragment):
    return " ".join(html.unescape(re.sub(r"<[^>]*>", "", fragment)).split())


def records(folder):
    for kind, archive in ARCHIVES.items():
        with ZipFile(folder / archive) as z:
            for name in z.namelist():
                ext = Path(name).suffix.lower()
                if ext == ".html":
                    raw = z.read(name).decode("utf-8-sig")
                    title = raw.partition("<title>")[2].partition("</title>")[0]
                    body = raw.partition("<!--ZOOMRESTART-->")[2].partition('<div class="topicfooter">')[0]
                    body = plain(body.replace("</p>", " ").replace("<br", " <br"))
                    if body and title:
                        yield kind, name, plain(title), body
                elif ext in CODE:
                    data = z.read(name)
                    try:
                        code = data.decode("utf-8-sig")
                    except UnicodeDecodeError:
                        code = data.decode("cp1251", errors="replace")
                    if code.strip():
                        yield kind, name, Path(name).name, code


def build(folder):
    DB.parent.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=DB.parent) as tmp:
        target = Path(tmp) / DB.name
        db = sqlite3.connect(target)
        try:
            db.execute("CREATE VIRTUAL TABLE pages USING fts5(src UNINDEXED, file, title, body)")
            db.executemany("INSERT INTO pages VALUES(?,?,?,?)", records(folder))
            counts = dict(db.execute("SELECT src, count(*) FROM pages GROUP BY src"))
            if counts.keys() != ARCHIVES.keys():
                raise ValueError(f"Проверьте формат архивов v24. Прочитано {counts}")
            db.commit()
        finally:
            db.close()
        target.replace(DB)
        print(counts)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--build", action="store_true", help="пересобрать индекс")
    p.add_argument("--home", type=Path, default=HOME)
    p.add_argument("--source", choices=ARCHIVES)
    p.add_argument("query", nargs="*", help="начала слов или имена методов")
    args = p.parse_args()
    if args.build:
        build(args.home)
    if not args.query and args.build:
        return
    terms = re.findall(r"\w+", " ".join(args.query).replace("_", " "))
    if not terms:
        p.error("Укажите поисковые слова")
    if not DB.exists():
        p.error("Сначала выполните команду с --build")
    match = " AND ".join(f'"{term}"*' for term in terms)
    db = sqlite3.connect(DB.as_uri() + "?mode=ro", uri=True)
    try:
        rows = db.execute("""
            SELECT src, file, title, snippet(pages, 3, '', '', '…', 28)
            FROM pages WHERE pages MATCH ? AND (? IS NULL OR src = ?)
            ORDER BY bm25(pages,0,2,8,1) LIMIT 5
        """, (match, args.source, args.source)).fetchall()
        for src, file, title, snippet in rows:
            print(f"[{src}] {title} ({file})\n  {' '.join(snippet.split())[:350]}")
        if not rows:
            print("Совпадений нет. Попробуйте сократить слова до основ.")
    finally:
        db.close()


if __name__ == "__main__":
    main()
