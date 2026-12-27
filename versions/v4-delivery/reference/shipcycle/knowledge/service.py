"""Knowledge ingest, permission-filtered retrieval, citations and gap detection.

Every query filters in the retrieval query itself — project, status=active and
the caller's role against the document's min_role — so a hit can never carry a
document the caller may not read.
"""
import hashlib

from sqlalchemy import Float, cast, delete, func, select, type_coerce
from sqlalchemy.orm import Session

from shipcycle.api.deps import api_error, ensure_member
from shipcycle.config import get_settings
from shipcycle.ids import new_id
from shipcycle.knowledge.chunking import ChunkDraft, chunk_markdown
from shipcycle.knowledge.embedding import EmbeddingProvider, cosine, get_embedding_provider
from shipcycle.store.db import utcnow
from shipcycle.store.tables_core import ROLES, Project, User
from shipcycle.store.tables_knowledge import KnowledgeChunk, KnowledgeDocument


def _embed_text(heading_path: str, content: str) -> str:
    return f"{heading_path}\n{content}"


def _build_chunks(s: Session, doc: KnowledgeDocument, drafts: list[ChunkDraft],
                  provider: EmbeddingProvider) -> None:
    vectors = provider.embed([_embed_text(d.heading_path, d.content) for d in drafts])
    for seq, (draft, vec) in enumerate(zip(drafts, vectors, strict=True), start=1):
        s.add(KnowledgeChunk(id=new_id("chk"), document_id=doc.id, seq=seq, heading_path=draft.heading_path,
                             content=draft.content, line_start=draft.line_start, line_end=draft.line_end,
                             embedding=vec))
    doc.chunk_count = len(drafts)
    doc.embedding_model = provider.model


def ingest_document(s: Session, *, project: Project, user: User, slug: str, title: str, doc_type: str,
                    version: str, content: str, status: str = "active", min_role: str = "viewer",
                    source_uri: str = "", provider: EmbeddingProvider | None = None) -> KnowledgeDocument:
    st = get_settings()
    provider = provider or get_embedding_provider(st)
    drafts = chunk_markdown(content, st.chunk_max_chars, st.chunk_overlap_chars)
    doc = KnowledgeDocument(id=new_id("doc"), project_id=project.id, slug=slug, title=title, doc_type=doc_type,
                            version=version, status=status, min_role=min_role, source_uri=source_uri,
                            content=content, content_hash=hashlib.sha256(content.encode("utf-8")).hexdigest(),
                            embedding_model=provider.model, chunk_count=0, created_by=user.id)
    s.add(doc)
    s.flush()
    _build_chunks(s, doc, drafts, provider)
    s.flush()
    return doc


def reindex_document(s: Session, doc: KnowledgeDocument, content: str,
                     provider: EmbeddingProvider | None = None) -> KnowledgeDocument:
    st = get_settings()
    provider = provider or get_embedding_provider(st)
    s.execute(delete(KnowledgeChunk).where(KnowledgeChunk.document_id == doc.id))
    drafts = chunk_markdown(content, st.chunk_max_chars, st.chunk_overlap_chars)
    doc.content = content
    doc.content_hash = hashlib.sha256(content.encode("utf-8")).hexdigest()
    doc.updated_at = utcnow()
    _build_chunks(s, doc, drafts, provider)
    s.flush()
    return doc


def build_pg_select(project_id: str, allowed_roles: list[str], qvec: list[float], k: int, min_score: float):
    """PostgreSQL/pgvector query: cosine distance <=> with the same filters as the SQLite path."""
    q = type_coerce(list(qvec), KnowledgeChunk.embedding.type)
    dist = cast(KnowledgeChunk.embedding.op("<=>")(q), Float)
    score = (1.0 - dist).label("score")
    return (select(KnowledgeChunk, KnowledgeDocument, score)
            .join(KnowledgeDocument, KnowledgeDocument.id == KnowledgeChunk.document_id)
            .where(KnowledgeDocument.project_id == project_id,
                   KnowledgeDocument.status == "active",
                   KnowledgeDocument.min_role.in_(allowed_roles),
                   (1.0 - dist) >= min_score)
            .order_by(dist)
            .limit(k))


def _hit(chunk: KnowledgeChunk, doc: KnowledgeDocument, score: float) -> dict:
    return {"chunk_id": chunk.id, "score": round(float(score), 4),
            "document": {"id": doc.id, "slug": doc.slug, "title": doc.title, "doc_type": doc.doc_type,
                         "version": doc.version, "min_role": doc.min_role},
            "heading_path": chunk.heading_path, "line_start": chunk.line_start, "line_end": chunk.line_end,
            "seq": chunk.seq, "content": chunk.content}


def search_knowledge(s: Session, *, project: Project, user: User, query: str, k: int | None = None,
                     min_score: float | None = None, provider: EmbeddingProvider | None = None) -> dict:
    st = get_settings()
    role = ensure_member(s, user, project, "viewer")
    query = (query or "").strip()
    if not query:
        raise api_error(422, "EMPTY_QUERY", "检索内容不能为空")
    k = max(1, min(20, k or st.knowledge_top_k))
    min_score = st.knowledge_min_score if min_score is None else min_score
    allowed = [r for r in ROLES if ROLES.index(r) <= ROLES.index(role)]
    provider = provider or get_embedding_provider(st)
    qvec = provider.embed([query])[0]

    base = (select(KnowledgeChunk, KnowledgeDocument)
            .join(KnowledgeDocument, KnowledgeDocument.id == KnowledgeChunk.document_id)
            .where(KnowledgeDocument.project_id == project.id,
                   KnowledgeDocument.status == "active",
                   KnowledgeDocument.min_role.in_(allowed)))
    visible = s.execute(
        select(func.count()).select_from(KnowledgeChunk)
        .join(KnowledgeDocument, KnowledgeDocument.id == KnowledgeChunk.document_id)
        .where(KnowledgeDocument.project_id == project.id,
               KnowledgeDocument.status == "active",
               KnowledgeDocument.min_role.in_(allowed))).scalar_one()

    results: list[dict] = []
    best = 0.0
    if visible == 0:
        gap_reason: str | None = "知识库中还没有可用的文档"
    else:
        if s.get_bind().dialect.name == "postgresql":
            rows = s.execute(build_pg_select(project.id, allowed, qvec, k, min_score)).all()
            for chunk, doc, score in rows:
                results.append(_hit(chunk, doc, score))
            if not results:
                best = s.scalar(select(func.max(1.0 - cast(KnowledgeChunk.embedding.op("<=>")(type_coerce(
                    list(qvec), KnowledgeChunk.embedding.type)), Float)))
                    .join(KnowledgeDocument, KnowledgeDocument.id == KnowledgeChunk.document_id)
                    .where(KnowledgeDocument.project_id == project.id,
                           KnowledgeDocument.status == "active",
                           KnowledgeDocument.min_role.in_(allowed))) or 0.0
        else:
            scored = [(cosine(qvec, chunk.embedding or []), chunk, doc)
                      for chunk, doc in s.execute(base).all()]
            scored.sort(key=lambda x: x[0], reverse=True)
            best = scored[0][0] if scored else 0.0
            results = [_hit(chunk, doc, score) for score, chunk, doc in scored[:k] if score >= min_score]
        gap_reason = None if results else f"没有找到足够相关的资料（最高分 {best:.2f} 低于阈值 {min_score:.2f}）"

    return {"query": query, "k": k, "min_score": min_score, "embedding_model": provider.model,
            "gap": not results, "gap_reason": gap_reason, "results": results}


def to_citation(hit: dict, ref: int) -> dict:
    doc = hit["document"]
    return {"ref": ref, "chunk_id": hit["chunk_id"], "document_id": doc["id"], "slug": doc["slug"],
            "title": doc["title"], "version": doc["version"], "doc_type": doc["doc_type"], "min_role": doc["min_role"],
            "heading_path": hit["heading_path"], "line_start": hit["line_start"], "line_end": hit["line_end"],
            "seq": hit["seq"], "score": hit["score"], "content": hit["content"]}


def retrieve_evidence(s: Session, *, project: Project, user: User, query: str, k: int | None = None,
                      provider: EmbeddingProvider | None = None) -> tuple[list[dict], str | None]:
    res = search_knowledge(s, project=project, user=user, query=query, k=k, provider=provider)
    if res["gap"]:
        return [], res["gap_reason"]
    return [to_citation(hit, i) for i, hit in enumerate(res["results"], start=1)], None
