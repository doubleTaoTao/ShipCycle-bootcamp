"""Database-backed Recorder for the harness: one row per model call and per tool call."""
from sqlalchemy.orm import Session

from shipcycle.engine.events import emit
from shipcycle.harness.hooks import ToolRecord
from shipcycle.runners.providers.base import ModelResponse
from shipcycle.store.tables_runs import ModelCall, Run, ToolCall


class DbRecorder:
    def __init__(self, s: Session, run: Run, provider_name: str, model: str, cycle_seq: int | None):
        self.s, self.run, self.provider, self.model, self.cycle_seq = s, run, provider_name, model, cycle_seq

    def model_call(self, round_no: int, resp: ModelResponse, error: str | None = None) -> None:
        self.s.add(ModelCall(run_id=self.run.id, cycle_seq=self.cycle_seq, round=round_no,
                             provider=self.provider, model=self.model,
                             prompt_tokens=resp.prompt_tokens, completion_tokens=resp.completion_tokens,
                             latency_ms=resp.latency_ms, status="error" if error else "ok", error=error))
        self.s.commit()

    def tool_call(self, round_no: int, rec: ToolRecord) -> None:
        self.s.add(ToolCall(run_id=self.run.id, cycle_seq=self.cycle_seq, round=round_no, name=rec.name,
                            args=rec.args, allowed=rec.allowed, status=rec.status,
                            result_summary=rec.result_summary, duration_ms=rec.duration_ms))
        emit(self.s, "run.tool_called", "run", self.run.id, project_id=self.run.project_id,
             trace_id=self.run.trace_id, data={"cycle": self.cycle_seq, "name": rec.name, "status": rec.status})
        self.s.commit()
