"""Supply the native solver with a fixed, browser-local post-grasp scene."""
import json
from types import SimpleNamespace

T = SimpleNamespace(pose2mat=pose2mat, euler2quat=euler2quat, quat2euler=quat2euler)

SPOUT = "the spout of the cup"
CUP = "the body of the cup"
BOWL = "the body of the bowl"


def solve_stage(payload, program):
    data = json.loads(payload)
    start = np.asarray(data["pose"], dtype=float)
    clouds = {name: np.asarray(points, dtype=float)
              for name, points in data["clouds"].items()}
    env = SimpleNamespace(part_to_pts_dict=[clouds], moving_part_names={SPOUT, CUP})

    def get_point_cloud(name, timestamp):
        # The generator queries -2 during stage 3. During optimization, the
        # native solver appends the candidate, making -2 the input snapshot.
        history = env.part_to_pts_dict
        return history[max(-len(history), timestamp)][name]

    scope = {"np": np, "get_point_cloud": get_point_cloud}
    exec(compile(program, "<cached-seam-stage>", "exec"), scope)
    constraints = [fn for name, fn in scope.items() if name.startswith("stage_")]
    solver = NextGoalSolver({
        "pos_bounds": np.array([0.45, 0.45, 0.30]),
        "rot_bounds": np.array([1.8, 1.8, 1.8]),
        "sampling_maxfun": 5000,
        "minimizer_options": {"maxiter": 2000},
    })
    goal, _ = solver.solve(start, env, constraints)
    if np.dot(goal[3:], start[3:]) < 0:
        goal[3:] *= -1
    delta = pose2mat([goal[:3], goal[3:]]) @ np.linalg.inv(pose2mat([start[:3], start[3:]]))
    result = {name: points @ delta[:3, :3].T + delta[:3, 3]
              if name in env.moving_part_names else points
              for name, points in clouds.items()}
    env.part_to_pts_dict.append(result)
    residuals = [float(fn()) for fn in constraints]
    if not np.all(np.isfinite(residuals)):
        raise ValueError("The solver returned a non-finite cost.")
    return json.dumps({
        "pose": goal.tolist(),
        "clouds": {name: points.tolist() for name, points in result.items()},
        "residuals": residuals,
    })
