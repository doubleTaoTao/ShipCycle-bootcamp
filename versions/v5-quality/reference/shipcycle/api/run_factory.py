"""Create a run row: per-project number, trace id, run.created event. Committed before dispatch."""
from sqlalchemy.orm import Session

from shipcycle.config import get_settings
from shipcycle.engine.events import emit
from shipcycle.ids import new_id, new_trace_id
from shipcycle.store.tables_core import Project, User
from shipcycle.store.tables_runs import Run


def create_run(s: Session, project: Project, user: User, kind: str, title: str, inp: dict,
               requirement_id: str | None = None, runner: str | None = None) -> Run:
    st = get_settings()
    project.run_seq += 1
    run = Run(id=new_id("run"), number=f"{project.key}-R-{project.run_seq}", project_id=project.id,
              requirement_id=requirement_id, kind=kind, title=title[:256],
              runner=runner or st.runner_default,
              max_repairs=st.max_repairs, initiator_id=user.id, responsible_id=user.id,
              trace_id=new_trace_id(), input=inp)
    s.add(run)
    s.flush()
    emit(s, "run.created", "run", run.id, project_id=project.id, trace_id=run.trace_id,
         actor_id=user.id, data={"kind": kind, "number": run.number})
    s.commit()
    return run


def reload_run(s: Session, run_id: str) -> Run:
    """After inline execution another session wrote the row; drop our cached copy."""
    s.expire_all()
    return s.get(Run, run_id)
