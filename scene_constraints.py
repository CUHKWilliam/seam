"""Translate one Studio recording into a release gripper-frame solve."""

import json

from scipy.spatial.transform import Rotation

from seam.solver import build_gripper_frame_solver


def solve_request(payload):
    """Return the pose, translation and frame residuals, and best-candidate trace."""
    data = json.loads(payload)
    trace = []
    solve = build_gripper_frame_solver(record=trace)
    goal, residuals = solve(
        data["current_pose"],
        data["target_xyz"],
        Rotation.from_quat(data["target_quat"]),
        data["semantic"],
    )
    return json.dumps(
        {"goal": goal.tolist(), "cost": residuals, "trace": trace},
        allow_nan=False,
    )
