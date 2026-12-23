# -*- coding: utf-8 -*-
"""
GitHub Git Data API 兜底推送 + 本地仓库零分叉对齐（P27）

背景（12-21 生产痛点）：
- git push 443 连不上时 git 协议重试 3 次仍失败 → 人工循环补推；
- 既有 _api_push.js 要求手填 PUSH_PARENT，且硬编码了历史默认 parent（会中止），且 API 新建 commit 后
  本地分支指向旧 commit → 下次 git push non-fast-forward 分叉。

设计：
1) 动态取远端 HEAD 作为 parent，并先断言它是本地待推 commit 的祖先（非祖先绝不强推、防覆盖远端新提交）；
2) 只上传变更文件的 blob（从 git 对象库 cat-file 读取，保证 LF 规范化），在远端 base_tree 上建树建 commit；
3) API 成功后用 GitHub 返回的 commit 字段在本地 git 对象库重建 commit 对象，先校验 sha 逐字节一致
   再把本地分支 ref 指到同一个 commit → 本地与远端零分叉；重建不一致时绝不动本地 ref（安全降级）。
"""
import base64
import json
import os
import re
import subprocess
import urllib.request
from datetime import datetime


class PushApiError(RuntimeError):
    pass


def run_git(args, cwd, check=True, timeout=60):
    r = subprocess.run(["git"] + args, cwd=cwd, capture_output=True, timeout=timeout)
    if check and r.returncode != 0:
        raise PushApiError(f"git {' '.join(args[:3])} failed ({r.returncode}): {r.stderr.decode('utf-8','replace')[:200]}")
    return r.stdout


def get_token():
    t = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN")
    if t:
        return t.strip()
    try:
        out = subprocess.run(
            ["git", "credential", "fill"], input=b"protocol=https\nhost=github.com\n\n",
            capture_output=True, timeout=20,
        ).stdout.decode("utf-8", "replace")
        m = re.search(r"^password=(.+)$", out, re.M)
        if m:
            return m.group(1).strip()
    except Exception:
        pass
    cred = os.path.expanduser("~/.git-credentials")
    if os.path.exists(cred):
        m = re.search(r"https://([^:@\s]+)@", open(cred, encoding="utf-8").read())
        if m:
            return m.group(1)
    cfile = os.path.join(os.path.expanduser("~"), ".workbuddy", "CREDENTIALS.md")
    if os.path.exists(cfile):
        m = re.search(r"(?:ghp|github_pat|gho)_[A-Za-z0-9_]+", open(cfile, encoding="utf-8").read())
        if m:
            return m.group(0)
    return None


def default_api(token, timeout=40):
    def call(method, path, body=None):
        headers = {
            "Authorization": f"Bearer {token}",
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
            "User-Agent": "ashare-board-push-api",
        }
        data = json.dumps(body).encode("utf-8") if body is not None else None
        if data is not None:
            headers["Content-Type"] = "application/json"
        req = urllib.request.Request("https://api.github.com" + path, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                raw = r.read().decode("utf-8")
                return json.loads(raw) if raw else {}
        except urllib.error.HTTPError as e:
            detail = e.read().decode("utf-8", "replace")[:300]
            raise PushApiError(f"GitHub API {method} {path} -> HTTP {e.code}: {detail}") from e
    return call


def parse_iso_date(iso_str):
    """ISO 时间 → (epoch秒, '+0800' 时区串)"""
    s = iso_str.strip()
    if s.endswith("Z"):
        tz_str = "+0000"
        s2 = s[:-1] + "+00:00"
    else:
        m = re.search(r"([+-])(\d{2}):(\d{2})$", s)
        tz_str = f"{m.group(1)}{m.group(2)}{m.group(3)}" if m else "+0000"
        s2 = s
    dt = datetime.fromisoformat(s2)
    return int(dt.timestamp()), tz_str


def build_commit_object_bytes(tree_sha, parent_shas, author, committer, message):
    lines = [f"tree {tree_sha}"]
    for p in parent_shas:
        lines.append(f"parent {p}")
    for role, info in (("author", author), ("committer", committer)):
        ts, tz = parse_iso_date(info["date"])
        name = str(info.get("name", "")).replace("<", "").replace(">", "")
        email = str(info.get("email", "")).replace("<", "").replace(">", "")
        lines.append(f"{role} {name} <{email}> {ts} {tz}")
    # 与 GitHub Create Commit API / git commit-tree stdin 一致：message 原样字节落盘，不擅自增删换行
    head = "\n".join(lines) + "\n\n"
    return head.encode("utf-8") + str(message).encode("utf-8")


def push_via_api(repo, branch, message, base_dir, local_commit=None,
                 token=None, api_fn=None, git_fn=None):
    """通过 GitHub API 推送并尽量把本地仓库对齐到远端同一 commit（零分叉）。

    返回 { ok, remote_sha, aligned, pushed_files }；失败抛 PushApiError。
    api_fn(method, path, body) / git_fn(args, cwd, check) 可注入用于测试。
    """
    token = token or get_token()
    if api_fn is None:
        if not token:
            raise PushApiError("未找到 GitHub token")
        api_fn = default_api(token)
    git_fn = git_fn or run_git

    local_commit = local_commit or git_fn(["rev-parse", "HEAD"], base_dir).decode().strip()
    ref_info = api_fn("GET", f"/repos/{repo}/git/ref/heads/{branch}")
    remote_sha = ref_info["object"]["sha"]

    if remote_sha == local_commit:
        return {"ok": True, "remote_sha": remote_sha, "aligned": True, "pushed_files": [], "already": True}

    # 安全护栏：远端必须是本地待推提交的祖先，否则绝不强推覆盖远端其他会话的新提交
    try:
        git_fn(["merge-base", "--is-ancestor", remote_sha, local_commit], base_dir)
        is_ancestor = True
    except Exception:
        is_ancestor = False
    if not is_ancestor:
        raise PushApiError(
            f"远端 HEAD {remote_sha[:8]} 不是本地 {local_commit[:8]} 的祖先（存在分叉），拒绝覆盖，需人工 rebase"
        )

    # 收集 remote..local 之间变更的文件（支持 A/M/D 及 rename）
    diff_out = git_fn(["diff", "--name-status", remote_sha, local_commit], base_dir).decode("utf-8", "replace")
    tree_items = []
    changed_paths = []
    for line in diff_out.splitlines():
        if not line.strip():
            continue
        parts = line.split("\t")
        st = parts[0]
        if st.startswith("R"):
            old_p, new_p = parts[1], parts[2]
            tree_items.append({"path": old_p, "mode": "100644", "type": "blob", "sha": None})
            st = "M"
            path = new_p
        else:
            path = parts[1]
        changed_paths.append(path)
        if st == "D":
            tree_items.append({"path": path, "mode": "100644", "type": "blob", "sha": None})
            continue
        # 文件 mode 取本地 git tree 真实值（100644 / 100755）
        ls_out = git_fn(["ls-tree", local_commit, "--", path], base_dir).decode().strip().split()
        mode = ls_out[0] if ls_out else "100644"
        blob_bytes = git_fn(["cat-file", "blob", f"{local_commit}:{path}"], base_dir)
        b64 = base64.b64encode(blob_bytes).decode("ascii")
        b = api_fn("POST", f"/repos/{repo}/git/blobs", {"content": b64, "encoding": "base64"})
        tree_items.append({"path": path, "mode": mode, "type": "blob", "sha": b["sha"]})

    if not tree_items:
        return {"ok": True, "remote_sha": remote_sha, "aligned": False, "pushed_files": [], "already": True}

    base_commit = api_fn("GET", f"/repos/{repo}/git/commits/{remote_sha}")
    new_tree = api_fn("POST", f"/repos/{repo}/git/trees", {
        "base_tree": base_commit["tree"]["sha"], "tree": tree_items,
    })
    new_commit = api_fn("POST", f"/repos/{repo}/git/commits", {
        "message": message, "tree": new_tree["sha"], "parents": [remote_sha],
    })
    api_fn("PATCH", f"/repos/{repo}/git/refs/heads/{branch}", {
        "sha": new_commit["sha"], "force": False,
    })
    new_sha = new_commit["sha"]

    # ---- 本地零分叉对齐：重建标准 git commit 对象并校验 sha 一致 ----
    aligned = False
    try:
        raw = build_commit_object_bytes(
            new_commit["tree"]["sha"],
            [p["sha"] for p in new_commit.get("parents", [])] or [remote_sha],
            new_commit["author"], new_commit["committer"], new_commit["message"],
        )
        calc_sha = subprocess.run(
            ["git", "hash-object", "-t", "commit", "--stdin"],
            cwd=base_dir, input=raw, capture_output=True, timeout=20, check=True,
        ).stdout.decode().strip()
        if calc_sha == new_sha:
            # 写入对象库并安全移动 ref（--mixed 只重置 index 不动工作区文件）
            subprocess.run(["git", "hash-object", "-t", "commit", "-w", "--stdin"],
                           cwd=base_dir, input=raw, capture_output=True, timeout=20, check=True)
            git_fn(["update-ref", f"refs/remotes/origin/{branch}", new_sha], base_dir)
            git_fn(["reset", "--mixed", new_sha], base_dir)
            aligned = True
    except Exception:
        aligned = False

    return {"ok": True, "remote_sha": new_sha, "aligned": aligned, "pushed_files": changed_paths}
