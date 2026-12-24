#!/usr/bin/env python3
"""
disk_janitor — what is using the drive, and what is safe to reclaim.

Lists build output, package caches, linked worktrees and large personal items,
largest first. Each is one of:

    rebuildable           a tool can make it again and nothing is using it
    in use                live work needs it, or that could not be ruled out
    operator's decision   only a person knows whether it matters

It reports and changes nothing: there is no flag that removes anything.

Stdlib only; needs `git`, plus `ps` and (on macOS) `lsof`.

Usage:
    ./disk_janitor.py                  # the home folder and known places
    ./disk_janitor.py --root ~/code    # one folder only
    ./disk_janitor.py --json           # machine-readable
"""

from __future__ import annotations

import argparse
import fcntl
import fnmatch
import json
import os
import re
import shutil
import stat
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path

REBUILDABLE = "rebuildable"
IN_USE = "in use"
DECISION = "operator's decision"

LARGE = 1024 ** 3       # a personal item smaller than this is not listed
RECENT = 3600           # files written this recently mean work is under way
WALKERS = 4
GRACE = 2.0             # how long a folder read may overrun the limit

# Names come off the filesystem and land in a table a person acts on. ESC is
# not whitespace, so `str.split` leaves it and a crafted name could rewrite rows.
CONTROL = re.compile(r"[\x00-\x1f\x7f-\x9f]")

AGENTS = {"claude", "codex", "gemini", "opencode", "aider", "cursor-agent", "copilot"}


@dataclass(frozen=True)
class Output:
    """A folder name, and what has to be true for it to be build output."""
    name: str
    kind: str
    manifests: tuple[str, ...]              # any one, in the folder holding it
    signature: tuple[tuple[str, ...], ...]  # one from each group, inside it


OUTPUTS = (
    Output("target", "Cargo build output", ("Cargo.toml",),
           ((".rustc_info.json", "CACHEDIR.TAG"),)),
    Output("target", "Maven build output", ("pom.xml",),
           (("maven-status", "maven-archiver"),)),
    Output("node_modules", "Node packages", ("package.json",),
           ((".package-lock.json", ".modules.yaml", ".yarn-integrity",
             ".yarn-state.yml"),)),
    Output(".next", "Next.js build output", ("package.json",),
           (("BUILD_ID", "build-manifest.json"),)),
    Output("cdk.out", "AWS CDK output", ("cdk.json",),
           (("manifest.json",), ("asset.*", "*.assets.json"))),
    Output("obj", ".NET build output", ("*.csproj", "*.fsproj", "*.vbproj"),
           (("project.assets.json",),)),
    *(Output(name, "Python environment",
             ("pyproject.toml", "requirements*.txt", "Pipfile", "setup.py"),
             (("pyvenv.cfg",),)) for name in (".venv", "venv")),
)
OUTPUT_NAMES = {o.name for o in OUTPUTS}


@dataclass(frozen=True)
class Place:
    """A fixed location one tool owns. `/*` at the end means each child."""
    kind: str
    path: str                       # under the home folder unless absolute
    env: str = ""                   # variable that moves the tool's folder
    env_sub: str = ""               # the place's path inside that folder
    tools: tuple[str, ...] = ()     # programs that use it; set only for caches


NPM = ("npm", "npx")
CARGO = ("cargo", "rustc", "rustup", "rust-analyzer")
GO = ("go", "gopls")
YARN = ("yarn", "yarnpkg")
GRADLE = ("gradle", "gradlew", "org.gradle.launcher.daemon.bootstrap.GradleDaemon",
          "org.gradle.wrapper.GradleWrapperMain")

PLACES = (
    Place("npm cache", ".npm/_cacache", "npm_config_cache", "_cacache", NPM),
    Place("pnpm store", "Library/pnpm/store", tools=("pnpm", "pnpx")),
    Place("pnpm store", ".local/share/pnpm/store", tools=("pnpm", "pnpx")),
    Place("Yarn cache", "Library/Caches/Yarn", "YARN_CACHE_FOLDER", tools=YARN),
    Place("Yarn cache", ".cache/yarn", tools=YARN),
    Place("Yarn cache", ".yarn/berry/cache", tools=YARN),
    Place("Bun cache", ".bun/install/cache", tools=("bun", "bunx")),
    Place("Cargo registry", ".cargo/registry", "CARGO_HOME", "registry", CARGO),
    Place("Cargo git cache", ".cargo/git", "CARGO_HOME", "git", CARGO),
    Place("Go modules", "go/pkg/mod", "GOMODCACHE", tools=GO),
    Place("Go modules", "go/pkg/mod", "GOPATH", "pkg/mod", GO),
    Place("Go build cache", "Library/Caches/go-build", "GOCACHE", tools=GO),
    Place("Go build cache", ".cache/go-build", tools=GO),
    Place("pip cache", "Library/Caches/pip", "PIP_CACHE_DIR", tools=("pip", "pip3")),
    Place("pip cache", ".cache/pip", tools=("pip", "pip3")),
    Place("uv cache", ".cache/uv", "UV_CACHE_DIR", tools=("uv", "uvx")),
    Place("Homebrew cache", "Library/Caches/Homebrew", "HOMEBREW_CACHE",
          tools=("brew", "brew.rb")),
    Place("Gradle cache", ".gradle/caches", "GRADLE_USER_HOME", "caches", GRADLE),
    Place("NuGet packages", ".nuget/packages", "NUGET_PACKAGES",
          tools=("dotnet", "nuget", "msbuild")),
    Place("CocoaPods cache", "Library/Caches/CocoaPods", tools=("pod",)),
    Place("Playwright browsers", "Library/Caches/ms-playwright",
          "PLAYWRIGHT_BROWSERS_PATH", tools=("playwright",)),
    Place("Playwright browsers", ".cache/ms-playwright", tools=("playwright",)),
    # `mvn install` puts artifacts here that exist nowhere else.
    Place("Maven repository", ".m2/repository"),
    Place("game", "Library/Application Support/Steam/steamapps/common/*"),
    Place("game", ".local/share/Steam/steamapps/common/*"),
    Place("model store", ".ollama/models", "OLLAMA_MODELS"),
    Place("model store", ".cache/huggingface", "HF_HOME"),
    Place("model store", ".lmstudio/models"),
    Place("model store", ".cache/lm-studio/models"),
    Place("virtual machine", "Library/Containers/com.docker.docker/Data"),
    Place("virtual machine", "Library/Group Containers/HUAQ24HBR6.dev.orbstack/data"),
    Place("virtual machine", "Library/Containers/com.utmapp.UTM/Data/Documents/*"),
    Place("virtual machine", "Parallels/*"),
    Place("virtual machine", "Virtual Machines.localized/*"),
    Place("virtual machine", "VirtualBox VMs/*"),
    Place("virtual machine", ".colima"),
    Place("virtual machine", ".lima"),
    Place("virtual machine", ".android/avd"),
    Place("simulator data", "Library/Developer/CoreSimulator"),
    Place("Trash", ".Trash"),
)
SYSTEM_PLACES = (
    Place("application", "/Applications/*"),
    Place("game", "/Users/Shared/Epic Games/*"),
)
ENV_OVERRIDES = {p.env for p in PLACES if p.env}

LIMITS = ("Not visible here: containers that mount a folder, other users' processes, "
          "work started after this report, and node_modules of installed tools.")


class ProbeError(Exception):
    """A liveness check gave no answer, which is not the same as 'idle'."""


@dataclass(eq=False)
class Checkout:
    """One git working tree."""
    root: str
    gitdir: str
    linked: bool = False
    parent: Checkout | None = None      # the checkout a submodule belongs to
    lock: str | None = None
    newest: float = 0.0
    live: str | None = None             # why it is in use


@dataclass(eq=False)
class Item:
    path: str
    kind: str
    tools: tuple[str, ...] = ()
    checkout: Checkout | None = None
    output: bool = False
    proof: str = ""                     # the signature file git is asked about
    personal: bool = False              # listed only when large
    state: str = DECISION
    reason: str = ""
    own: int = 0
    links: dict[int, list[int]] = field(default_factory=dict)  # inode: seen, nlink, bytes
    newest: float = 0.0
    unread: bool = False
    unfinished: bool = False
    holds_repo: bool = False

    @property
    def bytes(self) -> int:
        return self.own + sum(size for _, _, size in self.links.values())

    @property
    def complete(self) -> bool:
        return not (self.unread or self.unfinished)


def clean(text: str) -> str:
    return " ".join(CONTROL.sub("", str(text)).split())


def human(n: float) -> str:
    for unit in ("B", "K", "M", "G"):
        if n < 1024:
            return f"{n:.0f}{unit}" if unit == "B" else f"{n:.1f}{unit}"
        n /= 1024
    return f"{n:.1f}T"


def inside(path: str, root: str) -> bool:
    return path == root or path.startswith(root.rstrip("/") + "/")


def canonical(path: str | Path) -> str:
    """The spelling the kernel uses, which is what `lsof` prints.

    On a case-insensitive volume `~/Code` and `~/code` are one folder, and
    comparing the wrong spelling would make a live worktree look idle.
    """
    real = os.path.realpath(path)
    if not hasattr(fcntl, "F_GETPATH"):
        return real
    try:
        fd = os.open(real, os.O_RDONLY)
    except OSError:
        return real
    try:
        return os.fsdecode(fcntl.fcntl(fd, fcntl.F_GETPATH, bytes(1024)).split(b"\0")[0])
    except OSError:
        return real
    finally:
        os.close(fd)


# --- walking -----------------------------------------------------------------

@dataclass(frozen=True)
class Job:
    path: str
    item: Item | None = None
    checkout: Checkout | None = None
    explore: bool = True        # look for projects, rather than only add up sizes


class Walker:
    """Adds up sizes and finds projects, on one volume, following no link."""

    def __init__(self, root: str, home: str):
        self.root, self.home = root, home
        self.device = os.stat(root).st_dev
        self.items: list[Item] = []
        self.checkouts: dict[str, Checkout] = {}
        self.links: list[tuple[Checkout | None, str, str]] = []
        self.skipped: dict[str, str] = {}
        self.unfinished: set[str] = set()
        self.claimed = {os.path.join(home, "Library")}  # places cover what matters there
        self.stack: list[Job] = []
        self.later: list[Job] = []      # the home folder's hidden folders
        self.active: dict[int, Job] = {}
        self.gate = threading.Condition()
        self.closed = False
        self.asked: set[str] = set()    # repositories whose worktrees are known

    def skip(self, path: str, error: OSError | str, item: Item | None = None) -> None:
        text = error if isinstance(error, str) else error.strerror or str(error)
        with self.gate:
            self.skipped[path] = text
            if item:
                item.unread = True

    def run(self, jobs: list[Job], deadline: float) -> None:
        """Walk depth first, last job first, until done or out of time.

        Out of time is final: a hung read from an earlier run may still return,
        and it must find the walker closed.
        """
        open_ = time.monotonic() < deadline
        with self.gate:
            self.closed = not open_
            self.stack.extend(jobs)
        crew = [threading.Thread(target=self._work, args=(deadline,), daemon=True)
                for _ in range(WALKERS if open_ else 0)]
        for t in crew:
            t.start()
        for t in crew:
            t.join(max(0.0, deadline + GRACE - time.monotonic()))
        with self.gate:
            self.closed = True
            for job in [*self.stack, *self.active.values()]:
                if job.item:
                    job.item.unfinished = True
                self.unfinished.add(self._area(job))
            self.stack.clear()
            self.active.clear()

    def _area(self, job: Job) -> str:
        if job.item and not job.explore:
            return job.item.path
        parts = os.path.relpath(job.path, self.root).split(os.sep)
        if parts[0] in ("..", "."):
            return job.path
        return os.path.join(self.root, *parts[:2])

    def _work(self, deadline: float) -> None:
        me = threading.get_ident()
        while True:
            with self.gate:
                while not self.stack and self.active and not self.closed:
                    self.gate.wait(0.05)
                if self.closed or not self.stack or time.monotonic() >= deadline:
                    self.gate.notify_all()
                    return
                job = self.stack.pop()
                self.active[me] = job
            more = self._visit(job)
            with self.gate:
                if self.closed:
                    return
                self.stack.extend(more)
                del self.active[me]
                self.gate.notify_all()

    def _visit(self, job: Job) -> list[Job]:
        try:
            with os.scandir(job.path) as it:
                entries = list(it)
        except (FileNotFoundError, NotADirectoryError):
            return []
        except OSError as e:
            self.skip(job.path, e, job.item)
            return []

        item, checkout = job.item, job.checkout
        names = {e.name for e in entries}
        if ".git" in names:
            if job.explore:
                checkout = self.enter(job.path, checkout)
                if checkout.linked and (not item or item.path != job.path):
                    item = self.add(Item(job.path, "worktree", checkout=checkout))
            elif item and item.output:
                item.holds_repo = True

        more, own, newest, linked = [], 0, 0.0, []
        for e in entries:
            try:
                st = e.stat(follow_symlinks=False)
            except FileNotFoundError:
                continue
            except OSError as err:
                self.skip(e.path, err, item)
                continue
            if stat.S_ISLNK(st.st_mode):
                if job.explore and e.name in OUTPUT_NAMES:
                    with self.gate:
                        self.links.append((checkout, job.path, os.path.realpath(e.path)))
            elif stat.S_ISDIR(st.st_mode):
                if (job.explore and e.name == ".git") or e.path in self.claimed:
                    continue
                if st.st_dev != self.device:
                    self.skip(e.path, "on another volume", item)
                    continue
                if getattr(st, "st_flags", 0) & 0x40000000:
                    continue        # SF_DATALESS: listing it would download it
                if job.explore and not checkout and self.hidden(job.path) \
                        and e.name == "node_modules":
                    continue        # an installed tool's packages, not a project's
                found = job.explore and self.classify(e, names, checkout)
                if found:
                    more.append(Job(e.path, found, checkout, False))
                elif job.explore and job.path == self.home and e.name.startswith("."):
                    self.later.append(Job(e.path))
                else:
                    more.append(Job(e.path, item, checkout, job.explore))
            else:
                size = st.st_blocks * 512
                newest = max(newest, st.st_mtime)
                if job.explore and size >= LARGE:
                    self.add(Item(e.path, "large file", personal=True, own=size))
                elif st.st_nlink > 1:
                    linked.append((st.st_ino, st.st_nlink, size))
                else:
                    own += size
        if item:
            with self.gate:
                if not self.closed:
                    item.own += own
                    item.newest = max(item.newest, newest)
                    for ino, nlink, size in linked:
                        item.links.setdefault(ino, [0, nlink, size])[0] += 1
        return more

    def add(self, item: Item) -> Item:
        with self.gate:
            if not self.closed:
                self.items.append(item)
        return item

    def enter(self, root: str, outer: Checkout | None) -> Checkout:
        gitdir, dot = os.path.join(root, ".git"), os.path.join(root, ".git")
        linked = False
        try:
            with open(dot, encoding="utf-8", errors="surrogateescape") as f:
                gitdir = os.path.join(root, f.read().partition("gitdir:")[2].strip())
            linked = os.path.basename(os.path.dirname(gitdir)) == "worktrees"
        except OSError:
            pass                    # a folder: the repository itself
        submodule = gitdir != dot and not linked
        found = Checkout(root, gitdir, linked, outer if submodule else None)
        with self.gate:
            return self.checkouts.setdefault(root, found)

    def hidden(self, path: str) -> bool:
        return "/." in path[len(self.root):]

    def classify(self, entry: os.DirEntry, beside: set[str],
                 checkout: Checkout | None) -> Item | None:
        """Build output, going by the project's own files. Git has its say later."""
        if entry.name not in OUTPUT_NAMES:
            return None
        if checkout is None and self.hidden(os.path.dirname(entry.path)):
            return None             # an installed tool, not somebody's project
        try:
            names = os.listdir(entry.path)
        except OSError:
            return None             # the walk meets the same error and names it
        for o in OUTPUTS:
            if o.name != entry.name or not match(beside, o.manifests):
                continue
            proof = [match(names, group) for group in o.signature]
            if all(proof):
                return self.add(Item(entry.path, o.kind, checkout=checkout,
                                     output=True, proof=proof[0]))
        return None


def match(names, patterns: tuple[str, ...]) -> str:
    return next((n for n in sorted(names) for p in patterns if fnmatch.fnmatchcase(n, p)), "")


def place_paths(place: Place, home: str, walker: Walker) -> list[str]:
    """Where this place really is: moved by its variable, or the default."""
    path = os.path.join(home, place.path)
    moved = os.environ.get(place.env, "") if place.env else ""
    moved = moved.split(os.pathsep)[0]      # GOPATH is a list; its first entry is used
    if os.path.isabs(moved):
        path = os.path.join(moved, place.env_sub)
    if not path.endswith("/*"):
        return [path]
    path = path[:-2]
    try:
        with os.scandir(path) as it:
            return [e.path for e in it if not e.is_symlink()]
    except (FileNotFoundError, NotADirectoryError):
        return []
    except OSError as e:
        walker.skip(path, e)
        return []


def known_places(walker: Walker, everywhere: bool) -> list[Job]:
    jobs = []
    for place in (*PLACES, *(SYSTEM_PLACES if everywhere else ())):
        for path in place_paths(place, walker.home, walker):
            try:
                st = os.stat(path)
            except (FileNotFoundError, NotADirectoryError):
                continue
            except OSError as e:
                walker.skip(path, e)
                continue
            path = canonical(path)
            if path in walker.claimed or not (everywhere or inside(path, walker.root)):
                continue
            if st.st_dev != walker.device:
                walker.skip(path, "on another volume")
                continue
            walker.claimed.add(path)
            item = Item(path, place.kind, tools=place.tools, personal=not place.tools)
            if stat.S_ISDIR(st.st_mode):
                jobs.append(Job(path, item, explore=False))
            else:
                item.own = st.st_blocks * 512
            walker.items.append(item)
    return jobs


# --- git ---------------------------------------------------------------------

def git(cwd: str, *args: str, timeout: float, feed: bytes | None = None,
        ok: tuple[int, ...] = (0,)) -> list[str]:
    """NUL-separated output of a git command that must not write anything."""
    command = next(a for a in args if not a.startswith("-") and "=" not in a)
    if timeout <= 0:
        raise ProbeError("git was not asked in time")
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")
           or k.startswith("GIT_CONFIG")}
    env.update(GIT_OPTIONAL_LOCKS="0",      # `status` would rewrite the index
               GIT_NO_LAZY_FETCH="1", GIT_TERMINAL_PROMPT="0",
               LC_ALL="C")
    try:
        r = subprocess.run(["git", "-C", cwd, "-c", "core.fsmonitor=false", *args],
                           input=feed if feed is not None else b"", env=env,
                           capture_output=True, timeout=timeout)
    except subprocess.TimeoutExpired:
        raise ProbeError(f"git {command} did not finish in time") from None
    except OSError as e:
        raise ProbeError(f"git could not run: {e.strerror}") from None
    if r.returncode not in ok:
        why = os.fsdecode(r.stderr).strip().splitlines() or [f"exit {r.returncode}"]
        raise ProbeError(f"git {command} could not answer: {why[-1]}")
    return os.fsdecode(r.stdout).split("\0")[:-1]


def worktrees(root: str, timeout: float) -> list[tuple[str, str | None]]:
    """(path, lock reason) of every linked worktree of the repository at `root`."""
    found, path, lock, first = [], "", None, True
    for line in git(root, "worktree", "list", "--porcelain", "-z", timeout=timeout):
        key, _, value = line.partition(" ")
        if key == "worktree":
            path, lock = value, None
        elif key == "locked":
            lock = value or "no reason given"
        elif not line:
            if not first:           # git lists the main worktree first
                found.append((path, lock))
            first = False
    return found


def proven(root: str, items: list[Item], timeout: float) -> set[str]:
    """The items the project ignores through a .gitignore and tracks nothing in.

    Asked about the signature file, not the folder: some tools drop a .gitignore
    inside their output, and that covers the contents but not the folder.
    """
    # "./" keeps git from reading a name that starts with ":" as a pattern.
    rel = {"./" + os.path.relpath(os.path.join(i.path, i.proof), root): i.path
           for i in items}
    # Without the operator's global ignore file, which says nothing about the project.
    out = git(root, "-c", "core.excludesFile=/dev/null", "check-ignore", "-v", "-z", "--stdin", timeout=timeout, ok=(0, 1),
              feed=b"".join(os.fsencode(r) + b"\0" for r in rel))
    ignored = {rel[path] for source, _line, pattern, path in zip(*[iter(out)] * 4)
               if os.path.basename(source) == ".gitignore"
               and not pattern.startswith("!") and path in rel}
    if not ignored:
        return set()
    tracked = git(root, "--literal-pathspecs", "ls-files", "-z", "--",
                  *(os.path.relpath(p, root) for p in sorted(ignored)), timeout=timeout)
    return {p for p in ignored
            if not any(inside(t, os.path.relpath(p, root)) for t in tracked)}


OPERATIONS = ("MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-merge",
              "rebase-apply", "BISECT_LOG")


def git_activity(c: Checkout, timeout: float) -> str | None:
    """Why git says this checkout has work under way, or None."""
    if c.lock is not None:
        return f"locked worktree ({c.lock})"
    if any(os.path.lexists(os.path.join(c.gitdir, op)) for op in OPERATIONS):
        return "a merge, rebase or bisect is in progress"
    if git(c.root, "status", "--porcelain", "-z", timeout=timeout):
        return "uncommitted changes"
    for name in ("index", "logs/HEAD"):
        try:
            c.newest = max(c.newest, os.stat(os.path.join(c.gitdir, name)).st_mtime)
        except FileNotFoundError:
            continue
        except OSError as e:
            raise ProbeError(f"its git folder could not be read: {e.strerror}") from None
    return None


# --- processes ---------------------------------------------------------------

@dataclass
class Proc:
    pid: int
    name: str
    argv: list[str]
    cwd: str = ""
    files: list[str] = field(default_factory=list)

    @property
    def agent(self) -> str:
        return next((n for n in map(program, self.argv[:2]) if n in AGENTS), "")


def program(arg: str) -> str:
    return re.sub(r"(-cli)?\.[cm]?js$", "", os.path.basename(arg))


def run_probe(cmd: list[str], timeout: float, ok: tuple[int, ...] = (0,)) -> bytes:
    try:
        # From /, so the probe itself never looks like work in this folder.
        r = subprocess.run(cmd, cwd="/", stdin=subprocess.DEVNULL, capture_output=True,
                           timeout=max(0.1, timeout))
    except subprocess.TimeoutExpired:
        raise ProbeError(f"{cmd[0]} did not finish in time") from None
    except OSError as e:
        raise ProbeError(f"{cmd[0]} could not run: {e.strerror}") from None
    if r.returncode not in ok:
        raise ProbeError(f"{cmd[0]} failed with exit {r.returncode}")
    return r.stdout


def open_paths(timeout: float) -> dict[int, tuple[str, list[str]]]:
    """pid: (working folder, open files), for the processes this user can see."""
    found: dict[int, tuple[str, list[str]]] = {}
    if os.path.isdir("/proc/self/fd"):
        for pid in filter(str.isdigit, os.listdir("/proc")):
            try:
                cwd = os.readlink(f"/proc/{pid}/cwd")
                files = [os.readlink(f"/proc/{pid}/exe")]
                for fd in os.listdir(f"/proc/{pid}/fd"):
                    try:
                        files.append(os.readlink(f"/proc/{pid}/fd/{fd}"))
                    except OSError:
                        continue
            except OSError:
                continue
            found[int(pid)] = (cwd, files)
        return found

    # lsof exits 1 when any process could not be read, which is always.
    pid, fd = 0, b""
    for line in run_probe(["lsof", "-n", "-P", "-w", "-F", "pfn"], timeout,
                          ok=(0, 1)).split(b"\n"):
        key, value = line[:1], line[1:]
        if key == b"p":
            pid = int(value)
            found[pid] = ("", [])
        elif key == b"f":
            fd = value
        elif key == b"n" and value.startswith(b"/"):
            # Outside a UTF-8 locale, lsof prints other bytes as \xNN.
            path = os.fsdecode(re.sub(rb"\\x([0-9a-f]{2})",
                                      lambda m: bytes([int(m[1], 16)]), value))
            if fd == b"cwd":
                found[pid] = (path, found[pid][1])
            else:
                found[pid][1].append(path)
    return found


def snapshot(timeout: float) -> list[Proc]:
    """Every process this user can see, or ProbeError. Never a silent blank."""
    end = time.monotonic() + timeout
    paths = open_paths(timeout)
    if not paths.get(os.getpid(), ("",))[0]:
        raise ProbeError("the process list left out this very process")
    procs = []
    for line in run_probe(["ps", "-axww", "-o", "pid=,command="],
                          end - time.monotonic()).splitlines():
        pid, _, command = os.fsdecode(line).strip().partition(" ")
        argv = command.split() or ["?"]
        cwd, files = paths.pop(int(pid), ("", []))
        if int(pid) != os.getpid():
            procs.append(Proc(int(pid), program(argv[0]).lstrip("-"), argv, cwd, files))
    if not procs:
        raise ProbeError("ps listed no processes")
    paths.pop(os.getpid(), None)
    procs += [Proc(pid, "a process", [], cwd, files) for pid, (cwd, files) in paths.items()]
    return procs


class Activity:
    """Answers 'is anything running in this folder?' for many folders."""

    def __init__(self, procs: list[Proc]):
        self.procs = procs
        self.why: dict[str, str] = {}
        procs = sorted(procs, key=lambda p: not p.agent)
        for p in procs:
            if p.cwd:
                self._mark(p.cwd, f"open {p.agent} session (pid {p.pid})" if p.agent
                           else f"{p.name} is running here (pid {p.pid})")
        for p in procs:
            for path in p.files:
                self._mark(path, f"{p.agent or p.name} has files open here (pid {p.pid})")

    def _mark(self, path: str, why: str) -> None:
        while path not in self.why:
            self.why[path] = why
            path = os.path.dirname(path)

    def inside(self, root: str) -> str | None:
        return self.why.get(root)

    def tool(self, tools: tuple[str, ...]) -> str | None:
        for p in self.procs:
            for name in map(program, p.argv):
                if name in tools:
                    return f"{name} is running (pid {p.pid})"
        return None


# --- the report --------------------------------------------------------------

def survey(root: str, home: str, everywhere: bool, seconds: float) -> dict:
    start = time.monotonic()
    walk_until = start + seconds * 0.85
    git_until = start + seconds * 0.95

    walker = Walker(root, home)
    outer = next((d for d in map(str, [Path(root), *Path(root).parents])
                  if os.path.lexists(os.path.join(d, ".git"))), None)
    checkout = walker.enter(outer, None) if outer else None
    places = known_places(walker, everywhere)

    with ThreadPoolExecutor(8) as pool:
        # Most useful first, in case time runs out: projects and their output,
        # known places, worktrees kept elsewhere, then the hidden tool folders.
        walker.run([*places, Job(root, checkout=checkout)], walk_until)
        find_worktrees(walker, pool, everywhere, walk_until, git_until)
        walker.run(walker.later, walk_until)
        find_worktrees(walker, pool, everywhere, walk_until, git_until)
        items = check_outputs(walker, pool, git_until)

        def activity(c: Checkout) -> None:
            try:
                c.live = git_activity(c, git_until - time.monotonic())
            except ProbeError as e:
                c.live = f"could not tell: {e}"
        relevant = {c for i in items for c in lineage(i.checkout)}
        relevant |= {c for source, _, _ in walker.links for c in lineage(source)}
        list(pool.map(activity, relevant))

    try:
        running, blind = Activity(snapshot(max(3.0, start + seconds - time.monotonic()))), None
    except ProbeError as e:
        running, blind = Activity([]), f"could not tell what is running: {e}"

    judge(items, relevant, walker.links, running, blind)
    items = [i for i in items if not i.personal or i.bytes >= LARGE]
    items.sort(key=lambda i: (-i.bytes, i.path))
    return summarise(root, items, walker, running, seconds)


def lineage(c: Checkout | None):
    while c:
        yield c
        c = c.parent


def find_worktrees(walker: Walker, pool: ThreadPoolExecutor, everywhere: bool,
                   walk_until: float, git_until: float) -> None:
    """Linked worktrees can live anywhere, so ask each repository for its own."""
    asked = walker.asked

    def ask(c: Checkout):
        try:
            return c, worktrees(c.root, git_until - time.monotonic())
        except ProbeError as e:
            walker.skip(c.root, f"worktrees not listed: {e}")
            return c, []

    def common(c: Checkout) -> str:
        return os.path.realpath(os.path.dirname(os.path.dirname(c.gitdir)) if c.linked
                                else c.gitdir)

    while todo := {common(c): c for c in list(walker.checkouts.values())
                   if common(c) not in asked}:
        asked.update(todo)
        jobs = []
        for _, found in pool.map(ask, todo.values()):
            for path, lock in found:
                if not os.path.isdir(path):
                    continue
                path = canonical(path)
                if path in walker.checkouts:
                    walker.checkouts[path].lock = lock
                elif everywhere or inside(path, walker.root):
                    c = walker.enter(path, None)
                    c.lock = lock
                    jobs.append(Job(path, checkout=c))
        if jobs:
            walker.run(jobs, walk_until)


def check_outputs(walker: Walker, pool: ThreadPoolExecutor, until: float) -> list[Item]:
    """Drop every candidate git does not confirm; its bytes stay with the worktree."""
    groups: dict[Checkout, list[Item]] = {}
    for i in walker.items:
        if i.output and i.checkout:
            groups.setdefault(i.checkout, []).append(i)

    def ask(pair):
        c, items = pair
        try:
            confirmed = proven(c.root, items, until - time.monotonic())
        except ProbeError as e:
            for i in items:
                i.state, i.reason = IN_USE, f"could not tell: {e}"
            return []
        return [i for i in items if i.path not in confirmed]
    refused = {i for found in pool.map(ask, groups.items()) for i in found}

    trees = {i.checkout: i for i in walker.items if i.kind == "worktree"}
    for i in refused:
        if tree := trees.get(i.checkout):
            tree.own += i.bytes
            tree.newest = max(tree.newest, i.newest)
            tree.unread |= i.unread
            tree.unfinished |= i.unfinished
    return [i for i in walker.items if i not in refused]


def judge(items: list[Item], checkouts: set[Checkout], links, running: Activity,
          blind: str | None) -> None:
    """Mark each item. `rebuildable` is what is left when every check has passed."""
    now = time.time()
    for i in items:
        if i.checkout:
            i.checkout.newest = max(i.checkout.newest, i.newest)
    for c in checkouts:
        recent = "changed in the last hour" if now - c.newest < RECENT else None
        c.live = blind or running.inside(c.root) or c.live or recent

    linked: dict[str, str] = {}
    for source, folder, target in links:
        live = any(c.live for c in lineage(source)) if source else True
        if live:
            name = os.path.basename(source.root if source else folder)
            linked[target] = f"live work in {name} links to it"

    for i in items:
        if i.personal or i.reason:
            continue
        if i.output and not i.checkout:
            i.state, i.reason = IN_USE, ("not in a git repository, so unsaved work "
                                         "cannot be ruled out")
            continue
        live = next((c.live for c in lineage(i.checkout) if c.live), None)
        live = live or blind or running.inside(i.path) or (i.tools and running.tool(i.tools))
        live = live or next((why for target, why in linked.items()
                             if inside(i.path, target) or inside(target, i.path)), None)
        if not live and not i.complete:
            live = ("part of it could not be read" if i.unread
                    else "it was not fully checked in time")
        if live:
            i.state, i.reason = IN_USE, live
        elif i.holds_repo:
            i.reason = "a git repository is inside it"
        elif i.kind == "worktree":
            i.reason = "idle; its files may be wanted"
        else:
            i.state = REBUILDABLE
            i.reason = "nothing is using it"


def freed(items: list[Item]) -> int:
    """Bytes that come back: a hard-linked file only once its last link goes."""
    total, links = 0, {}
    for i in items:
        total += i.own
        for ino, (seen, nlink, size) in i.links.items():
            before = links.get(ino, (0, nlink, size))[0]
            links[ino] = (before + seen, nlink, size)
    return total + sum(size for seen, nlink, size in links.values() if seen >= nlink)


def summarise(root: str, items: list[Item], walker: Walker, running: Activity,
              seconds: float) -> dict:
    disk = shutil.disk_usage(root)
    ready = [i for i in items if i.state == REBUILDABLE]
    back = freed(ready)
    notes = [LIMITS]
    for p in running.procs:
        if p.agent and any(i.path != p.cwd and inside(i.path, p.cwd) for i in ready if p.cwd):
            notes.append(f"{p.agent} (pid {p.pid}) runs in {p.cwd}, above rebuildable items: "
                         f"check what it is working on first.")
    if inside(os.path.join(walker.home, "Library"), root) and sys.platform == "darwin":
        notes.append("~/Library was checked only for known caches and large items.")
    return {
        "root": root,
        "seconds": seconds,
        "total_bytes": disk.total,
        "used_bytes": disk.used,
        "free_bytes": disk.free,
        "reclaimable_bytes": back,
        "free_after_bytes": disk.free + back,
        "items": [{"path": i.path, "kind": i.kind, "bytes": i.bytes,
                   "complete": i.complete, "state": i.state, "reason": i.reason}
                  for i in items],
        "skipped": [{"path": p, "error": e} for p, e in sorted(walker.skipped.items())],
        "unfinished": sorted(walker.unfinished),
        "notes": notes,
    }


def show(report: dict, home: str) -> str:
    def short(path: str) -> str:
        return clean("~" + path[len(home):] if inside(path, home) else path)

    lines = []
    for i in report["items"]:
        size = ("" if i["complete"] else "at least ") + human(i["bytes"])
        why = f" ({clean(i['reason'])})" if i["reason"] else ""
        lines.append(f"{size:>16}  {i['state']:<19}  {i['kind']:<20}  "
                     f"{short(i['path'])}{why}")
    if not lines:
        lines.append("nothing to list")
    lines += ["",
              f"free now               {human(report['free_bytes'])} "
              f"of {human(report['total_bytes'])}",
              f"free after reclaiming  up to {human(report['free_after_bytes'])} "
              f"({human(report['reclaimable_bytes'])} rebuildable)"]
    if report["skipped"]:
        lines += ["", "skipped:"]
        lines += [f"  ! {short(s['path'])}: {clean(s['error'])}" for s in report["skipped"]]
    if report["unfinished"]:
        lines += ["", f"did not finish in {report['seconds']:.0f}s: "
                  + ", ".join(map(short, report["unfinished"]))]
    lines += ["", *map(clean, report["notes"]), "Nothing was changed."]
    return "\n".join(lines)


def main() -> None:
    ap = argparse.ArgumentParser(
        description="report what is using the drive and what is safe to reclaim")
    ap.add_argument("--root", type=Path, default=None,
                    help="report on this folder only (default: home and known places)")
    ap.add_argument("--seconds", type=float, default=60.0,
                    help="stop after about this long and name what is left (default 60)")
    ap.add_argument("--json", action="store_true", help="machine-readable report")
    main_with(ap.parse_args())


def main_with(args: argparse.Namespace) -> None:
    home = canonical(Path.home())
    root = canonical(args.root.expanduser()) if args.root else home
    if not os.path.isdir(root):
        sys.exit(f"no folder at {root}")
    report = survey(root, home, args.root is None, args.seconds)
    print(json.dumps(report, indent=2) if args.json else show(report, home))


if __name__ == "__main__":
    main()
