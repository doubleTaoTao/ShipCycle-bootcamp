"""Retrieval evaluation: run a fixed question set per project and record the metrics."""
import json
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from shipcycle.api.deps import api_error, role_of
from shipcycle.config import get_settings
from shipcycle.ids import new_id
from shipcycle.knowledge.embedding import get_embedding_provider
from shipcycle.knowledge.service import search_knowledge
from shipcycle.store.tables_core import Project, User
from shipcycle.store.tables_specs import EvalRun


def load_questions(knowledge_dir: str, project_key: str) -> list[dict]:
    path = Path(knowledge_dir) / project_key.lower() / "eval" / "questions.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    return data["questions"]


def _rate(hit: int, total: int) -> float:
    return round(hit / total, 4) if total else 0.0


def evaluate_questions(s: Session, *, project: Project, caller: User, questions: list[dict],
                       k: int | None = None) -> tuple[dict, list[dict]]:
    results: list[dict] = []
    leaks_per_question: list[int] = []
    for q in questions:
        login = q.get("as_login") or caller.login
        u = s.scalar(select(User).where(User.login == login))
        denied = u is None or role_of(s, project.id, u.id) is None
        if denied:
            ok = bool(q.get("expect_denied"))
            results.append({"id": q["id"], "question": q["question"], "as_login": login, "denied": True,
                            "gap": False, "hits": [], "matched_gold": [], "passed": ok,
                            "reasons": ["以该身份无权检索，符合预期" if ok else "期望可以检索，但该身份不是项目成员"]})
            leaks_per_question.append(0)
            continue
        res = search_knowledge(s, project=project, user=u, query=q["question"], k=q.get("k", k))
        hits = [{"doc": h["document"]["slug"], "title": h["document"]["title"], "version": h["document"]["version"],
                 "min_role": h["document"]["min_role"], "heading_path": h["heading_path"],
                 "line_start": h["line_start"], "line_end": h["line_end"], "score": h["score"],
                 "content": h["content"][:200]} for h in res["results"]]
        gold = q.get("gold") or []
        matched = []
        for g in gold:
            hit = next((h for h in res["results"]
                        if h["document"]["slug"] == g["doc"] and g["heading"] in h["heading_path"]), None)
            if hit is not None:
                matched.append({"doc": g["doc"], "heading": g["heading"],
                                "min_role": hit["document"]["min_role"]})
        forbidden = set(q.get("forbidden_docs") or [])
        leaked = [h["document"]["slug"] for h in res["results"] if h["document"]["slug"] in forbidden]
        reasons: list[str] = []
        if leaked:
            reasons.append(f"泄漏：命中了禁止文档 {', '.join(sorted(set(leaked)))}")
        if q.get("expect_denied") and not denied:
            reasons.append("期望被拒绝，但该身份可以检索")
        if q.get("expect_gap") and not res["gap"]:
            reasons.append(f"期望知识缺口，但返回了 {len(res['results'])} 条命中")
        if gold and res["gap"]:
            reasons.append("期望命中 gold 依据，但检索返回知识缺口")
        elif gold and not matched:
            reasons.append("未命中任何 gold 依据")
        passed = (not leaked
                  and not (q.get("expect_denied") and not denied)
                  and (res["gap"] if q.get("expect_gap") else True)
                  and ((bool(matched) and not res["gap"]) if gold else True))
        if passed:
            reasons.append("符合预期")
        results.append({"id": q["id"], "question": q["question"], "as_login": login, "denied": False,
                        "gap": res["gap"], "hits": hits, "matched_gold": matched, "passed": passed,
                        "reasons": reasons})
        leaks_per_question.append(len(leaked))

    gold_rows = [(q, r) for q, r in zip(questions, results, strict=True) if q.get("gold") and not r["denied"]]
    gap_rows = [(q, r) for q, r in zip(questions, results, strict=True)
                if q.get("expect_gap") and not q.get("expect_denied")]
    metrics = {
        "total": len(results),
        "passed": sum(1 for r in results if r["passed"]),
        "hit_at_k": _rate(sum(1 for _, r in gold_rows if r["matched_gold"]), len(gold_rows)),
        "recall_at_k": round(sum(len(r["matched_gold"]) / len(q["gold"]) for q, r in gold_rows) / len(gold_rows), 4)
        if gold_rows else 0.0,
        "full_hit": _rate(sum(1 for q, r in gold_rows if len(r["matched_gold"]) == len(q["gold"])), len(gold_rows)),
        "gap_accuracy": _rate(sum(1 for _, r in gap_rows if r["gap"]), len(gap_rows)),
        "leak_count": sum(leaks_per_question),
        "denied_correct": sum(1 for q, r in zip(questions, results, strict=True)
                              if q.get("expect_denied") and r["denied"]),
    }
    return metrics, results


def run_eval(s: Session, *, project: Project, caller: User, k: int | None = None) -> EvalRun:
    st = get_settings()
    try:
        questions = load_questions(st.knowledge_dir, project.key)
    except FileNotFoundError as e:
        raise api_error(404, "EVAL_SET_NOT_FOUND", f"没有找到 {project.key} 的评估问题集") from e
    metrics, results = evaluate_questions(s, project=project, caller=caller, questions=questions, k=k)
    run = EvalRun(id=new_id("evr"), project_id=project.id, created_by=caller.id, k=k or st.knowledge_top_k,
                  embedding_model=get_embedding_provider(st).model, metrics=metrics, results=results)
    s.add(run)
    s.flush()
    return run
