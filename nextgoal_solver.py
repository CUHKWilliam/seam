# SteamedBreadRobotics f6b0dcd. Repository import and registry wiring are supplied by the browser adapter.
import numpy as np
import time
import copy
from scipy.optimize import dual_annealing, minimize
from scipy.interpolate import RegularGridInterpolator
from scipy.spatial.transform import Rotation as R
hist_cost = 1e10
opt_pose_global = None

def objective(opt_vars,
            og_bounds,
            env,
            part_to_pts_dict_3d_centered,
            moving_part_names,
            goal_constraints,
            curr_ee_pose=None,
            return_debug_dict=False):
    debug_dict = {}
    # unnormalize variables and do conversion
    # print("opt_vars:", opt_vars)
    opt_pose = unnormalize_vars(opt_vars, og_bounds)
    
    if curr_ee_pose is not None:
        if len(curr_ee_pose[3:]) == 4:
            rot = R.from_quat(curr_ee_pose[3:]).as_euler("xyz")
        else:
            rot = curr_ee_pose[3:]
        pos = curr_ee_pose[:3]
        curr_ee_pose = np.concatenate([pos, rot])

    opt_pose_homo = T.pose2mat([opt_pose[:3], T.euler2quat(opt_pose[3:])])
    cost = 0
    if curr_ee_pose is not None:
        pos = curr_ee_pose[:3]
        curr_ee_pose
        delta_cost = opt_pose - curr_ee_pose
        delta_cost[:3] *= 0.4
        delta_cost[3:] *= 0.6
        delta_cost = np.linalg.norm(delta_cost)
    ## TODO:
    delta_cost *= 0.
    cost += delta_cost
    debug_dict['delta_cost'] = delta_cost

    ## TODO: the approach direction limit
    # approach0 = env.robot.approach0
    # approach_vec = approach0 @ opt_pose_homo[:3, :3].T
    # forbidden_approach_vec = np.array([0, 0, 1])
    # if np.dot(forbidden_approach_vec, approach_vec) > 0.5:
    #     cost += 20000


    ## TODO: end
    # reachability cost (approximated by number of IK iterations + regularization from reset joint pos)

    # goal constraint violation cost
    debug_dict['subgoal_constraint_cost'] = None
    debug_dict['subgoal_violation'] = None

    if goal_constraints is not None and len(goal_constraints) > 0:
        transformed_part_to_pts_dict_3d = copy.deepcopy(env.part_to_pts_dict)
        transformed_part_to_pts_dict_3d_latest = copy.deepcopy(part_to_pts_dict_3d_centered[-1])
        for part_name in transformed_part_to_pts_dict_3d_latest.keys():
            if part_name in moving_part_names:
                part_pts = transformed_part_to_pts_dict_3d_latest[part_name]
                transformed_part_to_pts_dict_3d_latest[part_name] = np.dot(part_pts, opt_pose_homo[:3, :3].T) + opt_pose_homo[:3, 3]

        transformed_part_to_pts_dict_3d.append(transformed_part_to_pts_dict_3d_latest)
        env.part_to_pts_dict = copy.deepcopy(transformed_part_to_pts_dict_3d)
        subgoal_constraint_cost = 0
        collision_cost = 0
        subgoal_violation = []
        for constraint in goal_constraints:
            violation = constraint()
            subgoal_violation.append(violation)
            if np.isneginf(violation) or np.isposinf(violation) or np.isnan(violation):
                violation = 0.
            subgoal_constraint_cost += np.clip(violation, 0, 20000.)
        subgoal_constraint_cost = 600.0*subgoal_constraint_cost
        

        debug_dict['subgoal_constraint_cost'] = subgoal_constraint_cost
        debug_dict['subgoal_violation'] = subgoal_violation
        debug_dict["collision_cost"] = collision_cost
        cost += collision_cost
        cost += subgoal_constraint_cost
        ## reset part_to_pts_dict_3d
        env.part_to_pts_dict = env.part_to_pts_dict[:-1]
    debug_dict['total_cost'] = cost

    global opt_pose_global, hist_cost
    if cost < hist_cost:
        hist_cost = cost
        opt_pose_global = opt_pose
    if return_debug_dict:
        return cost, debug_dict
    return cost


class NextGoalSolver:
    def __init__(self, config, ):
        self.config = config
        self.last_opt_result = None
        self.ik_solver = None ## TODO: implement this later
        self.reset_joint_pos = None

    def solve(self,
            ee_pose,
            env,
            goal_constraints,
            ):
        """
        Args:
            - ee_pose (np.ndarray): [7], [x, y, z, qx, qy, qz, qw] end effector pose.
            - keypoints (np.ndarray): [M, 3] keypoint positions.
            - keypoint_movable_mask (bool): [M] boolean array indicating whether the keypoint is on the grasped object.
            - goal_constraints (List[Callable]): subgoal constraint functions.
            - path_constraints (List[Callable]): path constraint functions.
            - sdf_voxels (np.ndarray): [X, Y, Z] signed distance field of the environment.
            - collision_points (np.ndarray): [N, 3] point cloud of the object.
            - is_grasp_stage (bool): whether the current stage is a grasp stage.
            - initial_joint_pos (np.ndarray): [N] initial joint positions of the robot.
            - from_scratch (bool): whether to start from scratch.
        Returns:
            - result (scipy.optimize.OptimizeResult): optimization result.
            - debug_dict (dict): debug information.
        """
        valid_constraints = []
        for constraint in goal_constraints:
            if constraint() != np.inf:
                valid_constraints.append(constraint)
        goal_constraints = valid_constraints

        ee_pose = ee_pose.astype(np.float64)
        ee_pose_homo = T.pose2mat([ee_pose[:3], ee_pose[3:]])
        ee_pose_euler = np.concatenate([ee_pose[:3], T.quat2euler(ee_pose[3:])])

        pos_bounds_min = np.array(-self.config['pos_bounds']) + ee_pose_euler[:3]
        pos_bounds_max = np.array(self.config['pos_bounds']) + ee_pose_euler[:3]
        rot_bounds_min = np.array(-self.config['rot_bounds']) + ee_pose_euler[3:6]
        rot_bounds_max = np.array(self.config['rot_bounds']) + ee_pose_euler[3:6]
        og_bounds = [(b_min, b_max) for b_min, b_max in zip(np.concatenate([pos_bounds_min, rot_bounds_min]), np.concatenate([pos_bounds_max, rot_bounds_max]))]

        bounds = [(-1, 1)] * len(og_bounds)

        init_sol = normalize_vars(ee_pose_euler, og_bounds)  # start from the current pose
        centering_transform = np.linalg.inv(ee_pose_homo)
        part_to_pts_dict_3d_centered = copy.deepcopy(env.part_to_pts_dict)

        for key in part_to_pts_dict_3d_centered[-1].keys():
            if key in env.moving_part_names:
                part_to_pts_dict_3d_centered[-1][key] = np.dot(part_to_pts_dict_3d_centered[-1][key], centering_transform[:3, :3].T) + centering_transform[:3, 3]
                
        aux_args = (og_bounds,
                    env,
                    part_to_pts_dict_3d_centered,
                    env.moving_part_names,
                    goal_constraints,
                    ee_pose,)

        # ====================================
        # = solve optimization
        # ====================================
        start = time.time()
        # use global optimization for the first iteration
        global hist_cost
        hist_cost = 1e10
        # opt_result = minimize(
        #     fun=objective,
        #     x0=init_sol,
        #     args=aux_args,
        #     bounds=bounds,
        #     method='SLSQP',
        #     options=self.config['minimizer_options'],
        #     )

        opt_result = dual_annealing(
            func=objective,
            bounds=bounds,
            args=aux_args,
            maxfun=self.config['sampling_maxfun'],
            x0=init_sol,
            no_local_search=False,
            minimizer_kwargs={
                'method': 'SLSQP',
                'options': self.config['minimizer_options'],
            },
        )
        solve_time = time.time() - start
        # ====================================
        # = post-process opt_result
        # ====================================
        if isinstance(opt_result.message, list):
            opt_result.message = opt_result.message[0]
        debug_dict = {}
        debug_dict['sol'] =  opt_pose_global
        # unnormailze
        sol = opt_pose_global
        sol = np.concatenate([sol[:3], T.euler2quat(sol[3:])])
        # cache opt_result for future use if successful
        # if opt_result.success:
        self.last_opt_result = copy.deepcopy(opt_result)
        return sol, debug_dict
