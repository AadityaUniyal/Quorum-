"""One process-wide lock around PDFium.

PDFium (used through pypdfium2, and by pdfplumber when it renders a page) is not thread-safe: two threads
inside it at once corrupt its heap and kill the whole process. Documents are processed on worker threads and
page images are served concurrently, so every PDFium call goes through this lock.
"""

import threading

PDFIUM_LOCK = threading.RLock()
