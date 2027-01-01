"""Self-contained, explicitly run Colab exports for the structure-only Boltz CLI.

The notebook carries the selected inference inputs only. No sessions, credentials,
reference coordinates, assistant state or mounted folders travel with it.
"""
import base64
import hashlib
import json
import math
from pathlib import Path
import re
import stat
import zipfile
import zlib


ENGINE = '2.16.2'
MAX_CIF = 8_000_000
MAX_MANIFEST = 65_536
CLI = Path(__file__).with_name('studio_boltz_cli.py')


def _check(condition, message='The Boltz result does not match this export.'):
    if not condition:
        raise ValueError(message)


def _encoded(data):
    return json.dumps(data, sort_keys=True, allow_nan=False, separators=(',', ':')).encode('ascii')


def _sha(raw):
    return hashlib.sha256(raw).hexdigest()


def _bundle(inputs, arms, seed, samples):
    _check(type(seed) is int and 1 <= seed <= 2147483647 and type(samples) is int and 1 <= samples <= 5,
           'Invalid Boltz seed or sample count.')
    _check(type(inputs) is dict and 1 <= len(inputs) <= 8 and
           all(type(stem) is str and re.fullmatch('(?:[0-9][A-Z0-9]{3}|docking|complex)', stem) and
               type(raw) is bytes and 0 < len(raw) <= 128_000 and b'\0' not in raw
               for stem, raw in inputs.items()), 'Invalid Boltz target names or inputs.')
    _check(type(arms) in (tuple, list) and 1 <= len(arms) <= 2 and
           all(a in ('plain', 'potentials') for a in arms) and len(set(arms)) == len(arms),
           'Choose plain, potentials or both without repeats.')
    cli = CLI.read_bytes().replace(b'\r\n', b'\n')
    request = dict(version=1, engine='boltz-community==' + ENGINE, accelerator='gpu',
                   cli=_sha(cli), inputs={k:_sha(v) for k,v in sorted(inputs.items())},
                   seed=seed, samples=samples, arms=list(arms), chosen='model_0')
    return request, cli


_INTRO = """# Peptide Studio · Boltz-2 on a Colab GPU

This notebook contains the selected protein and ligand inputs in encoded form.
Anyone with this notebook can recover them. Upload it only if you may share
those inputs with Google Colab. No patient charts or experimental poses are needed.

Choose **Runtime → Change runtime type → GPU**, then run the cells in order.
GPU access depends on availability. The runtime downloads the model and molecule
cache on first use. Allow space for several gigabytes of weights and extracted files.
The notebook uses single-sequence inputs, with no external MSA service.

Results stay on this runtime until you download **boltz-results.zip**.
Import the original ZIP in Peptide Studio for local evaluation. Do not rename
files inside it. Treat files from other people as untrusted. Checksums verify
consistency and do not authenticate the sender.
"""

_SETUP = """import shutil, subprocess, sys
if sys.version_info < (3, 11):
    raise RuntimeError("Choose a Python 3.11 or later runtime.")
if not shutil.which("nvidia-smi") or subprocess.run(["nvidia-smi", "-L"]).returncode:
    raise RuntimeError("Choose a GPU runtime.")
subprocess.run([sys.executable, "-m", "pip", "install", "--quiet", "boltz-community==2.16.2"], check=True)
subprocess.run([sys.executable, "-c",
                "import torch; assert torch.cuda.is_available(), 'Select a compatible GPU runtime'; print(torch.__version__, torch.cuda.get_device_name(0))"], check=True)
"""

_RUN = """import base64, hashlib, json, math, os, subprocess, sys, tempfile, zipfile
from pathlib import Path

def sha(raw):
    return hashlib.sha256(raw).hexdigest()

def check(test, message):
    if not test:
        raise ValueError(message)

def read_model(folder, stem):
    matches = list(folder.rglob(stem + "_model_*.cif"))
    check(len(matches) == request["samples"], "Missing or extra models")
    files = {path.name: path for path in matches}
    scores = []
    for i in range(request["samples"]):
        name = f"{stem}_model_{i}"
        path = files[name + ".cif"]
        score = json.loads(path.with_name("confidence_" + name + ".json").read_bytes())["confidence_score"]
        check(type(score) in (float, int) and math.isfinite(score) and 0 <= score <= 1,
              "Invalid model confidence")
        scores.append(score)
    check(scores == sorted(scores, reverse=True), "Models are not in confidence order")
    raw = files[stem + "_model_0.cif"].read_bytes()
    check(0 < len(raw) <= 8000000 and raw.lstrip().startswith(b"data_") and b"_atom_site." in raw and b"\\0" not in raw,
          "Invalid top-confidence mmCIF")
    return raw, scores

def write_entry(archive, name, raw):
    # Fixed ZIP timestamps and order make repeat packaging reproducible.
    info = zipfile.ZipInfo(name)
    info.external_attr = 0o100600 << 16
    archive.writestr(info, raw, compress_type=zipfile.ZIP_DEFLATED)

def run():
    from importlib.metadata import version
    check("boltz-community==" + version("boltz-community") == request["engine"], "Check the installed version")
    directory = Path(tempfile.mkdtemp(prefix="peptide-boltz-"))
    runner = directory / "studio_boltz_cli.py"
    check(sha(cli) == request["cli"], "Runner checksum changed")
    runner.write_bytes(cli)
    manifest = {"request": request, "results": {}}
    tmp = directory / "working.zip"
    with zipfile.ZipFile(tmp, "w") as z:
        for stem in sorted(request["inputs"]):
            raw = data[stem]
            check(sha(raw) == request["inputs"][stem], "Input checksum changed")
            source = directory / (stem + ".yaml")
            source.write_bytes(raw)
            for arm in request["arms"]:
                print("Predicting", stem, arm, flush=True)
                folder = directory / stem / arm
                folder.mkdir(parents=True)
                cmd = [sys.executable, str(runner), str(source), str(folder),
                       "--accelerator", "gpu", "--seed", str(request["seed"]), "--samples", str(request["samples"])]
                if arm == "potentials":
                    cmd.append("--potentials")
                subprocess.run(cmd, check=True)
                top, scores = read_model(folder, stem)
                name = stem + "/" + arm + "/model_0.cif"
                manifest["results"][name] = {"sha256": sha(top), "scores": scores}
                write_entry(z, name, top)
        write_entry(z, "manifest.json", json.dumps(manifest, allow_nan=False, separators=(",", ":"), sort_keys=True).encode("ascii"))
    result = directory / "boltz-results.zip"
    os.replace(tmp, result)
    print("Ready for local evaluation.", result)
    return result

result_path = run()
"""

_DOWNLOAD = """from google.colab import files
files.download(str(result_path))
"""


def export(out, inputs, arms, seed, samples):
    """Create a notebook offline. Execution requires an explicit Colab upload."""
    request, cli = _bundle(inputs, arms, seed, samples)
    encode = lambda x: base64.b64encode(x).decode('ascii')
    payload = _encoded(dict(request=request, cli=encode(cli),
                            data={k:encode(v) for k,v in inputs.items()}))
    values = ('import base64, json\n'
              'bundle = json.loads(base64.b64decode("' + encode(payload) + '"))\n'
              'request = bundle["request"]\n'
              'cli = base64.b64decode(bundle["cli"])\n'
              'data = {k:base64.b64decode(v) for k,v in bundle["data"].items()}\n'
              'result_path = None\n')
    cells = [dict(cell_type='markdown', metadata={}, source=_INTRO.splitlines(True))]
    for text in (_SETUP, values+_RUN, _DOWNLOAD):
        cells.append(dict(cell_type='code', metadata={}, outputs=[], execution_count=None,
                          source=text.splitlines(True)))
    notebook = dict(nbformat=4, nbformat_minor=0, cells=cells,
                    metadata=dict(accelerator='GPU', kernelspec=dict(
                        display_name='Python 3', language='python', name='python3')))
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    path = out/'boltz.ipynb'
    with path.open('xb') as f:
        f.write(_encoded(notebook))
    return path


def _unpack(z, request):
    expected = {f'{stem}/{arm}/model_0.cif':(stem, arm)
                for stem in request['inputs'] for arm in request['arms']}
    required = set(expected) | {'manifest.json'}
    _check(len(z.infolist()) == len(required) and set(z.namelist()) == required,
           'The ZIP contains extra entries, duplicates or missing models.')
    for info in z.infolist():
        mode = stat.S_IFMT(info.external_attr >> 16)
        _check(info.orig_filename == info.filename and mode in (0, stat.S_IFREG)
               and not info.flag_bits & 1 and info.compress_type in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED)
               and 0 < info.file_size <= (MAX_MANIFEST if info.filename=='manifest.json' else MAX_CIF),
               'Invalid ZIP member size or type.')
    raw = z.read('manifest.json')
    manifest = json.loads(raw)
    _check(type(manifest) is dict and set(manifest) == {'request','results'} and raw == _encoded(manifest)
           and _encoded(manifest['request']) == _encoded(request), 'Runner, inputs or inference settings differ.')
    records = manifest['results']
    _check(type(records) is dict and set(records) == set(expected))
    models = {}
    for name, key in sorted(expected.items()):
        record = records[name]
        _check(type(record) is dict and set(record) == {'scores','sha256'})
        scores = record['scores']
        _check(type(scores) is list and len(scores) == request['samples']
               and all(type(x) in (float, int) and math.isfinite(x) and 0 <= x <= 1 for x in scores)
               and scores == sorted(scores, reverse=True), 'Invalid model confidence order or sample count.')
        blob = z.read(name)
        _check(_sha(blob) == record['sha256'] and b'\0' not in blob and
               blob.lstrip().startswith(b'data_') and b'_atom_site.' in blob, 'Invalid predicted model or digest.')
        models[key] = blob
    return models


def load(path, inputs, arms, seed, samples):
    """Check exact request identity and read only bounded top-ranked mmCIF data.

    Caller must still verify chain identity, ligand mapping and coordinates using
    the corresponding local panel or production docking evaluator.
    """
    request, _ = _bundle(inputs, arms, seed, samples)
    path = Path(path)
    limit = MAX_CIF * len(inputs) * len(arms) + 2*MAX_MANIFEST
    _check(not path.is_symlink() and path.is_file() and 0 < path.stat().st_size <= limit,
           'Select the original Colab results ZIP.')
    try:
        with zipfile.ZipFile(path, 'r') as z:
            return _unpack(z, request)
    except (zipfile.BadZipFile, OSError, RuntimeError, RecursionError, OverflowError, EOFError, zlib.error) as exc:
        raise ValueError('Failed to read the original Colab results ZIP.') from exc
