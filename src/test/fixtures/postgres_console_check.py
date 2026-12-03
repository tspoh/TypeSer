"""Observe a Windows install from the outside using only Python's standard library."""
import ctypes
from ctypes import wintypes as win
import os
import re
import subprocess
import sys
import threading


def terminals():
    user = ctypes.WinDLL("user32")
    visitor = ctypes.WINFUNCTYPE(win.BOOL, win.HWND, win.LPARAM)
    user.EnumWindows.argtypes = [visitor, win.LPARAM]
    user.IsWindowVisible.argtypes = [win.HWND]
    user.GetClassNameW.argtypes = user.GetWindowTextW.argtypes = [win.HWND, win.LPWSTR, ctypes.c_int]
    visible = {}

    @visitor
    def visit(handle, unused):
        if user.IsWindowVisible(handle):
            text = ctypes.create_unicode_buffer(1024)
            user.GetClassNameW(handle, text, len(text))
            if text.value in {"ConsoleWindowClass", "CASCADIA_HOSTING_WINDOW_CLASS"}:
                user.GetWindowTextW(handle, text, len(text))
                visible[handle] = bool(re.search(r"postgres|postgr~\d|initdb\.exe|pg_ctl\.exe|psql\.exe", text.value, re.I))
        return True

    if not user.EnumWindows(visit, 0):
        raise ctypes.WinError()
    return visible


def watch():
    baseline = set(terminals())
    appeared, postgres = set(), set()
    stopped = threading.Event()

    def wait_for_stop():
        sys.stdin.readline()
        stopped.set()

    threading.Thread(target=wait_for_stop, daemon=True).start()
    print("ready", flush=True)
    while not stopped.wait(0.02):
        visible = terminals()
        new = visible.keys() - baseline
        appeared.update(new)
        postgres.update(handle for handle in new if visible[handle])
    print(f"Additional visible terminal windows observed: {len(appeared)}")
    print(f"New visible PostgreSQL terminal windows: {len(postgres)}", flush=True)
    if postgres:
        raise RuntimeError("PostgreSQL opened a visible terminal.")


def worker_pids(postmaster):
    shell = os.path.join(os.environ["SystemRoot"], r"System32\WindowsPowerShell\v1.0\powershell.exe")
    query = f"""Get-CimInstance Win32_Process -Filter "ParentProcessId={postmaster} AND Name='postgres.exe'" | ForEach-Object {{ $_.ProcessId }}"""
    return set(map(int, subprocess.check_output([shell, "-NoProfile", "-NonInteractive", "-Command", query],
                   creationflags=subprocess.CREATE_NO_WINDOW).split()))


def check(postmaster, launcher, backend=None):
    workers = worker_pids(postmaster)
    if not workers:
        raise RuntimeError("Expected live PostgreSQL workers.")
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.GetConsoleWindow.restype = win.HWND
    kernel.GetConsoleProcessList.argtypes = [ctypes.POINTER(win.DWORD), win.DWORD]
    user = ctypes.WinDLL("user32")
    user.IsWindowVisible.argtypes = [win.HWND]
    kernel.FreeConsole()
    if not kernel.AttachConsole(win.DWORD(postmaster)):
        raise ctypes.WinError(ctypes.get_last_error(), "The postmaster has no inheritable console.")
    try:
        ids = (win.DWORD * 32)()
        while True:
            count = kernel.GetConsoleProcessList(ids, len(ids))
            if not count:
                raise ctypes.WinError(ctypes.get_last_error())
            if count <= len(ids):
                break
            ids = (win.DWORD * count)()
        members = set(ids[:count])
        if postmaster not in members or (workers - members and (workers - members) & worker_pids(postmaster)):
            raise RuntimeError("PostgreSQL workers have separate consoles.")
        if backend is not None and backend not in (members & workers):
            raise RuntimeError("The live SQL connection has a separate console.")
        if user.IsWindowVisible(kernel.GetConsoleWindow()) and launcher not in members:
            raise RuntimeError("PostgreSQL opened a separate visible console.")
    finally:
        kernel.FreeConsole()
    print(f"Verified shared PostgreSQL console for {len(workers)} workers.")


if __name__ == "__main__":
    if sys.argv[1] == "watch":
        watch()
    else:
        check(*map(int, sys.argv[1:]))
