import json
from pathlib import Path

import faiss
import numpy as np


class VectorStore:

    def __init__(
        self,
        dimension: int,
        storage_dir: str = "storage",
    ):
        self.dimension = dimension

        self.storage_dir = Path(storage_dir)
        self.storage_dir.mkdir(
            parents=True,
            exist_ok=True,
        )

        self.index_path = (
            self.storage_dir / "faiss.index"
        )

        self.metadata_path = (
            self.storage_dir / "metadata.json"
        )

        self.index = self._load_index()
        self.metadata = self._load_metadata()

    # -------------------------
    # Load
    # -------------------------

    def _load_index(self):

        if self.index_path.exists():
            print("Loading existing FAISS index...")

            return faiss.read_index(
                str(self.index_path)
            )

        print("Creating new FAISS index...")

        return faiss.IndexFlatIP(
            self.dimension
        )

    def _load_metadata(self):

        if self.metadata_path.exists():

            with open(
                self.metadata_path,
                "r",
                encoding="utf-8",
            ) as file:

                return json.load(file)

        return []

    # -------------------------
    # Save
    # -------------------------

    def _save(self):

        faiss.write_index(
            self.index,
            str(self.index_path),
        )

        with open(
            self.metadata_path,
            "w",
            encoding="utf-8",
        ) as file:

            json.dump(
                self.metadata,
                file,
                ensure_ascii=False,
                indent=2,
            )

        print(
            f"Saved {self.index.ntotal} vectors."
        )

    # -------------------------
    # Add
    # -------------------------

    def add(
        self,
        embeddings: list[list[float]],
        metadata: list[dict],
    ):

        vectors = np.array(
            embeddings,
            dtype="float32",
        )

        faiss.normalize_L2(vectors)

        self.index.add(vectors)

        self.metadata.extend(metadata)

        self._save()

    # -------------------------
    # Search
    # -------------------------

    def search(
        self,
        query_embedding: list[float],
        top_k: int = 5,
        document_id: str | None = None,
    ):

        if self.index.ntotal == 0:
            return []

        query_vector = np.array(
            [query_embedding],
            dtype="float32",
        )

        faiss.normalize_L2(query_vector)

        # Search all vectors because
        # we filter by document_id afterwards.
        search_k = self.index.ntotal

        scores, indices = self.index.search(
            query_vector,
            search_k,
        )

        results = []

        for score, index in zip(
            scores[0],
            indices[0],
        ):

            if index == -1:
                continue

            metadata = self.metadata[index]

            if (
                document_id is not None
                and metadata["document_id"]
                != document_id
            ):
                continue

            results.append(
                {
                    "score": float(score),
                    "metadata": metadata,
                }
            )

            if len(results) >= top_k:
                break

        return results