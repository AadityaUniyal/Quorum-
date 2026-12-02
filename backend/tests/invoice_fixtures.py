"""Thin re-export so tests share the generators the in-app benchmark uses."""

from app.services.benchmark_pdfs import LAYOUTS as ALL
from app.services.benchmark_pdfs import make_european, make_inline, make_modern

__all__ = ["ALL", "make_european", "make_inline", "make_modern"]
