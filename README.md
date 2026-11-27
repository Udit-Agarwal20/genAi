# AI PDF RAG Tutor

A document-grounded AI study tutor combining a **React + Vite** UI with a **Python + FastAPI** RAG pipeline (`PyPDF`, `SentenceTransformers`, `ChromaDB`, `CrossEncoder` reranking, and the `Google Gemini API`).

## Features
- Upload any text-based PDF directly in the browser (or place a PDF at `backend/documents/sample.pdf`)
- Automatic PDF extraction (`load_document.py`), cleaning (`clean_document.py`), and fixed-character chunking with overlap (`chunk_document.py`)
- Vector embeddings with `sentence-transformers/all-MiniLM-L6-v2` (`embeddings.py`) stored in ChromaDB (`vector_database.py`)
- Cross-Encoder reranking with `cross-encoder/ms-marco-MiniLM-L-6-v2` (`cross_encoder.py`)
- Document-grounded Gemini answers with expandable source page citations
- Persistent local chat history sidebar/drawer and system-adaptive light/dark theme
- Retrieval evaluation via Hit Rate@K (`evaluation.py`)

## Folder Structure
```text
ai-tutor/
  frontend/                # React + Vite user interface
  backend/
    main.py                # FastAPI server + RAG & Gemini endpoints
    load_document.py       # PDF page extraction (PyPDF)
    clean_document.py      # Text normalization
    chunk_document.py      # Fixed-character chunking with overlap
    embeddings.py          # SentenceTransformer embeddings
    vector_database.py     # ChromaDB storage & vector retrieval
    cross_encoder.py       # Cross-Encoder reranking
    evaluation.py          # Hit Rate@K retrieval evaluation
    documents/             # Optional sample.pdf & active uploaded PDF
    requirements.txt
  .gitignore
  README.md
```

## How to Run

### 1. Start the Backend (Terminal 1)
```zsh
cd backend
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --reload
```
Make sure `backend/.env` contains your real `GEMINI_API_KEY`.
The backend runs at `http://127.0.0.1:8000`.

### 2. Start the Frontend (Terminal 2)
```zsh
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173` in your browser.

### 3. Retrieval Evaluation (Optional)
Edit `test_dataset` in `backend/evaluation.py` to match phrases from your PDF, then run:
```zsh
cd backend
source venv/bin/activate
python evaluation.py
```
