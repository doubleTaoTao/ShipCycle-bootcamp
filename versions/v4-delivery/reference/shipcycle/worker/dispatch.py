"""Hand a ready run to the executor: RQ queue by default, in-process when RUN_MODE=inline.

Callers must commit the run row before dispatching, otherwise the worker (or the
inline executor's own session) cannot see it.
"""
from shipcycle.config import get_settings

QUEUE_NAME = "runs"


def dispatch_run(run_id: str) -> str:
    st = get_settings()
    if st.run_mode == "inline":
        from shipcycle.engine.executor import execute_run
        execute_run(run_id)
        return "inline"
    from redis import Redis
    from rq import Queue
    job_timeout = max(st.harness_timeout_s, st.cli_timeout_s) * (st.max_repairs + 1) + 120
    Queue(QUEUE_NAME, connection=Redis.from_url(st.redis_url)).enqueue(
        "shipcycle.engine.executor.execute_run", run_id, job_timeout=job_timeout)
    return "queue"
