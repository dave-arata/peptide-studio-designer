"""Offline Scheduler acceptance for Windows. No live profile, queue or remote device."""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import venv
from unittest.mock import patch

SCRIPT = Path(__file__).resolve()
DESIGNER = SCRIPT.parents[1]
STAGES = ("create", "resume", "review")
REFERENCE = "779fbfd0c6f7ef53835ecef9b026c1f9a75691a3ff1e9b6d9f4628e09e404506"
PDB = ("ATOM      1  CA  ALA A   1       0.000   0.000   0.000  1.00 20.00           C  \n"
       "ATOM      2  CA  GLY A   2       3.800   0.000   0.000  1.00 20.00           C  \nEND\n")


def require(condition, description):
    if not condition:
        raise AssertionError(description)


def refuses(fn, message):
    try:
        fn()
    except ValueError as exc:
        require(message in str(exc), f"Unexpected refusal: {exc}")
    else:
        raise AssertionError("Expected refusal: " + message)


def dump(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False)


def compare(temp, phase, manifest):
    # Keep ordered lists, including task order and option order. The source tree
    # is placed at the same path for every phase to simulate an in-place update.
    text = dump(manifest).replace(dump(str(temp))[1:-1], "<temp>")
    state = temp / "contract.json"
    if phase == "create":
        state.write_text(text, encoding="utf-8")
    else:
        prior = json.loads(state.read_bytes())
        actual = json.loads(text)
        changed = [k for k in prior if prior[k] != actual.get(k)]
        require(prior == actual, "Changed contract sections: " + ", ".join(changed))
    return sha256(text.encode()).hexdigest()


def publication_race(link, temp, phase):
    # Simulate a stale negative lookup while the winning writer's file is
    # already open for reading, the original WinError 5 failure mode.
    folder = temp / ("publication-" + phase)
    folder.mkdir()
    path = folder / "structure.pdb"
    blob = PDB.encode()
    path.write_bytes(blob)
    exists = Path.exists
    for proposed in (blob, b"conflicting input"):
        missed = []

        def stale(candidate):
            if candidate == path and not missed:
                missed.append(True)
                return False
            return exists(candidate)

        with path.open("rb") as held, patch.object(Path, "exists", stale):
            if proposed == blob:
                link._publish_input(path, proposed)
            else:
                refuses(lambda: link._publish_input(path, proposed), "differs from this snapshot")
            require(missed and held.read() == blob and path.read_bytes() == blob, "Winning input changed")
        require(list(folder.iterdir()) == [path], "Temporary file leaked after publication race")
    print("An open winning snapshot survived a matching retry and a conflicting retry.")


def trial(phase):
    root = Path.cwd().resolve()
    temp = root.parent
    require(root.name == "engine" and temp == Path(tempfile.gettempdir()).resolve()
            and temp.name.startswith("ps-queue-acceptance-") and (temp / "marker").read_text() == phase,
            "Refusing to run a queue trial outside its own temporary fixture")
    # The only allowed child is the local synthetic inspection. Verify that
    # dispatcher ownership is neither deferred to another service nor sent away.
    launches = []
    worker = root / ".venv/Scripts/python.exe"

    def guard(event, args):
        if event in ("socket.connect", "socket.getaddrinfo", "os.system"):
            raise RuntimeError("This rehearsal is offline")
        if event == "subprocess.Popen":
            exe, command, cwd, _ = args
            # On Windows the audit event carries the serialized command line.
            prefix = subprocess.list2cmdline([str(worker), "-X", "utf8", "-B", "-u",
                                              str(root / "studio_dispatch.py"), "run"])
            match = re.fullmatch(re.escape(prefix) + r" ([a-f0-9]{32}) Local\\StudioCompute-[a-f0-9]{32}", command)
            require(phase == "resume" and (exe is None or Path(exe).resolve() == worker)
                    and Path(cwd).resolve() == root and match, "Unexpected child process")
            launches.append(match.group(1))

    sys.addaudithook(guard)
    sys.path.insert(0, str(root))
    import studio_queue as q
    import studio_artifacts as artifacts
    import studio_link as link
    import studio_devices as devices
    import studio_dispatch as dispatch
    import msvcrt

    require(q.ROOT == root and q.HOME == root / "runs/studio-queue", "Unsafe queue directory")
    require(q.PY["main"] == worker and worker.is_file(), "Isolated worker unavailable")
    registry = q.catalog()
    menu = q.protocols.menu(registry)
    require(set(registry) == set(menu) and tuple(menu) == tuple(q.protocols.PUBLIC),
            "Registered workers and the ordered public menu disagree")
    contract = artifacts.contract(menu)
    require(set(contract["tasks"]) == set(menu), "Missing campaign contract")
    manifest = dict(order=list(menu), registry=registry, forms=menu, artifacts=contract)
    signature = compare(temp, phase, manifest)
    print(phase, len(menu), "tasks,", sum(len(v["fields"]) for v in menu.values()),
          "fields, schema SHA-256", signature, flush=True)
    require(signature == REFERENCE, "Task schema drifted from the 1.0.0 candidate. Review the changes.")
    publication_race(link, temp, phase)
    request = dict(title="Synthetic", revision=0, identity="a" * 64, digest=link.sha(PDB.encode()),
                   pdb=PDB, atoms=[], action="submit", kind="inspect", receipt=True,
                   settings=dict(positions="", radius=4))
    ticket = temp / "receipts.json"
    with q.db(True) as con:
        require(list(devices.registry(con)) == ["local"], "Unexpected device in test queue")
        require(con.execute("PRAGMA integrity_check").fetchone()[0] == "ok", "Damaged test database")

    def status(task):
        return link.execute(q, dict(request, action="status", taskId=task))

    def history():
        return {r["id"]: r["state"] for r in link.execute(q, dict(request, action="history"))}

    with patch.object(q, "wake") as wake:
        if phase == "create":
            require(not history(), "Expected a new queue")
            # Both submitters observe a miss before either obtains the write
            # lock. The real second lookup, inside BEGIN IMMEDIATE, must dedupe.
            gate, local, find = threading.Barrier(2), threading.local(), link.find

            def synchronize(*args):
                row = find(*args)
                if not getattr(local, "seen", False):
                    local.seen = True
                    require(row is None, "First read was not a race")
                    gate.wait(timeout=15)
                return row

            with patch.object(link, "find", synchronize), ThreadPoolExecutor(max_workers=2) as pool:
                receipts = list(pool.map(lambda _: link.execute(q, dict(request)), range(2)))
            first = receipts[0]["id"]
            require(first == receipts[1]["id"] and sum(x["created"] for x in receipts) == 1,
                    "Duplicate or ambiguous insertion")
            require(history() == {first: "Held"} and not wake.called, "Held request started work")
            q.change("cancel", first)
            retry = link.execute(q, request)
            second = retry["id"]
            require(retry["created"] and first != second and status(first)["state"] == "Cancelled",
                    "Explicit retry replaced the original")
            q.change("pauseQueue", "")
            q.change("release", second)
            refuses(lambda: q.change("release", second), "changed state")
            # Add a synthetic, separate stale local task with no live monitor.
            other = link.execute(q, dict(request, revision=1))
            third = other["id"]
            with q.db(True) as con:
                q.setstate(con, third, "Running", "Synthetic missing monitor")
            try:
                with q.db(True) as con:
                    q.setstate(con, second, "Failed", "Uncommitted change")
                    raise InterruptedError
            except InterruptedError:
                pass
            require(history() == {first: "Cancelled", second: "Queued"}, "Unexpected persisted state")
            ticket.write_text(dump([first, second, third]), encoding="ascii")
            print("Concurrent submits returned one insertion. Explicit retry retained the cancelled ID.")
        else:
            first, second, third = json.loads(ticket.read_bytes())
            stale = dict(request, action="status", revision=1, taskId=third)
            require(status(first)["state"] == "Cancelled", "Lost the first receipt")
            if phase == "resume":
                require(status(second)["state"] == "Queued", "Uncommitted history leaked")
                with q.db() as con:
                    require(q.setting(con, "pause") == "1", "Lost queue pause")
                dispatch.tick({})
                require(not launches and link.execute(q, stale)["state"] == "Interrupted",
                        "A lost local monitor silently relaunched")
                require(not link.execute(q, request)["created"], "A pending request was duplicated")
                q.change("startQueue", "")
                require(shutil.disk_usage(root).free >= 6 * 1024**3, "Scheduler requires 6 GiB free")
                # Another dispatcher holds the real Windows byte lock. This
                # dispatcher must exit without claiming the queued task.
                with (q.HOME / "scheduler.lock").open("a+b") as lock:
                    lock.seek(0)
                    msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
                    try:
                        dispatch.dispatch()
                        require(not launches and status(second)["state"] == "Queued",
                                "An occupied dispatcher lock allowed another worker")
                    finally:
                        lock.seek(0)
                        msvcrt.locking(lock.fileno(), msvcrt.LK_UNLCK, 1)
                dispatch.dispatch()
                dispatch.dispatch()
                require(launches == [second], "Unexpected number or identity of workers")
                print("Paused state survived restart. Lost local monitor interrupted. Occupied lock blocked launch.")
                print("One CPU worker across two unlocked dispatch cycles.")
            if history() != {first: "Cancelled", second: "Complete"}:
                worker_log = q.HOME / "jobs" / second / "task.log"
                raise AssertionError(f"History {history()}\n" + worker_log.read_text(encoding="utf8")[-1800:])
            require(link.execute(q, stale)["state"] == "Interrupted", "Lost interruption record")
            completed = link.execute(q, request)
            require(not completed["created"] and completed["id"] == second and
                    "Chain A   2 positions" in completed["report"], "Completed job replayed or mismatched")
            refuses(lambda: link.execute(q, dict(stale, taskId=second)), "another revision")
            if phase == "review":
                require(not launches and not wake.called, "Reading history started work")
                report = q.HOME / "jobs" / second / "report.txt"
                saved = report.read_bytes()
                report.write_bytes(saved + b"changed")
                refuses(lambda: status(second), "does not match")
                report.write_bytes(saved)
                require(status(second)["report"] == completed["report"], "Restored report mismatch")
                with q.db() as con:
                    require(con.execute("SELECT COUNT(*) FROM jobs").fetchone()[0] == 3, "Unexpected jobs")
                    require(con.execute("PRAGMA integrity_check").fetchone()[0] == "ok", "Invalid database")
                print("Reopened three history records. Rejected an altered report and mismatched revision.")


def run():
    require(sys.platform == "win32", "Use a Windows Python 3.11+ worker environment")
    require(not sys.flags.optimize, "Run with assertions enabled")
    sources = (DESIGNER / "compute-engine", DESIGNER.parent / "scheduler-public")
    print("Windows Python", sys.version.split()[0], flush=True)
    with tempfile.TemporaryDirectory(prefix="ps-queue-acceptance-") as raw:
        temp = Path(raw).resolve()
        root = temp / "engine"
        root.mkdir()
        # The inspection uses only stdlib. Create the expected interpreter
        # layout without pip, downloads, user site packages or external links.
        venv.EnvBuilder(with_pip=False, symlinks=False).create(root / ".venv")
        env = dict(os.environ, TEMP=str(temp), TMP=str(temp), USERPROFILE=str(temp), HOME=str(temp),
                   LOCALAPPDATA=str(temp), APPDATA=str(temp), PYTHONDONTWRITEBYTECODE="1",
                   PYTHONNOUSERSITE="1", CUDA_VISIBLE_DEVICES="-1", PEPTIDE_STUDIO_OFFLINE="1")
        for index, phase in enumerate(STAGES):
            source = sources[index % 2]
            require((source / "studio_queue.py").is_file(), "Missing " + source.name)
            # Replace only test code. Preserve the SQLite history and job tree.
            for path in root.glob("*.py"):
                path.unlink()
            for path in source.glob("*.py"):
                if not path.name.startswith("test_"):
                    shutil.copyfile(path, root / path.name)
            (temp / "marker").write_text(phase, encoding="ascii")
            result = subprocess.run([sys.executable, "-I", "-B", "-X", "utf8", SCRIPT, phase], cwd=root,
                                    env=env, timeout=75, capture_output=True, encoding="utf-8",
                                    creationflags=subprocess.CREATE_NO_WINDOW)
            print(result.stdout, end="", flush=True)
            if result.returncode:
                sys.exit(result.stderr or f"Failure in {phase}")
    print("PASS: integrated → public → integrated, offline queue and contracts")


if __name__ == "__main__":
    if len(sys.argv) == 1:
        run()
    elif len(sys.argv) == 2 and sys.argv[1] in STAGES:
        trial(sys.argv[1])
    else:
        sys.exit("Run without arguments")
