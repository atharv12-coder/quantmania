import unittest

import cv2
import numpy as np
from fastapi import HTTPException

from scanner_api import (
    _camera_projection,
    _point_cloud_ply,
    _sparse_point_cloud,
)


class MultiViewReconstructionTests(unittest.TestCase):
    def test_virtual_camera_projection_keeps_object_center_in_frame(self):
        for yaw, pitch in ((0, 0), (90, 0), (180, 0), (0, 65), (0, -55)):
            with self.subTest(yaw=yaw, pitch=pitch):
                intrinsic, projection = _camera_projection(yaw, pitch, 512, 512)
                projected_origin = projection @ np.array([0.0, 0.0, 0.0, 1.0])

                self.assertEqual(intrinsic.shape, (3, 3))
                self.assertTrue(np.isfinite(projection).all())
                self.assertAlmostEqual(
                    projected_origin[0] / projected_origin[2], 256, places=5
                )
                self.assertAlmostEqual(
                    projected_origin[1] / projected_origin[2], 256, places=5
                )

    def test_point_cloud_requires_six_real_views(self):
        images = [np.zeros((64, 64, 3), dtype=np.uint8) for _ in range(5)]
        angles = [(index * 45.0, 0.0) for index in range(5)]

        with self.assertRaises(HTTPException) as raised:
            _sparse_point_cloud(images, angles)

        self.assertEqual(raised.exception.status_code, 422)

    def test_featureless_views_are_rejected_instead_of_fabricating_geometry(self):
        images = [np.zeros((128, 128, 3), dtype=np.uint8) for _ in range(6)]
        angles = [(0, 0), (90, 0), (180, 0), (270, 0), (45, 0), (0, 65)]

        with self.assertRaises(HTTPException) as raised:
            _sparse_point_cloud(images, angles)

        self.assertEqual(raised.exception.status_code, 422)
        self.assertIn("enough stable", raised.exception.detail)

    def test_textured_multi_angle_images_produce_colored_sparse_points(self):
        rng = np.random.default_rng(42)
        base = np.zeros((512, 512, 3), dtype=np.uint8)
        for _ in range(500):
            point = tuple(int(value) for value in rng.integers(10, 502, 2))
            color = tuple(int(value) for value in rng.integers(40, 256, 3))
            cv2.circle(base, point, int(rng.integers(2, 8)), color, -1)

        images = []
        for degrees in (0, 45, 90, 135, 180, 225):
            transform = cv2.getRotationMatrix2D(
                (256, 256), degrees * 0.04, 1 + degrees * 0.0003
            )
            images.append(cv2.warpAffine(base, transform, (512, 512)))
        angles = [(0, 0), (45, 0), (90, 0), (135, 0), (180, 0), (0, 65)]

        points = _sparse_point_cloud(images, angles)

        self.assertGreaterEqual(len(points), 30)
        self.assertEqual(len(points[0]["position"]), 3)
        self.assertEqual(len(points[0]["color"]), 3)

    def test_ply_export_contains_actual_point_coordinates_and_colors(self):
        ply = _point_cloud_ply(
            [{"position": [0.1, -0.2, 0.3], "color": [12, 34, 56]}]
        )

        self.assertIn("element vertex 1", ply)
        self.assertIn("0.10000 -0.20000 0.30000 12 34 56", ply)


if __name__ == "__main__":
    unittest.main()
