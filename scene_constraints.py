"""Adapt the native solver to gripper frame constraints in the tabletop tasks."""
import json
from types import SimpleNamespace
import numpy as np
from scipy.spatial.transform import Rotation


def centroid(pc):
    return SimpleNamespace(point=np.mean(pc, axis=0))


def move_cost(obj, target, relative_pos, get_point_cloud):
    """The repository's centroid translation term with the scene reader injected."""
    obj_pc = get_point_cloud(obj, -1)
    target_pc = get_point_cloud(target, -1)
    return np.linalg.norm(centroid(obj_pc).point - (centroid(target_pc).point + relative_pos))


def native_solver(record=None):
    solver = NextGoalSolver({
        "pos_bounds": np.array([.48, .48, .45]), "rot_bounds": np.array([1.85]*3),
        "sampling_maxfun": 5000, "minimizer_options": {"maxiter": 500},
    })

    def solve(start, xyz, rotation, semantic=None):
        # Attach three gripper frame points to the moving set. A position term
        # and two axis alignment terms constrain the actual pose sent to OSC.
        frame = np.array([[0, 0, 0], [.08, 0, 0], [0, .08, 0]])
        initial = Rotation.from_quat(start[3:]).apply(frame) + start[:3]
        tilt = semantic.get("rotation") if semantic else None
        if tilt:
            axis = np.asarray(tilt["axis"], dtype=float)
            angle = np.deg2rad(tilt["angle_deg"])
            cup_target = Rotation.from_rotvec(axis * angle) * Rotation.from_quat(tilt["base_quat"])
            rotation = cup_target * Rotation.from_quat(tilt["object_in_gripper"]).inv()
        desired = rotation.apply(frame) + xyz
        clouds = {"gripper": initial}
        moving = {"gripper"}
        if semantic:
            move = semantic["move"]
            source = move["source"]
            target = move["target"]
            if source != "gripper":
                clouds[source] = np.asarray(move["source_xyz"], dtype=float).reshape(1, 3)
                moving.add(source)
            clouds[target] = np.asarray(move["target_xyz"], dtype=float).reshape(1, 3)
            offset = np.asarray(move["offset"], dtype=float)
        else:
            source, target = "gripper", "waypoint"
            clouds[target] = desired[:1]
            offset = np.zeros(3)
        scene = SimpleNamespace(part_to_pts_dict=[clouds], moving_part_names=moving)

        def get_point_cloud(part, index):
            points = scene.part_to_pts_dict[index][part]
            return points[:1] if part == "gripper" else points

        def translation():
            return float(move_cost(source, target, offset, get_point_cloud))

        def alignment_cost():
            anchors = scene.part_to_pts_dict[-1]["gripper"]
            return float(np.linalg.norm((anchors[1:] - anchors[0]) - (desired[1:] - desired[0])))

        constraints = [translation, alignment_cost]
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
                    value = 600 * (translation() + alignment)
                    if value < best:
                        best = value
                        points = scene.part_to_pts_dict[-1]["gripper"]
                        x, y = (points[1:] - points[0]) / 0.08
                        orientation = Rotation.from_matrix(np.column_stack((x, y, np.cross(x, y))))
                        record.append([evaluation, value, *points[0].tolist(), *orientation.as_quat().tolist()])
                return alignment

            constraints[1] = trace_alignment
        np.random.seed(7)
        goal, _ = solver.solve(start, scene, constraints)
        rotation_delta = Rotation.from_quat(goal[3:]) * Rotation.from_quat(start[3:]).inv()
        scene.part_to_pts_dict.append({
            name: rotation_delta.apply(points - start[:3]) + goal[:3] if name in moving else points
            for name, points in clouds.items()
        })
        return goal, [translation(), alignment_cost()]

    return solve



def solve_request(payload):
    data = json.loads(payload)
    trace = []
    pose, residuals = native_solver(trace)(
        np.asarray(data["current_pose"], dtype=float),
        np.asarray(data["target_xyz"], dtype=float),
        Rotation.from_quat(data["target_quat"]),
        data.get("semantic"),
    )
    return json.dumps({"goal": pose.tolist(), "cost": residuals, "trace": trace})
