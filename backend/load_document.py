from pathlib import Path
import json
from pypdf import PdfReader

DEFAULT_PDF_PATH = Path("documents/sample.pdf")
OUTPUT_PATH = Path("data/pages.json")


def load_document(pdf_path: Path = DEFAULT_PDF_PATH) -> list[dict]:
    """Extract selectable text page-by-page from a PDF and persist to data/pages.json."""
    if not pdf_path.exists():
        raise FileNotFoundError(
            f"PDF not found: {pdf_path}. Add your PDF or upload one from the UI."
        )

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    reader = PdfReader(str(pdf_path))

    pages = []
    for page_number, page in enumerate(reader.pages, start=1):
        text = page.extract_text() or ""
        pages.append({"page": page_number, "text": text})

    if not any(item["text"].strip() for item in pages):
        raise ValueError(
            "No selectable text was extracted from this PDF. Scanned/image-only PDFs require OCR first."
        )

    OUTPUT_PATH.write_text(
        json.dumps(pages, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    return pages


if __name__ == "__main__":
    loaded = load_document()
    print(f"Loaded {len(loaded)} pages. Saved to {OUTPUT_PATH}.")

