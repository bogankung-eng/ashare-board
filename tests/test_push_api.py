# -*- coding: utf-8 -*-
"""API 兜底推送测试：用真实裸仓库（bare repo）模拟 GitHub Git Data API 语义，全离线验证"""
import base64
import json
import os
import subprocess
import sys

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from boardlib.push_api import (  # noqa: E402
    PushApiError,
    build_commit_object_bytes,
    push_via_api,
)


def sh_git(args, cwd, env=None, check=True):
    r = subprocess.run(["git"] + args, cwd=cwd, env=env, capture_output=True, timeout=30)
    if check and r.returncode != 0:
        raise AssertionError(f"git {args} failed: {r.stderr.decode('utf-8','replace')}")
    return r.stdout.decode("utf-8")


@pytest.fixture
def repos(tmp_path):
    """local 工作仓（带 v1 基础提交）+ bare 模拟远端（停在 v1，local 有 v2 未推提交）"""
    bare = tmp_path / "remote.git"
    local = tmp_path / "work"
    bare.mkdir()
    local.mkdir()
    sh_git(["init", "--bare", "-b", "main"], str(bare))
    sh_git(["init", "-b", "main"], str(local))
    sh_git(["config", "user.email", "bot@example.com"], str(local))
    sh_git(["config", "user.name", "Bot"], str(local))
    (local / "board.html").write_text("v1", encoding="utf-8")
    sh_git(["add", "."], str(local))
    sh_git(["commit", "-m", "v1"], str(local))
    sh_git(["remote", "add", "origin", str(bare)], str(local))
    sh_git(["push", "origin", "main"], str(local))

    # 本地前进一个 v2 commit（未推远端）
    (local / "board.html").write_text("v2\n中文 LF", encoding="utf-8")
    (local / "new.json").write_text('{"k":1}\n', encoding="utf-8")
    (local / "old.txt").write_text("temp", encoding="utf-8")
    sh_git(["add", "."], str(local))
    sh_git(["commit", "-m", "v2 update"], str(local))
    # 再删一个文件测试 D 分支：补一个 v3 commit
    sh_git(["rm", "old.txt"], str(local))
    sh_git(["commit", "-m", "v3 remove"], str(local))
    return str(local), str(bare)


def make_fake_github_api(bare):
    """把 GitHub Git Data REST 调用映射到真实 bare git 命令，返回完全一致的真实 SHA。"""
    def api(method, path, body=None):
        # path 形如 /repos/.../git/...
        sub = path.split("/git/", 1)[1]
        if method == "GET" and sub.startswith("ref/heads/"):
            ref = "refs/" + sub[4:]
            sha = sh_git(["--git-dir=" + bare, "rev-parse", ref], None).strip()
            return {"object": {"sha": sha}}
        if method == "POST" and sub == "blobs":
            raw = base64.b64decode(body["content"])
            r = subprocess.run(["git", "--git-dir=" + bare, "hash-object", "-w", "--stdin"],
                               input=raw, capture_output=True, check=True, timeout=20)
            return {"sha": r.stdout.decode().strip()}
        if method == "GET" and sub.startswith("commits/"):
            sha = sub.split("/")[1]
            raw = sh_git(["--git-dir=" + bare, "cat-file", "commit", sha], None)
            return _parse_commit_json(sha, raw)
        if method == "POST" and sub == "trees":
            base_tree = body["base_tree"]
            lines = []
            # 先取 base_tree 原条目排除被覆盖/删除项，再合入新条目 → 与 git mktree 行为一致
            base_entries = sh_git(["--git-dir=" + bare, "ls-tree", base_tree], None).splitlines()
            updates = {it["path"]: it for it in body["tree"]}
            seen = set()
            for ent in base_entries:
                meta, name = ent.split("\t", 1)
                mode, _typ, sha = meta.split()
                if name in updates:
                    continue  # 后面按更新值写入
                lines.append(f"{mode} blob {sha}\t{name}")
            for p, it in updates.items():
                if it.get("sha") is None:
                    continue  # 删除
                lines.append(f"{it['mode']} {it['type']} {it['sha']}\t{p}")
                seen.add(p)
            inp = "\n".join(lines) + "\n"
            r = subprocess.run(["git", "--git-dir=" + bare, "mktree"], input=inp.encode("utf-8"),
                               capture_output=True, check=True, timeout=20)
            return {"sha": r.stdout.decode().strip()}
        if method == "POST" and sub == "commits":
            env = dict(os.environ)
            env["GIT_AUTHOR_NAME"] = "API Bot"
            env["GIT_AUTHOR_EMAIL"] = "api@github.com"
            env["GIT_AUTHOR_DATE"] = "2026-12-23T18:00:00+08:00"
            env["GIT_COMMITTER_NAME"] = "API Bot"
            env["GIT_COMMITTER_EMAIL"] = "api@github.com"
            env["GIT_COMMITTER_DATE"] = "2026-12-23T18:00:05+08:00"
            r = subprocess.run(
                ["git", "--git-dir=" + bare, "commit-tree", body["tree"], "-p", body["parents"][0]],
                input=body["message"].encode("utf-8"), capture_output=True, check=True, env=env, timeout=20,
            )
            sha = r.stdout.decode().strip()
            return _parse_commit_json(sha, sh_git(["--git-dir=" + bare, "cat-file", "commit", sha], None))
        if method == "PATCH" and sub.startswith("refs/heads/"):
            ref = sub
            old = sh_git(["--git-dir=" + bare, "rev-parse", ref], None).strip()
            if old != body.get("expected", old):
                raise AssertionError("non-fast-forward")
            sh_git(["--git-dir=" + bare, "update-ref", ref, body["sha"], old], None)
            return {"ref": ref}
        raise AssertionError(f"unhandled api call {method} {path}")
    return api


def _parse_commit_json(sha, raw):
    head, msg = raw.split("\n\n", 1)
    meta = {}
    parents = []
    author = committer = {}
    for ln in head.splitlines():
        k, v = ln.split(" ", 1)
        if k == "tree":
            meta["tree"] = v
        elif k == "parent":
            parents.append({"sha": v})
        elif k in ("author", "committer"):
            name_part, rest = v.rsplit("<", 1)
            email, tpart = rest.split(">", 1)
            tpart = tpart.strip().split()
            from datetime import datetime, timezone, timedelta
            ts = int(tpart[0]); tz = tpart[1]
            sign = 1 if tz[0] == "+" else -1
            off = timedelta(hours=int(tz[1:3]), minutes=int(tz[3:5])) * sign
            dt = datetime.fromtimestamp(ts, tz=timezone(off))
            iso = dt.isoformat()  # 保留偏移格式 '+08:00'
            (meta.__setitem__("author", {"name": name_part.strip(), "email": email, "date": iso}) if k == "author"
             else meta.__setitem__("committer", {"name": name_part.strip(), "email": email, "date": iso}))
    return {
        "sha": sha, "message": msg, "tree": {"sha": meta["tree"]},
        "parents": parents, "author": meta["author"], "committer": meta["committer"],
    }


def test_api_push_success_and_zero_divergence(repos):
    local, bare = repos
    local_head_before = sh_git(["rev-parse", "HEAD"], local).strip()
    res = push_via_api("x/y", "main", "api push v2+v3", local, local_commit=local_head_before,
                       api_fn=make_fake_github_api(bare))
    assert res["ok"] is True
    assert res["aligned"] is True, "本地 commit 对象重建应 sha 完全一致"
    remote_head = sh_git(["--git-dir=" + bare, "rev-parse", "refs/heads/main"], None).strip()
    assert remote_head == res["remote_sha"]
    # 本地分支已对齐到同一个 commit（零分叉），工作区状态干净
    assert sh_git(["rev-parse", "HEAD"], local).strip() == remote_head
    assert sh_git(["status", "--porcelain"], local).strip() == ""
    # 远端内容确实更新了（含新增文件和删除文件）
    tree_ls = sh_git(["--git-dir=" + bare, "ls-tree", "--name-only", remote_head], None)
    assert "new.json" in tree_ls
    assert "old.txt" not in tree_ls
    assert sh_git(["--git-dir=" + bare, "show", f"{remote_head}:board.html"], None) == "v2\n中文 LF"


def test_next_git_push_after_api_fallback_is_fast_forward(repos):
    """API 兜底对齐后，下一次普通 git push 不会 non-fast-forward（真实模拟 12-21 场景闭环）"""
    local, bare = repos
    push_via_api("x/y", "main", "api fallback", local, api_fn=make_fake_github_api(bare))
    # 网络恢复后再产生一个本地 commit，走普通 git push 必须成功
    (open(os.path.join(local, "board.html"), "w", encoding="utf-8")) .write("v4")
    sh_git(["commit", "-am", "v4"], local)
    sh_git(["push", "origin", "main"], local)


def test_diverged_remote_refuses_to_overwrite(repos):
    """远端出现了本地没有的新 commit（非祖先）→ 拒绝强推，保护远端数据"""
    local, bare = repos
    api = make_fake_github_api(bare)
    # 在 bare 远端制造一个独立提交（分叉）
    tree_sha = sh_git(["--git-dir=" + bare, "rev-parse", "refs/heads/main^{tree}"], None).strip()
    r = subprocess.run(["git", "--git-dir=" + bare, "commit-tree", tree_sha, "-p", "refs/heads/main"],
                       input=b"remote extra", capture_output=True, check=True)
    sha_r = r.stdout.decode().strip()
    sh_git(["--git-dir=" + bare, "update-ref", "refs/heads/main", sha_r], None)
    with pytest.raises(PushApiError) as ei:
        push_via_api("x/y", "main", "try", local, api_fn=api)
    assert "分叉" in str(ei.value)


def test_build_commit_object_bytes_matches_git_cat_file(repos):
    local, _ = repos
    raw_real = sh_git(["cat-file", "commit", "HEAD"], local)
    info = _parse_commit_json("x", raw_real)
    rebuilt = build_commit_object_bytes(
        info["tree"]["sha"], [p["sha"] for p in info["parents"]],
        info["author"], info["committer"], info["message"],
    ).decode("utf-8")
    assert rebuilt == raw_real
