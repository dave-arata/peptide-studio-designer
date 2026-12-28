"""Run only in a single interactive Windows session. Report elapsed seconds only."""
import ctypes as c
import os
from pathlib import Path
import sys


class Session(c.Structure):
    _fields_=[('number',c.c_uint32),('station',c.c_wchar_p),('state',c.c_uint32)]


class Input(c.Structure):
    _fields_=[('size',c.c_uint32),('tick',c.c_uint32)]


def measure():
    kernel=c.windll.kernel32
    api=c.windll.wtsapi32
    mine=c.c_uint32()
    if not kernel.ProcessIdToSessionId(os.getpid(),c.byref(mine)) or mine.value==0:
        return None
    sessions=c.POINTER(Session)()
    count=c.c_uint32()
    if not api.WTSEnumerateSessionsW(None,0,1,c.byref(sessions),c.byref(count)):
        return None
    try:
        active=[sessions[i].number for i in range(count.value)
                if sessions[i].number and sessions[i].state==0]
        if active!=[mine.value]:
            return None
    finally:
        api.WTSFreeMemory(sessions)
    info=Input(c.sizeof(Input),0)
    if not c.windll.user32.GetLastInputInfo(c.byref(info)):
        return None
    return ((kernel.GetTickCount()-info.tick)&0xffffffff)//1000


if __name__=='__main__':
    value=measure()
    Path(__file__).with_suffix('.txt').write_text(str(value),encoding='ascii')
