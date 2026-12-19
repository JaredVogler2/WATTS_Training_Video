"""Smoke-test a mounted app in a fresh Chromium context per scenario.

Run from Training_2028. Use --url with the full deployed content URL to repeat
on Connect with an authenticated Playwright storage state stored outside git.
"""
from pathlib import Path
import argparse
import json
import logging
import os
import sys
import threading
from playwright.sync_api import sync_playwright
from werkzeug.middleware.dispatcher import DispatcherMiddleware
from werkzeug.serving import make_server
from werkzeug.exceptions import NotFound

def main(args):
    server=None
    if not args.url:
        sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
        from app import app
        logging.getLogger('werkzeug').setLevel(logging.ERROR)
        mount='/content/trainer'
        server=make_server('127.0.0.1',0,DispatcherMiddleware(NotFound(),{mount:app}),threaded=True)
        threading.Thread(target=server.serve_forever,daemon=True).start()
        base=f'http://127.0.0.1:{server.server_port}{mount}/'
    else:
        base=args.url.rstrip('/')+'/'
    results=[]
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM'))
        print('Chromium',browser.version,'network Mbps',args.mbps,'RTT ms',args.rtt,flush=True)
        for level in args.levels:
            context=browser.new_context(viewport={'width':1440,'height':900},storage_state=args.state)
            page=context.new_page()
            session=context.new_cdp_session(page)
            session.send('Network.enable')
            session.send('Network.setCacheDisabled',{'cacheDisabled':True})
            session.send('Network.emulateNetworkConditions',{'offline':False,'latency':args.rtt,
                'downloadThroughput':args.mbps*125000,'uploadThroughput':args.mbps*125000})
            statuses=[]
            def on_response(r):
                if '.mp4' in r.url: statuses.append(r.status)
            page.on('response',on_response)
            page.goto(base+f'#/play/level-{level}?mode=test&autoplay=1',wait_until='commit')
            page.wait_for_function('window.__player?.renderer?.video && window.__player.clock.playing',timeout=10000)
            ready=page.evaluate("performance.getEntriesByName('trainer:first-frame')[0].startTime")
            page.wait_for_function("document.querySelector('video')?.currentTime > 0.05",timeout=10000)
            start=page.evaluate("performance.now()")
            if args.complete:
                duration=page.evaluate('window.__player.tl.duration')
                page.wait_for_function("window.__player.invalid || window.__player.clock.now()>=window.__player.tl.duration",
                                       timeout=(duration+10)*1000)
            else:
                page.wait_for_timeout(800)
            row={'level':level,'first_frame_ms':round(ready),'motion_ms_including_countdown':round(start),
                 'study_s':page.evaluate('window.__player.clock.now()'),'invalid':page.evaluate('window.__player.invalid'),'status':statuses.copy()}
            print(json.dumps(row),flush=True)
            results.append(row)
            if args.capture:
                page.evaluate('window.__player.pause(); window.__player.setMode("review"); window.__player.seek(94)')
                page.wait_for_function("!document.querySelector('video').seeking && window.__player.renderer.t===94")
                page.screenshot(path=str(args.capture/f'level-{level}.jpg'),quality=94)
            context.close()
        browser.close()
    if server: server.shutdown()
    if not all(r['motion_ms_including_countdown']<10000 and not r['invalid'] and 206 in r['status'] for r in results):
        raise SystemExit('Startup requirement or byte-range check failed')
if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--levels',nargs='+',type=int,default=[1,2,3])
    parser.add_argument('--mbps',type=float,default=10)
    parser.add_argument('--rtt',type=int,default=60)
    parser.add_argument('--url')
    parser.add_argument('--state')
    parser.add_argument('--capture',type=Path)
    parser.add_argument('--complete',action='store_true',help='Play each assessment at 1× until the end or timing failure')
    main(parser.parse_args())
