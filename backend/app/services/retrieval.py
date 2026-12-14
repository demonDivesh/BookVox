"""Replaceable retrieval interface; default implementation is SQLite FTS5 (BM25) with page-hint support."""
import re
from typing import Protocol

from sqlalchemy.orm import Session

from app.models import Chunk
from app.repositories import content as repo

STOPWORDS = set("""a an the and or but if then of to in on at by for with from as is are was were be been being this that
these those it its i you he she we they me my your our their what which who whom how why when where do does did can
could should would will shall may might about into over under between explain tell give show me please also than so
not no yes more most some any each other such only own same too very just book chapter page pages topic concept""".split())
_PAGE_HINT = re.compile(r"\b(?:page|pg|p)\.?\s*(\d{1,4})\b", re.I)


class Retriever(Protocol):
    def retrieve(self, db: Session, book_id: str, question: str, *, k: int = 6,
                 current_page: int | None = None) -> list[Chunk]: ...


class FtsRetriever:
    def retrieve(self, db, book_id, question, *, k=6, current_page=None):
        found: list[Chunk] = []
        seen: set[int] = set()

        def add(chunks):
            for c in chunks:
                if c.id not in seen and len(found) < k:
                    seen.add(c.id); found.append(c)

        if m := _PAGE_HINT.search(question):
            add(repo.chunks_for_page(db, book_id, int(m.group(1))))
        elif current_page and re.search(r"\b(this|current|here)\b.*\b(page|section|part)\b", question, re.I):
            add(repo.chunks_for_page(db, book_id, current_page, limit=2))
        match = repo.fts_query(question, STOPWORDS)
        if match:
            add(repo.fts_search(db, book_id, match, k))
        return found
