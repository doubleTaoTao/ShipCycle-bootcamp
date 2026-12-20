"""Demo data for 北辰云商. Idempotent: run as often as you like (python -m shipcycle.seed)."""
import hashlib

from sqlalchemy import select

from shipcycle.config import get_settings
from shipcycle.knowledge.corpus import load_corpus
from shipcycle.knowledge.embedding import get_embedding_provider
from shipcycle.knowledge.service import ingest_document, reindex_document
from shipcycle.store.db import new_session
from shipcycle.store.tables_core import Org, Project, ProjectMember, User
from shipcycle.store.tables_knowledge import KnowledgeChunk, KnowledgeDocument

ORG = ("org_beichen", "BEICHEN", "北辰云商")
USERS = [  # id, login, name
    ("usr_henry", "henry", "Henry"),
    ("usr_daniel", "daniel", "Daniel"),
    ("usr_oliver", "oliver", "Oliver"),
    ("usr_guest", "guest", "Guest"),  # deliberately in no project: used to demo 403
]
PROJECTS = [  # id, key, name, description, owner
    ("prj_pay", "PAY", "支付中心", "收单、退款、对账", "usr_henry"),
    ("prj_mall", "MALL", "商城前台", "商品、购物车、下单", "usr_henry"),
    ("prj_log", "LOG", "物流履约", "仓配、运单、签收", "usr_henry"),
]
MEMBERS = [  # project_id, user_id, role
    ("prj_pay", "usr_henry", "owner"), ("prj_pay", "usr_oliver", "maintainer"), ("prj_pay", "usr_daniel", "developer"),
    ("prj_mall", "usr_henry", "owner"),
    ("prj_log", "usr_henry", "owner"),
]


def _stale_embeddings(s, doc: KnowledgeDocument, provider) -> bool:
    """True when the document's chunks were built with another embedding model or dimension."""
    if doc.embedding_model != provider.model:
        return True
    dim = getattr(provider, "dim", None)
    if dim is None:
        return False
    chunk = s.scalars(select(KnowledgeChunk).where(KnowledgeChunk.document_id == doc.id).limit(1)).first()
    return chunk is not None and len(chunk.embedding or []) != dim


def seed_knowledge() -> dict:
    """Upsert the markdown corpus: new docs are ingested, changed content or stale embeddings reindexed."""
    st = get_settings()
    provider = get_embedding_provider(st)
    counts = {"documents": 0, "chunks": 0, "updated": 0, "skipped": 0}
    s = new_session()
    try:
        for project_key, d in load_corpus(st.knowledge_dir):
            project = s.scalar(select(Project).where(Project.key == project_key))
            if project is None:
                continue
            owner = s.get(User, project.owner_id)
            doc = s.scalar(select(KnowledgeDocument).where(KnowledgeDocument.project_id == project.id,
                                                           KnowledgeDocument.slug == d.slug))
            if doc is None:
                doc = ingest_document(s, project=project, user=owner, slug=d.slug, title=d.title,
                                      doc_type=d.doc_type, version=d.version, content=d.content, status=d.status,
                                      min_role=d.min_role, source_uri=d.source_uri, provider=provider)
                counts["documents"] += 1
                counts["chunks"] += doc.chunk_count
            elif (doc.content_hash != hashlib.sha256(d.content.encode("utf-8")).hexdigest()
                  or _stale_embeddings(s, doc, provider)):
                doc.title, doc.doc_type, doc.version = d.title, d.doc_type, d.version
                doc.status, doc.min_role, doc.source_uri = d.status, d.min_role, d.source_uri
                reindex_document(s, doc, d.content, provider)
                counts["updated"] += 1
            else:
                counts["skipped"] += 1
        s.commit()
    finally:
        s.close()
    return counts


def seed(include_knowledge: bool = True) -> dict:
    s = new_session()
    added = {"orgs": 0, "users": 0, "projects": 0, "members": 0}
    try:
        if s.get(Org, ORG[0]) is None:
            s.add(Org(id=ORG[0], code=ORG[1], name=ORG[2]))
            added["orgs"] += 1
        s.flush()
        for uid, login, name in USERS:
            if s.get(User, uid) is None:
                s.add(User(id=uid, org_id=ORG[0], login=login, name=name))
                added["users"] += 1
        s.flush()
        for pid, key, name, desc, owner in PROJECTS:
            if s.get(Project, pid) is None:
                s.add(Project(id=pid, org_id=ORG[0], key=key, name=name, description=desc, owner_id=owner))
                added["projects"] += 1
        s.flush()
        for pid, uid, role in MEMBERS:
            exists = s.scalar(select(ProjectMember).where(ProjectMember.project_id == pid,
                                                          ProjectMember.user_id == uid))
            if exists is None:
                s.add(ProjectMember(project_id=pid, user_id=uid, role=role))
                added["members"] += 1
        s.commit()
    finally:
        s.close()
    if include_knowledge:
        added.update(seed_knowledge())
    return added


if __name__ == "__main__":
    print("seed:", seed())
