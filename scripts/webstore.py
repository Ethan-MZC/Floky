"""Submit a tested GitHub release to an existing Chrome Web Store item."""

import json
import os
import re
import time
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from zipfile import ZipFile

from release import MANIFEST, ROOT, parse_version, read


def store_client(publisher, extension, token):
    if not re.fullmatch(r"[A-Za-z0-9_-]+", publisher) or not re.fullmatch(r"[a-p]{32}", extension) or not token:
        raise ValueError("Configure the store publisher, extension ID and Google identity")
    item = f"publishers/{publisher}/items/{extension}"

    def call(method, body=None):
        upload = method == "upload"
        prefix = "/upload" if upload else ""
        url = f"https://chromewebstore.googleapis.com{prefix}/v2/{item}:{method}"
        headers = {"Authorization": f"Bearer {token}"}
        if body is not None:
            headers["Content-Type"] = "application/zip" if upload else "application/json"
        try:
            with urlopen(Request(url, data=body, headers=headers), timeout=60) as response:
                result = json.load(response)
        except HTTPError as error:
            raise RuntimeError(f"Web Store {method} returned HTTP {error.code}. Check the dashboard before retrying.") from None
        if result.get("name") != item:
            raise RuntimeError(f"Unexpected Web Store item in {method} response")
        return result

    return call


class Waiting(RuntimeError):
    """Another revision is still being reviewed or awaiting publication."""


class Blocked(RuntimeError):
    """Publishing requires operator intervention."""


def preflight(status, version):
    target = parse_version(version)
    for key in ("submittedItemRevisionStatus", "publishedItemRevisionStatus"):
        revision = status.get(key)
        if revision is None:
            continue
        state = revision["state"]
        versions = [parse_version(c["crxVersion"], chrome=True) for c in revision.get("distributionChannels", [])]
        if versions and max(versions) > target:
            raise Blocked("A newer version already exists in the Web Store")
        if target in versions and state in ("PUBLISHED", "PENDING_REVIEW", "STAGED"):
            return state
        if key == "submittedItemRevisionStatus":
            if state in ("PENDING_REVIEW", "STAGED"):
                raise Waiting(f"Existing submission is {state}. Waiting for publication.")
            raise Blocked(f"Existing submission is {state}. Inspect it before releasing {version}.")
        elif not versions or state != "PUBLISHED":
            raise Blocked("Cannot confirm the current published version")
    if status.get("lastAsyncUploadState") in ("IN_PROGRESS", "UPLOAD_IN_PROGRESS"):
        raise Waiting("A Web Store upload is already in progress")
    return None


def submit_state(call, version, archive, pause=time.sleep, before_upload=lambda: None):
    with ZipFile(archive) as package:
        if json.loads(package.read("manifest.json"))["version"] != version:
            raise ValueError("Web Store archive does not match the manifest")
    existing = preflight(call("fetchStatus"), version)
    if existing:
        return existing, True
    before_upload()
    upload = call("upload", archive.read_bytes())
    state = upload["uploadState"]
    if state == "SUCCEEDED" and upload.get("crxVersion") != version:
        raise RuntimeError("Unexpected uploaded version")
    for _ in range(30):
        if state not in ("IN_PROGRESS", "UPLOAD_IN_PROGRESS"):
            break
        pause(5)
        status = call("fetchStatus")
        state = status.get("lastAsyncUploadState")
        if state == "SUCCEEDED":
            existing = preflight(status, version)
            if existing:
                return existing, True
    if state != "SUCCEEDED":
        raise RuntimeError(f"Upload not confirmed ({state}). No publish request sent.")
    result = call("publish", b'{"publishType":"DEFAULT_PUBLISH"}')
    if result["state"] not in ("PENDING_REVIEW", "PUBLISHED", "STAGED"):
        raise RuntimeError(f"Unexpected submission state {result['state']}")
    return result["state"], False


def submit(call, version, archive, pause=time.sleep):
    state, skipped = submit_state(call, version, archive, pause)
    return f"{'Skipped duplicate' if skipped else 'Chrome Web Store'} {version} ({state})"


if __name__ == "__main__":
    version = json.loads(read(ROOT / MANIFEST))["version"]
    client = store_client(os.environ["CWS_PUBLISHER_ID"], os.environ["CWS_EXTENSION_ID"], os.environ["CWS_TOKEN"])
    message = submit(client, version, ROOT / "dist" / f"Floky-{version}.zip")
    print(message)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as summary:
            print(message, file=summary)
