"""Project MIWG reference XML to the control-flow subset of Flow IR.
Never run expressions or follow links. No labels, diagrams, conditions or scripts in output.
"""
import json
import sys
from pathlib import Path
from xml.etree import ElementTree as ET

NS = '{http://www.omg.org/spec/BPMN/20100524/MODEL}'
KINDS = {
    'exclusiveGateway': 'decision', 'parallelGateway': 'parallel',
    'inclusiveGateway': 'inclusive', 'complexGateway': 'complex',
    'eventBasedGateway': 'eventChoice', 'callActivity': 'subflow',
    'subProcess': 'scope', 'transaction': 'scope', 'adHocSubProcess': 'scope',
    'startEvent': 'start', 'endEvent': 'end', 'boundaryEvent': 'boundary',
    'intermediateCatchEvent': 'wait', 'intermediateThrowEvent': 'emit',
}


def project(path):
    raw = path.read_bytes()
    if len(raw) > 8_000_000 or b'<!DOCTYPE' in raw or b'<!ENTITY' in raw:
        raise ValueError('unexpected XML')
    root = ET.fromstring(raw)
    nodes, edges = [], []
    missing = 0

    def scope(container, parent):
        nonlocal missing
        index = {}
        for elem in container:
            if not elem.tag.startswith(NS):
                continue
            tag = elem.tag[len(NS):]
            kind = 'action' if tag.lower().endswith('task') else KINDS.get(tag)
            if not kind:
                continue
            key = elem.get('id')
            if not key or key in index:
                raise ValueError('invalid BPMN node ID')
            node = {'id': str(len(nodes)+1), 'type': kind, 'parentId': parent}
            nodes.append(node)
            index[key] = node['id']
            if kind == 'scope':
                scope(elem, node['id'])
        for flow in container.findall(NS+'sequenceFlow'):
            src, dst = index.get(flow.get('sourceRef')), index.get(flow.get('targetRef'))
            if not src or not dst:
                missing += 1
                continue
            edges.append({'from': src, 'to': dst, 'kind': 'sequence'})

    for process in root.findall(NS+'process'):
        scope(process, None)
    return dict(nodes=nodes, edges=edges, dependencies=[], partial=True, unresolved=missing)


if __name__ == '__main__':
    for file in sorted(Path(sys.argv[1]).glob('*.bpmn')):
        print(json.dumps(project(file)))
