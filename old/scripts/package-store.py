"""Build the upload ZIP from the runtime allowlist without a GitHub release."""
from pathlib import Path
import json
import re
import subprocess
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
manifest = json.loads((root / 'manifest.json').read_text(encoding='utf-8'))
version = manifest['version']
if manifest['manifest_version'] != 3 or not re.fullmatch(r'\d+\.\d+\.\d+', version):
    raise ValueError('Expected Manifest V3 and a three-part version')

files = set("""
manifest.json LICENSE
worker.js storage-keys.js shortcuts.js subflow-reader.js
designs.js panel-style.js diagram-icons.js diagram.js panel-bridge.js appearance.js editor.js
sidepanel.html sidepanel.js sidepanel.css diagram-viewport.js diagram-explorer.js
diagram.css sidebar-workspace.js sidebar-workspace.css
fonts/README.md fonts/OFL.txt fonts/ibm-plex-mono-OFL.txt fonts/inter-OFL.txt
fonts/jetbrains-mono-OFL.txt fonts/outfit-OFL.txt fonts/source-serif-4-OFL.txt
""".split())
files.update(manifest['icons'].values())
for group in manifest['web_accessible_resources']:
    files.update(group['resources'])
for locale in ('en', 'ko'):
    path = f'_locales/{locale}/messages.json'
    messages = json.loads((root / path).read_text(encoding='utf-8'))
    for key in re.findall(r'__MSG_(\w+?)__', json.dumps(manifest)):
        if not messages[key]['message'].strip():
            raise ValueError(f'Empty message in {locale}: {key}')
    if len(messages['description']['message']) > 132:
        raise ValueError(f'Description too long in {locale}')
    files.add(path)

payload = {}
for name in sorted(files):
    path = root / name
    if (Path(name).is_absolute() or '..' in Path(name).parts or path.is_symlink()
            or not path.resolve().is_relative_to(root)):
        raise ValueError(name)
    if name.endswith('.js'):
        subprocess.run(['node', '--check', str(path)], check=True)
    payload[name] = path.read_bytes()

required = {manifest['background']['service_worker']}
for name, data in payload.items():
    if name.endswith(('.js', '.html', '.css')):
        required.update(re.findall(r"""['"]([\w./-]+\.(?:js|html|css|png|ttf|woff2))(?:\?[^'"]*)?['"]""", data.decode()))
missing = {name for name in required if name not in files and 'fonts/' + name not in files}
if missing:
    raise ValueError(f'Missing runtime files: {sorted(missing)}')

out = root / 'dist' / f'Floky-{version}.zip'
out.parent.mkdir(exist_ok=True)
with ZipFile(out, 'w') as archive:
    for name, data in payload.items():
        info = ZipInfo(name)
        info.external_attr = 0o100644 << 16
        archive.writestr(info, data, compress_type=ZIP_DEFLATED, compresslevel=9)
with ZipFile(out) as archive:
    if archive.testzip() or set(archive.namelist()) != files:
        raise ValueError('Invalid archive')
print(f'{out} ({len(files)} files, {out.stat().st_size:,} bytes)')
