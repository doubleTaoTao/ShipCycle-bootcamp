"""Embedding adapters: a deterministic offline fake and an OpenAI-compatible HTTP client.

FakeEmbedding hashes tokens into fixed buckets so `make test` works with no
API key. OpenAICompatEmbedding talks to any /embeddings endpoint that speaks the
OpenAI protocol (e.g. SiliconFlow BAAI/bge-m3). Both return L2-normalised vectors
of `dim` floats, so cosine similarity is a plain dot product.
"""
import hashlib
import math
import re
from typing import Protocol

from shipcycle.config import Settings

_ASCII_WORD = re.compile(r"[a-z0-9_]+")
_CJK_RUN = re.compile(r"[一-鿿]+")


class EmbeddingError(RuntimeError):
    pass


class EmbeddingProvider(Protocol):
    name: str
    model: str

    def embed(self, texts: list[str]) -> list[list[float]]: ...


def tokenize(text: str) -> list[str]:
    """Lowercase; ASCII words keep underscores; CJK runs become character bigrams."""
    text = text.lower()
    tokens = _ASCII_WORD.findall(text)
    for run in _CJK_RUN.findall(text):
        if len(run) == 1:
            tokens.append(run)
        else:
            tokens.extend(run[i:i + 2] for i in range(len(run) - 1))
    return tokens


def cosine(a: list[float], b: list[float]) -> float:
    if not a or not b:
        return 0.0
    if len(a) != len(b):
        raise EmbeddingError(f"向量维度不一致：{len(a)} 与 {len(b)}；"
                             "请重建片段（重新 seed 或 PUT /knowledge/documents/{id}）")
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(x * x for x in b))
    if na == 0.0 or nb == 0.0:
        return 0.0
    return sum(x * y for x, y in zip(a, b, strict=False)) / (na * nb)


class FakeEmbedding:
    name = "fake"

    def __init__(self, dim: int = 1024):
        self.dim = dim
        self.model = f"fake-hash-{dim}"

    def embed(self, texts: list[str]) -> list[list[float]]:
        out = []
        for text in texts:
            vec = [0.0] * self.dim
            for token in tokenize(text):
                digest = hashlib.blake2b(token.encode("utf-8"), digest_size=8).digest()
                vec[int.from_bytes(digest, "big") % self.dim] += 1.0
            norm = math.sqrt(sum(x * x for x in vec))
            out.append([x / norm for x in vec] if norm > 0 else vec)
        return out


class OpenAICompatEmbedding:
    name = "openai_compat"

    def __init__(self, api_key: str, base_url: str, model: str, dim: int, batch_size: int = 32):
        self.api_key, self.base_url, self.model, self.dim, self.batch_size = api_key, base_url, model, dim, batch_size

    def embed(self, texts: list[str]) -> list[list[float]]:
        if not texts:
            return []
        from openai import OpenAI

        client = OpenAI(api_key=self.api_key, base_url=self.base_url)
        out: list[list[float]] = []
        for i in range(0, len(texts), max(1, self.batch_size)):
            batch = texts[i:i + self.batch_size]
            try:
                resp = client.embeddings.create(model=self.model, input=batch)
                items = sorted(resp.data, key=lambda d: getattr(d, "index", 0))
                vectors = [list(item.embedding) for item in items]
            except Exception as e:  # surface every client failure as EmbeddingError
                raise EmbeddingError(f"嵌入服务调用失败：{type(e).__name__}: {e}") from e
            if len(vectors) != len(batch):
                raise EmbeddingError(f"嵌入服务返回条数不符：期望 {len(batch)}，实际 {len(vectors)}")
            for v in vectors:
                if len(v) != self.dim:
                    raise EmbeddingError(f"嵌入维度不符：期望 {self.dim}，实际 {len(v)}")
            out.extend(vectors)
        return out


_override: EmbeddingProvider | None = None


def set_embedding_override(p: EmbeddingProvider | None) -> None:
    """Tests only: inject a provider (or clear it with None)."""
    global _override
    _override = p


def get_embedding_provider(settings: Settings) -> EmbeddingProvider:
    if _override is not None:
        return _override
    if settings.embedding_provider == "fake":
        return FakeEmbedding(settings.embedding_dim)
    if settings.embedding_provider == "openai_compat":
        return OpenAICompatEmbedding(settings.embedding_api_key, settings.embedding_base_url,
                                     settings.embedding_model, settings.embedding_dim,
                                     settings.embedding_batch_size)
    raise ValueError(f"未知的 embedding_provider：{settings.embedding_provider}")
