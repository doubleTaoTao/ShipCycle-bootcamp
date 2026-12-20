"""Chat runs for the assistant: same harness loop, tools act on platform data with the initiator's role."""
from sqlalchemy import select

from shipcycle.api.deps import ensure_member
from shipcycle.engine import states as S
from shipcycle.engine.events import emit, set_state
from shipcycle.engine.recorder import DbRecorder
from shipcycle.harness.loop import Limits, run_harness
from shipcycle.harness.tools import ToolSpec, _obj
from shipcycle.ids import new_id
from shipcycle.store.tables_core import Project, Requirement, User
from shipcycle.store.tables_runs import Message, Run

CHAT_SYSTEM = ("你是研发助理，帮助研发人员登记和澄清需求。\n"
               "用户描述一个新需求时，先调用 create_requirement 登记；用户要求澄清时调用 clarify_requirement。"
               "回复简洁，提到需求或运行时带上编号。\n"
               "涉及企业规范、接口约定、字段口径、历史故障时，先调用 rag_query 检索企业知识库；"
               "回答中用 [n] 标注引用编号；检索无结果时明确说明知识库暂无相关资料（知识缺口），不要编造。")
HISTORY = 20  # messages of context


def _chat_tools(s, run: Run) -> dict[str, ToolSpec]:
    project = s.get(Project, run.project_id)
    user = s.get(User, run.initiator_id)

    def create_requirement(_ws, a: dict) -> str:
        ensure_member(s, user, project, "developer")
        project.req_seq += 1
        r = Requirement(id=new_id("req"), project_id=project.id, number=f"{project.key}-{project.req_seq}",
                        title=a["title"][:256], raw_text=a["raw_text"][:4000], assignee_id=user.id,
                        created_by=user.id)
        s.add(r)
        emit(s, "requirement.created", "requirement", r.id, project_id=project.id, actor_id=user.id,
             trace_id=run.trace_id, data={"number": r.number, "via": run.number})
        s.commit()
        return f"已登记 {r.number}：{r.title}"

    def clarify_requirement(_ws, a: dict) -> str:
        from shipcycle.api.run_factory import create_run
        from shipcycle.worker.dispatch import dispatch_run
        ensure_member(s, user, project, "developer")
        req = s.scalar(select(Requirement).where(Requirement.number == a["number"].upper(),
                                                 Requirement.project_id == project.id))
        if req is None:
            return f"需求不存在：{a['number']}"
        child = create_run(s, project, user, "clarify", f"澄清：{req.title}", {"raw_text": req.raw_text}, req.id)
        mode = dispatch_run(child.id)
        s.expire_all()
        child = s.get(Run, child.id)
        if mode == "queue":
            return f"已发起澄清运行 {child.number}，结果出来后到需求 {req.number} 详情页确认采纳"
        return (f"澄清运行 {child.number} 结束：{child.state}（{child.stop_reason}）。"
                f"请到需求 {req.number} 详情页确认采纳")

    def rag_query(_ws, a: dict) -> str:
        from shipcycle.knowledge.service import retrieve_evidence
        ensure_member(s, user, project, "viewer")
        query = str(a.get("query", "")).strip()[:500]
        top_k = max(1, min(10, int(a.get("top_k") or 4)))
        evidence, gap_reason = retrieve_evidence(s, project=project, user=user, query=query, k=top_k)
        if gap_reason is not None:
            return (f"知识库没有找到足够相关的资料（知识缺口）：{gap_reason}。"
                    "不要编造，请明确告诉用户知识库暂无相关资料。")
        return "\n\n".join(
            f"[{e['ref']}] 《{e['title']}》v{e['version']} · {e['heading_path']}"
            f"（行 {e['line_start']}-{e['line_end']}）\n{e['content']}"
            for e in evidence)

    specs = [
        ToolSpec("create_requirement", "在当前项目登记一条新需求",
                 _obj({"title": {"type": "string", "description": "简短标题"},
                       "raw_text": {"type": "string", "description": "用户原话"}}, ["title", "raw_text"]),
                 create_requirement),
        ToolSpec("clarify_requirement", "对已有需求发起 AI 澄清，生成用户故事、验收标准和任务",
                 _obj({"number": {"type": "string", "description": "需求编号，如 PAY-12"}}, ["number"]),
                 clarify_requirement),
        ToolSpec("rag_query", "检索当前项目的企业知识库（规范、数据字典、故障复盘），返回带编号引用的片段；只读",
                 _obj({"query": {"type": "string"}, "top_k": {"type": "integer"}}, ["query"]),
                 rag_query),
    ]
    return {t.name: t for t in specs}


def execute_chat(s, run: Run, provider, settings) -> None:
    set_state(s, run, S.EXECUTING, "研发助理开始回复")
    sid = run.input["session_id"]
    hist = s.scalars(select(Message).where(Message.session_id == sid)
                     .order_by(Message.created_at.desc()).limit(HISTORY)).all()
    messages = [{"role": "system", "content": CHAT_SYSTEM}]
    messages += [{"role": m.role, "content": m.content} for m in reversed(hist)]
    limits = Limits(min(settings.harness_max_rounds, 6), settings.harness_max_tokens, settings.harness_timeout_s)
    hr = run_harness(provider, messages, _chat_tools(s, run), None, limits,
                     DbRecorder(s, run, provider.name, provider.model, None))
    if hr.prompt_tokens is not None:
        run.prompt_tokens = (run.prompt_tokens or 0) + hr.prompt_tokens
    if hr.completion_tokens is not None:
        run.completion_tokens = (run.completion_tokens or 0) + hr.completion_tokens
    text = hr.final_content or "（本轮没有生成回复）"
    s.add(Message(id=new_id("msg"), session_id=sid, role="assistant", content=text, run_id=run.id))
    run.output = {"reply": text}
    set_state(s, run, S.VERIFYING, f"工具循环停止：{hr.stop}")
    ok = hr.stop == "completed"
    run.verification = {"passed": ok, "gates": [{"name": "structure", "status": "pass" if ok else "fail",
                                                  "detail": "" if ok else hr.stop}]}
    set_state(s, run, S.SUCCEEDED if ok else S.FAILED, "回复完成" if ok else f"Harness 异常停止：{hr.stop}")
