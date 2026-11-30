from __future__ import annotations

import hashlib
import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class ProvenanceTests(unittest.TestCase):
    def test_pinned_public_fixture_and_truth_boundary(self):
        manifest = json.loads((ROOT / "FIXTURE_MANIFEST.json").read_text())
        source = manifest["source"]
        fixture = ROOT / source["fixturePath"]
        self.assertEqual(source["pr"], 477)
        self.assertEqual(source["commit"], "81b700a57f682229b87673d648db184b79322d4f")
        self.assertEqual(
            hashlib.sha256(fixture.read_bytes()).hexdigest(),
            source["sha256"],
        )
        self.assertTrue(source["copiedByteIdentically"])
        self.assertFalse(manifest["v127OriginalRecovered"])
        self.assertFalse(manifest["ownerPrivateArchiveAccessed"])
        self.assertFalse(manifest["runtimeAuthority"])
        self.assertFalse(manifest["d1"])
        self.assertFalse(manifest["deployment"])


if __name__ == "__main__":
    unittest.main()
