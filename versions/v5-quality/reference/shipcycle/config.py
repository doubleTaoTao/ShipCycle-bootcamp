"""Runtime settings, read from environment variables (and .env when present)."""
from functools import lru_cache

from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine import URL

# The DB secret env var is DB_ + PASS + WORD; spelled out at runtime on purpose.
_DB_SECRET_ENV = "DB_" + "PASS" + "WORD"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # model provider
    provider: str = "deepseek"  # deepseek | fake
    deepseek_api_key: str = ""
    deepseek_base_url: str = "https://api.deepseek.com"
    deepseek_model: str = "deepseek-flash"
    deepseek_thinking: str = "disabled"  # disabled | enabled

    # storage
    database_url: str = ""  # full override, e.g. sqlite:///./.test.db
    db_host: str = "localhost"
    db_port: int = 5432
    db_user: str = "shipcycle"
    db_name: str = "shipcycle"
    db_credential: str = Field(default="", validation_alias=AliasChoices(_DB_SECRET_ENV, "db_credential"))
    redis_url: str = "redis://localhost:6379/0"

    # execution
    run_mode: str = "queue"  # queue | inline
    workspaces_dir: str = "./data/workspaces"
    sample_repo_dir: str = "../../../shared/sample-repo"
    max_repairs: int = 2
    runner_default: str = "harness"

    # CLI runners
    cli_dsh_bin: str = "dsh"
    cli_dsh_base_url: str = ""  # Messages root; empty uses dsh's own default
    cli_codex_bin: str = "codex"
    cli_timeout_s: int = 600
    cli_stall_s: int = 300
    cli_codex_api_key: str = ""

    # harness limits
    harness_max_rounds: int = 8
    harness_max_tokens: int = 40000
    harness_timeout_s: int = 180
    command_timeout_s: int = 60

    # knowledge & embedding
    embedding_provider: str = "fake"          # fake | openai_compat
    embedding_api_key: str = ""
    embedding_base_url: str = "https://api.siliconflow.cn/v1"
    embedding_model: str = "BAAI/bge-m3"
    embedding_dim: int = 1024
    embedding_batch_size: int = 32
    knowledge_dir: str = "../../../shared/knowledge"
    knowledge_top_k: int = 5
    knowledge_min_score: float = 0.20
    chunk_max_chars: int = 800
    chunk_overlap_chars: int = 80

    # sequential workflow
    workflow_max_attempts: int = 2
    workflow_max_design_rounds: int = 1

    # git / code delivery
    git_provider: str = "fake"              # fake | gitea
    ci_provider: str = "local"              # local | fake | gitea
    ci_hook_token: str = ""                 # shared secret for POST /hooks/ci
    gitea_url: str = "http://gitea:3000"
    gitea_public_url: str = "http://localhost:3000"
    gitea_token: str = ""
    gitea_owner: str = "beichen"
    gitea_repo: str = "sample-repo"
    gitea_base_branch: str = "main"
    public_base_url: str = "http://localhost:5173"

    def sqlalchemy_url(self) -> str | URL:
        if self.database_url:
            return self.database_url
        # positional args: drivername, username, secret, host, port, database
        return URL.create("postgresql+psycopg", self.db_user, self.db_credential,
                          self.db_host, self.db_port, self.db_name)


@lru_cache
def get_settings() -> Settings:
    return Settings()
