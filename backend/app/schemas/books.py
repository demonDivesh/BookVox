from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

Status = Literal["queued", "processing", "ready", "needs_ocr", "failed"]


class BookOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    title: str
    filename: str
    size_bytes: int
    page_count: int
    status: Status
    status_detail: str | None
    processed_pages: int
    language: str | None
    ocr_used: bool
    scanned_pages: int
    current_page: int
    completion: float = 0.0
    created_at: datetime
    last_opened_at: datetime | None


class UploadOut(BaseModel):
    book: BookOut
    duplicate: bool = False


class BookList(BaseModel):
    items: list[BookOut]
    total: int
    page: int
    page_size: int


class ParagraphOut(BaseModel):
    idx: int
    page: int
    kind: str
    text: str
    narration: list[tuple[int, int]]


class PageOut(BaseModel):
    number: int
    paragraphs: list[ParagraphOut]


class PagesOut(BaseModel):
    book_id: str
    page_count: int
    start: int
    limit: int
    pages: list[PageOut]


class ChapterOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    order: int
    title: str
    level: int
    start_page: int
    start_idx: int
    end_idx: int


class SearchHit(BaseModel):
    paragraph_idx: int
    page: int
    snippet: str


class SearchOut(BaseModel):
    query: str
    total: int
    limit: int
    offset: int
    hits: list[SearchHit]


class OcrRequest(BaseModel):
    lang: str = Field(default="eng", pattern=r"^[A-Za-z_]{2,12}(\+[A-Za-z_]{2,12}){0,3}$")


class ProgressOut(BaseModel):
    current_page: int
    max_page: int
    completion: float
    audio_idx: int
    audio_chunk: int


class ProgressIn(BaseModel):
    current_page: int | None = Field(default=None, ge=1)
    audio_idx: int | None = Field(default=None, ge=0)
    audio_chunk: int | None = Field(default=None, ge=0)
