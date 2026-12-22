"""Export geometry, timed pose matrices and camera-space label tracks to disk."""
import json, argparse, os, threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright

def sample(args, path):
    static=Path('static').resolve()
    with sync_playwright() as pw, path.open('wb') as out:
        browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM'),args=['--enable-unsafe-swiftshader'])
        page=browser.new_page()
        class Local(SimpleHTTPRequestHandler):
            def __init__(self,*a):
                super().__init__(*a,directory=static)
            def log_message(self,*a): pass
            def do_POST(self):
                if self.path!='/frames' or self.headers.get("Origin")!=base:
                    return self.send_error(403)
                out.write(self.rfile.read(int(self.headers['Content-Length'])))
                self.send_response(204)
                self.end_headers()
        server=ThreadingHTTPServer(('127.0.0.1',0),Local)
        base='http://127.0.0.1:%d'%server.server_port
        threading.Thread(target=server.serve_forever,daemon=True).start()
        page.goto(base+'/')
        data=page.evaluate(Path(__file__).with_suffix('.mjs').read_text(),vars(args))
        path.with_suffix('.json').write_text(json.dumps(data,separators=(',',':')))
        server.shutdown()
        browser.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('level',type=int,choices=[1,2,3])
    parser.add_argument('path')
    parser.add_argument('--fps',type=int,default=15)
    parser.add_argument('--start',type=float,default=0)
    parser.add_argument('--seconds',type=float,default=0)
    parser.add_argument('--view',choices=['cinematic','overview','close'],default='cinematic')
    args=parser.parse_args()
    sample(args,Path(args.path))
