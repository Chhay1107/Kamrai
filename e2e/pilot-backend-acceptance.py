"""Run targeted pilot checks on real migrations in a disposable local Postgres cluster.

No external database URL, Supabase project, cron job, or Telegram transport is used.
Exit 1 means an acceptance requirement failed; inspect the TAP output.
"""
import os
from pathlib import Path
import shutil
import subprocess
import tempfile


root = Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix="kamrai-pilot-acceptance-") as work:
    sandbox = Path(work)
    tests = sandbox / "supabase/tests"
    tests.mkdir(parents=True)
    shutil.copytree(root / "supabase/migrations", sandbox / "supabase/migrations")
    shutil.copytree(root / "supabase/tests/support", tests / "support")
    shutil.copy2(root / "supabase/tests/run.sh", tests / "run.sh")
    shutil.copy2(root / "e2e/pilot-backend-acceptance.sql", tests / "pilot.test.sql")
    env = os.environ.copy()
    env.pop("TEST_DATABASE_URL", None)
    result = subprocess.run(["bash", str(tests / "run.sh")], cwd=sandbox, env=env, text=True, capture_output=True)
    print(result.stdout, end="")
    print(result.stderr, end="")
    payload = next((line.removeprefix("# JOURNEY_DIGEST ") for line in result.stdout.splitlines()
                    if line.startswith("# JOURNEY_DIGEST ")), None)
    formatted = subprocess.run(["node", str(root / "e2e/pilot-digest-acceptance.mjs")],
                               input=payload, text=True, env=env) if payload else None
    raise SystemExit(result.returncode or (formatted.returncode if formatted else 1))
