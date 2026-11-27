from __future__ import annotations

from functools import lru_cache
from sentence_transformers import SentenceTransformer

MODEL_NAME = "sentence-transformers/all-MiniLM-L6-v2"


@lru_cache(maxsize=1)
def get_embedding_model() -> SentenceTransformer:
    """Lazy-load and cache the SentenceTransformer embedding model."""
    return SentenceTransformer(MODEL_NAME)


def create_embeddings(texts: list[str]):
    """Encode a list of texts into normalized embedding vectors."""
    if not texts:
        return []
    model = get_embedding_model()
    return model.encode(
        texts,
        convert_to_numpy=True,
        normalize_embeddings=True,
        show_progress_bar=False,
    )


if __name__ == "__main__":
    sample_vectors = create_embeddings(["What is artificial intelligence?"])
    print("Embedding shape:", sample_vectors.shape)
    print("First 10 values:", sample_vectors[0][:10])

