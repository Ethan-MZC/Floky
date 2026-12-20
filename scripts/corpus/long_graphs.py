"""Read pinned public workflows as data. Export only anonymous, connected graphs.
Usage: python3 scripts/corpus/long_graphs.py SCRATCH [--fetch]
"""
import argparse
from collections import defaultdict, Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import json

N8N = "e6e95fddd673924d090c2cf09c5cc137014cf89c"
WF = "f7e508e313b48062c8ee7dc3ff5f818f18be0150"


def download(url, path):
    if path.exists():
        return
    import requests
    r = requests.get(url, timeout=60)
    r.raise_for_status()
    path.write_bytes(r.content)


def wf_inputs(folder, fetch):
    tree = folder / "WfInstances.json"
    if fetch:
        download(f"https://api.github.com/repos/wfcommons/WfInstances/git/trees/{WF}?recursive=1", tree)
    manifest = json.loads(tree.read_bytes())
    if manifest["sha"] != WF or manifest["truncated"]:
        raise ValueError("unexpected tree")
    # Sample across families within a bounded download budget, before measuring graphs.
    families = defaultdict(list)
    for item in manifest["tree"]:
        name = item["path"]
        if name.endswith(".json") and 50000 <= item["size"] <= 1000000:
            families[tuple(name.split("/")[:2])].append((item["size"], name))
    files = []
    for group in families.values():
        group.sort()
        files.extend(sorted({group[len(group)//2], group[-1]}))

    def get_one(pair):
        size, name = pair
        dest = folder / (WF + "-" + name.replace("/", "_"))
        if fetch:
            download(f"https://raw.githubusercontent.com/wfcommons/WfInstances/{WF}/{name}", dest)
        if dest.stat().st_size != size:
            raise ValueError("unexpected instance size")
        return dest

    with ThreadPoolExecutor(max_workers=4) as pool:
        return list(pool.map(get_one, files))


def n8n(data):
    roles = {"if": "if", "switch": "decision", "wait": "wait", "executeWorkflow": "subflow",
             "splitInBatches": "loop", "merge": "merge"}
    nodes = {}
    names = set()
    for n in data["nodes"]:
        if n["name"] in names:
            raise ValueError("duplicate key")
        names.add(n["name"])
        if n.get("disabled") or n["type"] == "n8n-nodes-base.stickyNote":
            continue
        nodes[n["name"]] = roles.get(n["type"].removeprefix("n8n-nodes-base."), "action")
    # Main outputs only. Tool wiring is not a control transition.
    edges = set()
    for src, ports in data.get("connections", {}).items():
        if src not in names:
            raise ValueError("dangling source")
        if src in nodes:
            for port in ports.get("main", []) or []:
                for link in port or []:
                    if link["node"] not in names:
                        raise ValueError("dangling destination")
                    if link["node"] in nodes and link.get("type") == "main":
                        edges.add((src, link["node"]))
    return nodes, edges


def wf_instance(data):
    workflow = data["workflow"]
    tasks = workflow.get("specification", workflow)["tasks"]
    nodes = {t["id"]: "action" for t in tasks}
    if len(nodes) != len(tasks):
        raise ValueError("duplicate task id")
    edges = {(p, t["id"]) for t in tasks for p in t["parents"]}
    if any(src not in nodes for src, _ in edges):
        raise ValueError("dangling task")
    return nodes, edges


def largest(nodes, edges, source):
    # Weak connectivity excludes inflated counts from independent examples in one file.
    adjacency = {n: set() for n in nodes}
    for a, b in edges:
        adjacency[a].add(b)
        adjacency[b].add(a)
    visited, best = set(), set()
    for seed in nodes:
        if seed in visited:
            continue
        component, stack = {seed}, [seed]
        while stack:
            new = adjacency[stack.pop()] - component
            component.update(new)
            stack.extend(new)
        visited.update(component)
        if len(component) > len(best):
            best = component
    rank = {n: i for i, n in enumerate(n for n in nodes if n in best)}
    return dict(source=source, roles=[nodes[n] for n in rank],
                links=sorted((rank[a], rank[b]) for a, b in edges if a in best))


def main(folder, fetch):
    folder.mkdir(exist_ok=True, parents=True)
    archive = folder / "n8n.jsonl"
    if fetch:
        download(f"https://huggingface.co/datasets/arkelai/n8n-workflows-v2-4k/resolve/{N8N}/dataset.jsonl", archive)
    files = wf_inputs(folder, fetch)
    results, stats = [], Counter()
    with archive.open(encoding="utf8") as source:
        for line in source:
            try:
                graph = n8n(json.loads(json.loads(line)["answer"]))
            except (ValueError, TypeError, KeyError, AttributeError):
                stats["excluded"] += 1
                continue
            results.append(largest(*graph, "n8n"))
    if len(results) + stats["excluded"] != 4327:
        raise ValueError("incomplete n8n dataset")
    for file in files:
        results.append(largest(*wf_instance(json.loads(file.read_bytes())), "wf"))
    with (folder/"graphs.jsonl").open("w") as out:
        for g in results:
            stats[g["source"]] += 1
            if len(g["roles"]) >= 40:
                stats[g["source"]+"Long"] += 1
            out.write(json.dumps(g)+"\n")
    (folder/"long-versions.json").write_text(json.dumps(dict(n8n=N8N, wf=WF, excluded=stats["excluded"])))
    print(stats)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("directory", type=Path)
    parser.add_argument("--fetch", action="store_true")
    args = parser.parse_args()
    main(args.directory, args.fetch)
