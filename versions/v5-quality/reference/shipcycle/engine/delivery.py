"""Publish verified workspace changes to git: commit, PR, CodeChange row, CI status."""
from sqlalchemy.orm import Session

from shipcycle.config import Settings, get_settings
from shipcycle.engine.events import emit
from shipcycle.engine.git_provider import GitProvider
from shipcycle.runners.workspace import Workspace
from shipcycle.store.tables_code import CodeChange
from shipcycle.store.tables_core import Requirement
from shipcycle.store.tables_runs import Run


def ci_status(run: Run) -> str | None:
    if not run.head_sha:
        return None
    if run.ci_ref and run.ci_ref.get("head_sha") == run.head_sha:
        return run.ci_ref.get("conclusion")
    return "pending"


def _pr_body(settings: Settings, run: Run, req: Requirement | None) -> str:
    base = settings.public_base_url.rstrip("/")
    inp = run.input or {}
    lines = []
    if req is not None:
        lines.append(f"需求：{base}/requirements/{req.number}")
    if inp.get("spec_id"):
        lines.append(f"规格包：{base}/specs/{inp['spec_id']}")
    lines.append(f"运行：{base}/runs/{run.number}")
    return "\n".join(lines)


def publish_changes(s: Session, run: Run, ws: Workspace, cycle_seq: int,
                    git: GitProvider) -> CodeChange | None:
    files = ws.changed_files()
    if not files:
        return None
    settings = get_settings()
    branch = f"ai/run-{run.number}"
    trailers = [f"ShipCycle-Run: {run.id}", f"ShipCycle-Cycle: {cycle_seq}"]
    inp = run.input or {}
    if inp.get("spec_id"):
        trailers.append(f"ShipCycle-Spec: {inp['spec_id']} v{inp.get('spec_version')}")
    req = s.get(Requirement, run.requirement_id) if run.requirement_id else None
    if req is not None:
        trailers.append(f"ShipCycle-Requirement: {req.number}")
    message = "\n".join([f"{run.number}: {run.title}", "", *trailers])

    ref = git.commit(branch, ws.read_changes(files), message)
    pr = None
    if run.pr_url is None:
        pr = git.open_pr(branch, f"[{run.number}] {run.title}", _pr_body(settings, run, req))
        run.pr_url = pr.url
    run.head_sha = ref.sha

    change = CodeChange(run_id=run.id, cycle_seq=cycle_seq, branch=ref.branch, commit_hash=ref.sha,
                        files_changed=files, patch=ws.diff(), diff_url=git.diff_url(pr, run.id))
    s.add(change)
    emit(s, "code.committed", "run", run.id, actor_id=run.initiator_id,
         data={"cycle": cycle_seq, "branch": branch, "commit": ref.sha, "files": files})
    s.commit()
    return change
