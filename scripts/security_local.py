"""Run the offline Security Check suite against temporary synthetic packages.

Requires Node, Playwright and Chromium already installed. FK_PLAYWRIGHT and
FK_BROWSER may point to an existing local module and executable.
"""

import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

import enterprise


ROOT = enterprise.ROOT
ENDPOINT = "/api/x_floky/security_check/security"
EXAMPLES = [
    {"environment": "A", "origin": "https://studio.corp.example", "endpoint": ENDPOINT},
    {"environment": "B", "origin": "https://example.service-now.com", "endpoint": ENDPOINT},
]


def build_example(root, instances):
    # Stage the allowlist only. Never point enterprise.package at the checkout.
    inputs = {"LICENSE", enterprise.MANIFEST} | {"extension/" + name for name in enterprise.FILES}
    for name in sorted(inputs):
        source = ROOT / name
        if source.resolve() != source or not source.is_file():
            raise ValueError(f"Missing or linked build input: {name}")
        target = root / name
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, target)
    config = root / "instances.json"
    config.write_text(json.dumps({"instances": instances}), encoding="utf-8")
    enterprise.package(root, config)
    return str(root / "dist")


def local_browser(node, env):
    # Prefer explicit overrides, then the project's or Node runtime's local install.
    if not env.get("FK_PLAYWRIGHT"):
        for base in (ROOT, node.parent, node.parent.parent):
            module = base / "node_modules/playwright"
            if (module / "package.json").is_file():
                env["FK_PLAYWRIGHT"] = str(module)
                break
    cache = ROOT / "node_modules/.cache/ms-playwright"
    if cache.is_dir():
        env.setdefault("PLAYWRIGHT_BROWSERS_PATH", str(cache))
    if not env.get("FK_BROWSER"):
        # Resolve the matching full Chromium binary without installing or launching it.
        lookup = "require(process.env.FK_PLAYWRIGHT || 'playwright').chromium.executablePath()"
        env["FK_BROWSER"] = subprocess.run(
            [node, "-p", lookup], cwd=ROOT, env=env, check=True, shell=False,
            stdout=subprocess.PIPE, encoding="utf-8",
        ).stdout.strip()
    if not Path(env["FK_BROWSER"]).is_file():
        raise ValueError("Set FK_BROWSER to an installed Chromium executable")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--offline-pair", nargs=2, metavar=("USER_JSON", "REVIEWER_JSON"),
                        help="Also replay two local, de-identified Security Check responses")
    options = parser.parse_args()
    pair = []
    for name in options.offline_pair or []:
        if name.startswith(("//", "\\\\")):
            raise ValueError("The response pair must be local")
        path = Path(name).absolute()
        if path.suffix.lower() != ".json" or path.is_symlink() or not path.is_file():
            raise ValueError("Expected two local .json files")
        pair.append(str(path))
    executable = shutil.which("node")
    if not executable:
        raise ValueError("Node is required on PATH")
    node = Path(executable).resolve()
    tests = sorted(p.relative_to(ROOT).as_posix() for p in (ROOT / "tests").glob("security-*.test.cjs"))
    if not tests:
        raise ValueError("No Security Check unit tests found")
    tests.extend(sorted(p.relative_to(ROOT).as_posix() for p in (ROOT / "tests").glob("blockchain-*.test.cjs")))
    if enterprise.EXAMPLE.resolve() != enterprise.EXAMPLE or enterprise.load_config(enterprise.EXAMPLE) != {"instances": EXAMPLES}:
        raise ValueError("Only the synthetic A/B example is permitted")

    with TemporaryDirectory(prefix="floky-security-") as tmp:
        work = Path(tmp).resolve()
        print("Building temporary A/B and B-only examples", flush=True)
        combined = build_example(work / "combined", EXAMPLES)
        replay = build_example(work / "replay", EXAMPLES[1:])
        env = os.environ.copy()
        for name in ("FK_CAPTURE", "FK_LOCALE", "FK_PDI_BUILD"):
            env.pop(name, None)
        env.update(FK_SECURITY_DIST=combined, FK_PYTHON=sys.executable,
                   PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD="1", PYTHONDONTWRITEBYTECODE="1")

        def run(label, *args, **overrides):
            print(f"\nRunning {label}", flush=True)
            subprocess.run(args, cwd=ROOT, env={**env, **overrides}, shell=False, check=True)

        run("Node security tests", node, "--test", *tests)
        run("Python tests", sys.executable, "-m", "unittest", "discover", "-s", "scripts", "-p", "test_*.py")
        local_browser(node, env)
        run("ZIP boundary checks", node, "tests/security-boundary.cjs")
        for locale in ("ko", "en"):
            run(f"Studio ({locale})", node, "tests/security-studio.cjs", FK_LOCALE=locale)
        run("Lookup checks", node, "tests/security-lookup.cjs")
        run("Synthetic B replay", node, "tests/security-pdi-replay.cjs", "--synthetic", FK_SECURITY_DIST=replay)
        run("Synthetic OVH analysis and role replay", node, "tests/security-pdi-replay.cjs",
            "--synthetic-ovh", FK_SECURITY_DIST=replay)
        run("Synthetic subflow return and role replay", node, "tests/security-pdi-replay.cjs",
            "--synthetic-return", FK_SECURITY_DIST=replay)
        run("Custom Action Script and role replay", node, "tests/security-pdi-replay.cjs",
            "--synthetic-action", FK_SECURITY_DIST=replay)
        run("Data Pill lookup and role replay", node, "tests/security-pdi-replay.cjs",
            "--synthetic-pill", FK_SECURITY_DIST=replay)
        run("Local DLP and conditional Script replay", node, "tests/security-pdi-replay.cjs",
            "--synthetic-dlp", FK_SECURITY_DIST=replay)
        for scenario in ("treasury", "fork", "release"):
            run(f"Blockchain role replay ({scenario})", node, "tests/security-pdi-replay.cjs",
                f"--blockchain={scenario}", FK_SECURITY_DIST=replay)
        run("Blockchain field settings", node, "tests/blockchain-dashboard.cjs")
        run("Sensitive field settings layout", node, "tests/security-fields-layout.cjs")
        if pair:
            run("Offline role comparison", node, "tests/security-pdi-replay.cjs", "--check-pair", *pair)
            run("Offline role replay", node, "tests/security-pdi-replay.cjs", *pair, FK_SECURITY_DIST=replay)
    print("\nPASS offline Security Check suite")


if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError as error:
        sys.exit(error.returncode)
    except (OSError, ValueError) as error:
        sys.exit(str(error))
