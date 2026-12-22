"""Keep one eligible release, pinned to the tested bytes on its tagged commit."""
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

import webstore
from release import MANIFEST, ROOT, git, parse_version, read

CONTEXT = "floky/webstore"
PHASES = {"queued": "pending", "sending": "error", "submitted": "pending",
          "published": "success", "blocked": "failure"}


def gh(*args):
    return subprocess.check_output(["gh", *args], cwd=ROOT, encoding="utf-8").strip()


def latest(version):
    parse_version(version)
    # A delayed run on an old commit must not upload after main has moved on.
    current = gh("api", "repos/{owner}/{repo}/contents/" + MANIFEST + "?ref=main",
                 "-H", "Accept: application/vnd.github.raw+json")
    return json.loads(current)["version"] == version


def state(sha):
    rows = json.loads(gh("api", "--paginate", "--slurp", f"repos/{{owner}}/{{repo}}/commits/{sha}/statuses"))
    for page in rows:
        for row in page:
            if row["context"] != CONTEXT:
                continue
            phase, digest = row["description"].split()
            if (row["creator"]["login"] != "github-actions[bot]" or PHASES[phase] != row["state"]
                    or not re.fullmatch("[0-9a-f]{64}", digest)):
                raise ValueError("Unexpected queue marker")
            return phase, digest
    return None, None


def mark(sha, phase, digest):
    if not re.fullmatch("[0-9a-f]{64}", digest):
        raise ValueError("Invalid release checksum")
    run = f"{os.environ['GITHUB_SERVER_URL']}/{os.environ['GITHUB_REPOSITORY']}/actions/runs/{os.environ['GITHUB_RUN_ID']}"
    gh("api", f"repos/{{owner}}/{{repo}}/statuses/{sha}", "-f", "context=" + CONTEXT,
       "-f", "state=" + PHASES[phase], "-f", f"description={phase} {digest}", "-f", "target_url=" + run)


def candidate(version, resume=""):
    if not latest(version):
        return None
    tag = "refs/tags/v" + version
    if not git("tag", "--list", "v" + version):
        return None
    sha = git("rev-parse", tag + "^{commit}")
    git("merge-base", "--is-ancestor", sha, "HEAD")
    phase, digest = state(sha)
    if resume:
        if resume != version or phase not in ("sending", "blocked"):
            raise ValueError("Only the exact current blocked release can be resumed")
        mark(sha, "queued", digest)
        phase = "queued"
    if phase in ("queued", "submitted"):
        return sha, phase, digest
    return None


def download(version, digest, directory):
    name = f"Floky-{version}.zip"
    meta = json.loads(gh("release", "view", "v" + version, "--json", "isDraft,isPrerelease"))
    if meta["isDraft"] or meta["isPrerelease"]:
        raise webstore.Blocked("Only stable releases can be submitted")
    gh("release", "download", "v" + version, "--pattern", name, "--dir", str(directory))
    archive = Path(directory) / name
    if hashlib.sha256(archive.read_bytes()).hexdigest() != digest:
        raise webstore.Blocked("Release ZIP differs from the tested artifact")
    return archive


def poll(version, entry, call):
    sha, phase, digest = entry
    sending = False

    def update(new):
        if new != phase:
            mark(sha, new, digest)

    def guard():
        nonlocal sending
        if candidate(version) != entry:
            raise webstore.Waiting("The queue changed. Skipping this run.")
        # Persist BEFORE sending. A runner crash or uncertain HTTP response must
        # never turn the next scheduled poll into a second submission.
        update("sending")
        sending = True

    try:
        status = call("fetchStatus")
        if not status.get("submittedItemRevisionStatus") and not status.get("publishedItemRevisionStatus"):
            raise webstore.Blocked("Cannot confirm the existing Web Store item")
        existing = webstore.preflight(status, version)
        if existing:
            update("published" if existing == "PUBLISHED" else "submitted")
            return f"{version} is {existing}"
        if phase == "submitted":
            raise webstore.Blocked("The submitted revision disappeared. Check the dashboard.")
        with tempfile.TemporaryDirectory() as folder:
            archive = download(version, digest, folder)
            result, _ = webstore.submit_state(call, version, archive, before_upload=guard)
        update("published" if result == "PUBLISHED" else "submitted")
        return f"{version} is {result}"
    except webstore.Waiting as reason:
        if sending:
            raise
        return str(reason)
    except webstore.Blocked:
        update("blocked")
        raise


def main(mode):
    version = json.loads(read(ROOT / MANIFEST))["version"]
    parse_version(version)
    if mode == "enqueue":
        sha = os.environ["GITHUB_SHA"]
        if latest(version) and state(sha) == (None, None):
            mark(sha, "queued", os.environ["DIGEST"])
        return
    entry = candidate(version, os.environ.get("RESUME_VERSION", "") if mode == "check" else "")
    if mode == "check":
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as output:
            print("waiting=" + str(bool(entry)).lower(), file=output)
        return
    if mode != "poll" or not entry:
        return
    client = webstore.store_client(os.environ["CWS_PUBLISHER_ID"], os.environ["CWS_EXTENSION_ID"],
                                   os.environ["CWS_TOKEN"])
    message = poll(version, entry, client)
    print(message)
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as summary:
        print(message, file=summary)


if __name__ == "__main__":
    main(sys.argv[1])
