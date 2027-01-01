"""Build local source artifacts from a completed Windows manifest. Never include a live profile."""
import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import stat
import zipfile

HERE=Path(__file__).resolve().parents[1]
BASE=HERE.parent
VERSION=json.loads((HERE/'package.json').read_bytes())['version']
NAME='Peptide-Studio-'+VERSION
IGNORED={'__pycache__','.git','.pytest_cache','.mypy_cache','node_modules','runs','bin','.venv','.dockenv','preview','dist','outputs'}
SRC={'.py','.js','.cjs','.mjs','.ps1','.cs','.xaml','.html','.css','.ico','.md','.json','.txt'}
EXTRA={'.csv','.pscampaign','.mol','.pdb','.sdf','.gz','.yaml','.psplan','.pspanel','.psaudit','.psplugin','.smi','.sh'}
PRIVATE=re.compile(rb'(?i)(?:[a-z]:[\\/]+users[\\/]+'+re.escape(Path.home().name.encode())+
                   rb'[\\/]|[a-z0-9._-]+@[\w.-]+\.edu\b|192\.168\.\d{1,3}\.\d+\b|-----BEGIN [A-Z ]*PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9]{30,255})')
def sha(binary):
    return hashlib.sha256(binary).hexdigest()

def list_files(tree,dirs):
    for item in tree.iterdir():
        if item.is_file() and (item.name in ('LICENSE','.gitignore','.gitattributes') or item.suffix in SRC|{'.pdb','.sdf'}):
            yield item
    for sub in dirs:
        where=tree/sub
        if not where.is_dir():raise ValueError(sub)
        for item in where.rglob('*'):
            if item.is_file() and not IGNORED.intersection(item.relative_to(tree).parts):
                if item.name in ('.gitignore','.gitattributes','LICENSE') or item.suffix in SRC|EXTRA:
                    yield item

def source(root):
    source={p.relative_to(BASE).as_posix():p for p in list_files(HERE,[
        'setup','compute-engine','examples','cpu-study','independent-study','pose-transfer','external-study',
        'template-study','test-fixtures'])}
    public=BASE/'scheduler-public'
    for p in list_files(public,['benchmarks','boltz-study','comparison-study','context-study','cpu-study','examples',
          'flex-study','geometry-study','molecule-examples','pocket-study','recovery-study','site-sensitivity',
          'state-study','structure-study','template-study']):
        source[p.relative_to(BASE).as_posix()]=p
    manifest=root/(NAME+'-Setup.exe.manifest.tsv')
    for line in manifest.read_text(encoding='ascii').splitlines():
        digest,_,relative=line.split('\t')
        assert '..' not in PurePosixPath(relative).parts and not PurePosixPath(relative).is_absolute()
        if relative.startswith('resources/app/node_modules/'):continue
        if relative.startswith('resources/app/'):relative=relative[len('resources/app/'):]
        elif relative.startswith('resources/compute-kit/'):relative=relative[len('resources/compute-kit/'):]
        else:continue
        p=HERE/relative
        if sha(p.read_bytes())!=digest:raise ValueError('File changed since build: '+relative)
        source[p.relative_to(BASE).as_posix()]=p
    return source

def write(root):
    files=source(root)
    bad=[]
    for key,p in files.items():
        if p.resolve()!=p or getattr(p.lstat(),'st_file_attributes',0)&stat.FILE_ATTRIBUTE_REPARSE_POINT:
            raise ValueError('Linked path '+key)
        if not key.isascii() or IGNORED.intersection(p.relative_to(BASE).parts):
            raise ValueError('Unexpected source item '+key)
        if p.suffix not in {'.png','.ico','.gz'} and PRIVATE.search(p.read_bytes()):bad.append(key)
    if bad:raise RuntimeError('Review possible local identifiers in '+', '.join(bad))
    out=root/(NAME+'-Source.zip')
    records=[]
    with zipfile.ZipFile(out.with_suffix('.partial'),'w') as archive:
        for key,path in sorted(files.items()):
            data=path.read_bytes()
            entry=zipfile.ZipInfo(key,(2000,1,1,0,0,0))
            entry.create_system=0
            archive.writestr(entry,data,compress_type=zipfile.ZIP_DEFLATED,compresslevel=4)
            records.append(sha(data)+'  '+key)
    with zipfile.ZipFile(out.with_suffix('.partial')) as archive:
        if set(archive.namelist())!=set(files):raise RuntimeError('Source list mismatch')
        for r in records:
            expected,key=r.split('  ',1)
            if sha(archive.read(key))!=expected:raise RuntimeError('Mismatch on '+key)
    out.with_suffix('.partial').replace(out)
    (root/(out.name+'.files.sha256')).write_text('\n'.join(records)+'\n',encoding='ascii',newline='\n')
    (root/(out.name+'.sha256')).write_text(sha(out.read_bytes())+'  '+out.name+'\n',encoding='ascii',newline='\n')
    print('Checked',len(files),'files in',out.name,sha(out.read_bytes()))

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out',type=Path,default=BASE/'outputs'/NAME)
    write(parser.parse_args().out.resolve())
