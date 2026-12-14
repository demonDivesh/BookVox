from functools import lru_cache
from pathlib import Path

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    # Absolute path: works no matter which directory the server is started from.
    model_config = SettingsConfigDict(env_file=BACKEND_DIR / ".env", env_prefix="BOOKVOX_", extra="ignore")

    data_dir: Path = Path("data")
    database_url: str = ""
    max_upload_mb: int = 100
    max_pages: int = 3000
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    log_level: str = "INFO"
    frontend_dist: Path | None = None

    llm_provider: str = "openai_compatible"  # openai_compatible | anthropic | none
    llm_api_key: SecretStr | None = None
    llm_model: str = ""
    llm_base_url: str = "https://api.openai.com/v1"
    llm_timeout_s: float = 90.0

    tts_provider: str = "none"  # none | openai_compatible
    tts_api_key: SecretStr | None = None
    tts_base_url: str = "https://api.openai.com/v1"
    tts_model: str = ""
    tts_voices: str = ""  # comma separated voice ids offered by the provider
    tts_languages: str = ""  # comma separated BCP-47 tags the provider is known to support
    tts_timeout_s: float = 60.0

    ocr_default_lang: str = "eng"
    rate_upload_per_min: int = 10
    rate_ai_per_min: int = 30
    rate_tts_per_min: int = 120

    @property
    def upload_dir(self) -> Path:
        return self.data_dir / "uploads"

    @property
    def db_url(self) -> str:
        return self.database_url or f"sqlite:///{(self.data_dir / 'bookvox.db').resolve()}"

    @property
    def cors_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_mb * 1024 * 1024

    @property
    def llm_missing(self) -> list[str]:
        if self.llm_provider == "none":
            return ["BOOKVOX_LLM_PROVIDER (set to openai_compatible or anthropic)"]
        return [name for name, ok in (("BOOKVOX_LLM_API_KEY", bool(self.llm_api_key)),
                                      ("BOOKVOX_LLM_MODEL", bool(self.llm_model))) if not ok]

    @property
    def llm_configured(self) -> bool:
        return not self.llm_missing


@lru_cache
def get_settings() -> Settings:
    return Settings()
