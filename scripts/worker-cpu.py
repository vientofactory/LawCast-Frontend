"""Read real process CPU counters; elapsed network waits do not advance them."""
import ctypes
import json
import platform
import struct
import sys
from pathlib import Path

pid = int(sys.argv[1])
if pid <= 0:
    raise ValueError('Expected a positive runtime PID')
if platform.system() == 'Darwin':
    lib = ctypes.CDLL('/usr/lib/libproc.dylib', use_errno=True)
    lib.proc_pid_rusage.argtypes = [ctypes.c_int, ctypes.c_int, ctypes.c_void_p]
    buffer = ctypes.create_string_buffer(1024)
    if lib.proc_pid_rusage(pid, 2, ctypes.byref(buffer)) != 0:
        raise OSError(ctypes.get_errno(), 'proc_pid_rusage failed')
    user, system = struct.unpack_from('=QQ', buffer.raw, 16)
    class Timebase(ctypes.Structure):
        _fields_ = [('numer', ctypes.c_uint32), ('denom', ctypes.c_uint32)]
    timebase = Timebase()
    system_lib = ctypes.CDLL('/usr/lib/libSystem.B.dylib')
    if system_lib.mach_timebase_info(ctypes.byref(timebase)) != 0 or not timebase.denom:
        raise RuntimeError('Mach timebase unavailable')
    ns = (user + system) * timebase.numer // timebase.denom
    source = 'Darwin proc_pid_rusage user+system converted from Mach ticks to nanoseconds'
elif platform.system() == 'Linux':
    ns = sum(int(p.read_text().split()[0]) for p in Path(f'/proc/{pid}/task').glob('*/schedstat'))
    if ns <= 0:
        raise RuntimeError('Per-thread Linux schedstat CPU counters unavailable')
    source = 'Linux per-thread schedstat runtime nanoseconds'
else:
    raise RuntimeError('CPU benchmark requires Linux or macOS process CPU counters')
print(json.dumps({'cpuNs': ns, 'source': source}))
