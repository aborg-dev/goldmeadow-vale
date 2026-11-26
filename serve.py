#!/usr/bin/env python3
"""Static file server for the game. Tells browsers not to cache, so edits always load.

  python3 serve.py                  # port 8000, reachable from other devices on the network
  python3 serve.py 8080             # another port
  python3 serve.py 8000 127.0.0.1   # this machine only
"""
import argparse, http.server, os, socket, subprocess, sys

ROOT = os.path.dirname(os.path.abspath(__file__))


class NoCache(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache, must-revalidate')
        super().end_headers()


def lan_addresses():
    """IPv4 addresses other devices can use (skips loopback and container bridges)."""
    out = []
    try:
        lines = subprocess.run(['ip', '-4', '-o', 'addr', 'show', 'scope', 'global'], capture_output=True, text=True, timeout=2).stdout
        for line in lines.splitlines():
            parts = line.split()
            dev, addr = parts[1], parts[3].split('/')[0]
            if not dev.startswith(('docker', 'br-', 'veth', 'virbr')):
                out.append(addr)
    except (OSError, subprocess.SubprocessError, IndexError):
        pass
    if not out:  # portable fallback: the address used for outbound traffic
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
                s.connect(('192.0.2.1', 9))
                out.append(s.getsockname()[0])
        except OSError:
            pass
    return out


def main():
    ap = argparse.ArgumentParser(description='Serve Goldmeadow Vale.')
    ap.add_argument('port', nargs='?', type=int, default=8000)
    ap.add_argument('host', nargs='?', default='0.0.0.0', help='0.0.0.0 = whole network (default), 127.0.0.1 = this machine only')
    a = ap.parse_args()

    server = http.server.ThreadingHTTPServer((a.host, a.port), NoCache)
    sys.stdout.reconfigure(line_buffering=True)  # show the addresses even when output is piped
    print('Goldmeadow Vale is running:')
    print(f'  this computer:  http://localhost:{a.port}')
    if a.host in ('0.0.0.0', ''):
        for ip in lan_addresses():
            print(f'  on the network: http://{ip}:{a.port}')
    print('Press Ctrl+C to stop.')
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\nStopped.')


if __name__ == '__main__':
    main()
