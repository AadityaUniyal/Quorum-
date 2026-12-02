"""Test bootstrap: point the app at a throwaway SQLite DB *before* any test module imports it."""
import os
import tempfile

_TMP = tempfile.mkdtemp(prefix="quorum_test_")
os.environ["DATABASE_URL"] = f"sqlite:///{_TMP}/test.db"
os.environ["OUTBOX_RELAY_ENABLED"] = "false"
os.environ["ENVIRONMENT"] = "testing"
