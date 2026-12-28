"""Read desktop inactivity from the interactive session, never from SSH stdin."""
import os, json, re, platform, subprocess, sys, shutil
from pathlib import Path


def windows_idle():
    import ctypes as c
    from ctypes import wintypes as w
    api=c.WinDLL('wtsapi32',use_last_error=True)
    class Session(c.Structure):
        _fields_=[('number',w.DWORD),('station',w.LPWSTR),('state',w.DWORD)]
    class Info(c.Structure):
        _fields_=[('state',w.DWORD),('id',w.DWORD),('counts',w.DWORD*6),
                  ('station',w.WCHAR*32),('domain',w.WCHAR*17),('user',w.WCHAR*21),
                  ('connect',c.c_int64),('disconnect',c.c_int64),('last',c.c_int64),
                  ('logon',c.c_int64),('now',c.c_int64)]
    entries=c.POINTER(Session)()
    count=w.DWORD()
    if not api.WTSEnumerateSessionsW(None,0,1,c.byref(entries),c.byref(count)):
        return None
    durations=[]
    try:
        for i in range(count.value):
            item=entries[i]
            if item.state!=0 or item.number==0:
                continue
            info=c.POINTER(Info)()
            size=w.DWORD()
            if not api.WTSQuerySessionInformationW(None,item.number,24,c.byref(info),c.byref(size)):
                return None
            try:
                if size.value<c.sizeof(Info):
                    return None
                row=info.contents
                if not 0<row.last<=row.now or row.id!=item.number:
                    return None
                durations.append(int((row.now-row.last)/10_000_000))
            finally:
                api.WTSFreeMemory(info)
    finally:
        api.WTSFreeMemory(entries)
    return min(durations,default=None)


def linux_idle():
    d='/run/user/'+str(os.getuid())
    data=subprocess.check_output(['gdbus','call','--session','--dest','org.gnome.Mutter.IdleMonitor',
         '--object-path','/org/gnome/Mutter/IdleMonitor/Core','--method','org.gnome.Mutter.IdleMonitor.GetIdletime'],
        env=dict(os.environ,XDG_RUNTIME_DIR=d,DBUS_SESSION_BUS_ADDRESS='unix:path='+d+'/bus'),
        text=True,timeout=4,stderr=subprocess.DEVNULL)
    return int(re.search(r'uint64\s+(\d+)',data).group(1))//1000


def idle():
    try:
        return windows_idle() if os.name=='nt' else linux_idle()
    except Exception:
        return None


def probe(light=False):
    result={'idle':idle()}
    if light:
        return result
    import importlib.metadata as metadata
    import importlib.util
    try:
        version=metadata.version('openmm')
    except metadata.PackageNotFoundError:
        version=''
    card=subprocess.check_output(['nvidia-smi','-i','0','--query-gpu=name,memory.total,memory.free',
             '--format=csv,noheader,nounits'],text=True,timeout=8,stderr=subprocess.DEVNULL).strip().split(',')
    disk=shutil.disk_usage(Path.home()).free//1024**2
    ready=version=='8.6.1' and bool(importlib.util.find_spec('numpy')) and disk>=6144
    result.update(name=platform.node(),os='Windows' if os.name=='nt' else 'Linux',gpu=card[0].strip(),
                  memory=int(card[1]),freeMemory=int(card[2]),disk=disk,available=ready,
                  message='Connected' if ready else 'OpenMM 8.6.1, NumPy and 6 GiB free are required.')
    return result
