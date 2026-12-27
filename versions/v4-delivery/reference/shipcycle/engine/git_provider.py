"""GitProvider protocol with Fake and Gitea implementations."""
import base64
import hashlib
import zlib
from dataclasses import dataclass
from typing import Protocol

import httpx

from shipcycle.config import Settings


@dataclass
class CommitRef:
    sha: str
    branch: str


@dataclass
class PRRef:
    number: int
    url: str


class GitError(RuntimeError):
    pass


class GitProvider(Protocol):
    name: str

    def commit(self, branch: str, files: dict[str, str | None], message: str) -> CommitRef: ...
    def open_pr(self, branch: str, title: str, body: str) -> PRRef: ...
    def diff_url(self, pr: "PRRef | None", run_id: str) -> str: ...


class FakeGitProvider:
    name = "fake"

    def commit(self, branch: str, files: dict[str, str | None], message: str) -> CommitRef:
        content = branch + message + "".join(v or "" for k, v in sorted(files.items()))
        sha = "fake-" + hashlib.sha256(content.encode()).hexdigest()[:12]
        return CommitRef(sha=sha, branch=branch)

    def open_pr(self, branch: str, title: str, body: str) -> PRRef:
        number = zlib.crc32(branch.encode()) % 10000
        return PRRef(number=number, url=f"fake://pulls/{number}")

    def diff_url(self, pr: "PRRef | None", run_id: str) -> str:
        return f"/api/v1/runs/{run_id}/diff"


class GiteaProvider:
    name = "gitea"

    def __init__(self, settings: Settings, transport: httpx.BaseTransport | None = None) -> None:
        self._settings = settings
        kwargs: dict = {
            "base_url": settings.gitea_url,
            "headers": {"Authorization": f"token {settings.gitea_token}"},
        }
        if transport is not None:
            kwargs["transport"] = transport
        self._client = httpx.Client(**kwargs)

    def _check(self, resp: httpx.Response) -> httpx.Response:
        if not resp.is_success:
            raise GitError(f"HTTP {resp.status_code}: {resp.text}")
        return resp

    def commit(self, branch: str, files: dict[str, str | None], message: str) -> CommitRef:
        s = self._settings
        o, r, base = s.gitea_owner, s.gitea_repo, s.gitea_base_branch

        branch_resp = self._client.get(f"/api/v1/repos/{o}/{r}/branches/{branch}")
        branch_exists = branch_resp.status_code == 200
        ref_for_get = branch if branch_exists else base

        file_entries = []
        for path, content in sorted(files.items()):
            get_resp = self._client.get(
                f"/api/v1/repos/{o}/{r}/contents/{path}", params={"ref": ref_for_get}
            )
            if content is None:
                # Gitea's batch API needs the blob sha on delete entries too; a missing
                # blob means there is nothing to delete, which contradicts the requested
                # change set, so fail loudly rather than silently skipping the file.
                if get_resp.status_code != 200:
                    raise GitError(f"cannot delete {path}: HTTP {get_resp.status_code}")
                file_entries.append({
                    "operation": "delete",
                    "path": path,
                    "sha": get_resp.json()["sha"],
                })
                continue
            if get_resp.status_code == 200:
                blob_sha = get_resp.json()["sha"]
                file_entries.append({
                    "operation": "update",
                    "path": path,
                    "content": base64.b64encode(content.encode()).decode(),
                    "sha": blob_sha,
                })
            else:
                file_entries.append({
                    "operation": "create",
                    "path": path,
                    "content": base64.b64encode(content.encode()).decode(),
                })

        body: dict = {"message": message, "files": file_entries}
        if branch_exists:
            body["branch"] = branch
        else:
            body["branch"] = base
            body["new_branch"] = branch

        resp = self._check(self._client.post(f"/api/v1/repos/{o}/{r}/contents", json=body))
        return CommitRef(sha=resp.json()["commit"]["sha"], branch=branch)

    def open_pr(self, branch: str, title: str, body: str) -> PRRef:
        s = self._settings
        o, r, base = s.gitea_owner, s.gitea_repo, s.gitea_base_branch
        resp = self._check(
            self._client.post(
                f"/api/v1/repos/{o}/{r}/pulls",
                json={"head": branch, "base": base, "title": title, "body": body},
            )
        )
        data = resp.json()
        return PRRef(number=data["number"], url=data["html_url"])

    def diff_url(self, pr: "PRRef | None", run_id: str) -> str:
        s = self._settings
        if pr is None:
            return f"/api/v1/runs/{run_id}/diff"
        return f"{s.gitea_public_url}/{s.gitea_owner}/{s.gitea_repo}/pulls/{pr.number}/files"


def get_git_provider(settings: Settings) -> GitProvider:
    if settings.git_provider == "fake":
        return FakeGitProvider()
    return GiteaProvider(settings)
