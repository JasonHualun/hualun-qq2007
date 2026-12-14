import json
import runpy
import sqlite3
import tempfile
import unittest
from pathlib import Path

sample = runpy.run_path(str(Path(__file__).resolve().parents[1]/"bin/herdr-wallet"))["codex_week_sample"]


class WeeklySample(unittest.TestCase):
    def test_latest_week_only(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            now = 1797231903
            self.assertIsNone(sample(root, now))
            (root/"sessions").mkdir()
            db = sqlite3.connect(root/"state_5.sqlite")
            db.execute("create table threads(rollout_path text, updated_at integer)")
            def add(i, age, used, key="primary", minutes=10080, limit="codex"):
                path = root/"sessions"/(str(i)+".jsonl")
                window = dict(used_percent=used, window_minutes=minutes, resets_at=(now+86400)*1000)
                limits = {key:window,"limit_id":limit}
                event = dict(timestamp=now-age,type="event_msg", payload=dict(type="token_count",rate_limits=limits))
                path.write_text(json.dumps(event)+"\n{")
                db.execute("insert into threads values (?,?)",(str(path),now-i))
                db.commit()
            add(1,10,75,minutes=300)
            add(2,5,99,limit="other")
            self.assertIsNone(sample(root,now))
            add(3,20,34)
            add(4,12,40,"secondary")
            add(5,3,111)
            self.assertEqual(sample(root,now),dict(used=40,at=now-12,reset=now+86400))
            db.close()


if __name__=="__main__":
    unittest.main()
