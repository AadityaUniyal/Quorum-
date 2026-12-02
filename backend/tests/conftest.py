"""Test bootstrap: point the app at a throwaway database *before* any test module imports it."""
import os
import tempfile

_TMP = tempfile.mkdtemp(prefix="quorum_test_")
# CI also runs the suite against a real Postgres by setting TEST_DATABASE_URL; SQLite is the quick local default.
os.environ["DATABASE_URL"] = os.environ.get("TEST_DATABASE_URL") or f"sqlite:///{_TMP}/test.db"
os.environ["OUTBOX_RELAY_ENABLED"] = "false"
os.environ["ENVIRONMENT"] = "testing"
