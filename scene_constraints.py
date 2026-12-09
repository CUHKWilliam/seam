"""Adapt the native solver to gripper frame constraints in the tabletop tasks."""
import json
from types import SimpleNamespace
import numpy as np
from scipy.spatial.transform import Rotation


def native_solver(record=None):
    solver = NextGoalSolver({
        "pos_bounds": np.array([.48, .48, .45]), "rot_bounds": np.array([1.85]*3),
        "sampling_maxfun": 5000, "minimizer_options": {"maxiter": 500},
    })

    def solve(start, xyz, rotation):
        # Attach three gripper frame points to the moving set. A position term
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

        constraints = [move_cost, alignment_cost]
        if record is not None:
            evaluation = 0
            best = np.inf

            def trace_alignment():
                nonlocal evaluation, best
                alignment = alignment_cost()
                # NextGoalSolver checks constraints before evaluating candidates.
                if len(scene.part_to_pts_dict) > 1:
                    evaluation += 1
                    # Native objective sums the two non-negative terms and scales by 600.
                    value = 600 * (move_cost() + alignment)
                    if value < best:
                        best = value
                        record.append([evaluation, value,
                                       *scene.part_to_pts_dict[-1]["gripper"][0].tolist()])
                return alignment

            constraints[1] = trace_alignment
        np.random.seed(7)
        goal, _ = solver.solve(start, scene, constraints)
        scene.part_to_pts_dict.append({"gripper": Rotation.from_quat(goal[3:]).apply(frame) + goal[:3]})
        return goal, [move_cost(), alignment_cost()]

    return solve



def solve_request(payload):
    data = json.loads(payload)
    trace = []
    pose, residuals = native_solver(trace)(
        np.asarray(data["current_pose"], dtype=float),
        np.asarray(data["target_xyz"], dtype=float),
        Rotation.from_quat(data["target_quat"]),
    )
    return json.dumps({"goal": pose.tolist(), "cost": residuals, "trace": trace})
