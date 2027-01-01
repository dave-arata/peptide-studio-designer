"""Process-level resource observations for one local evaluation arm."""
import json
import os
from pathlib import Path
import sys
import time


def peak_bytes():
    if os.name == 'nt':
        import ctypes as c
        from ctypes import wintypes as w
        class Counters(c.Structure):
            _fields_ = [('cb',w.DWORD),('faults',w.DWORD),('peak',c.c_size_t),('remaining',c.c_size_t*7)]
        data = Counters()
        data.cb = c.sizeof(data)
        handle = c.windll.kernel32.GetCurrentProcess
        handle.restype = w.HANDLE
        query = c.windll.psapi.GetProcessMemoryInfo
        query.argtypes = [w.HANDLE,c.POINTER(Counters),w.DWORD]
        query.restype = w.BOOL
        return int(data.peak) if query(handle(),c.byref(data),data.cb) else None
    import resource
    return int(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss)*(1 if sys.platform=='darwin' else 1024)


def main():
    import studio_boltz_cli as cli
    output=Path(sys.argv[2]).with_suffix('.profile.json')
    start=time.monotonic()
    success=False
    try:
        cli.main()
        success=True
    finally:
        report=dict(seconds=round(time.monotonic()-start,4),peakRSSBytes=None,cudaAllocatedBytes=None,completed=success)
        try:
            report['peakRSSBytes']=peak_bytes()
        except (ImportError, OSError, AttributeError, ValueError):
            pass
        torch=sys.modules.get('torch')
        try:
            if torch and torch.cuda.is_initialized():
                report['cudaAllocatedBytes']=int(torch.cuda.max_memory_allocated())
        except (RuntimeError, OSError, AttributeError):
            pass
        output.write_text(json.dumps(report,allow_nan=False),encoding='utf8')


if __name__=='__main__':
    main()
