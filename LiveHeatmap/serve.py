#!/usr/bin/env python3
"""Run the self-authored native game, expose real gcov line counters locally."""
import argparse
import json
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
import shutil
import subprocess
import tempfile
import time
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
SOURCE = (ROOT / 'game.c').read_text()


class Session:
    def __init__(self, folder):
        self.folder = Path(folder)
        shutil.copyfile(ROOT / 'game.c', self.folder / 'game.c')
        subprocess.run(['gcc', '-O0', '-g', '--coverage', 'game.c', '-o', 'game'],
                       cwd=folder, check=True)
        self.proc = subprocess.Popen([str(self.folder / 'game')], cwd=folder,
                                     stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
        self.previous = {}

    def tick(self, key):
        if key not in ('.', 'w', 'a', 's', 'd', 'r'):
            raise ValueError('Unknown game command')
        start = time.perf_counter()
        self.proc.stdin.write(key)
        self.proc.stdin.flush()
        line = self.proc.stdout.readline()
        if not line:
            raise RuntimeError('Native game exited')
        state = json.loads(line)
        elapsed = (time.perf_counter() - start) * 1000
        start = time.perf_counter()
        report = subprocess.run(['gcov', '--json-format', '--stdout', 'game.c'],
                                cwd=self.folder, check=True, capture_output=True, text=True)
        data = json.loads(report.stdout)
        lines = next(f['lines'] for f in data['files'] if Path(f['file']).name == 'game.c')
        rows = []
        for row in lines:
            i, n = row['line_number'], row['count']
            prior = self.previous.get(i, 0)
            if n < prior:
                raise RuntimeError(f'Coverage counter regressed at line {i}')
            rows.append(dict(line=i, count=n, delta=n-prior,
                             function=row['function_name'], partial=row['unexecuted_block']))
            self.previous[i] = n
        return dict(state, lines=rows, native_ms=elapsed,
                    gcov_ms=(time.perf_counter()-start)*1000)

    def close(self):
        self.proc.stdin.close()
        try:
            self.proc.wait(timeout=2)
        except subprocess.TimeoutExpired:
            self.proc.kill()
            self.proc.wait()
        self.proc.stdout.close()


def self_test(s):
    def hits(state, marker):
        i = next(i for i, text in enumerate(SOURCE.splitlines(), 1) if marker in text)
        return next(row['count'] for row in state['lines'] if row['line'] == i)
    a = s.tick('.')
    b = s.tick('.')
    c = s.tick('d')
    assert a['board'][0] == '@' and c['board'][1] == '@'
    assert hits(a, 'pixel probe') == 96 and hits(b, 'pixel probe') == 192
    assert hits(c, 'pixel probe') == 288
    assert hits(a, 'allocation probe') == hits(c, 'allocation probe') == 1
    assert hits(b, 'right movement probe') == 0 and hits(c, 'right movement probe') == 1
    assert hits(c, 'pickup probe') == 0 and hits(c, 'left movement probe') == 0
    for k in 'ddss':
        c = s.tick(k)
    assert c['score'] == 1 and hits(c, 'pickup probe') == 1
    d = s.tick('r')
    assert d['score'] == 0 and d['board'][0] == '@' and hits(d, 'allocation probe') == 2
    print('PASS: native movement, 96 pixel writes/frame, cold branches, pickup and allocation counters')


def serve(s, port):
    class Handler(BaseHTTPRequestHandler):
        def reply(self, body, mime, status=200):
            self.send_response(status)
            self.send_header('Content-Type', mime)
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            path = urlsplit(self.path).path
            if path == '/':
                self.reply((ROOT / 'index.html').read_bytes(), 'text/html; charset=utf-8')
            elif path == '/source':
                self.reply(json.dumps(SOURCE.splitlines()).encode(), 'application/json')
            elif path == '/twitch.js':
                self.reply((ROOT / 'twitch.js').read_bytes(), 'text/javascript; charset=utf-8')
            else:
                self.send_error(404)

        def do_POST(self):
            if self.path != '/tick':
                self.send_error(404)
                return
            if self.headers.get('Content-Type') != 'application/json':
                self.send_error(415)
                return
            try:
                length = int(self.headers.get('Content-Length', '0'))
                if not 0 < length <= 128:
                    raise ValueError('Invalid payload size')
                key = json.loads(self.rfile.read(length))['key']
                self.reply(json.dumps(s.tick(key)).encode(), 'application/json')
            except Exception as exc:
                self.reply(json.dumps({'error': str(exc)}).encode(), 'application/json', 400)

        def log_message(self, *args):
            pass

    with HTTPServer(('127.0.0.1', port), Handler) as server:
        print(f'Open http://localhost:{port}/ (Ctrl-C to stop)', flush=True)
        server.serve_forever()


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('--self-test', action='store_true')
    p.add_argument('--port', type=int, default=8765)
    args = p.parse_args()
    with tempfile.TemporaryDirectory(prefix='evertwitch-') as tmp:
        s = Session(tmp)
        try:
            if args.self_test:
                self_test(s)
            else:
                serve(s, args.port)
        except KeyboardInterrupt:
            pass
        finally:
            s.close()
