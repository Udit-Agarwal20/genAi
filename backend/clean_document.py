from pathlib import Path
import json
import re

INPUT_PATH = Path("data/pages.json")
OUTPUT_PATH = Path("data/cleaned.json")


def clean_text(text: str) -> str:
    """Replace control characters and collapse repeated whitespace."""
    text = re.sub(r"[\x00-\x08\x0b-\x1f\x7f]", " ", text)
    text = re.sub(r"\s+", " ", text)
    return text.strip()


def clean_document(pages: list[dict] | None = None) -> list[dict]:
    """Clean extracted PDF pages and persist to data/cleaned.json."""
    if pages is None:
        if not INPUT_PATH.exists():
            raise FileNotFoundError("Run load_document.py first.")
        pages = json.loads(INPUT_PATH.read_text(encoding="utf-8"))

    cleaned_pages = [
        {"page": page["page"], "text": clean_text(page["text"])}
        for page in pages
    ]

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_PATH.write_text(
        json.dumps(cleaned_pages, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    return cleaned_pages


if __name__ == "__main__":
    cleaned = clean_document()
    print(f"Cleaned {len(cleaned)} pages. Saved to {OUTPUT_PATH}.")

