"""Provider factory. The platform depends only on the Provider protocol."""
from shipcycle.config import Settings
from shipcycle.runners.providers.base import ModelResponse, Provider, ToolCallReq

__all__ = ["ModelResponse", "Provider", "ToolCallReq", "get_provider"]

_override: Provider | None = None


def set_provider_override(p: Provider | None) -> None:
    """Tests only: force a specific provider instance (e.g. a scripted FakeProvider)."""
    global _override
    _override = p


def get_provider(settings: Settings) -> Provider:
    if _override is not None:
        return _override
    if settings.provider == "fake":
        from shipcycle.runners.providers.fake import FakeProvider
        return FakeProvider()
    if settings.provider == "deepseek":
        from shipcycle.runners.providers.deepseek import DeepSeekProvider
        return DeepSeekProvider(settings)
    raise ValueError(f"unknown provider: {settings.provider}")
