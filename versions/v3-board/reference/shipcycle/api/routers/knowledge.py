"""Knowledge base: documents (CRUD), retrieval and evaluation runs."""
from fastapi import APIRouter, Depends, Response
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from shipcycle.api.deps import api_error, current_user, ensure_member, require_member, role_of
from shipcycle.api.serialize import redact_gold, redact_hits, ts, user_brief
from shipcycle.engine.events import emit
from shipcycle.knowledge.embedding import EmbeddingError
from shipcycle.knowledge.eval import run_eval
from shipcycle.knowledge.service import ingest_document, reindex_document, search_knowledge
from shipcycle.store.db import get_session
from shipcycle.store.tables_core import ROLES, Project, User
from shipcycle.store.tables_knowledge import KnowledgeChunk, KnowledgeDocument
from shipcycle.store.tables_specs import EvalRun

router = APIRouter(tags=["knowledge"])

SLUG = r"^[a-z0-9][a-z0-9-]{1,63}$"
DOC_TYPES = r"^(api_spec|db_dictionary|coding_standard|incident|other)$"
STATUSES = r"^(draft|active|deprecated)$"
ROLE_PATTERN = r"^(viewer|developer|maintainer|owner)$"


class DocCreate(BaseModel):
    slug: str = Field(pattern=SLUG)
    title: str = Field(min_length=1, max_length=256)
    doc_type: str = Field(pattern=DOC_TYPES)
    version: str = Field(min_length=1, max_length=32)
    status: str = Field(default="active", pattern=STATUSES)
    min_role: str = Field(default="viewer", pattern=ROLE_PATTERN)
    source_uri: str = Field(default="", max_length=512)
    content: str = Field(min_length=1, max_length=200000)


class DocPatch(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=256)
    doc_type: str | None = Field(default=None, pattern=DOC_TYPES)
    version: str | None = Field(default=None, min_length=1, max_length=32)
    status: str | None = Field(default=None, pattern=STATUSES)
    min_role: str | None = Field(default=None, pattern=ROLE_PATTERN)
    source_uri: str | None = Field(default=None, max_length=512)


class ContentBody(BaseModel):
    content: str = Field(min_length=1, max_length=200000)


class SearchBody(BaseModel):
    query: str = Field(min_length=1, max_length=500)
    k: int | None = Field(default=None, ge=1, le=20)


class EvalBody(BaseModel):
    k: int | None = Field(default=None, ge=1, le=20)


def document_out(s: Session, d: KnowledgeDocument, detail: bool = False) -> dict:
    out = {"id": d.id, "project_id": d.project_id, "slug": d.slug, "title": d.title, "doc_type": d.doc_type,
           "version": d.version, "status": d.status, "min_role": d.min_role, "source_uri": d.source_uri,
           "chunk_count": d.chunk_count, "embedding_model": d.embedding_model, "content_hash": d.content_hash,
           "created_by": user_brief(s, d.created_by), "created_at": ts(d.created_at), "updated_at": ts(d.updated_at)}
    if detail:
        chunks = s.scalars(select(KnowledgeChunk).where(KnowledgeChunk.document_id == d.id)
                           .order_by(KnowledgeChunk.seq)).all()
        out["content"] = d.content
        out["chunks"] = [{"id": c.id, "seq": c.seq, "heading_path": c.heading_path, "line_start": c.line_start,
                          "line_end": c.line_end, "content": c.content} for c in chunks]
    return out


def _load_doc(s: Session, user: User, doc_id: str, min_role: str = "viewer") -> tuple[KnowledgeDocument, Project]:
    """Load a document the caller may read: project role >= min_role AND role >= the document's min_role."""
    doc = s.get(KnowledgeDocument, doc_id)
    if doc is None:
        raise api_error(404, "DOCUMENT_NOT_FOUND", f"文档不存在：{doc_id}")
    project = s.get(Project, doc.project_id)
    role = ensure_member(s, user, project, min_role)
    if ROLES.index(role) < ROLES.index(doc.min_role):
        raise api_error(403, "ROLE_TOO_LOW", f"需要 {doc.min_role} 及以上角色，当前为 {role}")
    return doc, project


@router.get("/projects/{key}/knowledge/documents")
def list_documents(p: Project = Depends(require_member()), user: User = Depends(current_user),
                   s: Session = Depends(get_session)):
    role = role_of(s, p.id, user.id) or "viewer"
    allowed = [r for r in ROLES if ROLES.index(r) <= ROLES.index(role)]
    rows = s.scalars(select(KnowledgeDocument)
                     .where(KnowledgeDocument.project_id == p.id, KnowledgeDocument.min_role.in_(allowed))
                     .order_by(KnowledgeDocument.updated_at.desc())).all()
    return [document_out(s, d) for d in rows]


@router.post("/projects/{key}/knowledge/documents", status_code=201)
def create_document(body: DocCreate, p: Project = Depends(require_member("developer")),
                    user: User = Depends(current_user), s: Session = Depends(get_session)):
    exists = s.scalar(select(KnowledgeDocument).where(KnowledgeDocument.project_id == p.id,
                                                      KnowledgeDocument.slug == body.slug))
    if exists is not None:
        raise api_error(409, "DOCUMENT_EXISTS", f"文档 slug 已存在：{body.slug}")
    try:
        doc = ingest_document(s, project=p, user=user, slug=body.slug, title=body.title, doc_type=body.doc_type,
                              version=body.version, content=body.content, status=body.status,
                              min_role=body.min_role, source_uri=body.source_uri)
    except EmbeddingError as e:
        raise api_error(502, "EMBEDDING_FAILED", str(e)) from e
    emit(s, "knowledge.document_created", "knowledge_document", doc.id, project_id=p.id, actor_id=user.id,
         data={"slug": doc.slug})
    return document_out(s, doc, detail=True)


@router.get("/knowledge/documents/{doc_id}")
def get_document(doc_id: str, user: User = Depends(current_user), s: Session = Depends(get_session)):
    doc, _ = _load_doc(s, user, doc_id)
    return document_out(s, doc, detail=True)


@router.put("/knowledge/documents/{doc_id}")
def update_document_content(doc_id: str, body: ContentBody, user: User = Depends(current_user),
                            s: Session = Depends(get_session)):
    doc, p = _load_doc(s, user, doc_id, "developer")
    try:
        reindex_document(s, doc, body.content)
    except EmbeddingError as e:
        raise api_error(502, "EMBEDDING_FAILED", str(e)) from e
    emit(s, "knowledge.document_updated", "knowledge_document", doc.id, project_id=p.id, actor_id=user.id,
         data={"slug": doc.slug})
    return document_out(s, doc, detail=True)


@router.patch("/knowledge/documents/{doc_id}")
def patch_document(doc_id: str, body: DocPatch, user: User = Depends(current_user),
                   s: Session = Depends(get_session)):
    doc, p = _load_doc(s, user, doc_id, "maintainer")
    for field, value in body.model_dump(exclude_unset=True).items():
        if value is not None:
            setattr(doc, field, value)
    emit(s, "knowledge.document_updated", "knowledge_document", doc.id, project_id=p.id, actor_id=user.id,
         data={"slug": doc.slug})
    return document_out(s, doc, detail=True)


@router.delete("/knowledge/documents/{doc_id}", status_code=204)
def delete_document(doc_id: str, user: User = Depends(current_user), s: Session = Depends(get_session)):
    doc, p = _load_doc(s, user, doc_id, "maintainer")
    s.execute(delete(KnowledgeChunk).where(KnowledgeChunk.document_id == doc.id))
    emit(s, "knowledge.document_deleted", "knowledge_document", doc.id, project_id=p.id, actor_id=user.id,
         data={"slug": doc.slug})
    s.delete(doc)
    return Response(status_code=204)


@router.post("/projects/{key}/knowledge/search")
def search(body: SearchBody, p: Project = Depends(require_member()), user: User = Depends(current_user),
           s: Session = Depends(get_session)):
    try:
        return search_knowledge(s, project=p, user=user, query=body.query, k=body.k)
    except EmbeddingError as e:
        raise api_error(502, "EMBEDDING_FAILED", str(e)) from e


def eval_out(s: Session, run: EvalRun, role: str, detail: bool = False) -> dict:
    out = {"id": run.id, "project_id": run.project_id, "k": run.k, "embedding_model": run.embedding_model,
           "metrics": run.metrics, "created_by": user_brief(s, run.created_by), "created_at": ts(run.created_at)}
    if detail:
        out["results"] = [{**r, "hits": redact_hits(r.get("hits", []), role),
                           "matched_gold": redact_gold(r.get("matched_gold", []), role)} for r in run.results]
    return out


@router.post("/projects/{key}/knowledge/eval")
def run_evaluation(body: EvalBody, p: Project = Depends(require_member("developer")),
                   user: User = Depends(current_user), s: Session = Depends(get_session)):
    try:
        run = run_eval(s, project=p, caller=user, k=body.k)
    except EmbeddingError as e:
        raise api_error(502, "EMBEDDING_FAILED", str(e)) from e
    role = role_of(s, p.id, user.id) or "viewer"
    return eval_out(s, run, role, detail=True)


@router.get("/projects/{key}/knowledge/eval-runs")
def list_eval_runs(p: Project = Depends(require_member()), user: User = Depends(current_user),
                   s: Session = Depends(get_session)):
    role = role_of(s, p.id, user.id) or "viewer"
    rows = s.scalars(select(EvalRun).where(EvalRun.project_id == p.id)
                     .order_by(EvalRun.created_at.desc())).all()
    return [eval_out(s, r, role) for r in rows]


@router.get("/knowledge/eval-runs/{run_id}")
def get_eval_run(run_id: str, user: User = Depends(current_user), s: Session = Depends(get_session)):
    run = s.get(EvalRun, run_id)
    if run is None:
        raise api_error(404, "EVAL_RUN_NOT_FOUND", f"评估记录不存在：{run_id}")
    project = s.get(Project, run.project_id)
    role = ensure_member(s, user, project, "viewer")
    return eval_out(s, run, role, detail=True)
