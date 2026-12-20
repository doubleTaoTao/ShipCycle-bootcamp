import pytest

from shipcycle.seed import seed_knowledge


@pytest.fixture(autouse=True)
def _corpus(db):
    """The base fixture leaves the knowledge base empty; eval tests run on the seeded corpus."""
    seed_knowledge()


def test_seeded_corpus_eval_meets_baseline(api):
    u = api("daniel")
    r = u.post("/projects/PAY/knowledge/eval", {})
    assert r.status_code == 200, r.text
    body = r.json()
    m = body["metrics"]
    assert m["total"] == 13 and m["leak_count"] == 0 and m["denied_correct"] == 1
    assert m["gap_accuracy"] == 1.0 and m["hit_at_k"] >= 0.8
    assert m["passed"] >= 11
    failed = [x for x in body["results"] if not x["passed"]]
    assert not failed, failed  # 基线稳定：种子语料与阈值调好后应全部通过
    # history is persisted and readable
    runs = u.get("/projects/PAY/knowledge/eval-runs").json()
    assert runs[0]["id"] == body["id"]
    detail = u.get(f"/knowledge/eval-runs/{body['id']}").json()
    assert len(detail["results"]) == 13


def test_eval_detail_redacts_high_role_hits_for_developer(api):
    oliver = api("oliver")
    run = oliver.post("/projects/PAY/knowledge/eval", {}).json()
    # oliver's q9b hit is settlement-secrets (maintainer-only); daniel must see it redacted
    daniel = api("daniel")
    detail = daniel.get(f"/knowledge/eval-runs/{run['id']}").json()
    q9b = next(x for x in detail["results"] if x["id"] == "q9b")
    assert q9b["hits"] and all(h.get("redacted") for h in q9b["hits"])
    assert "content" not in q9b["hits"][0]
    assert q9b["matched_gold"] and all(g.get("redacted") for g in q9b["matched_gold"])
    assert all("doc" not in g and "heading" not in g for g in q9b["matched_gold"])
    full = oliver.get(f"/knowledge/eval-runs/{run['id']}").json()
    q9b_full = next(x for x in full["results"] if x["id"] == "q9b")
    assert q9b_full["matched_gold"][0]["doc"] == "settlement-secrets"
