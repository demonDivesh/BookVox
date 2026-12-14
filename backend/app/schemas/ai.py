from typing import Literal

from pydantic import BaseModel, Field, model_validator

Language = Literal["en", "hinglish"]
Mode = Literal["simple", "detailed", "deep"]
Action = Literal["explain", "simplify", "examples", "revision_notes"]


class ExplainRequest(BaseModel):
    scope: Literal["selection", "paragraph", "page", "chapter"]
    text: str | None = Field(default=None, max_length=6000)
    paragraph_idx: int | None = Field(default=None, ge=0)
    page: int | None = Field(default=None, ge=1)
    chapter_id: int | None = None
    language: Language = "en"
    mode: Mode = "detailed"
    action: Action = "explain"
    refresh: bool = False

    @model_validator(mode="after")
    def _check_scope(self):
        need = {"selection": self.text and self.text.strip(), "paragraph": self.paragraph_idx is not None,
                "page": self.page, "chapter": self.chapter_id is not None}[self.scope]
        if not need:
            raise ValueError(f"scope '{self.scope}' requires "
                             f"{ {'selection': 'text', 'paragraph': 'paragraph_idx', 'page': 'page', 'chapter': 'chapter_id'}[self.scope] }")
        return self


class SourceRef(BaseModel):
    page: int
    paragraph_idx: int | None = None
    snippet: str | None = None


class ExplainResponse(BaseModel):
    text: str
    cached: bool
    language: Language
    mode: Mode
    action: str
    scope: str
    condensed: bool = False
    sources: list[SourceRef]
    model: str


class SummarizeRequest(BaseModel):
    scope: Literal["chapter", "pages", "book"]
    chapter_id: int | None = None
    page_start: int | None = Field(default=None, ge=1)
    page_end: int | None = Field(default=None, ge=1)
    style: Literal["summary", "revision_notes"] = "summary"
    language: Language = "en"
    mode: Mode = "simple"
    refresh: bool = False

    @model_validator(mode="after")
    def _check(self):
        if self.scope == "chapter" and self.chapter_id is None:
            raise ValueError("scope 'chapter' requires chapter_id")
        if self.scope == "pages":
            if self.page_start is None or self.page_end is None or self.page_end < self.page_start:
                raise ValueError("scope 'pages' requires page_start <= page_end")
            if self.page_end - self.page_start >= 60:
                raise ValueError("a page range may span at most 60 pages")
        return self


class ChatRequest(BaseModel):
    question: str = Field(min_length=1, max_length=2000)
    language: Language = "en"
    mode: Mode = "detailed"
    current_page: int | None = Field(default=None, ge=1)


class ChatMessageOut(BaseModel):
    id: int
    role: Literal["user", "assistant"]
    content: str
    sources: list[SourceRef] | None = None


class ChatResponse(BaseModel):
    answer: str
    sources: list[SourceRef]
    grounded: bool
    model: str
