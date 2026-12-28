"""execute_run(run_id): the single entry point used by both the RQ worker and inline mode."""
from sqlalchemy import select

from shipcycle.config import get_settings
from shipcycle.domain.clarify import validate_clarification
from shipcycle.engine import states as S
from shipcycle.engine.ci import repair_count
from shipcycle.engine.cycle import Decision, decide
from shipcycle.engine.delivery import publish_changes
from shipcycle.engine.events import emit, set_state
from shipcycle.engine.git_provider import GitError, get_git_provider
from shipcycle.engine.recorder import DbRecorder
from shipcycle.engine.runner import CodeContext, get_runner
from shipcycle.engine.verify import failure_feedback, verify_code
from shipcycle.runners.providers import get_provider
from shipcycle.runners.providers.base import ProviderError
from shipcycle.runners.workspace import Workspace
from shipcycle.store.db import new_session
from shipcycle.store.tables_runs import Run, RunCycle

CLARIFY_MAX_ATTEMPTS = 2  # one corrective retry; the human still accepts or rejects the result

CLARIFY_SYSTEM = """你是资深需求分析师，负责把业务方的原始需求整理成可交给研发和测试直接使用的规格。
按以下软件工程规范输出，只输出 json，不要输出任何解释。

一、user_story（字符串）
- 固定句式：作为<具体角色>，我希望<可观察的能力>，以便<业务价值>。
- 角色要具体（如“客服专员”“财务对账人员”），不写“用户”；只写一个故事。
- 满足 INVEST 原则：独立、可协商、有价值、可估算、小、可测试。

二、acceptance_criteria（字符串数组，5~10 条）
- 每条采用 Gherkin 格式：“【类别】场景名：假如<前置条件>，当<操作>，那么<可验证的结果>”。
- 每一条都必须同时出现“假如”“当”“那么”三个词，包括数据一致性、可观测类，不能省略任何一个。
- 类别取值：正常、边界、异常、权限、并发、数据一致性、可观测。必须至少覆盖 正常、边界、异常 三类。
- 结果必须可验证：写清具体数值、HTTP 状态码、错误码（大写下划线风格）、数据状态变化或日志/事件。
- 原始需求没说清的地方，按行业常规做出合理假设，并在该条末尾用“（假设：…）”注明，供人工确认。

三、tasks（字符串数组，5~10 条）
- 每条格式：“[类型] 任务描述（产出物；预估 Nh）”，类型取值：后端、前端、数据、测试、文档、运维。
- 按实现顺序排列：数据模型/迁移 → 接口与领域逻辑 → 前端 → 测试 → 文档；每条 2~8 小时，可独立评审。
- 测试任务要对应上面的验收标准类别。

输出示例（仅示意格式，内容必须根据实际需求编写）：
{"user_story": "作为客服专员，我希望……，以便……",
 "acceptance_criteria": ["【正常】……：假如……，当……，那么……", "【边界】……：假如……，当……，那么……（假设：……）"],
 "tasks": ["[数据] ……（迁移脚本；预估 2h）", "[后端] ……（接口与单元测试；预估 4h）"]}"""


def _add_tokens(run: Run, p: int | None, c: int | None) -> None:
    if p is not None:
        run.prompt_tokens = (run.prompt_tokens or 0) + p
    if c is not None:
        run.completion_tokens = (run.completion_tokens or 0) + c


def _clarify(s, run: Run, provider) -> None:
    set_state(s, run, S.EXECUTING, "开始澄清")
    rec = DbRecorder(s, run, provider.name, provider.model, None)
    messages = [{"role": "system", "content": CLARIFY_SYSTEM},
                {"role": "user", "content": f"需求标题：{run.input.get('title', '')}\n"
                                            f"原始描述：{run.input.get('raw_text', '')}"}]
    # Same idea as the code cycle: verify, feed the failure back, retry within a fixed budget.
    for attempt in range(1, CLARIFY_MAX_ATTEMPTS + 1):
        resp = provider.complete(messages, json_mode=True)
        rec.model_call(attempt, resp)
        _add_tokens(run, resp.prompt_tokens, resp.completion_tokens)
        set_state(s, run, S.VERIFYING, "结构校验" if attempt == 1 else f"第 {attempt} 次结构校验")
        check = validate_clarification(resp.content or "")
        run.verification = {"passed": check.ok, "attempts": attempt, "gates": [{"name": "structure",
                            "status": "pass" if check.ok else "fail", "errors": check.errors}]}
        if check.ok:
            run.output = check.clarification.model_dump()
            note = "" if attempt == 1 else f"（第 {attempt} 次输出）"
            set_state(s, run, S.AWAITING_REVIEW, f"结构校验通过，等待人工采纳{note}")
            return
        if attempt < CLARIFY_MAX_ATTEMPTS:
            set_state(s, run, S.FEEDBACK, f"结构校验未通过 · 共 {len(check.errors)} 处")
            set_state(s, run, S.REPAIRING, "把校验错误反馈给模型，修正后重新生成")
            set_state(s, run, S.EXECUTING, f"第 {attempt + 1} 次生成")
            messages += [{"role": "assistant", "content": resp.content or ""},
                         {"role": "user", "content": clarify_feedback(check.errors)}]
    run.output = {"raw": resp.content}
    set_state(s, run, S.FAILED, f"输出不符合 Schema · 共 {len(check.errors)} 处")


def clarify_feedback(errors: list[dict]) -> str:
    lines = [f"- {'.'.join(str(x) for x in e['loc']) or '整体'}：{e['msg'].removeprefix('Value error, ')}"
             for e in errors]
    return "上面的 json 没有通过格式校验，问题如下：\n" + "\n".join(lines) + \
        "\n只修正这些问题，其余内容保持不变，重新输出完整 json。"


def _code(s, run: Run, provider, settings) -> None:
    def cancelled() -> bool:
        # Don't hold a transaction across a long CLI call. The API may have
        # cancelled, taken over, or resumed the run in a different process.
        with new_session() as check:
            active = select(Run.id).where(Run.id == run.id, Run.state == S.EXECUTING,
                                          Run.cycle_count == run.cycle_count)
            return check.scalar(active) is None

    # 打回或续跑时复用工作区；首次执行才从示例仓库复制
    ws = Workspace.open_existing(settings.workspaces_dir, run.id)
    if ws is None:
        ws = Workspace.create(settings.workspaces_dir, run.id, settings.sample_repo_dir)
    task = run.input.get("task", run.title)
    repairs = repair_count(s, run)
    feedback: str | None = None
    if run.state == S.REPAIRING:
        feedback = run.stop_reason or "评审打回，请按意见修复"
        # CI 触发的修复已把本轮 cycle 的 decision 写成 repair，计入 repair_count；
        # 只有人工打回（cycle decision 仍是 review）才在这里额外加一。
        latest = s.scalar(select(RunCycle).where(RunCycle.run_id == run.id)
                          .order_by(RunCycle.seq.desc()))
        if latest is None or latest.decision != "repair":
            repairs += 1
    while True:
        seq = run.cycle_count + 1
        cyc = RunCycle(run_id=run.id, seq=seq, input={"task": task, "feedback": feedback})
        s.add(cyc)
        run.cycle_count = seq
        set_state(s, run, S.EXECUTING, f"Cycle #{seq} 开始执行")
        provider_name = provider.name if provider is not None else run.runner
        provider_model = provider.model if provider is not None else run.runner
        recorder = DbRecorder(s, run, provider_name, provider_model, seq)
        ctx = CodeContext(task=task, feedback=feedback, recorder=recorder, cycle_seq=seq,
                          cancelled=cancelled)
        runner = get_runner(run.runner or settings.runner_default, provider, settings)
        art = runner.run_code(ctx, ws)
        if art.stop == "cancelled":
            return  # the API already persisted the operator's decision
        _add_tokens(run, art.prompt_tokens, art.completion_tokens)
        cyc.harness_stop, cyc.rounds = art.stop, art.rounds
        set_state(s, run, S.VERIFYING, f"Cycle #{seq} 工具循环停止：{art.stop}，进入三关验证")
        # 变更边界：越界改动在验证前回滚并记事件，保证测试跑的就是将要提交的内容
        scope = (run.input or {}).get("scope") or {}
        prefixes = scope.get("allowed_paths") or []
        reverted: list[str] = []
        if prefixes:
            outside = [f for f in art.changed_files
                       if not any(f == pf or f.startswith(pf) for pf in prefixes)]
            if outside:
                ws.revert(outside)
                reverted = outside
                emit(s, "code.boundary_reverted", "run", run.id,
                     actor_id=run.initiator_id,
                     data={"cycle": seq, "files": outside})
        result = verify_code(ws, art.stop, settings.command_timeout_s,
                             contract=run.input.get("contract"))
        if reverted:
            result = dict(result)
            result["boundary_reverted"] = reverted
        cyc.diff = ws.diff()
        # 启动失败或超时需要排查执行环境。保留本轮改动和诊断，供人工续跑。
        if runner.name.startswith("cli-") and art.stop in {"cli_error", "timeout"}:
            detail = f"{runner.name} 执行失败（{art.stop}）：{art.final_content or '请检查执行器配置'}"
            result["gates"][0]["detail"] = detail
            d = Decision("handoff", detail)
        else:
            d = decide(result, repairs, run.max_repairs, cyc.diff)
        cyc.verify_result = result
        cyc.decision, cyc.reason = d.action, d.reason
        run.verification = result
        if d.action == "review":
            run.output = {"summary": art.final_content, "diff": cyc.diff}
            git = get_git_provider(settings)
            try:
                change = publish_changes(s, run, ws, seq, git)
            except GitError as e:
                set_state(s, run, S.HANDED_OFF, f"提交失败：{e}")
                return
            if change is None and settings.ci_provider != "local":
                set_state(s, run, S.HANDED_OFF, "没有可提交的改动")
                return
            if settings.ci_provider == "local":
                if change:
                    run.ci_ref = {"head_sha": run.head_sha, "conclusion": "pass", "source": "local"}
                set_state(s, run, S.AWAITING_REVIEW, d.reason)
                return
            emit(s, "ci.waiting", "run", run.id, actor_id=run.initiator_id, data={})
            s.commit()
            # run stays in VERIFYING — do NOT call set_state here
            return
        if d.action == "handoff":
            set_state(s, run, S.HANDED_OFF, d.reason)
            return
        set_state(s, run, S.FEEDBACK, d.reason)
        feedback = failure_feedback(result)
        repairs += 1
        set_state(s, run, S.REPAIRING, f"第 {repairs} 次修复")


def execute_run(run_id: str) -> None:
    settings = get_settings()
    s = new_session()
    try:
        run = s.get(Run, run_id)
        # ready：首次执行或人工续跑；repairing：代码评审打回后继续修
        resumable = run is not None and (
            run.state == S.READY or (run.kind == "code" and run.state == S.REPAIRING)
        )
        if not resumable:
            return  # idempotent: duplicate enqueue or already handled
        try:
            # External CLI runners own their model/authentication. Do not construct
            # a platform DeepSeek provider just to pass it through an unused slot.
            cli_run = run.kind == "code" and run.runner in {"cli-dsh", "cli-codex"}
            provider = None if cli_run else get_provider(settings)
            if run.kind == "clarify":
                _clarify(s, run, provider)
            elif run.kind == "code":
                _code(s, run, provider, settings)
            elif run.kind == "chat":
                from shipcycle.engine.assistant import execute_chat
                execute_chat(s, run, provider, settings)
            elif run.kind == "workflow":
                from shipcycle.engine.workflow import execute_workflow
                execute_workflow(s, run, provider, settings)
            else:
                raise ValueError(f"execute_run 不处理 {run.kind} 类运行")
        except ProviderError as e:
            s.rollback()
            current = s.get(Run, run_id)
            if current is not None and current.state in S.LIVE:
                set_state(s, current, S.FAILED, str(e))
        except Exception as e:  # noqa: BLE001 - any crash ends the run visibly, never silently
            s.rollback()
            run = s.get(Run, run_id)
            if run is not None and run.state in S.LIVE:
                set_state(s, run, S.FAILED, f"运行异常：{type(e).__name__}: {e}")
    finally:
        s.close()
