"""Hand a ready run to the executor: RQ queue by default, in-process when RUN_MODE=inline.

Callers must commit the run row before dispatching, otherwise the worker (or the
inline executor's own session) cannot see it.
"""
from shipcycle.config import get_settings

RUN_QUEUE_NAME = "runs"
CLI_QUEUE_NAME = "cli-runs"


def queue_name_for_runner(kind: str, runner: str) -> str:
    """Keep external CLI jobs on a host queue with the installed binaries."""
    if kind == "code" and runner in {"cli-dsh", "cli-codex"}:
        return CLI_QUEUE_NAME
    return RUN_QUEUE_NAME


def dispatch_run(run_id: str) -> str:
    st = get_settings()
    if st.run_mode == "inline":
        from shipcycle.engine.executor import execute_run
        execute_run(run_id)
        return "inline"
    from redis import Redis
    from rq import Queue

    from shipcycle.store.db import new_session
    from shipcycle.store.tables_runs import Run

    with new_session() as s:
        run = s.get(Run, run_id)
        queue_name = queue_name_for_runner(run.kind, run.runner) if run else RUN_QUEUE_NAME
    job_timeout = max(st.harness_timeout_s, st.cli_timeout_s) * (st.max_repairs + 1) + 120
    Queue(queue_name, connection=Redis.from_url(st.redis_url)).enqueue(
        "shipcycle.engine.executor.execute_run", run_id, job_timeout=job_timeout)
    return "queue"
