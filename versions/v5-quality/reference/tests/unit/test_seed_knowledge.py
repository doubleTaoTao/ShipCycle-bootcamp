from shipcycle.knowledge.embedding import FakeEmbedding, set_embedding_override
from shipcycle.seed import seed_knowledge
from shipcycle.store.db import new_session
from shipcycle.store.tables_core import Project
from shipcycle.store.tables_knowledge import KnowledgeChunk, KnowledgeDocument


def test_seed_knowledge_is_idempotent_and_picks_up_changes(db):
    first = seed_knowledge()
    assert first["documents"] >= 10 and first["chunks"] > 20
    s = new_session()
    pay = s.get(Project, "prj_pay")
    docs = s.query(KnowledgeDocument).filter_by(project_id=pay.id).all()
    by_slug = {d.slug: d for d in docs}
    assert by_slug["settlement-secrets"].min_role == "maintainer"
    assert by_slug["refund-api-v1-deprecated"].status == "deprecated"
    assert by_slug["refund-v2-draft"].status == "draft"
    assert by_slug["api-standards"].chunk_count >= 3
    # second run changes nothing
    second = seed_knowledge()
    assert second["documents"] == 0 and second["updated"] == 0 and second["skipped"] >= 10


def test_seed_reembeds_when_embedding_model_changes(db):
    assert seed_knowledge()["documents"] >= 10
    set_embedding_override(FakeEmbedding(dim=512))
    try:
        again = seed_knowledge()
        assert again["updated"] >= 10 and again["skipped"] == 0
        s = new_session()
        doc = s.query(KnowledgeDocument).filter_by(slug="api-standards").one()
        assert doc.embedding_model == "fake-hash-512"
        chunk = s.query(KnowledgeChunk).filter_by(document_id=doc.id).first()
        assert len(chunk.embedding) == 512
    finally:
        set_embedding_override(None)


def test_seed_reembeds_when_dimension_changes_with_same_model_name(db):
    assert seed_knowledge()["documents"] >= 10

    class RenamedFake(FakeEmbedding):
        def __init__(self):
            super().__init__(dim=256)
            self.model = "fake-hash-1024"

    set_embedding_override(RenamedFake())
    try:
        again = seed_knowledge()
        assert again["updated"] >= 10 and again["skipped"] == 0
    finally:
        set_embedding_override(None)
