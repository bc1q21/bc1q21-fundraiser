"""Readiness tests: no real VPS, network requests, RPC credentials, or funds."""
from pathlib import Path
import runpy
import unittest
from unittest.mock import Mock
import json
ROOT = Path(__file__).resolve().parents[1]
m = runpy.run_path(str(ROOT / "tools/run-phase-8f-readiness.py"))

class Readiness(unittest.TestCase):
    def test_pinned_helpers_resolve_without_execution_of_live_operations(self):
        c, lr, b, up, rel, old, new, obs, stage, runtime, sub, monitor, reader, prep = m["components"]()
        self.assertEqual(len(old), 19)
        self.assertEqual(len(new), 19)
        self.assertEqual({p for p in old if old[p] != new[p]}, up["CHANGED"])
        self.assertEqual(reader["product_checks"].__name__, "current")

    def test_edge_collision_and_empty_response(self):
        config = "server { listen 443; }"
        rows = "LISTEN 0 64 127.0.0.1:8332 0.0.0.0:*"
        m["edge_clear"](config, rows)
        for cfg, ports in [(config + " location /fundraiser/", rows),
                           (config + " proxy_pass http://127.0.0.1:18767", rows),
                           (config, rows + "\nLISTEN 0 64 [::]:18767 [::]:*"),
                           ("", rows), (config, "")]:
            with self.subTest(cfg=cfg, ports=ports), self.assertRaises(m["Stop"]):
                m["edge_clear"](cfg, ports)

    def test_retained_markers_distinct_and_record_checked(self):
        state, archive = Path("/synthetic/state"), Path("/synthetic/archive")
        record = {"funding":{"enrollmentDigest":"fixture", "fundingTxid":"fixture", "fundingDigest":"fixture", "locktime":123},
                  "acceptance":{"feeSats":630}, "signedReleaseTxid":"fixture",
                  "signedReleaseDigest":"fixture", "destination":"fixture"}
        c = {"read_archive":Mock(return_value=json.dumps(record).encode()), "validate_record":Mock(return_value=True)}
        lr = {"identity":Mock(side_effect=[(1,2,3), (1,4,5)]), "verify_archive":Mock(return_value=True)}
        b = {"marker_state":Mock(return_value="pending-retained")}
        snap = m["retained_snapshot"](c, lr, b, state, archive, 10, 10)
        self.assertEqual(snap[:2], ((1,2,3), (1,4,5)))
        c["validate_record"].assert_called_once()
        lr["verify_archive"].assert_called_once()
        b["marker_state"].return_value = "absent"
        with self.assertRaises(m["Stop"]):
            m["retained_snapshot"](c, lr, b, state, archive, 10, 10)

    def test_invalid_archive_or_colliding_markers_fail(self):
        record = {"funding":{"enrollmentDigest":"fixture","fundingTxid":"fixture","fundingDigest":"fixture","locktime":123},
                  "acceptance":{"feeSats":630},"signedReleaseTxid":"fixture","signedReleaseDigest":"fixture","destination":"fixture"}
        c = {"read_archive":Mock(return_value=json.dumps(record).encode()), "validate_record":Mock(return_value=True)}
        b = {"marker_state":Mock(return_value="pending-retained")}
        for result, ids in [(False, [(1,2,3),(1,4,5)]), (True, [(1,2,3),(1,2,4)])]:
            lr = {"identity":Mock(side_effect=ids), "verify_archive":Mock(return_value=result)}
            with self.assertRaises(m["Stop"]):
                m["retained_snapshot"](c, lr, b, Path("/synthetic/state"), Path("/synthetic/archive"), 10, 10)

if __name__ == "__main__":
    unittest.main()
