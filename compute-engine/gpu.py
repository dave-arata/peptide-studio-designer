"""Load bundled CUDA libraries before importing OpenMM on Windows."""
import os
import sys
from pathlib import Path

if sys.platform == "win32":
    nvidia = Path(sys.prefix) / "Lib/site-packages/nvidia"
    folders = sorted({x.parent for x in nvidia.glob("*/bin/*.dll")})
    handles = [os.add_dll_directory(str(x)) for x in folders]
    os.environ["PATH"] = os.pathsep.join([*map(str, folders), os.environ["PATH"]])
os.environ.setdefault("OPENMM_CPU_THREADS", "2")
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")

import openmm as mm

properties = {"Precision": "mixed", "DeviceIndex": "0", "UseBlockingSync": "true"}
