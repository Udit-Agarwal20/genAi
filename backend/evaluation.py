from __future__ import annotations

from cross_encoder import rerank_documents

# Replace these examples with questions and distinctive relevant phrases
# that actually appear in your own PDF.
test_dataset = [
    {
        "question": "What is artificial intelligence?",
        "relevant_text": "artificial intelligence",
    },
    {
        "question": "What is machine learning?",
        "relevant_text": "machine learning",
    },
    {
        "question": "What is deep learning?",
        "relevant_text": "deep learning",
    },
]


def evaluate_dataset(dataset: list[dict], k: int = 5, fetch_k: int = 10) -> dict:
    """Run Hit Rate@K retrieval evaluation and return structured per-question results."""
    if not dataset:
        return {
            "k": k,
            "total": 0,
            "hits": 0,
            "score": 0.0,
            "results": [],
        }

    hits = 0
    rows = []
    effective_fetch_k = max(fetch_k, k)

    for item in dataset:
        question = str(item.get("question", "")).strip()
        relevant_text = str(item.get("relevant_text", "")).strip()
        if not question or not relevant_text:
            continue

        needle = relevant_text.casefold()
        reranked = rerank_documents(question, top_k=k, fetch_k=effective_fetch_k)

        matched_pages = sorted(
            {
                int(result["page"])
                for result in reranked
                if needle in result["text"].casefold()
            }
        )
        found = len(matched_pages) > 0
        hits += int(found)
        top_score = round(reranked[0]["rerank_score"], 3) if reranked else None

        rows.append({
            "question": question,
            "relevant_text": relevant_text,
            "found": found,
            "matched_pages": matched_pages,
            "top_score": top_score,
        })

    total = len(rows)
    score = hits / total if total > 0 else 0.0
    return {
        "k": k,
        "total": total,
        "hits": hits,
        "score": score,
        "results": rows,
    }


def hit_rate_at_k(dataset: list[dict], k: int = 5) -> float:
    """Evaluate retrieval quality using Hit Rate@K on reranked chunks."""
    if not dataset:
        print("Test dataset is empty.")
        return 0.0

    report = evaluate_dataset(dataset, k=k)
    for row in report["results"]:
        print(f"Question: {row['question']}")
        print(f"Relevant phrase found in top {k}: {row['found']}\n")

    score = report["score"]
    print("========== HIT RATE EVALUATION ==========")
    print(f"Total questions: {report['total']}")
    print(f"Successful hits: {report['hits']}")
    print(f"Hit Rate@{k}: {score:.2f} ({score * 100:.2f}%)")
    return score


if __name__ == "__main__":
    hit_rate_at_k(test_dataset, k=5)
