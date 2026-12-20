"""Gate 1 for clarify runs: the model output must match this structure.

Models do not always emit valid JSON, so every failure is turned into field-level
errors the UI can show ("输出不符合 Schema · 第 N 处") instead of raising.
"""
import json

from pydantic import BaseModel, Field, ValidationError, field_validator

TASK_TYPES = ("后端", "前端", "数据", "测试", "文档", "运维")


class Clarification(BaseModel):
    """Format rules follow common practice: Connextra user story, Gherkin acceptance criteria,
    typed and estimated tasks. Each rule is a cheap text check, so a bad answer fails gate 1
    with a field-level message instead of reaching a human reviewer."""
    user_story: str = Field(min_length=10, max_length=1000)
    acceptance_criteria: list[str] = Field(min_length=3, max_length=12)
    tasks: list[str] = Field(min_length=3, max_length=15)

    @field_validator("acceptance_criteria", "tasks")
    @classmethod
    def no_blank_items(cls, items: list[str]) -> list[str]:
        cleaned = [s.strip() for s in items]
        if any(not s for s in cleaned):
            raise ValueError("条目不能为空")
        return cleaned

    @field_validator("user_story")
    @classmethod
    def story_has_role_goal_benefit(cls, v: str) -> str:
        v = v.strip()
        missing = [k for k in ("作为", "我希望", "以便") if k not in v]
        if missing:
            raise ValueError(f"用户故事需包含角色、目标、价值三段（缺少：{'、'.join(missing)}）")
        return v

    @field_validator("acceptance_criteria")
    @classmethod
    def criteria_are_gherkin(cls, items: list[str]) -> list[str]:
        for i, s in enumerate(items, 1):
            missing = [k for k in ("假如", "当", "那么") if k not in s]
            if missing:
                raise ValueError(f"第 {i} 条验收标准不是 假如/当/那么 格式（缺少：{'、'.join(missing)}）")
        return items

    @field_validator("tasks")
    @classmethod
    def tasks_are_typed_and_estimated(cls, items: list[str]) -> list[str]:
        for i, s in enumerate(items, 1):
            if not any(s.startswith(f"[{t}]") for t in TASK_TYPES):
                raise ValueError(f"第 {i} 条任务缺少类型前缀，应为 {'/'.join(f'[{t}]' for t in TASK_TYPES)} 之一")
            if "预估" not in s:
                raise ValueError(f"第 {i} 条任务缺少工作量预估（预估 Nh）")
        return items


class ClarifyCheck(BaseModel):
    ok: bool
    clarification: Clarification | None = None
    errors: list[dict] = Field(default_factory=list)


def validate_clarification(raw: str) -> ClarifyCheck:
    """Parse and validate raw model text. Never raises."""
    try:
        data = json.loads(raw)
    except (json.JSONDecodeError, TypeError) as e:
        return ClarifyCheck(ok=False, errors=[{"loc": [], "msg": f"不是合法 JSON：{e}"}])
    try:
        clar = Clarification.model_validate(data)
    except ValidationError as e:
        errs = [{"loc": list(err["loc"]), "msg": err["msg"]} for err in e.errors()]
        return ClarifyCheck(ok=False, errors=errs)
    return ClarifyCheck(ok=True, clarification=clar)
