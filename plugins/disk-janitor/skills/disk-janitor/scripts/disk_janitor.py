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
    ./disk_janitor.py --root ~/code    # list one folder only
    ./disk_janitor.py --json           # machine-readable
"""

from __future__ import annotations

import argparse
import ctypes
import fcntl
import fnmatch
import json
import os
import re
import shutil
import stat
import struct
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, NamedTuple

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


# Program names without a version or script ending; see `program`.
NPM = ("npm", "npx")
CARGO = ("cargo", "rustc", "rustup", "rust-analyzer")
GO = ("go", "gopls")
YARN = ("yarn", "yarnpkg")
GRADLE = ("gradle", "gradlew", "gradle-wrapper", "org.gradle.launcher.daemon.bootstrap.GradleDaemon",
          "org.gradle.wrapper.GradleWrapperMain")
INTERPRETERS = {"node", "bun", "deno", "python", "Python", "ruby", "java"}
# Their options that take a value, which is therefore not the script.
VALUE_OPTIONS = {"-r", "--require", "--import", "--loader", "-C", "--conditions", "-W", "-X",
                 "-I", "-cp", "-classpath", "--class-path", "-p", "--module-path"}
SHELLS = {"sh", "bash", "zsh", "dash", "env"}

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
    Place("pip cache", "Library/Caches/pip", "PIP_CACHE_DIR", tools=("pip",)),
    Place("pip cache", ".cache/pip", tools=("pip",)),
    Place("uv cache", ".cache/uv", "UV_CACHE_DIR", tools=("uv", "uvx")),
    Place("Homebrew cache", "Library/Caches/Homebrew", "HOMEBREW_CACHE",
          tools=("brew",)),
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
    Place("virtual machine", "Library/Application Support/Claude/vm_bundles"),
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
    newest: float = 0.0
    live: str | None = None             # why it is in use

    @property
    def common(self) -> str:
        """The git folder its repository's worktrees share."""
        return os.path.dirname(os.path.dirname(self.gitdir)) if self.linked else self.gitdir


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
    listed: bool = True                 # false: outside --root, kept only for its links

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


# --- reading folders ----------------------------------------------------------

class Entry(NamedTuple):
    name: str
    kind: str           # "d" folder, "l" link, "f" anything else
    size: int           # bytes it occupies
    nlink: int
    ino: int
    mtime: float
    remote: bool        # a cloud placeholder: listing it would download it


def listing(path: str, failed: Callable[[str, OSError], None]) -> tuple[int, list[Entry]]:
    """The folder's device and entries. `failed` hears of entries it cannot read."""
    if BULK:
        found = BULK(path)
        if found:
            return found
    entries = []
    with os.scandir(path) as it:
        for e in it:
            try:
                st = e.stat(follow_symlinks=False)
            except FileNotFoundError:
                continue
            except OSError as err:
                failed(e.path, err)
                continue
            kind = "d" if stat.S_ISDIR(st.st_mode) else "l" if stat.S_ISLNK(st.st_mode) else "f"
            entries.append(Entry(e.name, kind, st.st_blocks * 512, st.st_nlink, st.st_ino,
                                 st.st_mtime, bool(getattr(st, "st_flags", 0) & DATALESS)))
    return os.stat(path).st_dev, entries


DATALESS = 0x40000000       # SF_DATALESS in <sys/stat.h>


def bulk_reader():
    """macOS only: one call reads a whole folder's entries with their sizes.

    One lstat per file takes about twice as long, and on a full drive that is
    the difference between a report and a partial one. See getattrlistbulk(2).
    """
    try:
        call = ctypes.CDLL(None, use_errno=True).getattrlistbulk
    except (AttributeError, OSError):
        return None
    # struct attrlist: returned-attrs, name, type, mtime, flags, file id, error;
    # then link count and allocated size for files.
    wanted = struct.pack("=HHIIIII", 5, 0, 0x80000000 | 0x1 | 0x8 | 0x400 | 0x40000
                         | 0x2000000 | 0x20000000, 0, 0, 0x1 | 0x4, 0)
    # After each entry's length and 20 bytes of returned-attrs, in the order the
    # kernel packs them. FSOPT_PACK_INVAL_ATTRS keeps every field in its place.
    fields = struct.Struct("=IiIIqqIQIq")
    pack_all = ctypes.c_uint64(0x8)
    buffers = threading.local()

    def read(path: str) -> tuple[int, list[Entry]] | None:
        buf = getattr(buffers, "buf", None)
        if buf is None:
            buf = buffers.buf = ctypes.create_string_buffer(256 * 1024)
        entries = []
        fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY)
        try:
            while count := call(fd, wanted, buf, ctypes.c_size_t(len(buf)), pack_all):
                if count < 0:
                    return None             # this filesystem cannot; read it plainly
                at, raw = 0, memoryview(buf)
                for _ in range(count):
                    (error, name_at, name_len, kind, mtime, nanos, flags, ino, nlink,
                     size) = fields.unpack_from(raw, at + 24)
                    if error:
                        return None
                    start = at + 28 + name_at
                    entries.append(Entry(
                        os.fsdecode(bytes(raw[start:start + name_len - 1])),
                        "d" if kind == 2 else "l" if kind == 5 else "f",
                        size, nlink, ino, mtime + nanos / 1e9, bool(flags & DATALESS)))
                    at += int.from_bytes(raw[at:at + 4], sys.byteorder)
            return os.fstat(fd).st_dev, entries
        finally:
            os.close(fd)
    return read


BULK = bulk_reader()


# --- walking -----------------------------------------------------------------

@dataclass(frozen=True)
class Job:
    path: str
    item: Item | None = None
    checkout: Checkout | None = None
    explore: bool = True        # look for projects, rather than only add up sizes
    last: bool = False          # wait until the rest of the search is done

    @property
    def lane(self) -> int:
        return 0 if self.explore else 1 if self.item and self.item.output else 2


class Walker:
    """Adds up sizes and finds projects, on one volume, following no link.

    The search always covers the home folder. `--root` limits only what is
    listed, because live work outside it can still link to something inside.
    """

    def __init__(self, root: str, home: str, everywhere: bool):
        self.root, self.home, self.everywhere = root, home, everywhere
        self.device = os.stat(root).st_dev
        self.items: list[Item] = []
        self.checkouts: dict[str, Checkout] = {}
        self.links: list[tuple[Checkout | None, str, str]] = []
        self.skipped: dict[str, str] = {}
        self.unfinished: set[str] = set()
        self.claimed = {os.path.join(home, "Library")}  # places cover what matters there
        self.walked: set[str] = set()       # checkouts, each walked once
        self.asked: set[str] = set()        # repositories whose worktrees are known
        self.searched = True                # every link has been seen
        # The open-ended search, build output, and known places. Workers take from
        # each in turn, so none can use up the time of the others.
        self.stacks: tuple[list[Job], ...] = ([], [], [])
        self.turn = 0
        self.active: dict[int, Job] = {}
        self.gate = threading.Condition()
        self.closed = False

    def skip(self, path: str, error: OSError | str, item: Item | None = None) -> None:
        text = error if isinstance(error, str) else error.strerror or str(error)
        with self.gate:
            self.skipped[path] = text
            if item:
                item.unread = True

    def run(self, jobs: list[Job], deadline: float) -> None:
        """Walk depth first, last job first, until done or out of time. Runs once."""
        self._push(jobs)
        crew = [threading.Thread(target=self._work, args=(deadline,), daemon=True)
                for _ in range(WALKERS)]
        for t in crew:
            t.start()
        for t in crew:
            t.join(max(0.0, deadline + GRACE - time.monotonic()))
        with self.gate:
            self.closed = True
            for job in [*sum(self.stacks, []), *self.active.values()]:
                self.searched &= not job.explore
                if job.item:
                    job.item.unfinished = True
                self.unfinished.add(self._area(job))
            self.stacks = ([], [], [])
            self.active.clear()

    def _push(self, jobs: list[Job]) -> None:
        for job in jobs:
            stack = self.stacks[job.lane]
            stack.insert(0 if job.last else len(stack), job)

    def lists(self, path: str) -> bool:
        return self.everywhere or inside(path, self.root)

    def _base(self, path: str) -> str:
        return self.root if inside(path, self.root) else self.home

    def _area(self, job: Job) -> str:
        if job.item and not job.explore:
            return job.item.path
        base = self._base(job.path)
        parts = os.path.relpath(job.path, base).split(os.sep)
        if parts[0] in ("..", "."):
            return job.path
        return os.path.join(base, *parts[:2])

    def _work(self, deadline: float) -> None:
        me = threading.get_ident()
        while True:
            with self.gate:
                while not any(self.stacks) and self.active and not self.closed:
                    self.gate.wait(0.05)
                if self.closed or not any(self.stacks) or time.monotonic() >= deadline:
                    self.gate.notify_all()
                    return
                # Every other turn searches: until that is done, no output is known idle.
                self.turn = (self.turn + 1) % 4
                lanes = (0, 1, 2) if self.turn % 2 else (1, 2, 0) if self.turn else (2, 1, 0)
                job = next(self.stacks[n] for n in lanes if self.stacks[n]).pop()
                self.active[me] = job
            more = self._visit(job)
            with self.gate:
                if self.closed:
                    return
                self._push(more)
                del self.active[me]
                self.gate.notify_all()

    def _visit(self, job: Job) -> list[Job]:
        try:
            device, entries = listing(job.path, lambda p, e: self.skip(p, e, job.item))
        except (FileNotFoundError, NotADirectoryError):
            return []
        except OSError as e:
            self.skip(job.path, e, job.item)
            return []
        if device != self.device:
            self.skip(job.path, "on another volume", job.item)
            return []

        item, checkout = job.item, job.checkout
        names = {e.name for e in entries}
        more, own, newest, linked = [], 0, 0.0, []
        if ".git" in names:
            if job.explore:
                with self.gate:
                    if job.path in self.walked:
                        return []
                    self.walked.add(job.path)
                checkout = self.enter(job.path, checkout)
                more = self.worktree_jobs(checkout)
                if checkout.linked:
                    item = self.add(Item(job.path, "worktree", checkout=checkout,
                                         listed=self.lists(job.path)))
            elif item and item.output:
                item.holds_repo = True
        for e in entries:
            path = os.path.join(job.path, e.name)
            if e.kind == "l":
                self.link(job, path, checkout)
            elif e.kind == "d":
                if (job.explore and e.name == ".git") or path in self.claimed or e.remote:
                    continue
                if job.explore and not checkout and self.hidden(job.path) \
                        and e.name == "node_modules":
                    continue        # an installed tool's packages, not a project's
                found = job.explore and self.classify(path, names, checkout)
                if found:
                    more.append(Job(path, found, checkout, False))
                elif item and item.output and not item.listed and e.name[0] != "@":
                    continue        # only its links matter, and those sit near the top
                else:
                    more.append(Job(path, item, checkout, job.explore,
                                    last=job.path == self.home and e.name[0] == "."))
            else:
                newest = max(newest, e.mtime)
                if job.explore and e.size >= LARGE and self.lists(path):
                    self.add(Item(path, "large file", personal=True, own=e.size))
                elif e.nlink > 1:
                    linked.append((e.ino, e.nlink, e.size))
                else:
                    own += e.size
        if item:
            with self.gate:
                if not self.closed:
                    item.own += own
                    item.newest = max(item.newest, newest)
                    for ino, nlink, size in linked:
                        item.links.setdefault(ino, [0, nlink, size])[0] += 1
        return more

    def link(self, job: Job, path: str, checkout: Checkout | None) -> None:
        """Note a link that makes one project use another's files."""
        out = job.item.path if job.item and job.item.output else ""
        # Packages sit directly in an output folder, or one deeper in an @scope.
        if not job.explore and not (out and out in (job.path, os.path.dirname(job.path))):
            return
        target = os.path.realpath(path)
        if inside(job.path, target) or out and inside(target, out):
            return
        target = canonical(target)
        with self.gate:
            self.links.append((checkout, job.path, target))

    def worktree_jobs(self, checkout: Checkout) -> list[Job]:
        """Linked worktrees can live anywhere, so go to each one git knows about."""
        with self.gate:
            if checkout.common in self.asked:
                return []
            self.asked.add(checkout.common)
        try:
            paths = worktrees(checkout.common)
        except OSError as e:
            self.skip(checkout.common, e)
            return []
        with self.gate:
            paths = [p for p in paths if p not in self.walked and p not in self.claimed]
            self.claimed.update(paths)
        return [Job(p) for p in paths]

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
            if self.closed:
                return found
            return self.checkouts.setdefault(root, found)

    def hidden(self, path: str) -> bool:
        return "/." in path[len(self._base(path)):]

    def classify(self, path: str, beside: set[str],
                 checkout: Checkout | None) -> Item | None:
        """Build output, going by the project's own files. Git has its say later."""
        folder, name = os.path.split(path)
        if name not in OUTPUT_NAMES:
            return None
        if checkout is None and self.hidden(folder):
            return None             # an installed tool, not somebody's project
        try:
            names = os.listdir(path)
        except OSError:
            return None             # the walk meets the same error and names it
        for o in OUTPUTS:
            if o.name != name or not match(beside, o.manifests):
                continue
            proof = [match(names, group) for group in o.signature]
            if all(proof):
                return self.add(Item(path, o.kind, checkout=checkout, output=True,
                                     proof=proof[0], listed=self.lists(path)))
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
        _, entries = listing(path, walker.skip)
        return [os.path.join(path, e.name) for e in entries if e.kind != "l"]
    except (FileNotFoundError, NotADirectoryError):
        return []
    except OSError as e:
        walker.skip(path, e)
        return []


def known_places(walker: Walker) -> list[Job]:
    jobs = []
    for place in (*PLACES, *(SYSTEM_PLACES if walker.everywhere else ())):
        for path in place_paths(place, walker.home, walker):
            try:
                st = os.stat(path)
            except (FileNotFoundError, NotADirectoryError):
                continue
            except OSError as e:
                walker.skip(path, e)
                continue
            path = canonical(path)
            if path in walker.claimed or inside(walker.root, path):
                continue
            if st.st_dev != walker.device:
                walker.skip(path, "on another volume")
                continue
            walker.claimed.add(path)
            if not walker.lists(path):
                continue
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


def worktrees(common: str) -> list[str]:
    """Every linked worktree of a repository, from the files git keeps on them.

    Not `git worktree list`: that needs a healthy checkout to run in, and only
    git 2.36 can print paths safely.
    """
    admin, found = os.path.join(common, "worktrees"), []
    try:
        names = os.listdir(admin)
    except (FileNotFoundError, NotADirectoryError):
        return []
    for name in names:
        try:
            with open(os.path.join(admin, name, "gitdir"), encoding="utf-8",
                      errors="surrogateescape") as f:
                dot = os.path.join(admin, name, f.read().rstrip("\n"))
        except (FileNotFoundError, NotADirectoryError):
            continue
        if os.path.lexists(dot):        # else the folder is gone
            found.append(canonical(os.path.dirname(dot)))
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
    if c.linked and os.path.lexists(os.path.join(c.gitdir, "locked")):
        return "locked worktree"
    if any(os.path.lexists(os.path.join(c.gitdir, op)) for op in OPERATIONS):
        return "a merge, rebase or bisect is in progress"
    # Spelled out, because the user's settings can hide both.
    if git(c.root, "status", "--porcelain", "-z", "--untracked-files=normal",
           "--ignore-submodules=none", timeout=timeout):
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
    def programs(self) -> list[str]:
        """What it is, and the script it runs: never words in its other arguments."""
        names = [program(self.name), *map(program, self.argv[:1])]
        if INTERPRETERS & set(names):
            args = iter(self.argv[1:])
            for arg in args:
                if arg in VALUE_OPTIONS:
                    next(args, None)
                elif not arg.startswith("-"):
                    names.append(program(arg))      # the script, or the module after -m
                    break
        elif SHELLS & set(names) and "-c" not in self.argv:
            names += [program(a) for a in self.argv[1:] if not a.startswith("-")][:1]
        return names

    @property
    def agent(self) -> str:
        return next((n for n in map(program, self.argv[:2]) if n in AGENTS), "")


def program(arg: str) -> str:
    """`/usr/bin/pip3.11` is pip, `yarn-4.1.0.cjs` is yarn, `npm-cli.js` is npm."""
    name = re.sub(r"\.([cm]?js|py|rb|jar)$", "", os.path.basename(arg).lstrip("-"))
    return re.sub(r"(-cli|[-@]?v?\d+(\.\d+)*)$", "", name) or name


def process_name(comm: str) -> str:
    """`ps` prints a path, or the title a process gave itself."""
    return clean(os.path.basename(comm) if comm.startswith("/") else comm.lstrip("-"))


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

    def column(name: str) -> dict[int, str]:
        out = run_probe(["ps", "-axww", "-o", f"pid=,{name}="], end - time.monotonic())
        rows = (os.fsdecode(line).strip().partition(" ") for line in out.splitlines())
        return {int(pid): value.strip() for pid, _, value in rows}
    # The name has its own column: a path with a space in it cannot be split back out.
    names, commands = column("comm"), column("command")
    if not commands:
        raise ProbeError("ps listed no processes")
    return [Proc(pid, process_name(names.get(pid, "")) or "a process",
                 commands.get(pid, "").split(), *paths.get(pid, ("", [])))
            for pid in {*commands, *paths} - {os.getpid()}]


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
            for name in p.programs:
                if name in tools:
                    return f"{name} is running (pid {p.pid})"
        return None


# --- the report --------------------------------------------------------------

def survey(root: str, home: str, everywhere: bool, seconds: float) -> dict:
    start = time.monotonic()
    walk_until = start + seconds * 0.85
    git_until = start + seconds * 0.95

    walker = Walker(root, home, everywhere)
    outer = next((d for d in map(str, [Path(root), *Path(root).parents])
                  if os.path.lexists(os.path.join(d, ".git"))), None)
    jobs = known_places(walker)
    if not inside(home, root):
        walker.claimed.add(root)
        jobs.append(Job(home))
    # Last in, first walked.
    jobs.append(Job(root, checkout=walker.enter(outer, None) if outer else None))
    walker.run(jobs, walk_until)

    def activity(c: Checkout) -> None:
        try:
            c.live = git_activity(c, git_until - time.monotonic())
        except ProbeError as e:
            c.live = f"could not tell: {e}"

    with ThreadPoolExecutor(8) as pool:
        items = check_outputs(walker, pool, git_until)
        links = [link for link in walker.links if any(borrows(i, link[2]) for i in items)]
        relevant = {c for i in items for c in lineage(i.checkout)}
        relevant |= {c for source, _, _ in links for c in lineage(source)}
        list(pool.map(activity, relevant))

    try:
        running, blind = Activity(snapshot(max(3.0, start + seconds - time.monotonic()))), None
    except ProbeError as e:
        running, blind = Activity([]), f"could not tell what is running: {e}"

    judge(items, relevant, links, running, blind, walker.searched)
    items = [i for i in items if not i.personal or i.bytes >= LARGE or i.unfinished]
    items.sort(key=lambda i: (-i.bytes, i.path))
    return summarise(root, items, walker, running, seconds)


def lineage(c: Checkout | None):
    while c:
        yield c
        c = c.parent


def borrows(item: Item, target: str) -> bool:
    """Does a link to `target` make use of this output?"""
    return item.output and (inside(item.path, target) or inside(target, item.path))


def check_outputs(walker: Walker, pool: ThreadPoolExecutor, until: float) -> list[Item]:
    """Drop every candidate git does not confirm, unless it is too large to leave out."""
    groups: dict[Checkout, list[Item]] = {}
    listed = [i for i in walker.items if i.listed]
    for i in listed:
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

    trees = {i.checkout: i for i in listed if i.kind == "worktree"}
    for i in list(refused):
        if i.bytes >= LARGE:
            i.output, i.personal, i.reason = False, True, "git does not confirm it is build output"
            refused.remove(i)
        elif tree := trees.get(i.checkout):
            tree.own += i.bytes
            tree.newest = max(tree.newest, i.newest)
            tree.unread |= i.unread
            tree.unfinished |= i.unfinished
    return [i for i in listed if i not in refused]


def judge(items: list[Item], checkouts: set[Checkout], links, running: Activity,
          blind: str | None, searched: bool) -> None:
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
                             if borrows(i, target)), None)
        if not live and i.output and not searched:
            live = "could not finish checking what links to it"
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
    library = os.path.join(walker.home, "Library")
    if library != root and inside(library, root) and os.path.isdir(library):
        notes.append("In ~/Library only the known caches, games and virtual machines were "
                     "measured; anything else there is not in this report.")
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
        "skipped": [{"path": p, "error": e} for p, e in sorted(walker.skipped.items())
                    if walker.lists(p)],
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
                    help="list only this folder (default: home and known places)")
    ap.add_argument("--seconds", type=float, default=60.0,
                    help="stop after about this long and name what is left (default 60)")
    ap.add_argument("--json", action="store_true", help="machine-readable report")
    # A file name can hold bytes the terminal cannot show; print it escaped.
    sys.stdout.reconfigure(errors="backslashreplace")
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
