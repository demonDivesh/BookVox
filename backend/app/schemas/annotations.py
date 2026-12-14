from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class _Out(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class BookmarkIn(BaseModel):
    page_number: int = Field(ge=1)
    paragraph_idx: int | None = Field(default=None, ge=0)
    label: str = Field(default="", max_length=200)


class BookmarkOut(_Out, BookmarkIn):
    id: int
    created_at: datetime


class NoteIn(BaseModel):
    page_number: int = Field(ge=1)
    paragraph_idx: int | None = Field(default=None, ge=0)
    quote: str | None = Field(default=None, max_length=2000)
    content: str = Field(min_length=1, max_length=10000)


class NoteUpdate(BaseModel):
    content: str = Field(min_length=1, max_length=10000)


class NoteOut(_Out, NoteIn):
    id: int
    created_at: datetime
    updated_at: datetime


class HighlightIn(BaseModel):
    page_number: int = Field(ge=1)
    paragraph_idx: int | None = Field(default=None, ge=0)
    text: str = Field(min_length=1, max_length=4000)
    color: str = Field(default="yellow", pattern="^(yellow|green|blue|pink)$")


class HighlightOut(_Out, HighlightIn):
    id: int
    created_at: datetime
