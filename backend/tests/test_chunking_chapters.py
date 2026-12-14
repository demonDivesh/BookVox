from app.services.chapters import detect_chapters
from app.services.chunking import ParaRef, build_retrieval_chunks, narration_chunks, split_sentences


def sents(t):
    return [t[s:e] for s, e in split_sentences(t)]


def test_sentence_split_handles_abbreviations_and_decimals():
    t = "Dr. Smith measured 3.14 units. He met Mr. Jones at St. Mary's. It worked! Did it? Yes."
    assert sents(t) == ["Dr. Smith measured 3.14 units.", "He met Mr. Jones at St. Mary's.", "It worked!", "Did it?", "Yes."]


def test_sentence_split_devanagari_danda():
    t = "यह पहला वाक्य है। यह दूसरा वाक्य है।"
    assert len(sents(t)) == 2


def test_narration_chunks_respect_max_and_cover_text():
    long = " ".join(["word"] * 120) + ", and then, " + " ".join(["more"] * 80) + "."
    chunks = narration_chunks(long, max_chars=200)
    assert all(e - s <= 200 for s, e in chunks)
    assert "".join(long[s:e].replace(" ", "") for s, e in chunks) == long.replace(" ", "")
    assert chunks == sorted(chunks)


def test_narration_merges_tiny_sentences():
    chunks = narration_chunks("Yes. We are going to the market now. Okay.")
    assert all(e - s >= 3 for s, e in chunks) and len(chunks) <= 3


def test_retrieval_chunks_group_and_split():
    paras = [ParaRef(i, 1 + i // 3, "body", "x" * 400) for i in range(7)]
    chunks = build_retrieval_chunks(paras, target=900)
    assert chunks[0].para_start == 0 and chunks[-1].para_end == 6
    assert all(len(c.text) <= 1400 for c in chunks)
    giant = [ParaRef(0, 1, "body", ("Sentence number one is here. " * 120).strip())]
    pieces = build_retrieval_chunks(giant, target=900)
    assert len(pieces) > 1 and all(len(p.text) <= 1400 for p in pieces)


def refs(spec):
    return [ParaRef(i, pg, kind, txt) for i, (pg, kind, txt) in enumerate(spec)]


def test_chapters_from_toc():
    p = refs([(1, "heading", "Intro"), (1, "body", "a"), (3, "heading", "Methods"), (3, "body", "b"), (5, "body", "c")])
    ch = detect_chapters(p, [(1, "Intro", 1), (1, "Methods", 3)], 5)
    assert [(c.title, c.start_idx, c.end_idx) for c in ch] == [("Intro", 0, 1), ("Methods", 2, 4)]


def test_chapters_from_heading_pattern_with_front_matter():
    p = refs([(1, "body", "preface"), (2, "heading", "Chapter 1"), (2, "heading", "Origins"), (2, "body", "t"),
              (4, "heading", "Chapter 2: Growth"), (4, "body", "u")])
    ch = detect_chapters(p, [], 4)
    assert ch[0].title == "Front matter"
    assert ch[1].title == "Chapter 1: Origins" and ch[2].title == "Chapter 2: Growth"
    assert ch[-1].end_idx == 5


def test_chapters_fallback_windows():
    p = refs([(n, "body", "t") for n in range(1, 46)])
    ch = detect_chapters(p, [], 45, window_pages=20)
    assert [c.title for c in ch] == ["Pages 1–20", "Pages 21–40", "Pages 41–45"]


def test_no_paragraphs_no_chapters():
    assert detect_chapters([], [], 10) == []


def test_retrieval_chunks_never_span_chapter_boundaries():
    paras = [ParaRef(i, 1, "body", "short paragraph text") for i in range(6)]
    chunks = build_retrieval_chunks(paras, boundaries={3})
    assert [(c.para_start, c.para_end) for c in chunks] == [(0, 2), (3, 5)]
