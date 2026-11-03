"""Project-local settings; never reads the v10 or parent-folder .env files."""
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent

class Settings(BaseSettings):
    supabase_url: str = ""
    supabase_publishable_key: str = ""
    supabase_secret_key: str = ""
    kimi_api_key: str = ""
    kimi_url: str = "https://api.moonshot.ai/v1"
    kimi_model: str = ""
    # Optional CA bundle for a self-hosted Kimi server; empty = use the operating system's certificate store.
    kimi_ca_cert: str = ""
    # Parallel LLM requests during classification (each request = 8 candidates).
    llm_concurrency: int = 4
    paddle_device: str = "cpu"
    # auto: read the PDF's own text layer when a page has one, OCR only image-only pages; ocr: always OCR.
    pdf_text_mode: str = "auto"
    paddle_render_dpi: int = 160
    paddle_use_doc_orientation: bool = True
    paddle_use_doc_unwarping: bool = False
    paddle_use_textline_orientation: bool = False
    worker_poll_seconds: float = 3.0
    worker_page_batch_size: int = 1
    local_pdf_dir: str = str(BACKEND_DIR / "local_pdfs")
    local_worker_cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"
    max_local_pdf_mb: int = 2048

    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    @classmethod
    def settings_customise_sources(
        cls, settings_cls, init_settings, env_settings, dotenv_settings, file_secret_settings
    ):
        # Only this project's backend/.env is read. Parent or shell .env values are ignored.
        return (init_settings, dotenv_settings)

settings = Settings()
