"""Build local Floky helpers. No consumer registration or Web Store requests."""
import argparse
import hashlib
import io
import json
import os
import shutil
from pathlib import Path
import subprocess
import tarfile
import tempfile
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parents[1]
MCP = ROOT / "mcp"
NODE = "v24.22.3"
TARGETS = {
    "win32-x64": ("Windows-x64", "win-x64.zip", "e612af99f626ab415ea225af6bce5c971feb448cb5cae250bb1c3fa50c5f7d9f"),
    "darwin-arm64": ("Mac-Apple-Silicon", "darwin-arm64.tar.gz", "ff6e17d4874b76d272212b908cc020d6e815fba5a6c7eaaa06add725840307fd"),
    "darwin-x64": ("Mac-Intel", "darwin-x64.tar.gz", "977614af0504c81045e7fd85596dbca0e5f951b96681516dadafedcca8c447f7"),
}


def runtime(asset, digest):
    path = ROOT / "node_modules" / ".cache" / f"node-{NODE}-{asset}"
    path.parent.mkdir(parents=True, exist_ok=True)
    if not path.exists():
        with urllib.request.urlopen(f"https://nodejs.org/dist/{NODE}/{path.name}", timeout=120) as response:
            content = response.read()
        if hashlib.sha256(content).hexdigest() != digest:
            raise ValueError("Node archive digest mismatch")
        path.write_bytes(content)
    if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
        raise ValueError(f"Unexpected Node archive at {path}")
    if path.suffix == ".zip":
        with zipfile.ZipFile(path) as z:
            return z.read(path.stem + "/node.exe"), z.read(path.stem + "/LICENSE")
    with tarfile.open(path) as tar:
        prefix = path.name.removesuffix(".tar.gz")
        return tar.extractfile(prefix + "/bin/node").read(), tar.extractfile(prefix + "/LICENSE").read()


def sdk_files(target, dependencies):
    sdk = MCP / "sdk"
    for filename in ("host.mjs", "instance.mjs", "session.mjs", "project.mjs", "log.mjs", "draft.mjs", "package.json", "package-lock.json"):
        yield filename, sdk / filename
    os_name, cpu = target.split("-")
    suffix = target + ("-msvc" if os_name == "win32" else "")
    required = {"@parcel/watcher-" + target, "@napi-rs/keyring-" + suffix,
                "@swc/core-" + suffix, "@rollup/rollup-" + suffix}
    lock = json.loads((sdk / "package-lock.json").read_text(encoding="utf8"))
    for key, spec in sorted(lock["packages"].items()):
        if not key or spec.get("dev"):
            continue
        if os_name not in spec.get("os", [os_name]) or cpu not in spec.get("cpu", [cpu]):
            continue
        folder = dependencies / key
        if not folder.resolve().is_relative_to(dependencies.resolve()) or folder.is_symlink():
            raise ValueError("Invalid SDK package path")
        if not folder.is_dir():
            if spec.get("optional"):
                continue
            raise ValueError("Missing SDK dependency: " + key)
        if json.loads((folder / "package.json").read_text(encoding="utf8"))["version"] != spec["version"]:
            raise ValueError("SDK dependency mismatch: " + key)
        for file in sorted(folder.rglob("*")):
            rel = file.relative_to(folder)
            if "node_modules" in rel.parts or file.is_symlink() or not file.is_file() or file.name == ".DS_Store":
                continue
            # Windows tar can reject UTF-8 fixture names on non-UTF-8 systems.
            if rel.parts[0] in ("test", "tests", "__tests__"):
                continue
            if os_name == "win32" and not rel.as_posix().isascii():
                raise ValueError("Unsupported Windows archive path: " + ascii(str(rel)))
            if file.name in (".npmrc", ".env", "credentials.enc"):
                raise ValueError("Unexpected SDK file " + str(rel))
            if file.suffix == ".node":
                required.discard(key.removeprefix("node_modules/"))
            yield key + "/" + rel.as_posix(), file
    if required:
        raise ValueError(f"Missing native modules for {target}: {sorted(required)}")


def bundle_sdk(z, target, dependencies):
    # Stream one tar member into the ZIP. Explorer never has to create the deep SDK tree.
    info = zipfile.ZipInfo("Floky-Helper/sdk.tar")
    info.compress_type = zipfile.ZIP_DEFLATED
    info.create_system = 3
    info.external_attr = 0o100644 << 16
    with z.open(info, "w") as output, tarfile.open(fileobj=output, mode="w|") as tar:
        for name, file in sdk_files(target, dependencies):
            data = file.read_bytes()
            entry = tarfile.TarInfo("sdk/" + name)
            entry.size = len(data)
            entry.mode = 0o755 if file.stat().st_mode & 0o111 else 0o644
            tar.addfile(entry, io.BytesIO(data))


def windows_hosts(binaries=None):
    # FlokyCodex.exe also runs under the FlokySdk.exe name. An older QA
    # binary can launch Codex for an SDK request, even with current JS files.
    sources = {"FlokyBridge.exe": "Bridge.cs", "FlokyCodex.exe": "CodexHost.cs"}
    if binaries is not None:
        files = {name: (binaries / name).read_bytes() for name in sources}
    else:
        if os.name != "nt":
            raise ValueError("Build Windows hosts on Windows or provide --binaries")
        compiler = Path(os.environ["WINDIR"]) / "Microsoft.NET" / "Framework64" / "v4.0.30319" / "csc.exe"
        with tempfile.TemporaryDirectory() as temp:
            files = {}
            for name, source in sources.items():
                target = Path(temp) / name
                subprocess.run([str(compiler), "/nologo", "/target:exe", "/optimize+",
                                "/out:" + str(target), str(MCP / source)], check=True)
                files[name] = target.read_bytes()
    if "FlokySdk.exe".encode("utf-16-le") not in files["FlokyCodex.exe"]:
        raise ValueError("Host lacks SDK dispatch. Rebuild CodexHost.cs before packaging.")
    if "FlokyCli.exe".encode("utf-16-le") not in files["FlokyCodex.exe"]:
        raise ValueError("Host lacks CLI dispatch. Rebuild CodexHost.cs before packaging.")
    return files


def package(target, dependencies, binaries, sdk_dependencies):
    label, asset, digest = TARGETS[target]
    windows = target == "win32-x64"
    hosts = windows_hosts(binaries) if windows else {}
    node, license_text = runtime(asset, digest)
    out = ROOT / "dist" / ("Floky-Helper-" + label + ".zip")
    out.parent.mkdir(exist_ok=True)
    pending = out.with_suffix(".zip.tmp")
    with zipfile.ZipFile(pending, "w") as z:
        def add(name, data, executable=False):
            info = zipfile.ZipInfo("Floky-Helper/" + name)
            info.create_system = 3
            info.external_attr = (0o100755 if executable else 0o100644) << 16
            z.writestr(info, data, zipfile.ZIP_DEFLATED, compresslevel=5)

        add("platform.txt", target)
        add("runtime/node.exe" if windows else "runtime/node", node, True)
        add("runtime/LICENSE", license_text)
        add("setup.mjs", (MCP / "setup.mjs").read_bytes())
        add("app/verification-contract.js", (ROOT / "extension" / "verification-contract.js").read_bytes())
        add("app/LICENSE", (ROOT / "LICENSE").read_bytes())
        add("app/NODE-LICENSE", license_text)
        add("README.txt", (MCP / "INSTALL.txt").read_bytes())
        for name in ["agent-host.mjs", "codex.mjs", "cli-host.mjs", "cli.mjs",
                     "server.mjs", "tools.mjs", "package.json", "package-lock.json"]:
            add("app/" + name, (MCP / name).read_bytes())
        if windows:
            for name, binary in hosts.items():
                add("app/" + name, binary, True)
            add("Install.cmd", '@echo off\r\nchcp 65001 >nul\r\n"%~dp0runtime\\node.exe" "%~dp0setup.mjs"\r\npause\r\n')
        else:
            add("app/mac-bridge.mjs", (MCP / "mac-bridge.mjs").read_bytes())
            add("Install.command", '#!/bin/sh\ncd -P "$(dirname "$0")" || exit 1\nexec ./runtime/node ./setup.mjs\n', True)
        # Only dependencies pinned in the production lock. Never include
        # developer machine configs, registry manifests or credentials.
        lock = json.loads((MCP / "package-lock.json").read_text(encoding="utf8"))
        for key, spec in sorted(lock["packages"].items()):
            if not key or spec.get("dev"):
                continue
            folder = dependencies / key
            meta = json.loads((folder / "package.json").read_text(encoding="utf8"))
            if spec["version"] != meta["version"]:
                raise ValueError(f"Dependency version mismatch for {key}")
            for file in sorted(folder.rglob("*")):
                rel = file.relative_to(folder)
                if file.is_symlink() or not file.is_file() or "node_modules" in rel.parts:
                    continue
                if file.suffix in (".js", ".cjs", ".mjs", ".json") or file.name.upper().startswith(("LICENSE", "NOTICE", "COPYING")):
                    add("app/" + key + "/" + rel.as_posix(), file.read_bytes())
        bundle_sdk(z, target, sdk_dependencies)
    pending.replace(out)
    checksum = hashlib.sha256(out.read_bytes()).hexdigest()
    out.with_suffix(".zip.sha256").write_bytes(f"{checksum}  {out.name}\n".encode("ascii"))
    # Unpacked Chrome extensions can only download files under their own root.
    if not os.environ.get("CI"):
        local = ROOT / "extension" / "dist"
        local.mkdir(exist_ok=True)
        for artifact in (out, out.with_suffix(".zip.sha256")):
            shutil.copyfile(artifact, local / artifact.name)
    print(out.name, out.stat().st_size, checksum)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--target", choices=TARGETS)
    parser.add_argument("--sdk-dependencies", type=Path, help="Directory containing target-specific SDK node_modules")
    parser.add_argument("--dependencies", type=Path, default=MCP)
    parser.add_argument("--binaries", type=Path, help="Prebuilt Windows hosts. Defaults to compiling current sources.")
    args = parser.parse_args()
    for os_target in [args.target] if args.target else TARGETS:
        staged = MCP / "build" / ("sdk-" + os_target)
        sdk = args.sdk_dependencies or (staged if (staged / "node_modules").exists() else MCP / "sdk")
        package(os_target, args.dependencies, args.binaries, sdk)
