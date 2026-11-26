#!/usr/bin/env python3
"""Static file server for the game. Tells browsers not to cache, so edits always load.

  python3 serve.py                  # port 8000, reachable from other devices on the network
  python3 serve.py 8080             # another port
  python3 serve.py 8000 127.0.0.1   # this machine only
  python3 serve.py --dev            # live reload: the game reloads itself when a file changes
"""
import argparse, http.server, os, socket, subprocess, sys, threading, time

ROOT = os.path.dirname(os.path.abspath(__file__))


# ---------------- live reload (dev mode) ----------------
WATCH = ['index.html', 'js', 'css', 'audio/voice/manifest.json']
DEV = {'on': False, 'version': 0, 'kind': 'reload'}
RELOAD_SNIPPET = b"""<script>
// dev live reload: CSS changes swap in place, anything else reloads and drops you back into the game
(() => {
  const es = new EventSource('/__livereload');
  es.onmessage = (e) => {
    if (e.data === 'css') {
      document.querySelectorAll('link[rel=stylesheet]').forEach((l) => { if (l.href.includes('/css/')) { const u = new URL(l.href); u.searchParams.set('v', Date.now()); l.href = u; } });
    } else if (e.data === 'reload') {
      try { sessionStorage.setItem('goldmeadow_dev_resume', '1'); } catch (err) { /* ignore */ }
      location.reload();
    }
  };
})();
</script>
"""


def snapshot():
    out = {}
    for w in WATCH:
        p = os.path.join(ROOT, w)
        if os.path.isfile(p):
            out[w] = os.path.getmtime(p)
        elif os.path.isdir(p):
            for d, _, files in os.walk(p):
                for f in files:
                    fp = os.path.join(d, f)
                    out[os.path.relpath(fp, ROOT)] = os.path.getmtime(fp)
    return out


def watcher():
    last = snapshot()
    while True:
        time.sleep(0.4)
        now = snapshot()
        changed = [f for f in set(now) | set(last) if now.get(f) != last.get(f)]
        if changed:
            time.sleep(0.15)  # let editors finish writing
            now = snapshot()
            DEV['kind'] = 'css' if all(f.endswith('.css') for f in changed) else 'reload'
            DEV['version'] += 1
            print(f'  changed: {", ".join(sorted(changed)[:4])}{" ..." if len(changed) > 4 else ""} -> {DEV["kind"]}', flush=True)
        last = now


class NoCache(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache, must-revalidate')
        super().end_headers()

    def log_message(self, fmt, *args):
        if not DEV['on']:
            super().log_message(fmt, *args)

    def do_GET(self):
        path = self.path.split('?')[0]
        if DEV['on'] and path == '/__livereload':
            return self.event_stream()
        if DEV['on'] and path in ('/', '/index.html'):
            html = open(os.path.join(ROOT, 'index.html'), 'rb').read().replace(b'</body>', RELOAD_SNIPPET + b'</body>')
            self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.send_header('Content-Length', str(len(html)))
            self.end_headers()
            self.wfile.write(html)
            return
        return super().do_GET()

    def event_stream(self):
        self.send_response(200)
        self.send_header('Content-Type', 'text/event-stream')
        self.end_headers()
        seen = DEV['version']
        try:
            self.wfile.write(b'data: hello\n\n'); self.wfile.flush()
            while True:
                time.sleep(0.25)
                if DEV['version'] != seen:
                    seen = DEV['version']
                    self.wfile.write(f'data: {DEV["kind"]}\n\n'.encode()); self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, OSError):
            pass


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
    ap.add_argument('--dev', action='store_true', help='live reload when files change')
    a = ap.parse_args()
    if a.dev:
        DEV['on'] = True
        threading.Thread(target=watcher, daemon=True).start()

    http.server.ThreadingHTTPServer.daemon_threads = True
    server = http.server.ThreadingHTTPServer((a.host, a.port), NoCache)
    sys.stdout.reconfigure(line_buffering=True)  # show the addresses even when output is piped
    print('Goldmeadow Vale is running:')
    print(f'  this computer:  http://localhost:{a.port}')
    if a.host in ('0.0.0.0', ''):
        for ip in lan_addresses():
            print(f'  on the network: http://{ip}:{a.port}')
    if a.dev:
        print('  live reload is on: edits to js/, css/ and index.html reload the game automatically.')
    print('Press Ctrl+C to stop.')
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\nStopped.')


if __name__ == '__main__':
    main()
