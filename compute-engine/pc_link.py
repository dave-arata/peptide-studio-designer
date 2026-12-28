"""Common SSH channel and atomic file operations."""
import os, time, base64, io, shlex
from pathlib import Path
SSH=Path.home()/".ssh"

def commit(path, data):
    tmp = path.with_suffix(path.suffix + ".partial")
    tmp.write_bytes(data)
    # A Windows reader may briefly hold the previous file open.
    for delay in (.01,.025,.05,.1,.2,.4,.8,None):
        try:
            os.replace(tmp, path)
            return
        except PermissionError:
            if delay is None:
                raise
            time.sleep(delay)


class PC:
    def close(self):
        self.client.close()

    def powershell(self, script, timeout=300):
        if self.node == "ubuntu":
            raise ValueError("Use shell for the Ubuntu worker")
        script = ("$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';"
                  "[Console]::OutputEncoding=[Text.Encoding]::UTF8;" + script)
        encoded = base64.b64encode(script.encode("utf-16le")).decode()
        return self._command("powershell.exe -NoProfile -NonInteractive -EncodedCommand " + encoded,timeout)

    def shell(self, script, timeout=300):
        if self.node != "ubuntu":
            raise ValueError("Expected an Ubuntu worker")
        return self._command("bash -euo pipefail -c " + shlex.quote("umask 077\n"+script),timeout)

    def _command(self, command, timeout):
        channel = self.client.get_transport().open_session(timeout=20)
        channel.set_combine_stderr(True)
        channel.settimeout(timeout)
        channel.exec_command(command)
        channel.shutdown_write()
        out = channel.makefile("rb").read().decode("utf-8", "replace")
        code = channel.recv_exit_status()
        if code:
            raise RuntimeError(f"PC process exited {code}: {out[-3000:]}")
        return out.strip()

    def mkdir(self, rel):
        path = self.root
        for item in [""] + rel.strip("/").split("/"):
            if item:
                path += "/" + item
            try:
                self.sftp.stat(path)
            except FileNotFoundError:
                self.sftp.mkdir(path)

    def put(self, path, rel):
        self.sftp.put(str(path), self.root+"/"+rel, confirm=True)

    def read(self, rel):
        buf = io.BytesIO()
        self.sftp.getfo(self.root+"/"+rel, buf, max_concurrent_prefetch_requests=32)
        return buf.getvalue()
