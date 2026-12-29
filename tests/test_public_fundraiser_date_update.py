"""Synthetic release qualification: never touch the actual VPS or services."""
import hashlib
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
BASE=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location("update",BASE/"tools/update-public-fundraiser-date-and-disclaimer.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Tests(unittest.TestCase):
    def test_exact_old_and_new_public_release_manifests(self):
        old=(BASE/"tests/fixtures/pre-2105/public-manifest.json").read_bytes()
        historical=BASE/"tests/fixtures/pre-adaptive-story"
        new=(historical/"public-manifest.json").read_bytes()
        self.assertEqual(hashlib.sha256(old).hexdigest(),m.OLD)
        self.assertEqual(hashlib.sha256(new).hexdigest(),m.NEW)
        a,b=json.loads(old)["files"],json.loads(new)["files"]
        self.assertEqual(set(a),set(b))
        self.assertEqual({p for p in a if a[p]!=b[p]},m.CHANGED)
        for p,h in b.items():
            previous=BASE/"tests/fixtures/pre-claim-card"/p
            source=historical/p if (historical/p).is_file() else previous if previous.is_file() else BASE/p
            self.assertEqual(hashlib.sha256(source.read_bytes()).hexdigest(),h,p)
    def test_adaptive_story_static_update(self):
        spec=importlib.util.spec_from_file_location("story_update",BASE/"tools/update-public-fundraiser-adaptive-story.py")
        story=importlib.util.module_from_spec(spec);spec.loader.exec_module(story)
        old=(BASE/"tests/fixtures/pre-adaptive-story/public-manifest.json").read_bytes()
        previous=BASE/"tests/fixtures/pre-claim-card"
        new=(previous/"public-manifest.json").read_bytes()
        self.assertEqual(hashlib.sha256(old).hexdigest(),story.OLD)
        self.assertEqual(hashlib.sha256(new).hexdigest(),story.NEW)
        a,b=json.loads(old)["files"],json.loads(new)["files"]
        self.assertEqual(set(a),set(b))
        self.assertEqual({p for p in a if a[p]!=b[p]},{"web/materials.mjs"})
        self.assertEqual(story.CHANGED,{"web/materials.mjs"})
        for p,h in b.items():
            source=previous/p if (previous/p).is_file() else BASE/p
            self.assertEqual(hashlib.sha256(source.read_bytes()).hexdigest(),h,p)
    def test_claim_card_static_update(self):
        spec=importlib.util.spec_from_file_location("claim_update",BASE/"tools/update-public-fundraiser-claim-card.py")
        card=importlib.util.module_from_spec(spec);spec.loader.exec_module(card)
        historical=BASE/"tests/fixtures/pre-claim-card"
        old=(historical/"public-manifest.json").read_bytes()
        new=(BASE/"tools/private-owner-web-stage-manifest.json").read_bytes()
        self.assertEqual(hashlib.sha256(old).hexdigest(),card.OLD)
        self.assertEqual(hashlib.sha256(new).hexdigest(),card.NEW)
        a,b=json.loads(old)["files"],json.loads(new)["files"]
        self.assertEqual(set(a),set(b))
        self.assertEqual({p for p in a if a[p]!=b[p]},card.CHANGED)
        self.assertEqual(card.CHANGED,{"web/owner-web-materials.mjs","web/owner-web-payment-ui.mjs","web/owner-web-payment.html","web/public-fundraiser.html"})
        for p,h in b.items():
            self.assertEqual(hashlib.sha256((BASE/p).read_bytes()).hexdigest(),h,p)
        for p in card.CHANGED:
            self.assertEqual(hashlib.sha256((historical/p).read_bytes()).hexdigest(),a[p],p)
        self.assertEqual(a["web/materials.mjs"],b["web/materials.mjs"])
    def test_real_atomic_switch_and_health_failure_rollback(self):
        for failure in (False,True):
            with self.subTest(failure=failure),tempfile.TemporaryDirectory() as td:
                root=Path(td);a=root/"release";b=root/"candidate";a.mkdir();b.mkdir()
                (a/"marker").write_text("old");(b/"marker").write_text("new")
                events=[]
                def verify(files,base=None):
                    self.assertEqual((a/"marker").read_text(),files)
                def health(files):
                    events.append("health-"+files)
                    if files=="new" and failure:raise m.Stop("mock-failure")
                with patch.object(m,"BASE",a),patch.object(m,"stop_units",side_effect=lambda:events.append("stop")),patch.object(m,"start_units",side_effect=lambda:events.append("start")),patch.object(m,"verify_release",side_effect=verify),patch.object(m,"wait_ready",side_effect=health),patch.object(m,"other_health",side_effect=lambda:events.append("other")):
                    if failure:
                        with self.assertRaises(m.Stop):m.switch(b,"old","new")
                        self.assertEqual((a/"marker").read_text(),"old")
                        self.assertEqual((b/"marker").read_text(),"new")
                        self.assertEqual(events,["stop","start","health-new","stop","start","health-old"])
                    else:
                        m.switch(b,"old","new")
                        self.assertEqual((a/"marker").read_text(),"new")
                        self.assertEqual((b/"marker").read_text(),"old")
                        self.assertEqual(events,["stop","start","health-new","other"])
if __name__=="__main__":unittest.main()
