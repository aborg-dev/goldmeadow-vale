#!/usr/bin/env python3
"""Static file server for the game that tells the browser not to cache, so edits always load."""
import http.server, sys

class NoCache(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache, must-revalidate')
        super().end_headers()

port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
bind = sys.argv[2] if len(sys.argv) > 2 else '127.0.0.1'
print(f'Goldmeadow Vale running at http://localhost:{port}')
http.server.ThreadingHTTPServer((bind, port), NoCache).serve_forever()
