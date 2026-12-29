import os
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
import app as trainer

class FilmDelivery(unittest.TestCase):
    def test_byte_ranges(self):
        client = trainer.app.test_client()
        for n in (1, 2, 3):
            name = f"film/level-{n}.mp4"
            path = os.path.join(trainer.STATIC_DIR, name)
            size = os.stat(path).st_size
            with client.get("/"+name, headers={"Range": "bytes=0-4095", "Accept-Encoding": "gzip"}) as r:
                self.assertEqual(r.status_code, 206)
                self.assertEqual(r.headers["Content-Range"], f"bytes 0-4095/{size}")
                self.assertEqual(r.mimetype, "video/mp4")
                self.assertEqual(len(r.data), 4096)
                self.assertIn(b"moov", r.data)
                self.assertNotIn("Content-Encoding", r.headers)
                self.assertNotIn(path, trainer._files)
            with client.get("/"+name,headers={"Range": "bytes=-48"}) as r, open(path,'rb') as f:
                f.seek(-48,2)
                self.assertEqual(r.data, f.read())
            with client.get("/"+name,headers={"Range": f"bytes={size}-"}) as r:
                self.assertEqual(r.status_code, 416)
