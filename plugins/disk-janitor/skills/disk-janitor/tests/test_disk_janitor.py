#!/usr/bin/env python3
"""Tests for disk_janitor. Stdlib and git only:

    python3 -m unittest discover -s tests -v

Everything runs in a disposable home; nothing outside it is scanned.
"""

from __future__ import annotations

import argparse
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

sys.dont_write_bytecode = True
SCRIPTS = Path(__file__).resolve().parent.parent / "scripts"
sys.path.insert(0, str(SCRIPTS))

import disk_janitor as dj  # noqa: E402

REAL_SNAPSHOT, REAL_INSTALLED = dj.snapshot, dj.installed
REAL_PATH = os.environ["PATH"]
KB = 1024
OLD = time.time() - 2 * 86400


class HomeCase(unittest.TestCase):
    """A fake home whose files are two days old and where no process runs."""

    def setUp(self) -> None:
        tmp = tempfile.mkdtemp()
        self.addCleanup(self.wipe, tmp)
        self.home = Path(os.path.realpath(tmp)) / "home"
        self.home.mkdir()
        env = {k: v for k, v in os.environ.items()
               if not k.startswith("GIT_") and k not in dj.ENV_OVERRIDES}
        env.update(HOME=str(self.home), GIT_CONFIG_GLOBAL="/dev/null",
                   GIT_CONFIG_SYSTEM="/dev/null",
                   # Else a commit leaves maintenance running that adds and drops a lock.
                   GIT_CONFIG_COUNT="1", GIT_CONFIG_KEY_0="maintenance.auto",
                   GIT_CONFIG_VALUE_0="false",
                   GIT_AUTHOR_NAME="t", GIT_AUTHOR_EMAIL="t@example.com",
                   GIT_COMMITTER_NAME="t", GIT_COMMITTER_EMAIL="t@example.com")
        self.patch(mock.patch.dict(os.environ, env, clear=True))
        self.patch(mock.patch.object(dj, "SYSTEM_PLACES", ()))
        self.patch(mock.patch.object(dj, "installed", lambda how: how.programs[0]))
        self.processes()

    def patch(self, p):
        p.start()
        self.addCleanup(p.stop)

    @staticmethod
    def wipe(tmp: str) -> None:
        for root, _dirs, _files in os.walk(tmp):
            os.chmod(root, 0o700)
        shutil.rmtree(tmp, ignore_errors=True)

    def processes(self, *procs: dj.Proc) -> None:
        self.patch(mock.patch.object(dj, "snapshot", lambda timeout: list(procs)))

    def write(self, path: str | Path, size: int = 0, text: str = "") -> Path:
        p = self.home / path
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(text.encode() if text else b"x" * size)
        return p

    def git(self, cwd: Path, *args: str) -> str:
        return subprocess.run(["git", "-C", str(cwd), *args], check=True,
                              capture_output=True, text=True).stdout

    def age(self) -> None:
        for root, dirs, files in os.walk(self.home.parent):
            for name in dirs + files:
                p = os.path.join(root, name)
                if not os.path.islink(p):
                    os.utime(p, (OLD, OLD))

    def repo(self, name: str, files: dict[str, str], ignore: str = "") -> Path:
        root = self.home / name
        root.mkdir(parents=True)
        self.git(root, "init", "-q")
        for rel, text in {**files, **({".gitignore": ignore} if ignore else {})}.items():
            self.write(root / rel, text=text or "x")
        self.git(root, "add", "-A", "-f")
        self.git(root, "commit", "-qm", "init")
        return root

    def cargo(self, name: str = "app", size: int = 64 * KB) -> Path:
        root = self.repo(name, {"Cargo.toml": "[package]"}, "target/\n")
        self.build(root, size)
        return root

    def build(self, root: Path, size: int = 64 * KB) -> Path:
        self.write(root / "target/.rustc_info.json", text="{}")
        self.write(root / "target/debug/app", size)
        return root / "target"

    def run_it(self, *, fresh: bool = False, **kw) -> str:
        if not fresh:
            self.age()
        opts = dict(seconds=60.0, json=False, reclaim=[])
        opts.update(kw)
        buf = io.StringIO()
        with redirect_stdout(buf):
            dj.main_with(argparse.Namespace(**opts))
        return buf.getvalue()

    def report(self, **kw) -> dict:
        return json.loads(self.run_it(json=True, **kw))

    def items(self, **kw) -> dict[str, dict]:
        return {os.path.relpath(i["path"], self.home): i
                for i in self.report(**kw)["items"]}

    def tree(self) -> dict:
        seen = {}
        for base, dirs, files in os.walk(self.home):
            for name in dirs + files:
                p = os.path.join(base, name)
                st = os.lstat(p)
                seen[p] = (st.st_ino, st.st_size, st.st_mtime_ns, st.st_ctime_ns)
        return seen


class TestRankedReport(HomeCase):
    """Scenario: Operator sees reclaimable space ranked by size."""

    def test_items_are_listed_largest_first_with_a_mark_each(self) -> None:
        self.cargo("small", 64 * KB)
        root = self.cargo("big", 512 * KB)
        self.git(root, "worktree", "add", "-q", "../lane", "-b", "lane")
        self.write(".npm/_cacache/blob", 256 * KB)
        r = self.report()
        self.assertEqual(
            [(os.path.relpath(i["path"], self.home), i["state"]) for i in r["items"]],
            [("big/target", "rebuildable"), (".npm/_cacache", "rebuildable"),
             ("small/target", "rebuildable"), ("lane", "operator's decision")])
        sizes = [i["bytes"] for i in r["items"]]
        self.assertEqual(sizes, sorted(sizes, reverse=True))

    def test_free_space_now_and_after_is_shown(self) -> None:
        self.cargo("app", 512 * KB)
        self.write(".npm/_cacache/blob", 256 * KB)
        r = self.report()
        self.assertEqual(r["reclaimable_bytes"], sum(i["bytes"] for i in r["items"]))
        self.assertEqual(r["free_after_bytes"], r["free_bytes"] + r["reclaimable_bytes"])
        self.assertGreater(r["free_bytes"], 0)

    def test_the_text_report_carries_size_mark_path_and_free_space(self) -> None:
        self.cargo("app", 512 * KB)
        out = self.run_it()
        row = next(ln for ln in out.splitlines() if "~/app/target" in ln)
        self.assertRegex(row, r"51\d\.\dK\s+rebuildable")
        self.assertIn("free now", out)
        self.assertIn("free after reclaiming", out)

    def test_an_empty_home_reports_nothing_to_list(self) -> None:
        self.assertIn("nothing", self.run_it())

    def test_control_characters_in_a_path_cannot_rewrite_the_table(self) -> None:
        self.cargo("app\x1b[2K")
        self.assertNotIn("\x1b", self.run_it())

    def test_a_worktree_outside_the_scanned_folder_is_found_through_its_repository(self) -> None:
        root = self.cargo("app")
        away = self.home.parent / "elsewhere"
        self.git(root, "worktree", "add", "-q", str(away), "-b", "lane")
        self.build(away)
        self.assertEqual(self.items()["../elsewhere/target"]["state"], "rebuildable")

    def test_a_tools_own_variable_moves_its_cache(self) -> None:
        self.write("gopath/pkg/mod/x.zip", 10)
        gopath = f"{self.home}/gopath{os.pathsep}{self.home}/other"
        with mock.patch.dict(os.environ, GOPATH=gopath):
            self.assertIn("gopath/pkg/mod", self.items())

    def test_projects_in_hidden_folders_are_found(self) -> None:
        self.cargo(".lanes/app")
        self.assertEqual(self.items()[".lanes/app/target"]["state"], "rebuildable")

    def test_a_worktree_in_a_hidden_folder_is_counted_once(self) -> None:
        root = self.cargo("app", 512 * KB)
        for lane in (".lanes/one", ".lanes/one/nested"):
            self.git(root, "worktree", "add", "-q", str(self.home / lane),
                     "-b", lane.replace("/", "-").strip("."))
            self.build(self.home / lane, 512 * KB)
        paths = [i["path"] for i in self.report()["items"]]
        self.assertEqual(len(paths), 5)
        self.assertEqual(len(set(paths)), 5)

    def test_worktrees_are_found_past_a_leftover_folder(self) -> None:
        root = self.cargo("app")
        away = self.home.parent / "elsewhere"
        self.git(root, "worktree", "add", "-q", "../zz-stale", "-b", "stale")
        self.git(root, "worktree", "add", "-q", str(away), "-b", "lane")
        self.build(away)
        shutil.rmtree(root / ".git/worktrees/zz-stale")
        self.assertIn("../elsewhere/target", self.items())

    def test_a_large_folder_git_does_not_confirm_is_the_operators_decision(self) -> None:
        root = self.repo("app", {"Cargo.toml": "x"})
        self.build(root, 512 * KB)
        with mock.patch.object(dj, "LARGE", 100 * KB):
            self.assertEqual(self.items()["app/target"]["state"], "operator's decision")


class TestLiveWork(HomeCase):
    """Scenario: Live work is marked in use."""

    def assertInUse(self, item: dict, reason: str) -> None:
        self.assertEqual(item["state"], "in use", item)
        self.assertIn(reason, item["reason"])

    def test_an_open_agent_session_marks_the_worktree_in_use(self) -> None:
        root = self.cargo()
        self.git(root, "worktree", "add", "-q", "../lane", "-b", "lane")
        self.build(self.home / "lane")
        self.processes(dj.Proc(71, "claude", ["claude"], str(self.home / "lane/src")))
        items = self.items()
        self.assertInUse(items["lane/target"], "open claude session (pid 71)")
        self.assertInUse(items["lane"], "open claude session (pid 71)")
        self.assertEqual(items["app/target"]["state"], "rebuildable")

    def test_a_running_build_marks_it_in_use(self) -> None:
        root = self.cargo()
        self.processes(dj.Proc(72, "cargo", ["cargo", "build"], str(root)))
        self.assertInUse(self.items()["app/target"], "cargo is running here (pid 72)")

    def test_a_process_with_an_open_file_marks_it_in_use(self) -> None:
        root = self.cargo()
        self.processes(dj.Proc(73, "app", ["app"], "/", [str(root / "target/debug/app")]))
        self.assertInUse(self.items()["app/target"], "app has files open here (pid 73)")

    def test_a_real_process_working_in_the_folder_is_seen(self) -> None:
        root = self.cargo()
        child = subprocess.Popen(["sleep", "60"], cwd=root / "target")
        self.addCleanup(child.wait)
        self.addCleanup(child.kill)
        seen = [p for p in REAL_SNAPSHOT(20) if p.pid == child.pid]
        self.assertEqual([p.cwd for p in seen], [str(root / "target")])
        self.assertEqual(seen[0].argv[0], "sleep")

    def test_a_modified_file_marks_it_in_use(self) -> None:
        root = self.cargo()
        self.write(root / "Cargo.toml", text="[package] # edited")
        self.assertInUse(self.items()["app/target"], "uncommitted changes")

    def test_an_untracked_file_marks_it_in_use(self) -> None:
        root = self.cargo()
        self.write(root / "notes.md", text="draft")
        self.assertInUse(self.items()["app/target"], "uncommitted changes")

    def test_an_untracked_file_is_seen_whatever_the_users_settings_say(self) -> None:
        root = self.cargo()
        self.git(root, "config", "status.showUntrackedFiles", "no")
        self.write(root / "notes.md", text="draft")
        self.assertInUse(self.items()["app/target"], "uncommitted changes")

    def test_a_merge_in_progress_marks_it_in_use(self) -> None:
        root = self.cargo()
        head = self.git(root, "rev-parse", "HEAD")
        self.write(root / ".git/MERGE_HEAD", text=head)
        self.assertInUse(self.items()["app/target"], "in progress")

    def test_a_locked_worktree_is_in_use(self) -> None:
        root = self.cargo()
        self.git(root, "worktree", "add", "-q", "--lock", "../lane", "-b", "lane")
        self.git(root, "worktree", "add", "-q", "../zz-stale", "-b", "stale")
        shutil.rmtree(root / ".git/worktrees/zz-stale")
        self.assertInUse(self.items()["lane"], "locked")

    def test_a_build_written_in_the_last_hour_marks_it_in_use(self) -> None:
        root = self.cargo()
        self.age()
        self.write(root / "target/debug/deps/new.o", 10)
        self.assertInUse(self.items(fresh=True)["app/target"], "changed in the last hour")

    def test_output_a_live_worktree_links_to_is_in_use(self) -> None:
        root = self.repo("app", {"package.json": "{}"}, "node_modules\n")
        self.write(root / "node_modules/.package-lock.json", text="{}")
        self.git(root, "worktree", "add", "-q", "../lane", "-b", "lane")
        os.symlink(root / "node_modules", self.home / "lane/node_modules")
        self.processes(dj.Proc(74, "claude", ["claude"], str(self.home / "lane")))
        self.assertInUse(self.items()["app/node_modules"], "links to it")

    def test_a_submodule_is_in_use_while_its_parent_is(self) -> None:
        lib = self.cargo("lib")
        app = self.repo("app", {"README": "x"})
        self.git(app, "-c", "protocol.file.allow=always", "submodule", "--quiet",
                 "add", str(lib), "lib")
        self.git(app, "commit", "-qm", "add lib")
        self.build(app / "lib")
        self.processes(dj.Proc(75, "claude", ["claude"], str(app)))
        self.assertInUse(self.items()["app/lib/target"], "open claude session (pid 75)")

    def test_a_cache_is_in_use_while_its_tool_runs(self) -> None:
        self.write(".npm/_cacache/blob", 10)
        self.write(".cache/uv/x", 10)
        self.processes(dj.Proc(76, "node", ["node", "/usr/lib/npm-cli.js", "install"], "/"))
        items = self.items()
        self.assertInUse(items[".npm/_cacache"], "npm is running (pid 76)")
        self.assertEqual(items[".cache/uv"]["state"], "rebuildable")

    def test_a_tool_is_recognised_under_the_names_it_runs_as(self) -> None:
        self.write(".cache/pip/x", 10)
        self.write(".cache/yarn/x", 10)
        self.write(".gradle/caches/x", 10)
        for path, name, command in (
            (".cache/pip", "python3.11", "/usr/bin/python3.11 /usr/bin/pip3.11 install x"),
            (".cache/pip", "python3", "python3 -m pip install x"),
            (".cache/pip", "pip", "/home/me/My Tools/pip install x"),
            (".cache/yarn", "node", "node /app/.yarn/releases/yarn-4.1.0.cjs install"),
            (".cache/yarn", "node", "node --no-warnings -r ./hook.js /x/yarn.js install"),
            (".gradle/caches", "java", "java -Xmx64m -cp /x/launcher.jar "
             "org.gradle.launcher.daemon.bootstrap.GradleDaemon 8.5"),
        ):
            with self.subTest(command=command):
                proc = dj.Proc(80, name, command.split(), "/")
                with mock.patch.object(dj, "snapshot", lambda timeout: [proc]):
                    self.assertInUse(self.items()[path], "is running (pid 80)")

    def test_a_tools_name_in_somebody_elses_arguments_does_not_count(self) -> None:
        self.write(".npm/_cacache/blob", 10)
        self.processes(dj.Proc(81, "claude", "claude fix the npm build".split(), "/"),
                       dj.Proc(82, "zsh", "zsh -c echo npm".split(), "/"),
                       dj.Proc(83, "node", "node /x/gemini -p fix the npm build".split(), "/"),
                       dj.Proc(84, "python3", "python3 tool.py --lang npm".split(), "/"))
        self.assertEqual(self.items()[".npm/_cacache"]["state"], "rebuildable")

    def test_an_agent_above_the_projects_is_pointed_out(self) -> None:
        self.cargo("work/app")
        self.processes(dj.Proc(77, "claude", ["claude"], str(self.home / "work")))
        self.assertTrue(any("pid 77" in n for n in self.report()["notes"]))


class TestLinksFromLiveWork(HomeCase):
    """Whatever a live project links to is in use, wherever the link is."""

    def setUp(self) -> None:
        super().setUp()
        self.lib = self.node("code/lib")

    def node(self, name: str) -> Path:
        root = self.repo(name, {"package.json": "{}"}, "node_modules\ndeps\n")
        self.write(root / "node_modules/.package-lock.json", text="{}")
        return root

    def link(self, at: Path, to: Path | str) -> None:
        at.parent.mkdir(parents=True, exist_ok=True)
        if at.is_dir():
            shutil.rmtree(at)
        os.symlink(to, at)

    def lane(self, name: str) -> Path:
        path = self.home / name
        self.git(self.lib, "worktree", "add", "-q", str(path), "-b", path.name)
        return path

    def sources(self):
        """(what links, the folder live work runs in), each made as it is asked for."""
        output = self.lib / "node_modules"
        for name in ("lane", ".lanes/hidden", "../outside"):
            lane = self.lane(name)
            self.link(lane / "node_modules", output)
            yield f"worktree {name}", lane
        renamed = self.lane("renamed")
        self.link(renamed / "packages/web/deps", output)
        yield "a worktree, elsewhere in its tree and under another name", renamed
        clone = self.repo("clone", {"package.json": "{}"}, "node_modules\n")
        self.link(clone / "node_modules", output)
        yield "a separate clone", clone
        app = self.node("app")
        self.link(app / "node_modules/lib", self.lib)
        yield "npm link", app
        scoped = self.node("scoped")
        self.link(scoped / "node_modules/@me/lib", self.lib)
        yield "npm link of a scoped package", scoped
        mono = self.node("mono")
        self.link(mono / "packages/web/node_modules/lib", self.lib)
        yield "a workspace package", mono
        if (self.home / "CODE").exists():
            capitals = self.lane("capitals")
            self.link(capitals / "node_modules", self.home / "CODE/LIB/node_modules")
            yield "another spelling of the path", capitals
        # Last: without git, there is no telling that it is idle.
        self.write("loose/package.json", text="{}")
        self.link(self.home / "loose/node_modules", output)
        yield "a folder without git", self.home / "loose"

    def test_every_kind_of_link_counts(self) -> None:
        for what, live in self.sources():
            live = Path(os.path.realpath(live))
            self.processes(dj.Proc(78, "claude", ["claude"], str(live)))
            with self.subTest(what=what):
                self.assertInUse(f"live work in {live.name} links to it")

    def test_an_idle_project_linking_to_it_does_not_count(self) -> None:
        self.link(self.node("app") / "node_modules/lib", self.lib)
        self.assertEqual(self.items()["code/lib/node_modules"]["state"], "rebuildable")

    def assertInUse(self, why: str) -> None:
        item = self.items()["code/lib/node_modules"]
        self.assertEqual((item["state"], item["reason"]), ("in use", why))

    def assertIdle(self) -> None:
        item = self.items()["code/lib/node_modules"]
        self.assertEqual((item["state"], item["reason"]), ("rebuildable", "nothing is using it"))

    def test_a_shortcut_to_a_project_or_above_it_does_not_count(self) -> None:
        for target in (self.home / "code", self.lib):
            with self.subTest(target=target.name):
                self.link(self.home / "short", target)
                self.assertIdle()
                (self.home / "short").unlink()

    def test_a_shortcut_into_the_output_counts(self) -> None:
        self.write(self.lib / "node_modules/tool/cli.js", 10)
        self.link(self.home / "bin/tool", self.lib / "node_modules/tool/cli.js")
        self.assertInUse("a link in bin leads to it")

    def test_a_link_counts_wherever_it_leads_when_live_work_made_it(self) -> None:
        self.repo("app", {"x": ""})
        self.repo("code/other", {"x": ""})
        (self.home / "plain/sub").mkdir(parents=True)
        for source, cwd in (("app", "app"), ("plain", "plain"), ("plain", "plain/sub"),
                            ("plain/sub", "plain")):
            for target in (self.lib, self.home / "code"):
                with self.subTest(source=source, cwd=cwd, target=target.name):
                    self.link(self.home / source / "vendor", target)
                    if source == "app":
                        self.git(self.home / "app", "add", "-A")
                        self.git(self.home / "app", "commit", "-qm", "link")
                    self.processes()
                    self.assertIdle()
                    self.processes(dj.Proc(78, "claude", ["claude"], str(self.home / cwd)))
                    self.assertInUse(f"live work in {Path(source).name} links to it")
                    (self.home / source / "vendor").unlink()

    def test_work_beside_a_shortcut_does_not_count(self) -> None:
        self.repo("code/other", {"x": ""})
        self.link(self.home / "code/current", self.lib)
        self.link(self.home / "short", self.lib)
        self.processes(dj.Proc(78, "claude", ["claude"], str(self.home / "code/other")),
                       dj.Proc(79, "zsh", ["zsh"], str(self.home)))
        self.assertIdle()

    def test_a_worktree_that_outlived_its_repository(self) -> None:
        self.lane("zlane")
        shutil.rmtree(self.lib / ".git")
        paths = [i["path"] for i in self.report()["items"]]
        self.assertEqual(len(paths), len(set(paths)))
        self.assertIn(str(self.lib / "node_modules"), paths)

    def test_an_unknown_state_is_not_called_live_work(self) -> None:
        self.write("loose/package.json", text="{}")
        self.write("loose/node_modules/.package-lock.json", text="{}")
        self.link(self.home / "loose/node_modules/@me/lib", self.lib)
        self.assertInUse("a link in loose leads to it")

    def test_a_main_checkout_outside_the_home_folder_is_searched(self) -> None:
        main = self.node("../main")
        lane = self.home / "lane"
        self.git(main, "worktree", "add", "-q", str(lane), "-b", "lane")
        self.write(lane / "node_modules/.package-lock.json", text="{}")
        self.link(main / "node_modules", lane / "node_modules")
        self.assertEqual(self.items()["lane/node_modules"]["state"], "rebuildable")
        self.processes(dj.Proc(78, "claude", ["claude"], os.path.realpath(main)))
        self.assertEqual(self.items()["lane/node_modules"]["reason"],
                         "live work in main links to it")

    def test_an_unfinished_search_counts_as_in_use(self) -> None:
        self.link(self.node("app") / "node_modules/@me/lib", self.lib)
        self.patch(mock.patch.object(dj, "GRACE", 0.1))
        real = dj.Walker.run
        self.patch(mock.patch.object(dj.Walker, "run", lambda walker, jobs, deadline:
                                     real(walker, jobs, time.monotonic() + 1)))
        (self.home / "work/deep").mkdir(parents=True)
        for unread in ("/work", "/app/node_modules", "/app/node_modules/@me"):
            with self.subTest(unread=unread), slow(unread, 3):
                self.assertInUse("could not finish checking what links to it")

    def test_a_folder_that_could_not_be_searched_counts_as_in_use(self) -> None:
        app = self.node("work/app")
        self.link(app / "node_modules/@me/lib", self.lib)
        for unread in ("work", "work/app", "work/app/node_modules", "work/app/node_modules/@me"):
            with self.subTest(unread=unread), unreadable(self.home / unread):
                self.assertInUse(f"could not look in {Path(unread).name} for links to it")

    def test_a_folder_that_holds_none_of_the_users_work_does_not_count(self) -> None:
        for name in (".Trash", "Pictures/Photos Library.photoslibrary"):
            (self.home / name).mkdir(parents=True)
            # macOS's own services keep files open in there.
            self.processes(dj.Proc(5, "photolibraryd", ["photolibraryd"], "/",
                                   [str(self.home / name / "database/x")]))
            with self.subTest(name=name), unreadable(self.home / name):
                self.assertIdle()
        (self.home / "db").mkdir()
        with unreadable(self.home / "db"), mock.patch.object(dj.os, "getuid", lambda: -1):
            self.assertIdle()

    def test_a_worktree_on_another_volume_is_read_for_its_links(self) -> None:
        lane = self.lane("disk/lane")
        self.link(lane / "node_modules", self.lib / "node_modules")
        self.write(lane / "deps/big", 200 * KB)
        with elsewhere(self.home / "disk"), mock.patch.object(dj, "LARGE", 100 * KB):
            self.assertIdle()
            self.assertNotIn("disk/lane", self.items())
            self.assertNotIn("disk/lane/deps/big", self.items())
            self.processes(dj.Proc(78, "claude", ["claude"], str(lane)))
            self.assertInUse("live work in lane links to it")

    def test_live_work_on_another_volume_in_the_home_folder(self) -> None:
        app = self.node("disk/app")
        self.link(app / "node_modules/lib", self.lib)
        with elsewhere(self.home / "disk"):
            self.assertIdle()
            self.processes(dj.Proc(78, "claude", ["claude"], str(app)))
            self.assertInUse("live work in app links to it")

    def test_unsaved_work_on_another_volume_in_the_home_folder(self) -> None:
        app = self.node("disk/app")
        self.link(app / "node_modules/lib", self.lib)
        self.write(app / "notes.md", text="draft")
        with elsewhere(self.home / "disk"):
            self.assertInUse("live work in app links to it")
            self.assertNotIn("disk/app/node_modules", self.items())

    def test_packages_on_a_volume_of_their_own_are_read_for_links(self) -> None:
        app = self.node("app")
        self.link(app / "node_modules/@me/lib", self.lib)
        with elsewhere(app / "node_modules"):
            self.assertIdle()
            self.processes(dj.Proc(78, "claude", ["claude"], str(app)))
            self.assertInUse("live work in app links to it")

    def test_work_beside_the_link_in_a_project_outside_git_counts(self) -> None:
        (self.home / "plain/agent").mkdir(parents=True)
        self.link(self.home / "plain/tools/vendor", self.lib)
        self.processes()
        self.assertIdle()
        self.processes(dj.Proc(78, "claude", ["claude"], str(self.home / "plain/agent")))
        self.assertInUse("live work in tools links to it")

    def test_a_live_projects_link_to_a_folder_above_it_counts(self) -> None:
        app = self.repo("code/app", {"x": ""})
        self.link(app / "all", self.home / "code")
        self.git(app, "add", "-A")
        self.git(app, "commit", "-qm", "link")
        self.assertIdle()
        self.processes(dj.Proc(78, "claude", ["claude"], str(app)))
        self.assertInUse("live work in app links to it")

    def test_a_live_projects_link_to_itself_does_not_count(self) -> None:
        self.git(self.lib, "worktree", "add", "-q", str(self.home / "lane"), "-b", "lane")
        app = self.repo("app", {"x": ""}, "lib\n")
        shutil.move(self.lib, app / "lib")
        self.link(app / "self", app)
        self.git(app, "add", "-A")
        self.git(app, "commit", "-qm", "link")
        self.processes(dj.Proc(78, "claude", ["claude"], str(app / "docs")))
        self.assertNotIn("links to it", self.items()["app/lib/node_modules"]["reason"])

    def test_a_link_to_a_pipe_does_not_hold_up_the_search(self) -> None:
        os.mkfifo(self.home / "pipe")
        self.link(self.home / "to-pipe", self.home / "pipe")
        start = time.monotonic()
        self.assertIdle()
        self.assertLess(time.monotonic() - start, 20)


def elsewhere(path: Path):
    """Make a folder look like another volume mounted there."""
    real = dj.listing

    def listing(p, failed):
        device, entries = real(p, failed)
        return device + dj.inside(p, str(path)), entries
    return mock.patch.object(dj, "listing", listing)


class TestWhatAProcessRuns(HomeCase):
    """A cache is in use while its tool runs, however the tool was started."""

    def programs(self, *argv: str) -> list[str]:
        return dj.Proc(9, argv[0], list(argv), str(self.home)).programs

    def test_the_script_is_found_in_every_form(self) -> None:
        yarn = str(self.write("My Projects/yarn-4.1.0.cjs", 1))
        for argv in (("node", yarn), ("node", "My Projects/yarn-4.1.0.cjs"),
                     ("node", "--inspect", yarn), ("node", "--require", "./hook.js", yarn),
                     ("node", "--max-old-space-size=4096", yarn), ("node", "/gone/yarn.js"),
                     ("node", "--unknown", "value", yarn), ("java", "-jar", yarn),
                     ("java", "-cp", "/My Dir/a.jar", "yarn"),
                     ("java", "--add-opens", "java.base/java.lang=ALL-UNNAMED", "yarn"),
                     ("python3", "-I", "-m", "yarn"), ("python3", "-myarn", "x"),
                     ("bash", "-euo", "pipefail", yarn), ("bash", "+eo", "pipefail", yarn),
                     ("bash", yarn), ("bash", "-e", yarn),
                     ("/bin/sh", "-p", yarn), ("bash", "-o", "pipefail", yarn)):
            with self.subTest(argv=argv):
                self.assertIn("yarn", self.programs(*argv))

    def test_any_command_line_can_be_read(self) -> None:
        """A process that exits while it is being looked at has no arguments left."""
        options = ["", "-", "-m", "-c", "-e", "-o", "-r", "-x", "--x=1", "x"]
        for name in sorted(dj.INTERPRETERS | dj.SHELLS | {"", "npm"}):
            for argv in ([], [""], [name], *([name, a] for a in options),
                         *([name, a, b] for a in options for b in options)):
                with self.subTest(name=name, argv=argv):
                    p = dj.Proc(9, name, argv)
                    dj.Activity([p]).tool(("yarn",))
                    self.assertIn(dj.program(name), p.programs)

    def test_other_words_do_not_count(self) -> None:
        self.write("tool.py", 1)
        for argv in (("python3", "tool.py", "--lang", "yarn"), ("vim", "yarn"),
                     ("python3", "-u", "tool.py", "--lang", "yarn"),
                     ("node", "-e", "run(1)", "yarn"), ("bash", "-lc", "echo", "yarn"),
                     ("python3", "-m", "http.server", "yarn")):
            with self.subTest(argv=argv):
                self.assertNotIn("yarn", self.programs(*argv))

    def test_a_real_process_keeps_its_arguments_apart(self) -> None:
        script = self.write("My Projects/yarn-4.1.0.py", text="import time; time.sleep(60)")
        p = subprocess.Popen([sys.executable, "-B", str(script), "two words"], cwd="/")
        self.addCleanup(p.wait)
        self.addCleanup(p.kill)
        deadline = time.monotonic() + 20
        while time.monotonic() < deadline:
            found = next((q for q in REAL_SNAPSHOT(20) if q.pid == p.pid), None)
            if found and found.argv[1:] == ["-B", str(script), "two words"]:
                break
        self.assertEqual(found.argv[1:], ["-B", str(script), "two words"])
        self.assertIn("yarn", found.programs)

    def test_every_path_in_the_arguments_counts(self) -> None:
        app = f"{self.home}/app"
        link = self.home / "bin"
        self.write("app/run.js", 1)
        os.symlink(self.home / "app", link)
        for argv in (["node", f"{app}/run.js"], [f"{app}/.venv/bin/python", "-m", "x"],
                     ["java", "-cp", f"/lib/a.jar:{app}/classes", "Main"],
                     ["npm", f"--prefix={app}", "start"], ["node", "./app/run.js"],
                     ["node", f"{link}/run.js"], ["node", "--require", f"{app}/a.js", "/x.js"],
                     ["node", "app"], ["npm", "--prefix=app", "start"],
                     ["node", f"{app}/server.js", "--reclaim", "/x"]):
            cwd = str(self.home)
            with self.subTest(argv=argv):
                self.assertIn("(pid 9)", dj.Activity([dj.Proc(9, "p", argv, cwd)]).inside(app) or "")
        for argv in (["claude", "--add-dir", str(self.home)], ["node", f"{app}2/run.js"], ["x", ""],
                     ["uv", "run", "disk_janitor.py", "--reclaim", f"{app}/target"],
                     ["uv", "run", "disk_janitor.py", f"--reclaim={app}/target"],
                     ["sh", "-c", f"p={app}/target; python3 disk_janitor.py --reclaim $p"]):
            with self.subTest(argv=argv):
                self.assertIsNone(dj.Activity([dj.Proc(9, "p", argv, "/")]).inside(app))

    def test_the_environment_tells_what_a_titled_process_was_started_from(self) -> None:
        me = os.getpid()
        env = b"next-server\0\0A=/x\0npm_package_json=/app/package.json\0VIRTUAL_ENV=rel\0"
        with mock.patch.object(dj, "open_paths", lambda timeout: {me: ("/", []), 9: ("/", [])}), \
                mock.patch.object(dj, "argv_reader", lambda: lambda pid: (b"next-server", env)), \
                mock.patch.object(dj, "run_probe", lambda cmd, timeout: b"9 next-server\n"):
            found = REAL_SNAPSHOT(20)
        self.assertEqual([p.origins for p in found], [["/app/package.json"]])
        self.assertIn("(pid 9)", dj.Activity(found).inside("/app"))

    def test_a_process_title_is_split_into_words(self) -> None:
        me, title = os.getpid(), "npm install vue pinia"

        def ps(cmd, timeout, ok=(0,)):
            return f"{me} python\n9 {title[:15] if 'comm' in cmd[-1] else title}\n".encode()
        for exact in (b"", title.encode() + b"\0\0\0"):
            with mock.patch.object(dj, "open_paths", lambda timeout: {me: ("/", [])}), \
                    mock.patch.object(dj, "argv_reader", lambda: lambda pid: (exact, b"")), \
                    mock.patch.object(dj, "run_probe", ps):
                found = dj.Activity(REAL_SNAPSHOT(20))
            self.assertEqual(found.tool(dj.NPM), "npm is running (pid 9)")


class TestUnknownLivenessCountsAsInUse(HomeCase):
    def assertAllInUse(self, why: str) -> None:
        for path, item in self.items().items():
            self.assertEqual(item["state"], "in use", path)
            self.assertIn(why, item["reason"])

    def test_when_processes_cannot_be_listed(self) -> None:
        self.cargo()
        self.write(".npm/_cacache/blob", 10)

        def broken(timeout):
            raise dj.ProbeError("lsof is missing")
        with mock.patch.object(dj, "snapshot", broken):
            self.assertAllInUse("lsof is missing")

    def test_when_git_cannot_read_the_checkout(self) -> None:
        root = self.cargo()
        self.write(root / ".git/index", text="garbage")
        self.assertAllInUse("could not")

    def test_when_the_project_is_not_in_git(self) -> None:
        self.write("app/Cargo.toml", text="[package]")
        self.build(self.home / "app")
        self.assertAllInUse("not in a git repository")

    def test_when_part_of_it_cannot_be_read(self) -> None:
        root = self.cargo()
        with unreadable(root / "target/debug"):
            self.assertAllInUse("could not be read")

    def test_a_probe_that_does_not_see_this_very_process_is_refused(self) -> None:
        with mock.patch.object(dj, "open_paths", lambda timeout: {1: ("/", [])}):
            with self.assertRaises(dj.ProbeError):
                REAL_SNAPSHOT(20)


def unreadable(path: Path):
    """Refuse one folder; chmod would not stop a test run by root."""
    real = dj.listing

    def listing(p, failed):
        if p == str(path):
            raise PermissionError(13, "Permission denied", p)
        return real(p, failed)
    return mock.patch.object(dj, "listing", listing)


def slow(where: str, seconds: float):
    """Make reading any folder whose path contains `where` take a while."""
    real = dj.listing

    def listing(p, failed):
        if where in p:
            time.sleep(seconds)
        return real(p, failed)
    return mock.patch.object(dj, "listing", listing)


class TestLargePersonalItems(HomeCase):
    """Scenario: Large personal items are surfaced without a removal offer."""

    def setUp(self) -> None:
        super().setUp()
        self.patch(mock.patch.object(dj, "LARGE", 100 * KB))
        self.write("Library/Application Support/Steam/steamapps/common/Game/data", 400 * KB)
        self.write(".ollama/models/blobs/sha", 300 * KB)
        self.write("Parallels/Win.pvm/disk.hds", 200 * KB)
        self.write("Movies/raw.mov", 150 * KB)

    def test_each_is_the_operators_decision(self) -> None:
        self.assertEqual(
            [(p, i["kind"], i["state"]) for p, i in self.items().items()],
            [("Library/Application Support/Steam/steamapps/common/Game", "game",
              "operator's decision"),
             (".ollama/models", "model store", "operator's decision"),
             ("Parallels/Win.pvm", "virtual machine", "operator's decision"),
             ("Movies/raw.mov", "large file", "operator's decision")])

    def test_no_removal_is_offered(self) -> None:
        r = self.report()
        self.assertEqual(r["reclaimable_bytes"], 0)
        self.assertEqual(r["free_after_bytes"], r["free_bytes"])
        self.assertNotRegex(self.run_it().lower(), r"\brm\b|delete|remove")

    def test_a_small_one_is_not_listed(self) -> None:
        self.write(".lmstudio/models/tiny.gguf", 10)
        self.assertNotIn(".lmstudio/models", self.items())


class TestUnreadableFolders(HomeCase):
    """Scenario: An unreadable folder is reported."""

    def test_the_report_completes_and_names_it(self) -> None:
        self.cargo()
        secret = self.home / "private"
        secret.mkdir()
        with unreadable(secret):
            r = self.report()
            out = self.run_it()
        self.assertEqual(r["skipped"], [{"path": str(secret), "error": "Permission denied"}])
        self.assertIn("~/private: Permission denied", out)
        self.assertEqual(len(r["items"]), 1)

    @unittest.skipIf(os.geteuid() == 0, "root reads everything")
    def test_a_real_permission_error_is_named(self) -> None:
        secret = self.home / "private"
        secret.mkdir()
        self.age()
        secret.chmod(0)
        self.assertEqual([s["path"] for s in self.report(fresh=True)["skipped"]],
                         [str(secret)])

    def test_an_unreadable_known_place_is_named(self) -> None:
        common = self.home / "Library/Application Support/Steam/steamapps/common"
        common.mkdir(parents=True)
        with unreadable(common):
            self.assertEqual([s["path"] for s in self.report()["skipped"]], [str(common)])


class TestReportingChangesNothing(HomeCase):
    def test_the_tree_is_identical_afterwards(self) -> None:
        root = self.cargo()
        self.git(root, "worktree", "add", "-q", "../lane", "-b", "lane")
        self.write(".npm/_cacache/blob", 10)
        self.age()  # leaves every index stat-dirty, which `git status` would refresh
        before = self.tree()
        self.run_it(fresh=True)
        self.assertEqual(self.tree(), before)


class ReclaimCase(HomeCase):
    """Only stand-ins for the package tools are on PATH, so no real one can run."""

    def setUp(self) -> None:
        super().setUp()
        self.bin = self.home.parent / "bin"
        self.bin.mkdir()
        self.log = self.home.parent / "log"
        os.symlink(shutil.which("git"), self.bin / "git")
        self.patch(mock.patch.dict(os.environ, PATH=str(self.bin)))
        self.patch(mock.patch.object(dj, "installed", REAL_INSTALLED))
        self.tool("npm")

    def tool(self, name: str, does: str = "") -> None:
        script = self.bin / name
        script.write_text(f'#!/bin/sh\ncase "$1" in *version) exit 0;; esac\n{{ printf "%s\\n" "$@"; /usr/bin/env; echo "cwd=$(pwd)"; }} '
                          f'>> "{self.log}"\n{does}\n')
        script.chmod(0o755)

    def reclaim(self, *paths: str | Path, **kw) -> dict[str, dict]:
        out = json.loads(self.run_it(json=True, reclaim=[str(self.home / p) for p in paths], **kw))
        self.result = out
        return {os.path.relpath(i["path"], self.home): i for i in out["items"]}

    def after_the_search(self, change) -> None:
        """Run `change` once the search is over and before anything is removed."""
        calls = []

        def snapshot(timeout):
            calls.append(1)
            if len(calls) == 1:
                change()
                self.expected = self.tree()
                return []
            return list(self.running)
        self.running: list[dj.Proc] = []
        self.patch(mock.patch.object(dj, "snapshot", snapshot))

    def assertSkipped(self, path: str, reason: str) -> None:
        self.expected = None
        self.age()
        before = self.tree()
        item = self.reclaim(path, fresh=True)[path]
        self.assertEqual(item["outcome"], "skipped", item)
        self.assertIn(reason, item["reason"])
        self.assertEqual(item["freed_bytes"], 0)
        self.assertEqual(self.tree(), self.expected or before)


class TestApprovedItemsAreReclaimed(ReclaimCase):
    """Scenario: Approved items are reclaimed."""

    def test_only_the_approved_items_go_and_the_space_is_reported(self) -> None:
        self.cargo("one", 512 * KB)
        self.cargo("two", 256 * KB)
        self.write(".npm/_cacache/blob", 128 * KB)
        sizes = {p: i["bytes"] for p, i in self.items().items()}
        done = self.reclaim("one/target")
        self.assertEqual([(p, i["outcome"], i["freed_bytes"]) for p, i in done.items()],
                         [("one/target", "removed", sizes["one/target"])])
        self.assertEqual(self.result["freed_bytes"], sizes["one/target"])
        self.assertGreater(self.result["free_before_bytes"], 0)
        self.assertGreater(self.result["free_after_bytes"], 0)
        self.assertFalse((self.home / "one/target").exists())
        self.assertTrue((self.home / "one/Cargo.toml").exists())
        self.assertEqual(set(self.items()), {"two/target", ".npm/_cacache"})

    def test_the_text_names_each_item_and_the_space(self) -> None:
        self.cargo("one", 512 * KB)
        out = self.run_it(reclaim=[str(self.home / "one/target"), str(self.home / "gone")])
        self.assertRegex(out, r"removed\s+51\d\.\dK\s+~/one/target")
        self.assertRegex(out, r"skipped\s+~/gone \(")
        self.assertRegex(out, r"freed\s+51\d\.\dK")
        self.assertIn("free space", out)

    def test_a_link_inside_goes_and_what_it_leads_to_stays(self) -> None:
        root = self.cargo()
        kept = self.write("kept/file", 10)
        os.symlink(self.home / "kept", root / "target/folder")
        os.symlink(kept, root / "target/debug/file")
        self.assertEqual(self.reclaim("app/target")["app/target"]["outcome"], "removed")
        self.assertFalse((root / "target").exists())
        self.assertTrue(kept.exists())

    def test_a_file_also_linked_from_outside_is_not_counted_as_freed(self) -> None:
        root = self.cargo("app", 512 * KB)
        os.link(root / "target/debug/app", self.home / "keep")
        self.assertLess(self.reclaim("app/target")["app/target"]["freed_bytes"], 100 * KB)
        self.assertTrue((self.home / "keep").exists())

    def test_a_path_can_be_given_as_the_report_prints_it(self) -> None:
        self.cargo()
        self.run_it(reclaim=["~/app/target"])
        self.assertFalse((self.home / "app/target").exists())

    def test_a_home_folder_reached_through_a_link(self) -> None:
        self.cargo()
        os.symlink(self.home, self.home.parent / "alias")
        with mock.patch.dict(os.environ, HOME=str(self.home.parent / "alias")):
            self.run_it(reclaim=[str(self.home.parent / "alias/app/target")])
        self.assertFalse((self.home / "app/target").exists())

    def test_a_cache_is_cleared_by_its_own_tool(self) -> None:
        cache = self.write(".npm/_cacache/blob", 128 * KB).parent
        self.tool("npm", f'/bin/rm -r "{cache}"')
        done = self.reclaim(".npm/_cacache")[".npm/_cacache"]
        self.assertEqual(done["outcome"], "removed", done)
        self.assertEqual(done["freed_bytes"], 128 * KB)

    def test_every_tool_knows_of_the_approved_folder_and_no_other(self) -> None:
        """Settings, variables and folders of the operator's could each send it elsewhere."""
        hostile = {name: f"{self.home}/elsewhere" for name in (
            *dj.ENV_OVERRIDES, "NPM_CONFIG_CACHE", "XDG_CACHE_HOME", "XDG_CONFIG_HOME",
            "TMPDIR", "GOENV", "GOFLAGS", "PIP_CONFIG_FILE", "UV_CONFIG_FILE", "NODE_OPTIONS")}
        for place in dj.PLACES:
            if not place.clear or sys.platform != "darwin" and place.path.startswith("Library"):
                continue
            with self.subTest(place=place):
                self.write(f"{place.path}/x", 10)
                folder = str(self.home / place.path)
                for name in place.clear.programs:
                    self.tool(name, f'/bin/rm -r "{folder}"')
                with mock.patch.object(dj, "place_paths", lambda p, home, walker:
                                       [folder] if p is place else []), \
                        mock.patch.dict(os.environ, hostile):
                    done = self.reclaim(place.path)[place.path]
                self.assertEqual(done["outcome"], "removed", done)
                seen = self.log.read_text()
                self.log.unlink()
                self.assertIn("\nHOME=/dev/null\n", seen)
                self.assertIn("\ncwd=/\n", seen)
                target = folder.removesuffix("/" + place.clear.sub)
                self.assertRegex(seen, f"(?m)(^|=){target}$")
                self.assertNotIn(str(self.home), seen.replace(target, ""))

    def test_what_a_tool_keeps_is_reported(self) -> None:
        self.write(".npm/_cacache/old", 128 * KB)
        self.write(".npm/_cacache/used", 64 * KB)
        self.tool("npm", f'/bin/rm "{self.home}/.npm/_cacache/old"')
        done = self.reclaim(".npm/_cacache")[".npm/_cacache"]
        self.assertEqual((done["outcome"], done["freed_bytes"]), ("removed", 128 * KB))
        self.assertIn("npm kept 64.0K", done["reason"])

    def test_a_cache_no_command_clears_alone_is_the_operators_decision(self) -> None:
        for path in ("Library/Caches/Homebrew", ".cargo/registry", ".cargo/git", ".gradle/caches",
                     "Library/Caches/CocoaPods", ".yarn/berry/cache", ".cache/yarn",
                     ".bun/install/cache", ".local/share/pnpm/store", ".nuget/packages",
                     ".cache/ms-playwright"):
            self.write(f"{path}/x", 10)
            with self.subTest(path=path):
                self.assertEqual(self.items()[path]["state"], "operator's decision")
                self.assertSkipped(path, "yours to decide")
        self.assertEqual(self.report()["reclaimable_bytes"], 0)

    def test_a_cache_whose_tool_is_not_installed_is_the_operators_decision(self) -> None:
        self.write(".cache/uv/x", 10)
        self.assertEqual(self.items()[".cache/uv"]["state"], "operator's decision")
        self.assertSkipped(".cache/uv", "uv is not installed")

    def test_a_tool_that_needs_the_operators_home_is_not_offered(self) -> None:
        """A version manager's stand-in reads there which version to run."""
        self.write(".npm/_cacache/x", 10)
        (self.bin / "npm").write_text('#!/bin/sh\n[ -d "$HOME" ] || exit 126\n')
        self.assertSkipped(".npm/_cacache", "npm is not installed or does not run on its own")

    def test_a_tool_with_nothing_to_remove_did_not_fail(self) -> None:
        self.write(".npm/_cacache/blob", 128 * KB)
        done = self.reclaim(".npm/_cacache")[".npm/_cacache"]
        self.assertEqual((done["outcome"], done["reason"]),
                         ("skipped", "npm ran and found nothing it could remove"))


class TestItemsThatBecameLiveAreSkipped(ReclaimCase):
    """Scenario: An item that became live is skipped."""

    def test_a_session_that_opened_since_the_search(self) -> None:
        root = self.cargo()
        self.git(root, "worktree", "add", "-q", "../lane", "-b", "lane")
        self.build(self.home / "lane")
        self.after_the_search(lambda: self.running.append(
            dj.Proc(71, "claude", ["claude"], str(self.home / "lane"))))
        self.assertSkipped("lane/target", "open claude session (pid 71)")

    def test_a_server_started_by_path_from_another_folder(self) -> None:
        root = self.cargo()
        script = self.write(root / "server.py", text="import time; time.sleep(60)")
        self.git(root, "add", "-A")
        self.git(root, "commit", "-qm", "server")
        self.age()
        child = subprocess.Popen([sys.executable, "-B", str(script)], cwd="/")
        self.addCleanup(child.wait)
        self.addCleanup(child.kill)
        with mock.patch.dict(os.environ, PATH=REAL_PATH):
            seen = [p for p in REAL_SNAPSHOT(20) if p.pid == child.pid]
        self.after_the_search(lambda: self.running.extend(seen))
        self.assertSkipped("app/target", f"was started with a path in here (pid {child.pid})")

    def test_a_module_run_by_a_virtual_environment_from_another_folder(self) -> None:
        root = self.repo("app", {"pyproject.toml": "x"}, ".venv/\n")
        # Apple's own Python drops the path it was started with; others may keep it.
        python = "/usr/bin/python3" if sys.platform == "darwin" else sys.executable
        subprocess.run([python, "-m", "venv", "--without-pip", str(root / ".venv")], check=True,
                       env={**os.environ, "PATH": REAL_PATH})
        self.write("other/sleeper.py", text="import time; time.sleep(60)")
        self.age()
        child = subprocess.Popen([str(root / ".venv/bin/python"), "-B", "-m", "sleeper"],
                                 cwd=self.home / "other")
        self.addCleanup(child.wait)
        self.addCleanup(child.kill)
        time.sleep(1)
        with mock.patch.dict(os.environ, PATH=REAL_PATH):
            seen = [p for p in REAL_SNAPSHOT(20) if p.pid == child.pid]
        self.after_the_search(lambda: self.running.extend(seen))
        self.assertSkipped("app/.venv", f"was started with a path in here (pid {child.pid})")

    def test_a_session_in_a_project_that_links_to_it(self) -> None:
        lib = self.repo("lib", {"package.json": "{}"}, "node_modules\n")
        self.write(lib / "node_modules/.package-lock.json", text="{}")
        app = self.repo("app", {"x": ""}, "vendor\n")
        os.symlink(lib, app / "vendor")
        self.after_the_search(lambda: self.running.append(
            dj.Proc(71, "claude", ["claude"], str(app))))
        self.assertSkipped("lib/node_modules", "live work in app links to it")

    def test_a_tool_that_started_since_the_search(self) -> None:
        self.write(".npm/_cacache/blob", 10)
        self.tool("npm", f'/bin/rm -r "{self.home}/.npm/_cacache"')
        self.after_the_search(lambda: self.running.append(dj.Proc(76, "npm", ["npm", "ci"], "/")))
        self.assertSkipped(".npm/_cacache", "npm is running (pid 76)")

    def test_changes_made_since_the_search(self) -> None:
        def track(root):
            self.git(root, "add", "-f", "target/debug/app")
            self.git(root, "commit", "-qm", "keep")

        def swap(root):
            shutil.move(root / "target", self.home / "moved")
            os.symlink(self.home / "moved", root / "target")
        for name, change, reason in (
            ("edit", lambda r: self.write(r / "Cargo.toml", text="# edited"), "uncommitted changes"),
            ("build", lambda r: self.write(r / "target/new.o", 10), "changed in the last hour"),
            ("tracked", track, "git no longer confirms"),
            ("clone", lambda r: (r / "target/src/.git").mkdir(parents=True), "a git repository"),
            ("link", swap, "no longer the folder"),
        ):
            with self.subTest(name=name):
                root = self.cargo(name)
                self.after_the_search(lambda: change(root))
                self.assertSkipped(f"{name}/target", reason)

    def test_an_item_that_went_since_the_search(self) -> None:
        root = self.cargo()
        self.after_the_search(lambda: shutil.rmtree(root / "target"))
        self.assertSkipped("app/target", "no longer")

    def test_a_process_list_that_fails_the_second_time(self) -> None:
        self.cargo()
        calls = []

        def snapshot(timeout):
            calls.append(1)
            if len(calls) > 1:
                raise dj.ProbeError("lsof is missing")
            return []
        with mock.patch.object(dj, "snapshot", snapshot):
            self.assertSkipped("app/target", "lsof is missing")

    def test_a_link_made_while_a_long_list_is_worked_through(self) -> None:
        self.cargo("first")
        lib = self.repo("lib", {"package.json": "{}"}, "node_modules\n")
        self.write(lib / "node_modules/.package-lock.json", text="{}")
        lane = self.home / "lane"
        self.git(lib, "worktree", "add", "-q", str(lane), "-b", "lane")
        real = dj.delete

        def delete(item):
            os.symlink(lib / "node_modules", lane / "node_modules")
            self.processes(dj.Proc(71, "claude", ["claude"], str(lane)))
            return real(item)
        with mock.patch.object(dj, "delete", delete), mock.patch.object(dj, "FRESH", 0):
            done = self.reclaim("first/target", "lib/node_modules")
        self.assertEqual(done["first/target"]["outcome"], "removed")
        self.assertEqual(done["lib/node_modules"]["outcome"], "skipped")
        self.assertIn("live work in lane links to it", done["lib/node_modules"]["reason"])


class TestAnotherVolumeIsNeverTouched(ReclaimCase):
    def test_an_item_with_a_volume_mounted_inside_is_skipped(self) -> None:
        self.cargo()
        with elsewhere(self.home / "app/target/debug"):
            self.assertEqual(self.items()["app/target"]["state"], "in use")
            self.assertSkipped("app/target", "another volume is mounted inside it")

    def test_a_volume_mounted_since_the_search(self) -> None:
        root = self.cargo()
        mounted = elsewhere(root / "target/debug")
        self.after_the_search(lambda: self.patch(mounted))
        self.assertSkipped("app/target", "another volume is mounted inside it")

    def test_a_folder_of_the_same_volume_mounted_inside(self) -> None:
        root = self.cargo()
        table = self.write("mounts", text=(
            "22 1 8:1 / / rw - ext4 /dev/sda1 rw\n"
            f"40 22 8:1 /src {root}/target/my\\040src rw - ext4 /dev/sda1 rw\n"))
        points = dj.mount_points(str(table))
        self.assertEqual(points, ["/", f"{root}/target/my src"])
        with mock.patch.object(dj, "mount_points", lambda: points):
            self.assertSkipped("app/target", "another volume is mounted inside it")

    def test_a_cache_with_a_volume_mounted_inside_is_not_given_to_its_tool(self) -> None:
        self.write(".npm/_cacache/disk/blob", 10)
        self.tool("npm")
        with elsewhere(self.home / ".npm/_cacache/disk"):
            self.assertSkipped(".npm/_cacache", "another volume is mounted inside it")
        self.assertFalse(self.log.exists())

    def test_a_volume_mounted_during_the_removal(self) -> None:
        root = self.cargo()
        disk = root / "target/debug"
        inode, real = os.stat(disk).st_ino, os.fstat

        def fstat(fd):
            st = real(fd)
            return os.stat_result((st.st_mode, st.st_ino, st.st_dev + (st.st_ino == inode),
                                   *st[3:]))
        with mock.patch.object(dj.os, "fstat", fstat), mock.patch.object(dj, "BULK", None):
            done = self.reclaim("app/target")["app/target"]
        self.assertEqual(done["outcome"], "failed")
        self.assertIn("another volume", done["reason"])
        self.assertTrue((disk / "app").exists())


class TestNothingIsRemovedWithoutApproval(ReclaimCase):
    """Scenario: Nothing is removed without approval."""

    def test_approving_nothing_changes_nothing(self) -> None:
        self.cargo()
        self.age()
        before = self.tree()
        self.assertIn("Nothing was changed.", self.run_it(fresh=True))
        self.assertEqual(self.tree(), before)

    def test_only_rebuildable_items_can_be_approved(self) -> None:
        root = self.cargo()
        self.git(root, "worktree", "add", "-q", "../lane", "-b", "lane")
        busy = self.cargo("busy")
        self.write(busy / "notes.md", text="draft")
        self.write(".m2/repository/x.jar", 10)
        os.symlink(root / "target", self.home / "short")
        self.age()
        before = self.tree()
        for path, reason in (("lane", "yours to decide"), (".m2/repository", "yours to decide"),
                             ("busy/target", "uncommitted changes"), ("app", "not an item"),
                             ("app/target/debug", "not an item"), ("short", "not an item"),
                             (".", "not an item"), ("..", "not an item"), ("gone", "not an item")):
            with self.subTest(path=path):
                item = next(iter(self.reclaim(path, fresh=True).values()))
                self.assertEqual(item["outcome"], "skipped")
                self.assertIn(reason, item["reason"])
        self.assertEqual(self.tree(), before)


class TestAFailedRemovalIsReported(ReclaimCase):
    """Scenario: A failed removal is reported."""

    @unittest.skipIf(os.geteuid() == 0, "root removes everything")
    def test_the_rest_continue_and_what_is_left_can_be_tried_again(self) -> None:
        stuck = self.cargo("stuck", 256 * KB)
        self.write(stuck / "target/loose", 128 * KB)
        self.cargo("next")
        self.age()
        (stuck / "target/debug").chmod(0o500)
        done = self.reclaim("stuck/target", "next/target", fresh=True)
        self.assertEqual(done["stuck/target"]["outcome"], "failed")
        self.assertIn("Permission denied: debug/app", done["stuck/target"]["reason"])
        self.assertEqual(done["stuck/target"]["freed_bytes"], 128 * KB)
        self.assertEqual(done["next/target"]["outcome"], "removed")
        (stuck / "target/debug").chmod(0o700)
        self.assertEqual(self.reclaim("stuck/target")["stuck/target"]["outcome"], "removed")
        self.assertFalse((stuck / "target").exists())

    def test_a_folder_that_cannot_be_opened_any_more(self) -> None:
        self.cargo("stuck")
        self.cargo("next")
        real = os.fwalk

        def fwalk(top, topdown, onerror):
            if "stuck" in top:
                raise OSError(5, "Input/output error")
            return real(top, topdown=topdown, onerror=onerror)
        with mock.patch.object(dj.os, "fwalk", fwalk):
            done = self.reclaim("stuck/target", "next/target")
        self.assertEqual((done["stuck/target"]["outcome"], done["stuck/target"]["reason"]),
                         ("failed", "Input/output error: ."))
        self.assertEqual(done["next/target"]["outcome"], "removed")

    @unittest.skipIf(os.geteuid() == 0, "root opens everything")
    def test_only_a_folder_that_stays_is_a_failure(self) -> None:
        root = self.cargo()
        (self.home / "private").mkdir(mode=0)
        os.symlink(self.home / "private", root / "target/ref")
        self.assertEqual(dj.delete(dj.Item(str(root / "target"), "x")), "")
        self.build(root)
        (root / "target/debug").chmod(0)
        self.assertEqual(dj.delete(dj.Item(str(root / "target"), "x")),
                         "Permission denied: debug")

    def test_a_tool_that_cannot_clear_its_cache(self) -> None:
        blob = self.write(".npm/_cacache/blob", 128 * KB)
        self.tool("npm", "echo no such cache >&2; exit 3")
        self.cargo("next")
        done = self.reclaim(".npm/_cacache", "next/target")
        self.assertEqual(done[".npm/_cacache"]["outcome"], "failed")
        self.assertIn("exit 3: no such cache", done[".npm/_cacache"]["reason"])
        self.assertEqual(done["next/target"]["outcome"], "removed")
        self.assertTrue(blob.exists())


class TestBuildOutputNeedsProof(HomeCase):
    def test_each_ecosystem_is_recognised(self) -> None:
        for name, manifest, files in (
            ("target", "Cargo.toml", ["CACHEDIR.TAG"]),
            ("target", "pom.xml", ["maven-status/x"]),
            ("node_modules", "package.json", [".modules.yaml"]),
            (".next", "package.json", ["BUILD_ID"]),
            (".venv", "pyproject.toml", ["pyvenv.cfg"]),
            ("obj", "App.csproj", ["project.assets.json"]),
            ("cdk.out", "cdk.json", ["manifest.json", "asset.1f/index.js"]),
            ("cdk.out", "cdk.json", ["manifest.json", "App.assets.json"]),
        ):
            with self.subTest(name=name, manifest=manifest, files=files):
                app = f"p{len(list(self.home.iterdir()))}"
                self.repo(app, {manifest: "x"}, f"{name}/\n")
                for f in files:
                    self.write(f"{app}/{name}/{f}", 10)
                self.assertEqual(self.items()[f"{app}/{name}"]["state"], "rebuildable")

    def test_output_that_ignores_itself_is_recognised(self) -> None:
        self.repo("app", {"pyproject.toml": "x"})
        self.write("app/.venv/pyvenv.cfg", 10)
        self.write("app/.venv/.gitignore", text="*\n")
        self.assertEqual(self.items()["app/.venv"]["state"], "rebuildable")

    def assertNotListed(self, path: str) -> None:
        self.assertNotIn(path, self.items())

    def test_a_name_alone_is_refused(self) -> None:
        self.repo("app", {"README": "x"}, "target/\n")
        self.build(self.home / "app")
        self.assertNotListed("app/target")

    def test_a_manifest_further_up_is_refused(self) -> None:
        self.repo("app", {"Cargo.toml": "x"}, "target/\n")
        self.build(self.home / "app/data")
        self.assertNotListed("app/data/target")

    def test_a_folder_without_the_tools_signature_is_refused(self) -> None:
        self.repo("app", {"Cargo.toml": "x"}, "target/\n")
        self.write("app/target/mine.txt", 10)
        self.assertNotListed("app/target")

    def test_cdk_out_needs_both_the_manifest_and_assets(self) -> None:
        self.repo("app", {"cdk.json": "{}"}, "cdk.out/\n")
        self.write("app/cdk.out/manifest.json", 10)
        self.assertNotListed("app/cdk.out")

    def test_a_folder_git_does_not_ignore_is_refused(self) -> None:
        root = self.repo("app", {"Cargo.toml": "x"})
        self.build(root)
        self.assertNotListed("app/target")

    def test_a_folder_only_the_operators_own_settings_ignore_is_refused(self) -> None:
        root = self.repo("app", {"Cargo.toml": "x"})
        self.write(root / ".git/info/exclude", text="target/\n")
        self.build(root)
        self.assertNotListed("app/target")

    def test_a_folder_only_a_global_gitignore_ignores_is_refused(self) -> None:
        self.write(".gitignore", text="target/\n")
        self.write("gitconfig", text=f"[core]\n excludesFile = {self.home}/.gitignore\n")
        root = self.repo("app", {"Cargo.toml": "x"})
        self.build(root)
        with mock.patch.dict(os.environ, GIT_CONFIG_GLOBAL=str(self.home / "gitconfig")):
            self.assertNotListed("app/target")

    def test_a_folder_the_project_un_ignores_is_refused(self) -> None:
        root = self.repo("app", {"Cargo.toml": "x"}, "*\n!target/\n!target/**\n")
        self.build(root)
        self.assertNotListed("app/target")

    def test_a_folder_with_tracked_files_is_refused(self) -> None:
        root = self.repo("app", {"package.json": "x", "node_modules/fixture.js": "x"},
                         "node_modules/\n")
        self.write(root / "node_modules/.package-lock.json", 10)
        self.assertNotListed("app/node_modules")

    def test_a_generic_dist_is_refused(self) -> None:
        self.repo("app", {"package.json": "x"}, "dist/\n")
        self.write("app/dist/index.js", 10)
        self.assertNotListed("app/dist")

    def test_output_holding_a_repository_is_the_operators_decision(self) -> None:
        self.repo("app", {"pyproject.toml": "x"}, ".venv/\n")
        self.write("app/.venv/pyvenv.cfg", 10)
        self.repo("app/.venv/src/editable", {"work.py": "x"})
        self.assertEqual(self.items()["app/.venv"]["state"], "operator's decision")

    def test_a_linked_folder_is_never_listed(self) -> None:
        root = self.repo("app", {"Cargo.toml": "x"}, "target\n")
        self.build(self.home / "store")
        os.symlink(self.home / "store/target", root / "target")
        self.assertEqual(self.items(), {})


class TestTimeLimit(HomeCase):
    def test_unfinished_areas_are_named(self) -> None:
        self.cargo("work/app")
        r = self.report(seconds=0.0)
        out = self.run_it(seconds=0.0)
        self.assertEqual(r["unfinished"], [str(self.home)])
        self.assertIn("did not finish", out)
        self.assertEqual(r["reclaimable_bytes"], 0)

    def test_a_large_place_not_reached_in_time_stays_in_the_list(self) -> None:
        self.write(".ollama/models/blob", 10)
        r = self.report(seconds=0.0)
        self.assertEqual([(i["kind"], i["complete"]) for i in r["items"]],
                         [("model store", False)])

    def test_known_places_are_measured_while_a_big_home_is_searched(self) -> None:
        self.write(".npm/_cacache/blob", 64 * KB)
        self.cargo("data/app")
        for n in range(200):
            self.write(f"data/app/target/debug/d{n}/x", 10)
        for n in range(200):
            (self.home / f"data/d{n}").mkdir(parents=True)
        with slow("/data", 0.05):
            r = self.report(seconds=1.0)
        self.assertTrue(r["unfinished"])
        self.assertEqual([i["complete"] for i in r["items"] if "_cacache" in i["path"]], [True])

    def test_a_partly_measured_item_is_in_use_and_reads_at_least(self) -> None:
        root = self.cargo("app", 512 * KB)
        with slow("app/target/debug", 3), mock.patch.object(dj, "GRACE", 0.1):
            r = self.report(seconds=1.0)
            out = self.run_it(seconds=1.0)
        item = next(i for i in r["items"] if i["path"].endswith("target"))
        self.assertFalse(item["complete"])
        self.assertEqual(item["state"], "in use")
        self.assertIn("at least", out)
        self.assertEqual(r["unfinished"], [str(self.home / "app/target")])


class TestReadingAFolder(HomeCase):
    @unittest.skipUnless(dj.BULK, "macOS only")
    def test_the_bulk_read_agrees_with_reading_one_file_at_a_time(self) -> None:
        self.write("f", 300 * KB)
        self.write("caf\u00e9 \u65e5\u672c", 10)
        self.write("empty")
        self.write("d/inner", 10)
        os.link(self.home / "f", self.home / "hard")
        os.symlink("nowhere", self.home / "link")
        for n in range(5000):
            (self.home / f"a-name-long-enough-to-need-a-second-buffer-{n:060}").touch()

        def read():
            device, entries = dj.listing(str(self.home), self.fail)
            # A folder has no link count or size in the bulk read; neither is used.
            return device, sorted(e._replace(nlink=0, size=0) if e.kind != "f" else e
                                  for e in entries)
        bulk = read()
        with mock.patch.object(dj, "BULK", None):
            plain = read()
        self.assertEqual(len(bulk[1]), 5006)
        self.assertEqual(bulk[0], plain[0])
        for a, b in zip(bulk[1], plain[1]):
            self.assertAlmostEqual(a.mtime, b.mtime, places=5)
            self.assertEqual(a._replace(mtime=0), b._replace(mtime=0))

    def test_the_plain_read_gives_the_same_report(self) -> None:
        self.cargo()
        first = self.items()
        with mock.patch.object(dj, "BULK", None):
            self.assertEqual(self.items(fresh=True), first)


class TestHonestSizes(HomeCase):
    def test_a_sparse_file_counts_what_it_occupies(self) -> None:
        root = self.cargo("app", 0)
        with open(root / "target/debug/sparse", "wb") as f:
            f.truncate(500 * 1024 * KB)
        if os.lstat(root / "target/debug/sparse").st_blocks * 512 > 1024 * KB:
            self.skipTest("this filesystem has no sparse files")
        self.assertLess(self.items()["app/target"]["bytes"], 1024 * KB)

    def test_hard_links_count_once(self) -> None:
        root = self.cargo("app", 512 * KB)
        os.link(root / "target/debug/app", root / "target/debug/app2")
        r = self.report()
        self.assertLess(r["items"][0]["bytes"], 600 * KB)
        self.assertEqual(r["reclaimable_bytes"], r["items"][0]["bytes"])

    def test_a_file_also_linked_from_outside_is_not_freed(self) -> None:
        root = self.cargo("app", 512 * KB)
        os.link(root / "target/debug/app", self.home / "keep")
        r = self.report()
        self.assertGreater(r["items"][0]["bytes"], 500 * KB)
        self.assertLess(r["reclaimable_bytes"], 100 * KB)

    def test_a_worktrees_size_excludes_its_build_output(self) -> None:
        root = self.cargo()
        self.git(root, "worktree", "add", "-q", "../lane", "-b", "lane")
        self.build(self.home / "lane", 512 * KB)
        self.assertLess(self.items()["lane"]["bytes"], 100 * KB)


class TestCommandLine(HomeCase):
    # Its own process, kept off this machine's system folders.
    RUN = [sys.executable, "-B", "-c",
           f"import sys; sys.path.insert(0, {str(SCRIPTS)!r}); import disk_janitor as dj; "
           "dj.SYSTEM_PLACES = (); dj.main()"]

    def test_a_name_the_terminal_cannot_show_does_not_stop_the_report(self) -> None:
        self.cargo("caf\u00e9")
        out = subprocess.run(self.RUN, capture_output=True, text=True,
                             env={**os.environ, "PYTHONIOENCODING": "ascii"})
        self.assertEqual(out.returncode, 0, out.stderr)
        self.assertIn("target", out.stdout)

    def test_a_process_is_named_as_the_user_knows_it(self) -> None:
        for comm, name in (("-zsh", "zsh"), ("/Apps/Visual Studio Code.app/Code Helper",
                                             "Code Helper"),
                           ("npm exec @scope/tool@latest", "npm exec @scope/tool@latest")):
            self.assertEqual(dj.process_name(comm), name)

    def test_reclaiming_needs_a_path_and_a_failure_shows_in_the_exit_code(self) -> None:
        def run(*args):
            return subprocess.run([*self.RUN, *args], capture_output=True, text=True)
        self.assertEqual(run("--reclaim").returncode, 2)
        skipped = run("--reclaim", str(self.home / "gone"))
        self.assertEqual((skipped.returncode, skipped.stderr), (0, ""))
        self.write(".npm/_cacache/blob", 10)
        self.age()
        with mock.patch.object(dj, "clear", lambda item: "no"), redirect_stdout(io.StringIO()):
            self.assertEqual(dj.main_with(argparse.Namespace(
                seconds=60.0, json=False, reclaim=["~/.npm/_cacache"])), 1)

    def test_it_runs_as_a_script_and_offers_no_blanket_yes(self) -> None:
        self.cargo()
        self.age()
        out = subprocess.run([*self.RUN, "--json"], capture_output=True, text=True,
                             check=True).stdout
        self.assertEqual(len(json.loads(out)["items"]), 1)
        script = [sys.executable, str(SCRIPTS / "disk_janitor.py"), "--yes"]
        self.assertEqual(subprocess.run(script, capture_output=True).returncode, 2)
        self.assertFalse((SCRIPTS / "__pycache__").exists())


if __name__ == "__main__":
    unittest.main()
