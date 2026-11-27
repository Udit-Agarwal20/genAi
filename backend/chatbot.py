from __future__ import annotations

import argparse
import os
from pathlib import Path
import sys

from dotenv import load_dotenv
from google import genai
from google.genai import types

from chunk_document import create_chunks
from clean_document import clean_document
from cross_encoder import rerank_documents
from load_document import DEFAULT_PDF_PATH, load_document
from vector_database import get_collection_count, store_vectors

load_dotenv()

GEMINI_MODELS = [
    "gemini-2.5-flash",
    "gemini-3.6-flash",
    "gemini-flash-lite-latest",
    "gemini-3.8-flash",
]
MIN_RERANK_SCORE = -5.0
REFUSAL_TEXT = "I don't know. The answer is not in the document."

TUTOR_SYSTEM_INSTRUCTION = (
    "You are a document-based AI study tutor. "
    "Answer the student's question using ONLY the retrieved document context provided with the question. "
    "Explain clearly in simple English, step by step when helpful, without using outside knowledge or inventing facts. "
    f"If the provided context does not contain the answer, reply exactly:\n{REFUSAL_TEXT}"
)


def get_client() -> genai.Client:
    load_dotenv(override=True)
    api_key = (os.getenv("GEMINI_API_KEY") or "").strip()
    if not api_key or api_key == "your_gemini_api_key_here":
        raise ValueError(
            "GEMINI_API_KEY is missing. Copy .env.example to .env and add your real key."
        )
    return genai.Client(api_key=api_key)


def index_pdf(pdf_path: Path) -> int:
    pages = load_document(pdf_path)
    cleaned = clean_document(pages)
    chunks = create_chunks(cleaned)
    count = store_vectors(chunks)
    print(f"Indexed {pdf_path} ({len(pages)} pages, {count} chunks).")
    return count


def ask_question(
    client: genai.Client,
    question: str,
    history: list[dict] | None = None,
    top_k: int = 5,
) -> tuple[str, list[int]]:
    documents = rerank_documents(question, top_k=top_k, fetch_k=max(10, top_k * 2))
    if not documents or documents[0]["rerank_score"] < MIN_RERANK_SCORE:
        return REFUSAL_TEXT, []

    context = "\n\n".join(
        f"[Page {doc['page']}] {doc['text']}" for doc in documents
    )
    pages = sorted({int(doc["page"]) for doc in documents})

    contents = []
    for msg in (history or [])[-6:]:
        role = "model" if msg["sender"] == "ai" else "user"
        contents.append(
            types.Content(role=role, parts=[types.Part.from_text(text=msg["text"])])
        )

    grounded_prompt = (
        f"CONTEXT FROM DOCUMENT:\n{context}\n\n"
        f"QUESTION:\n{question}\n\n"
        "ANSWER:"
    )
    contents.append(
        types.Content(role="user", parts=[types.Part.from_text(text=grounded_prompt)])
    )

    last_error = None
    for model_name in GEMINI_MODELS:
        try:
            response = client.models.generate_content(
                model=model_name,
                contents=contents,
                config=types.GenerateContentConfig(
                    system_instruction=TUTOR_SYSTEM_INSTRUCTION,
                ),
            )
            answer = (response.text or "").strip() or "No text response was returned."
            if answer == REFUSAL_TEXT:
                return answer, []
            return answer, pages
        except Exception as err:
            last_error = err
            if any(code in str(err) for code in ("503", "429", "404")):
                continue
            raise

    raise RuntimeError(f"All Gemini models failed or were busy: {last_error}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Terminal PDF RAG Study Tutor")
    parser.add_argument("question", nargs="*", help="Optional single question to ask")
    parser.add_argument("--pdf", type=Path, help="Path to a PDF file to index before chatting")
    args = parser.parse_args()

    if args.pdf:
        index_pdf(args.pdf)
    elif get_collection_count() == 0:
        if DEFAULT_PDF_PATH.exists():
            index_pdf(DEFAULT_PDF_PATH)
        else:
            print(
                f"No PDF is indexed yet. Place a PDF at {DEFAULT_PDF_PATH} or run:\n"
                "  python chatbot.py --pdf path/to/your.pdf",
                file=sys.stderr,
            )
            sys.exit(1)

    client = get_client()

    if args.question:
        query = " ".join(args.question).strip()
        answer, pages = ask_question(client, query)
        print(f"\nBot: {answer}")
        if pages:
            print(f"Sources: {', '.join(f'Page {p}' for p in pages)}")
        return

    print("\n===== PDF RAG CHATBOT (TERMINAL) =====")
    print("Type 'clear' to reset history, or 'exit' to quit.\n")

    history: list[dict] = []
    while True:
        try:
            question = input("You: ").strip()
        except (EOFError, KeyboardInterrupt):
            print("\nChatbot closed.")
            break

        if question.lower() in {"exit", "quit"}:
            print("Chatbot closed.")
            break
        if question.lower() == "clear":
            history.clear()
            print("Conversation history cleared.\n")
            continue
        if not question:
            continue

        try:
            answer, pages = ask_question(client, question, history=history)
            print(f"\nBot: {answer}")
            if pages:
                print(f"Sources: {', '.join(f'Page {p}' for p in pages)}")
            history.append({"sender": "user", "text": question})
            history.append({"sender": "ai", "text": answer})
        except Exception as err:
            print(f"\nError: {err}")
        print("\n" + "-" * 55)


if __name__ == "__main__":
    main()

