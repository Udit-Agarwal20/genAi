from __future__ import annotations

from datetime import datetime, timezone
import json
import os
from pathlib import Path
from threading import Lock

from dotenv import load_dotenv
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from google import genai
from google.genai import types
from pydantic import BaseModel

from chunk_document import create_chunks
from clean_document import clean_document
from cross_encoder import rerank_documents
from evaluation import evaluate_dataset, test_dataset as DEFAULT_EVAL_DATASET
from load_document import DEFAULT_PDF_PATH, load_document
from vector_database import clear_vectors, get_collection_count, store_vectors

load_dotenv()

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:5174",
        "http://127.0.0.1:5174",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

GEMINI_MODELS = [
    "gemini-2.5-flash",
    "gemini-3.6-flash",
    "gemini-flash-lite-latest",
    "gemini-3.8-flash",
]

# Cross-Encoder logits can be negative for valid paraphrased queries; keep a lenient
# floor here and let Gemini enforce strict grounding on the retrieved passages.
MIN_RERANK_SCORE = -5.0
REFUSAL_TEXT = "I don't know. The answer is not in the document."
MAX_PDF_BYTES = 25 * 1024 * 1024

ACTIVE_PDF_PATH = Path("documents/active.pdf")
DOC_META_PATH = Path("data/document_meta.json")
_index_lock = Lock()

TUTOR_SYSTEM_INSTRUCTION = (
    "You are a document-based AI study tutor. "
    "Answer the student's question using ONLY the retrieved document context provided with the question. "
    "Explain clearly in simple English, step by step when helpful, without using outside knowledge or inventing facts. "
    f"If the provided context does not contain the answer, reply exactly:\n{REFUSAL_TEXT}"
)


class ChatMessage(BaseModel):
    sender: str
    text: str


class ChatRequest(BaseModel):
    message: str
    history: list[ChatMessage] = []


class EvalItem(BaseModel):
    question: str
    relevant_text: str


class EvaluateRequest(BaseModel):
    k: int = 5
    items: list[EvalItem] = []


def get_gemini_client() -> genai.Client:
    """Create a Gemini client using the API key from backend/.env."""
    load_dotenv(override=True)
    api_key = (os.getenv("GEMINI_API_KEY") or "").strip()
    if not api_key or api_key == "your_gemini_api_key_here":
        raise HTTPException(
            status_code=500,
            detail="GEMINI_API_KEY is missing. Please add your real key to backend/.env.",
        )
    return genai.Client(api_key=api_key)


def read_document_meta() -> dict | None:
    """Return metadata for the active indexed PDF if vectors exist in ChromaDB."""
    if get_collection_count() == 0:
        return None
    if DOC_META_PATH.exists():
        try:
            return json.loads(DOC_META_PATH.read_text(encoding="utf-8"))
        except Exception:
            pass
    return {
        "filename": "sample.pdf" if DEFAULT_PDF_PATH.exists() else "Indexed PDF",
        "page_count": None,
        "chunk_count": get_collection_count(),
        "indexed_at": None,
    }


def write_document_meta(filename: str, page_count: int, chunk_count: int) -> dict:
    """Persist metadata about the currently indexed PDF."""
    meta = {
        "filename": filename,
        "page_count": page_count,
        "chunk_count": chunk_count,
        "indexed_at": datetime.now(timezone.utc).isoformat(),
    }
    DOC_META_PATH.parent.mkdir(parents=True, exist_ok=True)
    DOC_META_PATH.write_text(json.dumps(meta, indent=2), encoding="utf-8")
    return meta


def index_pdf_file(pdf_path: Path, display_name: str) -> dict:
    """Run load -> clean -> chunk -> embed & store pipeline for a PDF file."""
    with _index_lock:
        pages = load_document(pdf_path)
        cleaned_pages = clean_document(pages)
        chunks = create_chunks(cleaned_pages)
        chunk_count = store_vectors(chunks)
        return write_document_meta(display_name, len(pages), chunk_count)


def ensure_document_indexed() -> dict | None:
    """Ensure ChromaDB has an active document, auto-indexing sample.pdf if present."""
    meta = read_document_meta()
    if meta is not None:
        return meta
    if DEFAULT_PDF_PATH.exists():
        try:
            return index_pdf_file(DEFAULT_PDF_PATH, DEFAULT_PDF_PATH.name)
        except Exception:
            return None
    return None


def build_contents(
    history: list[ChatMessage],
    user_message: str,
    context: str,
) -> list[types.Content]:
    """Convert prior conversation turns and the grounded RAG prompt into Gemini contents."""
    contents = []
    # Keep the last few turns for natural follow-ups without diluting document grounding
    for msg in history[-6:]:
        text = msg.text.strip()
        if not text:
            continue
        role = "model" if msg.sender == "ai" else "user"
        contents.append(
            types.Content(
                role=role,
                parts=[types.Part.from_text(text=text)],
            )
        )

    grounded_turn = (
        f"CONTEXT FROM DOCUMENT:\n{context}\n\n"
        f"QUESTION:\n{user_message}\n\n"
        "ANSWER:"
    )
    contents.append(
        types.Content(
            role="user",
            parts=[types.Part.from_text(text=grounded_turn)],
        )
    )
    return contents


@app.get("/")
def read_root():
    return {"message": "AI Tutor RAG Backend is running!"}


@app.get("/documents")
def get_documents():
    """Return active indexed document details and whether documents/sample.pdf is available."""
    meta = ensure_document_indexed()
    return {
        "document": meta,
        "has_sample_pdf": DEFAULT_PDF_PATH.exists(),
    }


@app.post("/documents/upload")
async def upload_document(file: UploadFile = File(...)):
    """Upload a PDF from the UI and index it into ChromaDB."""
    raw_name = Path(file.filename or "document.pdf").name
    if not raw_name.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Please upload a valid .pdf file.")

    contents = await file.read()
    if not contents:
        raise HTTPException(status_code=400, detail="The uploaded PDF file is empty.")
    if len(contents) > MAX_PDF_BYTES:
        raise HTTPException(
            status_code=400,
            detail="PDF is too large. Please upload a file under 25 MB.",
        )
    if not contents.lstrip().startswith(b"%PDF-"):
        raise HTTPException(status_code=400, detail="The file does not appear to be a valid PDF.")

    ACTIVE_PDF_PATH.parent.mkdir(parents=True, exist_ok=True)
    ACTIVE_PDF_PATH.write_bytes(contents)

    try:
        meta = index_pdf_file(ACTIVE_PDF_PATH, raw_name)
    except ValueError as err:
        ACTIVE_PDF_PATH.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail=str(err)) from err
    except Exception as err:
        ACTIVE_PDF_PATH.unlink(missing_ok=True)
        raise HTTPException(
            status_code=500,
            detail=f"Failed to index PDF: {err}",
        ) from err

    return {"document": meta}


@app.post("/documents/index-sample")
def index_sample_document():
    """Index backend/documents/sample.pdf into ChromaDB."""
    if not DEFAULT_PDF_PATH.exists():
        raise HTTPException(
            status_code=404,
            detail="backend/documents/sample.pdf was not found.",
        )
    try:
        meta = index_pdf_file(DEFAULT_PDF_PATH, DEFAULT_PDF_PATH.name)
    except ValueError as err:
        raise HTTPException(status_code=400, detail=str(err)) from err
    return {"document": meta}


@app.delete("/documents")
def delete_documents():
    """Clear the active indexed document from ChromaDB."""
    with _index_lock:
        clear_vectors()
        DOC_META_PATH.unlink(missing_ok=True)
        ACTIVE_PDF_PATH.unlink(missing_ok=True)
    return {"document": None, "has_sample_pdf": DEFAULT_PDF_PATH.exists()}


@app.post("/evaluate")
def evaluate_retrieval(request: EvaluateRequest):
    """Run Hit Rate@K retrieval evaluation against the active indexed PDF."""
    doc_meta = ensure_document_indexed()
    if doc_meta is None:
        raise HTTPException(
            status_code=400,
            detail="No PDF document is indexed yet. Upload a PDF first to run evaluation.",
        )

    k = max(1, min(request.k, 15))
    dataset = [
        {"question": item.question.strip(), "relevant_text": item.relevant_text.strip()}
        for item in request.items
        if item.question.strip() and item.relevant_text.strip()
    ]
    if not dataset:
        if request.items:
            raise HTTPException(
                status_code=400,
                detail="Provide at least one question and expected phrase.",
            )
        dataset = DEFAULT_EVAL_DATASET

    report = evaluate_dataset(dataset, k=k)
    return {
        **report,
        "document": doc_meta,
    }


@app.post("/chat")
def chat(request: ChatRequest):
    user_message = request.message.strip()
    if not user_message:
        raise HTTPException(status_code=400, detail="Message cannot be empty.")

    doc_meta = ensure_document_indexed()
    if doc_meta is None:
        raise HTTPException(
            status_code=400,
            detail="No PDF document is indexed yet. Upload a PDF above to ask questions about it.",
        )

    documents = rerank_documents(user_message, top_k=5, fetch_k=10)
    if not documents or documents[0]["rerank_score"] < MIN_RERANK_SCORE:
        return {
            "reply": REFUSAL_TEXT,
            "sources": [],
            "document": doc_meta,
        }

    context = "\n\n".join(
        f"[Page {doc['page']}] {doc['text']}" for doc in documents
    )
    sources = [
        {
            "id": doc["id"],
            "page": doc["page"],
            "score": round(doc["rerank_score"], 3),
            "excerpt": doc["text"],
        }
        for doc in documents
    ]

    client = get_gemini_client()
    contents = build_contents(request.history, user_message, context)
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
            reply_text = (response.text or "").strip() or "Sorry, I could not generate a response."
            is_refusal = reply_text.strip() == REFUSAL_TEXT
            return {
                "reply": reply_text,
                "sources": [] if is_refusal else sources,
                "document": doc_meta,
            }
        except Exception as error:
            last_error = error
            error_str = str(error)
            if any(code in error_str for code in ("503", "429", "404")):
                continue
            raise HTTPException(
                status_code=500,
                detail=f"Failed to get response from Gemini: {error_str}",
            )

    raise HTTPException(
        status_code=503,
        detail=f"Gemini models are temporarily busy. Please try again in a moment. ({last_error})",
    )
