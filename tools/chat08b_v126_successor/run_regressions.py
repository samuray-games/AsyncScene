from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
EXPECTED_SOURCE_SHA256 = "87e995e0ad4a1dbc6a019e49261de280caa59289b8a020715cbcb49a29bbd2f9"


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def candidate_files():
    return sorted(
        path for path in ROOT.rglob("*")
        if path.is_file()
        and "__pycache__" not in path.parts
        and path.suffix != ".pyc"
    )


def main() -> int:
    base = Path(os.environ.get("CHAT08B_CHECKPOINT_BASE", "/private/tmp"))
    if not base.is_dir():
        raise SystemExit(f"checkpoint base is unavailable: {base}")
    run_root = Path(tempfile.mkdtemp(prefix="chat08b-v126-successor-", dir=base))
    run_root.chmod(0o700)
    snapshot = run_root / "pretest-candidate"
    snapshot.mkdir(mode=0o700)
    test_state = run_root / "test-state"
    test_state.mkdir(mode=0o700)

    manifest = json.loads((ROOT / "FIXTURE_MANIFEST.json").read_text())
    records = []
    for path in candidate_files():
        relative = path.relative_to(ROOT)
        target = snapshot / relative
        target.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        shutil.copyfile(path, target)
        target.chmod(0o600)
        records.append({"path": relative.as_posix(), "sha256": sha256(target)})

    for record in records:
        copied = snapshot / record["path"]
        if sha256(copied) != record["sha256"]:
            failure = run_root / "failure.txt"
            failure.write_text(f"Pretest snapshot verification failed: {record['path']}\n")
            failure.chmod(0o600)
            print(f"PREFLIGHT=FAIL_SNAPSHOT_HASH\nPRESERVED_ARTIFACTS={run_root}")
            return 2

    snapshot_manifest = {
        "kind": "LOCAL_RESTRICTED_PRETEST_SNAPSHOT",
        "candidate": manifest["candidate"],
        "source_commit": manifest["source"]["commit"],
        "files": records,
    }
    sums = snapshot / "SNAPSHOT_SHA256SUMS.json"
    sums.write_text(json.dumps(snapshot_manifest, indent=2) + "\n")
    sums.chmod(0o600)

    fixture_path = snapshot / manifest["source"]["fixturePath"]
    if (manifest["source"]["sha256"] != EXPECTED_SOURCE_SHA256
            or sha256(fixture_path) != EXPECTED_SOURCE_SHA256):
        failure = run_root / "failure.txt"
        failure.write_text("Pinned public fixture SHA-256 mismatch; tests were not run.\n")
        failure.chmod(0o600)
        print(f"PREFLIGHT=FAIL_FIXTURE_HASH\nPRESERVED_ARTIFACTS={run_root}")
        return 2

    if sys.version_info < (3, 13):
        failure = run_root / "failure.txt"
        failure.write_text(f"Python 3.13+ required; found {sys.version.split()[0]}.\n")
        failure.chmod(0o600)
        print(f"PREFLIGHT=FAIL_PYTHON_VERSION\nPRESERVED_ARTIFACTS={run_root}")
        return 2

    env = os.environ.copy()
    env["CHAT08B_TEST_DB_ROOT"] = str(test_state)
    env["PYTHONPATH"] = str(snapshot) + os.pathsep + env.get("PYTHONPATH", "")
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    command = [
        sys.executable, "-m", "unittest", "discover",
        "-s", str(snapshot / "tests"), "-p", "test_*.py", "-v",
    ]
    result = subprocess.run(command, cwd=snapshot, env=env, text=True,
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    log = run_root / "test.log"
    log.write_text(result.stdout)
    log.chmod(0o600)
    print(result.stdout, end="")
    print(f"LOCAL_PRETEST_SNAPSHOT={snapshot}")
    print(f"LOCAL_TEST_ARTIFACTS={test_state}")
    if result.returncode:
        print(f"FAILURE_ARTIFACTS_PRESERVED={run_root}")
        return result.returncode
    print(f"CHECKPOINT_PRESERVED={run_root}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
