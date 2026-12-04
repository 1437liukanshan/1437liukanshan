import hashlib
from pathlib import Path
import shutil
import subprocess
import sys
import zipfile

ws = Path.cwd()
repo = ws / 'outputs/classroom'
out = Path.home() / 'Documents/Codex/教室项目交接'
project = out / 'classroom'
archive = out / 'classroom-完整源码.zip'
bundle = ws / 'work/classroom-history-for-handoff.bundle'

def git(folder, *args):
    return subprocess.check_output(['git', '-C', str(folder), *map(str, args)])

def digest(file):
    return hashlib.sha256(file.read_bytes()).digest()

def source_paths():
    paths = git(repo,'ls-files','-z','--cached','--others','--exclude-standard').decode('utf-8').split('\0')
    return [Path(s) for s in paths if s]

def copy(source, target):
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(source,target)

if sys.argv[1]=='stage':
    project.mkdir(parents=True,exist_ok=False)
    git(repo,'bundle','create',bundle,'--all')
    git(project,'init','-b','feature/classroom')
    git(project,'bundle','unbundle',bundle)
    for line in git(repo,'for-each-ref','--format=%(objectname) %(refname)','refs/heads','refs/tags').decode().splitlines():
        obj,ref=line.split()
        git(project,'update-ref',ref,obj)
    git(project,'read-tree','HEAD')
    extra=project/'交接补充'
    for name in ['character-reference','zip-reference','previous-classroom-cast']:
        shutil.copytree(ws/'work'/name,extra/name)
    for pattern in ['*.py','*.mjs','*.ps1','marching-table.json']:
        for f in (ws/'work').glob(pattern):
            copy(f,extra/'历史工具'/f.name)
    for name in ['exec-02d499e6-9560-4af0-b77c-8c5bc4381b92.png','exec-0603b3df-06ce-45e7-bf5a-c33a3a1239b2.png','exec-ba523c54-3078-4d18-82b0-382071b5cd06.png']:
        copy(Path.home()/'.codex/generated_images/01a20dfd-bf0f-7131-a161-cf053d145406'/name, extra/'环境原画'/name)
    copy(Path.home()/'.codex/attachments/28db63e0-c406-414f-b92a-b3a211b48ce9/已粘贴的文本.txt',extra/'最初开发需求.txt')

for p in source_paths():
    copy(repo/p,project/p)
    assert digest(repo/p)==digest(project/p), p
shutil.copytree(repo/'dist',project/'dist',dirs_exist_ok=True)
assert git(repo,'rev-parse','HEAD')==git(project,'rev-parse','HEAD')
assert not git(project,'remote').strip()
git(project,'fsck','--full')
print('source files verified',len(source_paths()),'commits',git(project,'rev-list','--count','HEAD').decode().strip())
if sys.argv[1]=='zip':
    assert not archive.exists()
    files=[p for p in project.rglob('*') if p.is_file()]
    with zipfile.ZipFile(archive,'x',zipfile.ZIP_DEFLATED,compresslevel=4,allowZip64=True) as z:
        for p in files:
            z.write(p, p.relative_to(out).as_posix())
    with zipfile.ZipFile(archive) as z:
        assert z.testzip() is None and len(z.namelist())==len(files)
        z.extractall(ws/'work/peer-handoff-verification')
    restored=ws/'work/peer-handoff-verification/classroom'
    for p in files:
        assert digest(p)==digest(restored/p.relative_to(project)),p
    print('archive files verified',len(files),'bytes',archive.stat().st_size)
