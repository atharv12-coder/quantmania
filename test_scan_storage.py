import json
import tempfile
import unittest
from pathlib import Path

import cv2
import numpy as np

from scan_storage import (
    InvalidScanDataError,
    ScanNotFoundError,
    ScanStorage,
)


def textured_jpeg(seed: int = 7) -> bytes:
    generator = np.random.default_rng(seed)
    image = generator.integers(0, 256, (192, 192, 3), dtype=np.uint8)
    success, encoded = cv2.imencode(".jpg", image)
    if not success:
        raise RuntimeError("Could not encode the test capture.")
    return encoded.tobytes()


class ScanStorageTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary_directory = tempfile.TemporaryDirectory()
        self.storage = ScanStorage(Path(self.temporary_directory.name))
        self.scan = self.storage.create_scan("plastic bottle", 0.91)

    def tearDown(self) -> None:
        self.temporary_directory.cleanup()

    def test_saves_and_replaces_angle_image_only_after_validation(self):
        image_bytes = textured_jpeg()
        metadata = self.storage.save_view(
            self.scan["sessionId"],
            "front-right",
            image_bytes,
        )

        self.assertEqual(len(metadata["capturedViews"]), 1)
        capture = metadata["capturedViews"][0]
        self.assertEqual(capture["fileName"], "front_right.jpg")
        self.assertTrue(
            capture["imagePath"].endswith(
                "plastic_bottle/scan_001/front_right.jpg"
            )
        )
        self.assertEqual(capture["angleId"], "front-right")
        self.assertTrue(capture["capturedAt"])
        self.assertEqual(metadata["capturedViewNames"], ["front-right"])
        self.assertEqual(metadata["captureStatus"], "partial")
        self.assertNotIn("front-right", metadata["missingViewNames"])
        self.assertIn(capture["imagePath"], metadata["imageFilePaths"])
        self.assertEqual(
            self.storage.read_view(self.scan["sessionId"], "front-right").read_bytes(),
            image_bytes,
        )

        replacement = textured_jpeg(seed=8)
        replaced = self.storage.save_view(
            self.scan["sessionId"],
            "front-right",
            replacement,
        )
        self.assertEqual(len(replaced["capturedViews"]), 1)
        self.assertEqual(
            self.storage.read_view(self.scan["sessionId"], "front-right").read_bytes(),
            replacement,
        )

    def test_rejects_corrupt_empty_blurry_and_unknown_angle_images(self):
        for angle_id, payload in (
            ("front", b""),
            ("front", b"not an image"),
            ("front", self._black_jpeg()),
            ("unknown-angle", textured_jpeg()),
        ):
            with self.subTest(angle=angle_id, payload_size=len(payload)):
                with self.assertRaises(InvalidScanDataError):
                    self.storage.save_view(self.scan["sessionId"], angle_id, payload)

        self.assertEqual(self.storage.get_scan(self.scan["sessionId"])["capturedViews"], [])

    def test_scan_sessions_are_unique_and_persisted(self):
        second_scan = self.storage.create_scan("plastic bottle", 0.84)
        self.assertNotEqual(self.scan["sessionId"], second_scan["sessionId"])
        self.assertEqual(self.scan["folderName"], "scan_001")
        self.assertEqual(second_scan["folderName"], "scan_002")
        self.assertTrue(self.scan["storagePath"].endswith("plastic_bottle/scan_001"))
        self.storage.save_view(self.scan["sessionId"], "front", textured_jpeg())

        listed = self.storage.list_scans()
        self.assertEqual(len(listed), 2)
        persisted = self.storage.get_scan(self.scan["sessionId"])
        self.assertEqual(persisted["objectClass"], "plastic bottle")
        self.assertEqual(persisted["yoloConfidence"], 0.91)
        self.assertEqual(len(persisted["capturedViews"]), 1)

    def test_existing_flat_scan_sessions_remain_readable(self):
        legacy_id = "a" * 32
        legacy_folder = self.storage.root / f"scan_000001_old_object_{legacy_id}"
        legacy_folder.mkdir(parents=True)
        legacy_metadata = {
            "sessionId": legacy_id,
            "objectClass": "old object",
            "createdAt": "2026-01-01T00:00:00+00:00",
            "capturedViews": [],
        }
        (legacy_folder / "metadata.json").write_text(
            json.dumps(legacy_metadata),
            encoding="utf-8",
        )

        self.assertEqual(self.storage.get_scan(legacy_id), legacy_metadata)
        self.assertEqual(len(self.storage.list_scans()), 2)

    def test_saves_point_cloud_only_for_a_complete_capture_session(self):
        session_id = self.scan["sessionId"]
        required_angles = ("front", "right", "back", "left", "top", "front-right")
        for index, angle_id in enumerate(required_angles):
            self.storage.save_view(session_id, angle_id, textured_jpeg(seed=index + 10))
        ply = (
            "ply\n"
            "format ascii 1.0\n"
            "element vertex 2\n"
            "property float x\n"
            "property float y\n"
            "property float z\n"
            "property uchar red\n"
            "property uchar green\n"
            "property uchar blue\n"
            "end_header\n"
            "0.1 -0.2 0.3 12 34 56\n"
            "0.4 0.5 -0.6 78 90 12\n"
        )

        metadata = self.storage.save_reconstruction(
            session_id,
            ply,
            point_count=2,
            views_used=6,
            message="Sparse point cloud from six captured views.",
        )

        self.assertEqual(metadata["reconstructionStatus"], "sparse_point_cloud")
        self.assertEqual(metadata["reconstructionFile"], "reconstructed_model.ply")
        self.assertEqual(metadata["pointCount"], 2)
        self.assertEqual(
            (
                self.storage.root
                / self.scan["objectFolderName"]
                / self.scan["folderName"]
                / "reconstructed_model.ply"
            )
            .read_text(encoding="utf-8"),
            ply,
        )

    def test_failed_capture_is_recorded_and_cleared_after_successful_retry(self):
        failed = self.storage.record_capture_failure(
            self.scan["sessionId"],
            "front",
            "Camera frame was too blurry.",
        )
        self.assertEqual(failed["lastCaptureStatus"], "failed")
        self.assertEqual(failed["captureFailures"][0]["angleId"], "front")
        self.assertEqual(failed["captureStatus"], "pending")
        self.assertIn("front", failed["missingViewNames"])

        saved = self.storage.save_view(
            self.scan["sessionId"],
            "front",
            textured_jpeg(seed=17),
        )
        self.assertEqual(saved["lastCaptureStatus"], "saved")
        self.assertEqual(saved["captureFailures"], [])
        self.assertEqual(saved["capturedViewNames"], ["front"])
        self.assertNotIn("front", saved["missingViewNames"])

    def test_rejects_invalid_ply_and_unknown_sessions(self):
        with self.assertRaises(InvalidScanDataError):
            self.storage.save_reconstruction(
                self.scan["sessionId"],
                "not a point cloud",
                point_count=10,
                views_used=6,
                message="Invalid",
            )
        with self.assertRaises(ScanNotFoundError):
            self.storage.get_scan("../other-session")

    @staticmethod
    def _black_jpeg() -> bytes:
        success, encoded = cv2.imencode(
            ".jpg",
            np.zeros((128, 128, 3), dtype=np.uint8),
        )
        if not success:
            raise RuntimeError("Could not encode the test image.")
        return encoded.tobytes()


if __name__ == "__main__":
    unittest.main()
