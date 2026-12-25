"""Контур 0.4.0. Автономная установка проверок STEP, без запуска CAD."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
LOCK = ROOT / 'releases/geometry-cp312-win64.lock'
VERSION = '0.4.0'
LOCAL = Path.home() / 'AppData/Local'


def digest(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def environment():
    suffix = hashlib.sha256(LOCK.read_bytes().replace(b'\r\n', b'\n')).hexdigest()[:12]
    return Path(os.environ.get('KONTUR_VENV', LOCAL / 'Kontur' / ('cq-' + VERSION + '-' + suffix))).resolve()


def dependencies():
    packages = {}
    for line in LOCK.read_text('utf8').splitlines():
        name, version, checksum = re.fullmatch(r'([\w.-]+)==([\w.+-]+) --hash=sha256:([a-f0-9]{64})', line).groups()
        packages[checksum] = (name, version)
    return packages


def python_in_env():
    return environment() / 'Scripts/python.exe'


def run(cmd):
    p = subprocess.run(cmd, capture_output=True, encoding='utf8', errors='replace', timeout=240)
    if p.returncode:
        raise RuntimeError((p.stderr or p.stdout or str(p.returncode)).strip()[-600:])
    return p.stdout


def check_environment():
    exe = python_in_env()
    if not exe.is_file():
        raise FileNotFoundError(f'Нет {exe}. Выполните setup.')
    script = """import sys,json,importlib.metadata as m
names=json.loads(sys.argv[1])
print(json.dumps([sys.prefix,sys.version.split()[0],{n:m.version(n) for n in names}]))"""
    expected = dict(dependencies().values())
    path, version, installed = json.loads(run([exe, '-I', '-B', '-c', script, json.dumps(list(expected))]))
    if Path(path).resolve() != environment() or not version.startswith('3.12.'):
        raise ValueError(f'Чужая среда или версия Python {version}')
    errors = [k for k in expected if installed[k] != expected[k]]
    if errors:
        raise ValueError('Несовпадение пакетов: ' + ', '.join(errors))
    run([exe, '-I', '-B', '-m', 'pip', '--isolated', 'check'])
    try:
        run([exe, '-I', '-B', '-c', 'import cadquery; from OCP.gp import gp_Pnt; gp_Pnt(0,0,0)'])
    except RuntimeError as err:
        raise RuntimeError('CadQuery/OCP не загружается. Для ошибки длины пути задайте короткий '
                           'KONTUR_VENV и повторите setup. '+str(err).splitlines()[-1]) from err
    return f'Python {version}, {len(installed)} пакетов, pip check OK'


def cached_wheels(dest, folder):
    missing = dependencies()
    # Read only wheels matching the full digest, never extract untrusted archive paths.
    for file in folder.rglob('*.body'):
        if not file.is_file() or file.stat().st_size < 1024:
            continue
        key = digest(file)
        if key not in missing:
            continue
        name, version = missing.pop(key)
        with zipfile.ZipFile(file) as z:
            meta, = (n for n in z.namelist() if n.endswith('.dist-info/WHEEL'))
            tags = re.findall(r'^Tag: ([\w.-]+)', z.read(meta).decode(), re.M)
        tag = next(t for t in tags if t.startswith(('py3-', 'cp3')))
        wheel = f"{name.replace('-', '_')}-{version}-{tag}.whl"
        shutil.copyfile(file, dest / wheel)
        if not missing:
            return
    raise FileNotFoundError('Нет в кэше: ' + ', '.join(n for n,v in missing.values()) +
                            '. Укажите --wheels с архивами или --download для доступа к индексу pip.')


def setup(args):
    if sys.version_info[:2] != (3,12) or sys.platform != 'win32' or platform.machine() != 'AMD64' or sys.maxsize < 2**32:
        raise ValueError('Для зафиксированных колёс требуется Python 3.12 x64 под Windows.')
    target = environment()
    if target.exists():
        print('Проверка без переустановки:', target)
        print(check_environment())
        return
    with tempfile.TemporaryDirectory(prefix='kontur04-') as name:
        tmp = Path(name)
        options = ['--require-hashes', '--only-binary=:all:', '-r', LOCK]
        if not args.download:
            if not args.wheels:
                cached_wheels(tmp, args.cache)
            options += ['--no-index', '--find-links', (args.wheels or tmp).resolve()]
        # Resolve and verify every wheel before creating the environment.
        run([sys.executable,'-I','-B','-m','pip','--isolated','--disable-pip-version-check',
             'download','-q','--dest',tmp/'verified',*options])
        target.mkdir(parents=True, exist_ok=False)
        run([sys.executable, '-I', '-B', '-m', 'venv', target])
        run([python_in_env(), '-I', '-B', '-m', 'pip','--isolated','--disable-pip-version-check',
             'install','-q','--no-index','--find-links',tmp/'verified','--no-compile',
             '--only-binary=:all:','--require-hashes','-r',LOCK])
    print('Создана отдельная среда:', target)
    print(check_environment())


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command',required=True)
    init = commands.add_parser('setup')
    sources = init.add_mutually_exclusive_group()
    sources.add_argument('--cache',type=Path,default=LOCAL/'pip/Cache/http-v2')
    sources.add_argument('--wheels',type=Path)
    sources.add_argument('--download',action='store_true')
    commands.add_parser('python').add_argument('--check',action='store_true')
    args=parser.parse_args()
    try:
        if args.command=='setup':
            setup(args)
        else:
            if args.check:
                check_environment()
            print(python_in_env())
    except Exception as e:
        sys.exit(f'Контур: {e}')
