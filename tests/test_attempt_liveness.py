# Copyright (C) 2026 Oreon HQ
# SPDX-License-Identifier: GPL-3.0-or-later

import threading
import time

from oreon_build.worker import main as worker_main


def test_live_on_host_true_for_inflight_id():
    with worker_main._inflight_attempt_lock:
        worker_main._inflight_attempt_ids.add(4242)
    try:
        assert worker_main._attempt_is_live_on_host(4242)
    finally:
        with worker_main._inflight_attempt_lock:
            worker_main._inflight_attempt_ids.discard(4242)


def test_live_on_host_true_for_external_marker(tmp_path, monkeypatch):
    monkeypatch.setenv("OREON_WORKER_TMP_PARENT", str(tmp_path))
    marker = tmp_path / ".oreon-worker-inflight-5151.lock"
    marker.write_text("999", encoding="utf-8")
    assert worker_main._attempt_is_live_on_host(5151)


def test_live_on_host_false_for_dead_attempt(tmp_path, monkeypatch):
    monkeypatch.setenv("OREON_WORKER_TMP_PARENT", str(tmp_path))
    assert not worker_main._attempt_is_live_on_host(6161)


def test_live_on_host_true_when_mock_proc_running(monkeypatch):
    calls = {"n": 0}

    def fake_probe(attempt_id):
        calls["n"] += 1
        return True

    monkeypatch.setattr(worker_main, "_attempt_has_live_mock_processes", fake_probe)
    assert worker_main._attempt_is_live_on_host(7171)
    assert calls["n"] == 1


def test_wait_for_mock_exit_returns_when_procs_gone(monkeypatch):
    states = [True, True, False]
    monkeypatch.setattr(
        worker_main,
        "_attempt_has_live_mock_processes",
        lambda aid: states.pop(0) if states else False,
    )
    assert worker_main._wait_for_attempt_mock_exit(8181, 30.0)


def test_wait_for_mock_exit_times_out(monkeypatch):
    monkeypatch.setattr(worker_main, "_attempt_has_live_mock_processes", lambda aid: True)
    started = time.monotonic()
    ok = worker_main._wait_for_attempt_mock_exit(9191, 1.0)
    assert not ok
    assert time.monotonic() - started >= 1.0


def test_mock_proc_probe_ignores_own_pid(monkeypatch):
    monkeypatch.setattr(worker_main.os, "getpid", lambda: 1)
    monkeypatch.setattr(
        worker_main.os,
        "listdir",
        lambda p: ["1", "2", "notapid"],
    )

    def fake_open(path, *a, **k):
        pid = str(path).split("/")[2]

        class FH:
            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

            def read(self):
                if pid == "1":
                    return b"oreon-worker\0oreon-555\0"
                if pid == "2":
                    return b"mock\0--uniqueext\0oreon-555\0"
                return b""

        return FH()

    monkeypatch.setattr("builtins.open", fake_open)
    assert worker_main._attempt_has_live_mock_processes(555)


def test_mock_proc_probe_no_match(monkeypatch):
    monkeypatch.setattr(worker_main.os, "getpid", lambda: 1)
    monkeypatch.setattr(worker_main.os, "listdir", lambda p: ["3"])

    def fake_open(path, *a, **k):
        class FH:
            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

            def read(self):
                return b"sleep\060\0"

        return FH()

    monkeypatch.setattr("builtins.open", fake_open)
    assert not worker_main._attempt_has_live_mock_processes(555)
