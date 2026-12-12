"""Only B1 SQL checks, real migrations, disposable Postgres; never an external DB."""
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

root = Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix="kamrai-b1-") as work:
    sandbox = Path(work)
    tests = sandbox / "supabase/tests"
    tests.mkdir(parents=True)
    shutil.copytree(root / "supabase/migrations", sandbox / "supabase/migrations")
    shutil.copytree(root / "supabase/tests/support", tests / "support")
    shutil.copy2(root / "supabase/tests/run.sh", tests / "run.sh")
    shutil.copy2(root / "supabase/tests/14_pilot_b1.test.sql", tests / "14_pilot_b1.test.sql")
    env = os.environ.copy()
    env.pop("TEST_DATABASE_URL", None)
    result = subprocess.run(["bash", str(tests / "run.sh")], cwd=sandbox, env=env, text=True, capture_output=True)
    print(result.stdout, end="")
    print(result.stderr, end="")
    raise SystemExit(result.returncode)
