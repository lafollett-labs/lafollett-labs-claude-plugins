#!/usr/bin/env python3
"""
disk_janitor — what is using the drive, and what is safe to reclaim.

Lists build output, package caches, linked worktrees and large personal items,
largest first. Each is one of:

    rebuildable           a tool can make it again and nothing is using it
    in use                live work needs it, or that could not be ruled out
    operator's decision   only a person knows whether it matters

It changes nothing unless `--reclaim` names items from the report. Each is
checked again right before it goes, and only a rebuildable one does.

Stdlib only; needs `git`, plus `ps` and (on macOS) `lsof`.

Usage:
    ./disk_janitor.py                       # the home folder and known places
    ./disk_janitor.py --json                # machine-readable
    ./disk_janitor.py --reclaim PATH ...    # remove these approved items
"""

from __future__ import annotations

import argparse
import ctypes
import fcntl
import fnmatch
import itertools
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
from dataclasses import dataclass, field, replace
from functools import cached_property
from pathlib import Path
from typing import Callable, Iterator, NamedTuple

REBUILDABLE = "rebuildable"
IN_USE = "in use"
DECISION = "operator's decision"

LARGE = 1024 ** 3       # a personal item smaller than this is not listed
RECENT = 3600           # files written this recently mean work is under way
WALKERS = 4
GRACE = 2.0             # how long a folder read may overrun the limit
FRESH = 120             # a search older than this may have missed a new link
CLEARING = 1800         # how long a tool may take to clear its cache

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
class Clear:
    """A tool's own command for clearing its cache.

    `{}` is the approved folder, less `sub`. It has to win over settings made for
    the whole machine; the operator's own are out of the tool's sight. See `clear`.
    """
    programs: tuple[str, ...]                   # the first one installed is used
    args: tuple[str, ...]
    env: tuple[tuple[str, str], ...] = ()
    sub: str = ""                               # the tool adds this to the folder itself
    trial: str = "--version"                    # does nothing, and shows that it runs


@dataclass(frozen=True)
class Place:
    """A fixed location one tool owns. `/*` at the end means each child."""
    kind: str
    path: str                       # under the home folder unless absolute
    env: str = ""                   # variable that moves the tool's folder
    env_sub: str = ""               # the place's path inside that folder
    tools: tuple[str, ...] = ()     # programs that use it; set only for caches
    # None where no command clears only this: `bun pm cache rm` empties other folders
    # too, and `brew cleanup` removes old versions of what is installed.
    clear: Clear | None = None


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
                 "-cp", "-classpath", "--class-path", "-p", "--module-path",
                 "--add-opens", "--add-exports", "--add-modules", "--add-reads"}
CODE_OPTIONS = {"-c", "-e", "--eval", "-"}      # what follows is code, not a script
SHELLS = {"sh", "bash", "zsh", "dash", "env"}
# For a shell, `-c` and `-lc` are followed by code; `-o` and `-euo` take a value.
SHELL_CODE, SHELL_VALUE = r"-[a-z]*c", r"[-+][a-zA-Z]*[oO]|--rcfile|--init-file"

# macOS refuses these to a terminal without permission, and nobody builds in them.
MEDIA = (".Trash", "Pictures", "Music", "Movies")

CLEAR_NPM = Clear(("npm",), ("cache", "clean", "--force", "--cache={}",
                             "--logs-dir=/dev/null", "--no-update-notifier"), sub="_cacache")
CLEAR_GO_MODULES = Clear(("go",), ("clean", "-modcache"), (("GOMODCACHE", "{}"),),
                         trial="version")
CLEAR_GO_BUILD = Clear(("go",), ("clean", "-cache"), (("GOCACHE", "{}"),), trial="version")
CLEAR_PIP = Clear(("pip3", "pip"), ("cache", "purge"), (("PIP_CACHE_DIR", "{}"),))
CLEAR_UV = Clear(("uv",), ("cache", "clean", "--cache-dir={}"))
# What a tool may see of the environment: where to find it, never what it is set to do.
SEEN = ("PATH", "LANG", "LC_ALL", "USER", "LOGNAME", "GOROOT", "PYENV_ROOT", "VOLTA_HOME")

PLACES = (
    Place("npm cache", ".npm/_cacache", "npm_config_cache", "_cacache", NPM, CLEAR_NPM),
    Place("pnpm store", "Library/pnpm/store", tools=("pnpm", "pnpx")),
    Place("pnpm store", ".local/share/pnpm/store", tools=("pnpm", "pnpx")),
    Place("Yarn cache", "Library/Caches/Yarn", "YARN_CACHE_FOLDER", tools=YARN),
    Place("Yarn cache", ".cache/yarn", tools=YARN),
    Place("Yarn cache", ".yarn/berry/cache", tools=YARN),
    Place("Bun cache", ".bun/install/cache", tools=("bun", "bunx")),
    Place("Cargo registry", ".cargo/registry", "CARGO_HOME", "registry", CARGO),
    Place("Cargo git cache", ".cargo/git", "CARGO_HOME", "git", CARGO),
    Place("Go modules", "go/pkg/mod", "GOMODCACHE", tools=GO, clear=CLEAR_GO_MODULES),
    Place("Go modules", "go/pkg/mod", "GOPATH", "pkg/mod", GO, CLEAR_GO_MODULES),
    Place("Go build cache", "Library/Caches/go-build", "GOCACHE", tools=GO,
          clear=CLEAR_GO_BUILD),
    Place("Go build cache", ".cache/go-build", tools=GO, clear=CLEAR_GO_BUILD),
    Place("pip cache", "Library/Caches/pip", "PIP_CACHE_DIR", tools=("pip",), clear=CLEAR_PIP),
    Place("pip cache", ".cache/pip", tools=("pip",), clear=CLEAR_PIP),
    Place("uv cache", ".cache/uv", "UV_CACHE_DIR", tools=("uv", "uvx"), clear=CLEAR_UV),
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
    clear: Clear | None = None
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
    mount: str = ""                     # where another volume starts, in it or at it
    holds_repo: bool = False
    listed: bool = True                 # false: on another volume, read only for links

    @property
    def bytes(self) -> int:
        return self.own + sum(size for _, _, size in self.links.values())

    @property
    def complete(self) -> bool:
        return not (self.unread or self.unfinished or self.mount)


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
        mode = os.stat(real).st_mode
        if not (stat.S_ISDIR(mode) or stat.S_ISREG(mode)):
            return real                 # opening a pipe or a device can block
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
    links: bool = False         # an output's top, where links to other projects sit
    last: bool = False          # wait until the rest of the search is done
    known: bool = False         # a worktree git named: read it on any volume

    @property
    def searches(self) -> bool:
        return self.explore or self.links

    @property
    def lane(self) -> int:
        return 0 if self.searches else 1 if self.item and self.item.output else 2


class Link(NamedTuple):
    source: Checkout | None
    folder: str         # the project's folder, or the one the link is in
    target: str
    package: bool       # it sits in build output, so a project put it there


class Walker:
    """Adds up sizes and finds projects, on one volume, following no link.

    On any other volume it only reads the links of the projects there.
    """

    def __init__(self, home: str):
        self.home = home
        self.device = os.stat(home).st_dev
        self.items: list[Item] = []
        self.checkouts: dict[str, Checkout] = {}
        self.links: list[Link] = []
        self.gaps: dict[str, bool] = {}     # not searched: may it hide live work?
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

    def skip(self, path: str, error: OSError | str, job: Job | None = None) -> None:
        text = error if isinstance(error, str) else error.strerror or str(error)
        media = any(inside(path, os.path.join(self.home, name)) for name in MEDIA)
        hides = isinstance(error, OSError) and self.mine(path)
        with self.gate:
            if self.closed:
                return
            self.skipped[path] = text
            if job and job.item:
                job.item.unread = True
            if job and job.searches and not media:
                self.gaps[path] = hides

    @staticmethod
    def mine(path: str) -> bool:
        """Whether this user's work could be in a folder that cannot be read."""
        try:
            return os.lstat(path).st_uid == os.getuid()
        except OSError:
            return True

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
                self.searched &= not job.searches
                if job.item:
                    job.item.unfinished = True
                self.unfinished.add(self._area(job))
            self.stacks = ([], [], [])
            self.active.clear()

    def _push(self, jobs: list[Job]) -> None:
        for job in jobs:
            stack = self.stacks[job.lane]
            stack.insert(0 if job.last else len(stack), job)

    def _area(self, job: Job) -> str:
        if job.item and not job.explore:
            return job.item.path
        parts = os.path.relpath(job.path, self.home).split(os.sep)
        if parts[0] in ("..", "."):
            return job.path
        return os.path.join(self.home, *parts[:2])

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
            device, entries = listing(job.path, lambda p, e: self.skip(p, e, job))
        except (FileNotFoundError, NotADirectoryError):
            return []
        except OSError as e:
            self.skip(job.path, e, job)
            return []
        away = device != self.device
        if away and not job.known:
            self.skip(job.path, "on another volume, so its size is not counted")
            if job.item:
                with self.gate:
                    job.item.mount = job.item.mount or job.path
            if not job.searches:
                return []
            unlisted = None if job.explore else replace(job.item, links={}, listed=False)
            job = replace(job, item=unlisted, known=True)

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
                if away:
                    self.skip(job.path, "on another volume")
                elif checkout.linked:
                    item = self.add(Item(job.path, "worktree", checkout=checkout))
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
                found = job.explore and self.classify(path, names, checkout, away)
                if found:
                    more.append(Job(path, found, checkout, False, links=True, known=away))
                elif item and item.output and not item.listed and e.name[0] != "@":
                    continue        # only its links matter, and those sit near the top
                else:
                    scope = job.links and job.path == item.path and e.name[0] == "@"
                    more.append(Job(path, item, checkout, job.explore, links=scope, known=away,
                                    last=job.path == self.home and e.name[0] == "."))
            else:
                newest = max(newest, e.mtime)
                if job.explore and e.size >= LARGE and not away:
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
        if not job.searches:
            return
        out = job.item.path if job.links else ""
        root = checkout.root if checkout and checkout.root != self.home else os.path.dirname(out)
        target = os.path.realpath(path)
        # A link back up to its own project, or within its own output, says nothing.
        if out and inside(target, out) or root and inside(job.path, target) \
                and inside(target, root):
            return
        target = canonical(target)
        with self.gate:
            self.links.append(Link(
                None if checkout and checkout.root == self.home else checkout,
                os.path.dirname(out) or job.path, target, bool(out)))

    def worktree_jobs(self, checkout: Checkout) -> list[Job]:
        """Worktrees can live anywhere, so go to each one git knows about."""
        with self.gate:
            if checkout.common in self.asked:
                return []
            self.asked.add(checkout.common)
        try:
            paths = worktrees(checkout.common)
        except OSError as e:
            self.skip(checkout.common, e, Job(checkout.common))
            return []
        main, dot = os.path.split(checkout.common)
        if dot == ".git" and os.path.isdir(checkout.common):
            paths.append(canonical(main))
        with self.gate:
            paths = [p for p in paths if p not in self.walked and p not in self.claimed]
            self.claimed.update(paths)
        return [Job(p, known=True) for p in paths]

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
        return "/." in path[len(self.home):]

    def classify(self, path: str, beside: set[str],
                 checkout: Checkout | None, away: bool) -> Item | None:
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
                                     proof=proof[0], listed=not away))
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
    for place in (*PLACES, *SYSTEM_PLACES):
        for path in place_paths(place, walker.home, walker):
            try:
                st = os.stat(path)
            except (FileNotFoundError, NotADirectoryError):
                continue
            except OSError as e:
                walker.skip(path, e)
                continue
            path = canonical(path)
            if path in walker.claimed:
                continue
            if st.st_dev != walker.device:
                walker.skip(path, "on another volume")
                continue
            walker.claimed.add(path)
            item = Item(path, place.kind, place.tools, place.clear, personal=not place.tools)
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
    origins: list[str] = field(default_factory=list)    # from its environment; see ORIGINS

    @cached_property
    def paths(self) -> set[str]:
        """Every path it was started with, `--name=/a:/b` included, as given and resolved."""
        # What follows `--reclaim` is to be removed: this run, or whatever launched it.
        args = itertools.takewhile(lambda arg: "--reclaim" not in arg, self.argv)
        parts = {part for arg in args for part in (arg, *re.split("[=:,;]", arg)) if part}
        given = {os.path.normpath(os.path.join(self.cwd or "/", part)) for part in parts
                 if "/" in part or self.cwd and os.path.lexists(os.path.join(self.cwd, part))}
        given.update(self.origins)
        return given | {canonical(path) for path in given}

    @cached_property
    def programs(self) -> list[str]:
        """What it is, and the script it runs: never words in its other arguments."""
        names = [program(self.name), *map(program, self.argv[:1])]
        return names + self._script(names) if (INTERPRETERS | SHELLS) & set(names) else names

    def _script(self, runner: list[str]) -> list[str]:
        shell = bool(SHELLS & set(runner))
        names, after_option, args = [], False, iter(self.argv[1:])
        for arg in args:
            if re.fullmatch(SHELL_CODE, arg) if shell else arg in CODE_OPTIONS:
                break
            if arg == "-m" and not shell:
                return names + [program(module) for module in [*args][:1]]
            if arg.startswith("-m") and {"python", "Python"} & set(runner):
                return names + [program(arg[2:])]
            if re.fullmatch(SHELL_VALUE, arg) if shell else arg in VALUE_OPTIONS:
                next(args, None)
            elif arg.startswith("-"):
                after_option = not shell and "=" not in arg
            else:
                names.append(program(arg))
                # After an option not known here, this may be its value instead.
                if not after_option or os.path.isfile(os.path.join(self.cwd or "/", arg)):
                    break
                after_option = False
        return names

    @property
    def agent(self) -> str:
        return next((n for n in self.programs if n in AGENTS), "")


def program(arg: str) -> str:
    """`/usr/bin/pip3.11` is pip, `yarn-4.1.0.cjs` is yarn, `npm-cli.js` is npm."""
    name = re.sub(r"\.([cm]?js|py|rb|jar)$", "", os.path.basename(arg).lstrip("-"))
    return re.sub(r"(-cli|[-@]?v?\d+(\.\d+)*)$", "", name) or name


def process_name(comm: str) -> str:
    """`ps` prints a path, or the title a process gave itself."""
    return clean(os.path.basename(comm) if comm.startswith("/") else comm.lstrip("-"))


def run_probe(cmd: list[str], timeout: float, ok: tuple[int, ...] = (0,),
              env: dict[str, str] | None = None) -> bytes:
    name = os.path.basename(cmd[0])
    try:
        # From /, so the probe itself never looks like work in this folder.
        r = subprocess.run(cmd, cwd="/", env=env, stdin=subprocess.DEVNULL,
                           capture_output=True, timeout=max(0.1, timeout))
    except subprocess.TimeoutExpired:
        raise ProbeError(f"{name} did not finish in time") from None
    except OSError as e:
        raise ProbeError(f"{name} could not run: {e.strerror}") from None
    if r.returncode not in ok:
        said = os.fsdecode(r.stderr).strip().splitlines()
        raise ProbeError(f"{name} failed with exit {r.returncode}"
                         + (f": {said[-1]}" if said else ""))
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


def argv_reader() -> Callable[[int], tuple[bytes, bytes]]:
    """Reads a process's arguments apart, which `ps` runs together, and its environment."""
    if os.path.isdir("/proc/self/fd"):
        def from_proc(pid: int) -> tuple[bytes, bytes]:
            args = Path(f"/proc/{pid}/cmdline").read_bytes()
            try:
                return args, Path(f"/proc/{pid}/environ").read_bytes()
            except OSError:         # stricter than cmdline: another user's, or a guarded one
                return args, b""
        return from_proc
    try:
        sysctl = ctypes.CDLL(None, use_errno=True).sysctl
    except (AttributeError, OSError):
        return lambda pid: (b"", b"")
    buf = ctypes.create_string_buffer(os.sysconf("SC_ARG_MAX"))

    def read(pid: int) -> tuple[bytes, bytes]:
        size = ctypes.c_size_t(len(buf))
        name = (ctypes.c_int * 3)(1, 49, pid)       # CTL_KERN, KERN_PROCARGS2
        if sysctl(name, 3, buf, ctypes.byref(size), None, ctypes.c_size_t(0)):
            return b"", b""
        # The count, the program's path, padding, the arguments, the environment.
        raw = ctypes.string_at(buf, size.value)
        rest = raw[4:].partition(b"\0")[2].lstrip(b"\0")
        # A title the process gave itself blurs where the environment starts.
        return b"\0".join(rest.split(b"\0")[:int.from_bytes(raw[:4], sys.byteorder)]), rest
    return read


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
    exact = argv_reader()

    def started(pid: int) -> tuple[list[str], list[str]]:
        try:
            args, env = exact(pid)
        except OSError:
            args = env = b""
        words = [os.fsdecode(a) for a in args.split(b"\0") if a]
        origins = [os.fsdecode(v.partition(b"=")[2]) for v in env.split(b"\0")
                   if v.startswith(ORIGINS)]
        # A title such as `npm install vue` replaces them all with one string.
        return words if len(words) > 1 else commands.get(pid, "").split(), origins

    def process(pid: int) -> Proc:
        words, origins = started(pid)
        cwd, files = paths.get(pid, ("", []))
        return Proc(pid, process_name(names.get(pid, "")) or "a process", words, cwd, files,
                    [o for o in origins if os.path.isabs(o)])
    return [process(pid) for pid in {*commands, *paths} - {os.getpid()}]


# Variables that name what a process was started from. macOS starts a virtual
# environment's Python as another program, and a title replaces the arguments.
ORIGINS = (b"__PYVENV_LAUNCHER__=", b"VIRTUAL_ENV=", b"npm_package_json=")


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
        for p in procs:
            for path in p.paths:
                self._mark(path, f"{p.agent or p.name} was started with a path in here "
                                 f"(pid {p.pid})")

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

@dataclass
class Search:
    """What one look through the home folder found."""
    walker: Walker
    items: list[Item]
    links: list[Link]       # those that lead to an item, or a folder it is in
    running: Activity
    at: float               # when the last folder was read


def search(home: str, seconds: float) -> Search:
    start = time.monotonic()
    walker = Walker(home)
    jobs = known_places(walker)
    jobs.append(Job(home))          # last in, first walked
    walker.run(jobs, start + seconds * 0.85)
    at, git_until = time.monotonic(), start + seconds * 0.95

    with ThreadPoolExecutor(8) as pool:
        items = check_outputs(walker, pool, git_until)
        links = [link for link in walker.links if any(borrows(i, link) for i in items)]
        checkouts = involved(items, links)
        ask_git(pool, checkouts, git_until)
    running, blind = look(start + seconds)
    judge(items, checkouts, links, running, blind, walker)
    return Search(walker, items, links, running, at)


def survey(home: str, seconds: float) -> dict:
    found = search(home, seconds)
    items = [i for i in found.items if not i.personal or i.bytes >= LARGE or i.unfinished]
    items.sort(key=lambda i: (-i.bytes, i.path))
    return summarise(items, found.walker, found.running, seconds)


def involved(items: list[Item], links: list[Link]) -> set[Checkout]:
    return {c for owner in (*(i.checkout for i in items), *(link.source for link in links))
            for c in lineage(owner)}


def ask_git(pool: ThreadPoolExecutor, checkouts: set[Checkout], until: float) -> None:
    def ask(c: Checkout) -> None:
        try:
            c.live = git_activity(c, until - time.monotonic())
        except ProbeError as e:
            c.live = f"could not tell: {e}"
    list(pool.map(ask, checkouts))


def look(until: float) -> tuple[Activity, str | None]:
    """What is running, and why that could not be told, if it could not."""
    try:
        return Activity(snapshot(max(3.0, until - time.monotonic()))), None
    except ProbeError as e:
        return Activity([]), f"could not tell what is running: {e}"


def lineage(c: Checkout | None):
    while c:
        yield c
        c = c.parent


def borrows(item: Item, link: Link) -> bool:
    """Is this output, or a folder it is in, what the link leads to?"""
    return item.output and (inside(item.path, link.target) or inside(link.target, item.path))


def together(a: str, b: str, home: str) -> bool:
    """Whether two folders could belong to one project that has no git."""
    shared = os.path.commonpath([a, b])
    return shared in (a, b) or shared != home and inside(shared, home)


def users(links: list[Link], walker: Walker, running: Activity) -> list[tuple[Link, bool, str]]:
    """The links that count: whether for the output alone, and why.

    One made by live work counts wherever it leads. Outside git, idle cannot be
    told, so a link into an output or from a package folder counts too; any
    other is a shortcut such as `~/code -> ~/Repositories`.
    """
    roots = [root for root in walker.checkouts if root != walker.home]
    plain = [p.cwd for p in running.procs if p.cwd and not inside(walker.home, p.cwd)
             and not any(inside(p.cwd, root) for root in roots)]
    found = []
    for link in links:
        name = os.path.basename(link.source.root if link.source else link.folder)
        if link.source:
            live = any(c.live for c in lineage(link.source))
        else:
            live = link.folder != walker.home and any(
                together(cwd, link.folder, walker.home) for cwd in plain)
        if live:
            found.append((link, False, f"live work in {name} links to it"))
        elif not link.source:
            found.append((link, not link.package, f"a link in {name} leads to it"))
    return found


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
            tree.mount = tree.mount or i.mount
    return [i for i in listed if i not in refused]


def judge(items: list[Item], checkouts: set[Checkout], links, running: Activity,
          blind: str | None, walker: Walker) -> None:
    """Mark each item. `rebuildable` is what is left when every check has passed."""
    now = time.time()
    for i in (*walker.items, *items):
        if i.checkout:
            i.checkout.newest = max(i.checkout.newest, i.newest)
    for c in checkouts:
        recent = "changed in the last hour" if now - c.newest < RECENT else None
        c.live = blind or running.inside(c.root) or c.live or recent

    linked = users(links, walker, running)
    gap = next((path for path, hides in sorted(walker.gaps.items())
                if hides or running.inside(path)), None)
    unknown = (None if walker.searched and not gap else
               f"could not look in {os.path.basename(gap.removesuffix('/.git'))} for links to it"
               if gap else
               "could not finish checking what links to it")

    for i in items:
        if i.personal or i.reason:
            continue
        if i.output and not i.checkout:
            i.state, i.reason = IN_USE, ("not in a git repository, so unsaved work "
                                         "cannot be ruled out")
            continue
        live = next((c.live for c in lineage(i.checkout) if c.live), None)
        live = live or blind or running.inside(i.path) or (i.tools and running.tool(i.tools))
        live = live or next((why for link, only_into, why in linked if borrows(i, link)
                             and (not only_into or inside(link.target, i.path))), None)
        if i.output:
            live = live or unknown
        if not live and not i.complete:
            live = ("it is on another volume" if i.mount == i.path
                    else "another volume is mounted inside it" if i.mount
                    else "part of it could not be read" if i.unread
                    else "it was not fully checked in time")
        if live:
            i.state, i.reason = IN_USE, live
        elif i.holds_repo:
            i.reason = "a git repository is inside it"
        elif i.kind == "worktree":
            i.reason = "idle; its files may be wanted"
        elif i.tools and not i.clear:
            i.reason = f"idle; no {i.tools[0]} command is known to clear only this"
        elif i.clear and not installed(i.clear):
            i.reason = (f"{i.clear.programs[0]} is not installed or does not run on its own, "
                        "and only it may clear this")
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


def summarise(items: list[Item], walker: Walker, running: Activity,
              seconds: float) -> dict:
    disk = shutil.disk_usage(walker.home)
    ready = [i for i in items if i.state == REBUILDABLE]
    back = freed(ready)
    notes = [LIMITS]
    for p in running.procs:
        if p.agent and any(i.path != p.cwd and inside(i.path, p.cwd) for i in ready if p.cwd):
            notes.append(f"{p.agent} (pid {p.pid}) runs in {p.cwd}, above rebuildable items: "
                         f"check what it is working on first.")
    if os.path.isdir(os.path.join(walker.home, "Library")):
        notes.append("In ~/Library only the known caches, games and virtual machines were "
                     "measured; anything else there is not in this report.")
    return {
        "home": walker.home,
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


def short(path: str, home: str) -> str:
    return clean("~" + path[len(home):] if inside(path, home) else path)


def show(report: dict, home: str) -> str:
    lines = []
    for i in report["items"]:
        size = ("" if i["complete"] else "at least ") + human(i["bytes"])
        why = f" ({clean(i['reason'])})" if i["reason"] else ""
        lines.append(f"{size:>16}  {i['state']:<19}  {i['kind']:<20}  "
                     f"{short(i['path'], home)}{why}")
    if not lines:
        lines.append("nothing to list")
    lines += ["",
              f"free now               {human(report['free_bytes'])} "
              f"of {human(report['total_bytes'])}",
              f"free after reclaiming  up to {human(report['free_after_bytes'])} "
              f"({human(report['reclaimable_bytes'])} rebuildable)"]
    if report["skipped"]:
        lines += ["", "skipped:"]
        lines += [f"  ! {short(s['path'], home)}: {clean(s['error'])}" for s in report["skipped"]]
    if report["unfinished"]:
        lines += ["", f"did not finish in {report['seconds']:.0f}s: "
                  + ", ".join(short(p, home) for p in report["unfinished"])]
    lines += ["", *map(clean, report["notes"]), "Nothing was changed."]
    return "\n".join(lines)


# --- reclaiming --------------------------------------------------------------

def reclaim(home: str, paths: list[str], seconds: float) -> Iterator[dict]:
    """Remove the approved items one by one, and say what became of each."""
    found = None
    for path in dict.fromkeys(as_reported(p, home) for p in paths):
        if not found or time.monotonic() - found.at > FRESH:
            found = search(home, seconds)
        item = next((i for i in found.items if i.path == path), None)
        kind, outcome, why, gone = "", "skipped", "it is not an item in the report", 0
        if item:
            kind = item.kind
            if item.state == REBUILDABLE:
                item = recheck(item, found, seconds)
            if item.state == REBUILDABLE:
                outcome, why, gone = remove(item, home, seconds)
            else:
                yours = "yours to decide: " if item.state == DECISION else ""
                why = yours + (item.reason or item.kind)
        yield {"path": path, "kind": kind, "outcome": outcome, "reason": why,
               "freed_bytes": gone}


def as_reported(path: str, home: str) -> str:
    """The report's spelling of a path. A link is not taken for what it leads to."""
    path, own = os.path.abspath(os.path.expanduser(path)), os.path.abspath(Path.home())
    return home + path[len(own):] if inside(path, own) else path


def measure(item: Item, home: str, until: float) -> Item:
    """The item as it is on disk now, not yet judged."""
    now = replace(item, state=DECISION, reason="", own=0, links={}, newest=0.0, unread=False,
                  unfinished=False, mount="", holds_repo=False)
    Walker(home).run([Job(item.path, now, item.checkout, explore=False)], until)
    return now


def mount_points(table: str = "/proc/self/mountinfo") -> list[str]:
    """Linux only: a folder of this same volume can be mounted inside another."""
    try:
        with open(table, "rb") as f:
            return [os.fsdecode(re.sub(rb"\\([0-7]{3})", lambda m: bytes([int(m[1], 8)]),
                                       line.split(b" ")[4])) for line in f]
    except FileNotFoundError:
        return []


def recheck(item: Item, found: Search, seconds: float) -> Item:
    """Judge one item again, asking everything but who links to it anew.

    What is running comes last: it changes fastest.
    """
    until = time.monotonic() + seconds
    if not os.path.isdir(item.path) or canonical(item.path) != item.path:
        return replace(item, state=IN_USE, reason="it is no longer the folder in the report")
    now = measure(item, found.walker.home, until)
    now.mount = now.mount or next((m for m in mount_points() if inside(m, item.path)), "")
    if item.output:
        try:
            if not proven(item.checkout.root, [now], until - time.monotonic()):
                now.reason = "git no longer confirms it is build output"
                return now
        except ProbeError as e:
            now.state, now.reason = IN_USE, f"could not tell: {e}"
            return now
    links = [link for link in found.links if borrows(item, link)]
    checkouts = involved([now], links)
    with ThreadPoolExecutor(8) as pool:
        ask_git(pool, checkouts, until)
    running, blind = look(until)
    judge([now], checkouts, links, running, blind, found.walker)
    return now


def remove(item: Item, home: str, seconds: float) -> tuple[str, str, int]:
    """The outcome, what there is to say about it, and the bytes that went."""
    why = clear(item) if item.clear else delete(item)
    left = measure(item, home, time.monotonic() + seconds)
    gone = max(0, freed([item]) - freed([left])) if left.complete else 0
    if why:
        return "failed", why, gone
    if item.clear and left.bytes:
        if left.bytes >= item.bytes:
            return "skipped", f"{item.tools[0]} ran and found nothing it could remove", 0
        return "removed", f"{item.tools[0]} kept {human(left.bytes)}", gone
    return "removed", "", gone


def bare() -> dict[str, str]:
    """An environment with nothing of the operator's settings, and no home folder."""
    return {**{k: os.environ[k] for k in SEEN if k in os.environ}, "HOME": os.devnull}


def installed(how: Clear) -> str | None:
    """The tool, if it runs the way `clear` runs it. A version manager's stand-in may not."""
    for program in filter(None, map(shutil.which, how.programs)):
        try:
            run_probe([program, how.trial], 20, env=bare())
            return program
        except ProbeError:
            continue
    return None


def clear(item: Item) -> str:
    """Have its tool clear a cache. Returns why it did not, if it did not.

    The approved folder is the only one of the operator's the tool is told of. It
    has no home folder, so no setting can send it elsewhere, and it runs from /:
    tools read settings from every folder above, and anyone may write in /tmp.
    """
    folder = item.path
    if item.clear.sub:
        folder, name = os.path.split(folder)
        if name != item.clear.sub:
            return f"{item.clear.programs[0]} cannot be pointed at this folder"
    env = {**bare(), **{k: v.replace("{}", folder) for k, v in item.clear.env}}
    try:
        run_probe([installed(item.clear) or item.clear.programs[0],
                   *(a.replace("{}", folder) for a in item.clear.args)], CLEARING, env=env)
    except ProbeError as e:
        return str(e)
    return ""


def delete(item: Item) -> str:
    """Delete build output. Returns the first thing that stopped it, if any did.

    `fwalk` holds each folder open and enters no link, so nothing swapped in
    meanwhile can lead it elsewhere. Its volume is checked the same way.
    """
    failed: list[str] = []

    def note(why: OSError | str, path: str) -> None:
        why = why if isinstance(why, str) else why.strerror or str(why)
        failed.append(f"{why}: {os.path.relpath(path, item.path)}")

    try:
        delete_with(item, failed, note)
    except OSError as e:
        note(e, item.path)
    return failed[0] if failed else ""


def delete_with(item: Item, failed: list[str], note: Callable[[OSError | str, str], None]) -> None:
    device = os.stat(os.path.dirname(item.path)).st_dev
    # Not a failure yet: it also tries what a link leads to, and a link can still go.
    unopened: dict[str, OSError] = {}
    for folder, dirs, files, fd in os.fwalk(item.path, topdown=False, onerror=lambda e:
                                            unopened.update({os.path.basename(e.filename): e})):
        if os.fstat(fd).st_dev != device:
            note("on another volume", folder)
            continue
        # The tool's own file goes last, so what a failure leaves is still recognised.
        names = [*files, *dirs]
        if folder == item.path:
            names.sort(key=lambda name: name == item.proof)
        for name in names:
            if folder == item.path and name == item.proof and failed:
                continue
            try:
                if stat.S_ISDIR(os.stat(name, dir_fd=fd, follow_symlinks=False).st_mode):
                    os.rmdir(name, dir_fd=fd)
                else:
                    os.unlink(name, dir_fd=fd)
            except FileNotFoundError:
                continue
            except OSError as e:
                note(unopened.get(name, e), os.path.join(folder, name))
    if not failed:
        os.rmdir(item.path)


def reclaim_with(home: str, args: argparse.Namespace) -> int:
    """Print each outcome as it happens. Returns the exit code."""
    before, done = shutil.disk_usage(home).free, []
    for i in reclaim(home, args.reclaim, args.seconds):
        done.append(i)
        if not args.json:
            size = human(i["freed_bytes"]) if i["outcome"] != "skipped" else ""
            why = f" ({clean(i['reason'])})" if i["reason"] else ""
            print(f"{i['outcome']:<8}  {size:>8}  {short(i['path'], home)}{why}", flush=True)
    gone, disk = sum(i["freed_bytes"] for i in done), shutil.disk_usage(home)
    if args.json:
        print(json.dumps({"home": home, "freed_bytes": gone, "free_before_bytes": before,
                          "free_after_bytes": disk.free, "total_bytes": disk.total,
                          "items": done}, indent=2))
    else:
        print(f"\nfreed       {human(gone)}\nfree space  {human(before)} before, "
              f"{human(disk.free)} now, of {human(disk.total)}")
    return int(any(i["outcome"] == "failed" for i in done))


def main() -> None:
    ap = argparse.ArgumentParser(
        description="report what is using the drive and what is safe to reclaim",
        allow_abbrev=False)     # `Proc.paths` looks for --reclaim as it is
    ap.add_argument("--seconds", type=float, default=60.0,
                    help="stop after about this long and name what is left (default 60)")
    ap.add_argument("--json", action="store_true", help="machine-readable report")
    ap.add_argument("--reclaim", nargs="+", default=[], metavar="PATH",
                    help="remove these items from the report, each checked again first")
    # A file name can hold bytes the terminal cannot show; print it escaped.
    sys.stdout.reconfigure(errors="backslashreplace")
    sys.exit(main_with(ap.parse_args()))


def main_with(args: argparse.Namespace) -> int:
    home = canonical(Path.home())
    if not os.path.isdir(home):
        sys.exit(f"no folder at {home}")
    if args.reclaim:
        return reclaim_with(home, args)
    report = survey(home, args.seconds)
    print(json.dumps(report, indent=2) if args.json else show(report, home))
    return 0


if __name__ == "__main__":
    main()
