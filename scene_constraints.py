"""Adapt the native solver to gripper frame constraints in the tabletop tasks."""
import json
from types import SimpleNamespace
import numpy as np
from scipy.spatial.transform import Rotation


def native_solver():
    solver = NextGoalSolver({
        "pos_bounds": np.array([.48, .48, .45]), "rot_bounds": np.array([1.85]*3),
        "sampling_maxfun": 5000, "minimizer_options": {"maxiter": 500},
    })

    def solve(start, xyz, rotation):
        # Attach four gripper frame points to the moving set. A position term
        # and two axis alignment terms constrain the actual pose sent to OSC.
        frame = np.array([[0, 0, 0], [.08, 0, 0], [0, .08, 0]])
        initial = Rotation.from_quat(start[3:]).apply(frame) + start[:3]
        desired = rotation.apply(frame) + xyz
        scene = SimpleNamespace(part_to_pts_dict=[{"gripper": initial}], moving_part_names={"gripper"})

        def move_cost():
            return float(np.linalg.norm(scene.part_to_pts_dict[-1]["gripper"][0] - desired[0]))

        def alignment_cost():
            anchors = scene.part_to_pts_dict[-1]["gripper"]
            return float(np.linalg.norm((anchors[1:] - anchors[0]) - (desired[1:] - desired[0])))

        np.random.seed(7)
        goal, _ = solver.solve(start, scene, [move_cost, alignment_cost])
        scene.part_to_pts_dict.append({"gripper": Rotation.from_quat(goal[3:]).apply(frame) + goal[:3]})
        return goal, [move_cost(), alignment_cost()]

    return solve



def solve_request(payload):
    data = json.loads(payload)
    pose, residuals = native_solver()(
        np.asarray(data["current_pose"], dtype=float),
        np.asarray(data["target_xyz"], dtype=float),
        Rotation.from_quat(data["target_quat"]),
    )
    return json.dumps({"goal": pose.tolist(), "cost": residuals})
