"""Download public structural annotations and reference XML for offline evaluation only.
Requires requests, pyarrow. Writes into a caller-specified scratch directory.
"""
import argparse
import io
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pyarrow.parquet as parquet
import requests

SKETCH = 'cb54efdc1563551b1d456f7a5ffbb0879815dd52'
MIWG = '4d7d9ffd33387613bf865d791c84c0c67ced03a3'
HF = 'https://huggingface.co/datasets/ServiceNow/BigDocs-Sketch2Flow/resolve/' + SKETCH + '/data/'
REPO = 'bpmn-miwg/bpmn-miwg-test-suite'


class RemoteParquet(io.RawIOBase):
    """Random-access, range-only reader. Do not fall back to fetching entire images."""
    def __init__(self, url):
        self.url = url
        self.pos = 0
        self.session = requests.Session()
        with self.session.get(url, headers={'Range': 'bytes=-8'}, stream=True, timeout=40) as response:
            if response.status_code != 206 or response.content[-4:] != b'PAR1':
                raise ValueError('expected a parquet range')
            self.size = int(response.headers['content-range'].split('/')[-1])

    def close(self):
        self.session.close()
        super().close()

    def seekable(self):
        return True

    def readable(self):
        return True

    def tell(self):
        return self.pos

    def seek(self, offset, whence=0):
        self.pos = [0, self.pos, self.size][whence] + offset
        return self.pos

    def read(self, size=-1):
        end = self.size if size < 0 else min(self.size, self.pos + size)
        if end <= self.pos:
            return b''
        if end - self.pos > 32*1024*1024:
            raise ValueError('unexpected range size')
        span = f'{self.pos}-{end-1}'
        with self.session.get(self.url, headers={'Range': 'bytes='+span}, stream=True, timeout=60) as response:
            if response.status_code != 206 or response.headers.get('content-range') != f'bytes {span}/{self.size}':
                raise ValueError(f'unexpected range for {span}: {response.status_code}')
            data = response.content
        if len(data) != end-self.pos:
            raise ValueError('incomplete range')
        self.pos = end
        return data


def fetch_sketch(dest, split, i, count):
    name = f'{split}-{i:05}-of-{count:05}'
    out = dest / (name + '.jsonl')
    if out.exists():
        return
    tmp = out.with_suffix('.tmp')
    with RemoteParquet(HF + name + '.parquet') as reader, tmp.open('w', encoding='utf8') as stream:
        source = parquet.ParquetFile(reader)
        for batch in source.iter_batches(columns=['identifier','annotations','source','task'], use_threads=False):
            for row in batch.to_pylist():
                stream.write(json.dumps(row, ensure_ascii=False)+'\n')
        print(name, source.metadata.num_rows, flush=True)
    tmp.replace(out)


def fetch_bpmn(dest):
    url = f'https://api.github.com/repos/{REPO}/contents/Reference?ref={MIWG}'
    response = requests.get(url, timeout=30)
    response.raise_for_status()
    for entry in response.json():
        name = entry['name']
        if Path(name).name != name or not name.endswith('.bpmn'):
            continue
        out = dest / name
        if not out.exists():
            response = requests.get(f'https://raw.githubusercontent.com/{REPO}/{MIWG}/Reference/{name}', timeout=40)
            response.raise_for_status()
            if len(response.content) != entry['size']:
                raise ValueError('unexpected size')
            out.write_bytes(response.content)
    print('BPMN references', len(list(dest.glob('*.bpmn'))), flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('directory', type=Path)
    args = parser.parse_args()
    dest = args.directory
    dest.mkdir(parents=True, exist_ok=True)
    version_file = dest/'versions.json'
    versions = {'sketch': SKETCH, 'miwg': MIWG}
    if version_file.exists():
        if json.loads(version_file.read_text()) != versions:
            raise ValueError('use an empty directory for this revision')
    elif any(dest.iterdir()):
        raise ValueError('expected an empty scratch directory')
    else:
        version_file.write_text(json.dumps(versions))
    with ThreadPoolExecutor(max_workers=4) as pool:
        jobs = [pool.submit(fetch_sketch, dest, split, i, count)
                for split, count in [('train',5),('val',1)] for i in range(count)]
        jobs.append(pool.submit(fetch_bpmn, dest))
        for job in jobs:
            job.result()
