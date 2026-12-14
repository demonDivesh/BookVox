"""Check your AI configuration from the terminal:  python check_llm.py   (run inside backend/ with the venv active)"""
import asyncio
import sys

from app.core.config import Settings
from app.services.llm import build_llm, diagnose_llm


async def main() -> int:
    s = Settings()
    print(f"provider={s.llm_provider}  model={s.llm_model or '(unset)'}  base_url={s.llm_base_url}  "
          f"key={'set (' + str(len(s.llm_api_key.get_secret_value())) + ' chars)' if s.llm_api_key else 'NOT SET'}")
    result = await diagnose_llm(build_llm(s))
    if result["ok"]:
        print(f"OK — the model replied: {result['reply']!r}")
        return 0
    print(f"FAILED [{result['code']}]: {result['message']}")
    if result.get("details", {}) and result["details"].get("provider_message"):
        print(f"provider said: {result['details']['provider_message']}")
    return 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
