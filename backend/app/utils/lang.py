import re

_SCRIPTS = [
    ("hi", re.compile(r"[\u0900-\u097F]")),
    ("ar", re.compile(r"[\u0600-\u06FF]")),
    ("ru", re.compile(r"[\u0400-\u04FF]")),
    ("ja", re.compile(r"[\u3040-\u30FF]")),
    ("ko", re.compile(r"[\uAC00-\uD7AF]")),
    ("zh", re.compile(r"[\u4E00-\u9FFF]")),
    ("th", re.compile(r"[\u0E00-\u0E7F]")),
    ("el", re.compile(r"[\u0370-\u03FF]")),
]
_STOP = {
    "en": "the and of to in is that it for with as was on are by this be at or from have not".split(),
    "es": "el la de que y en los se del las por un para con no una su al es lo como más".split(),
    "fr": "le la les de des du et en un une que qui dans pour pas sur au avec est ce se".split(),
    "de": "der die das und ist in den von zu mit nicht sich des auf für ein eine auch dem".split(),
    "pt": "o a os as de do da que e em um uma para com não se por mais dos como foi".split(),
    "it": "il lo la le di che e in un una per con non si del della dei gli è come più".split(),
}
_WORD = re.compile(r"[^\W\d_]+", re.UNICODE)


def detect_language(text: str) -> str:
    """Heuristic detection (script + stopwords). Returns a BCP-47 tag or 'und' when unsure.

    Devanagari is reported as 'hi' although it is shared with Marathi/Nepali; Han text as 'zh'.
    """
    sample = text[:30000]
    letters = len(_WORD.findall(sample))
    if letters < 30:
        return "und"
    total = sum(len(m) for m in _WORD.findall(sample)) or 1
    for tag, rx in _SCRIPTS:
        if len(rx.findall(sample)) / total >= 0.3:
            return tag
    words = [w.lower() for w in _WORD.findall(sample)]
    scores = {lang: sum(1 for w in words if w in set(sw)) / len(words) for lang, sw in _STOP.items()}
    best = max(scores, key=scores.get)
    return best if scores[best] >= 0.12 else "und"
