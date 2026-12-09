export const stageStart = 'cost = ⟨cost⟩';

export function deriveStage(program) {
  const [, source, target, offset] = program.match(
    /move_cost\(\s*('[^']+'), ('[^']+'),\s*relative_pos=(\[[^\]]+\])/,
  );
  const rotation = program.match(/rotate_cost\((get_pc\('[^']+'\)), (get_pc\('[^']+'\)), (-?\d+)\)/);
  const gripper = program.match(/\n(gripper_(open|close)\(\))$/);
  const steps = [];
  if (rotation) {
    steps.push(['sum', [], '⟨cost⟩', '⟨move cost⟩\ncost += ⟨rotation cost⟩']);
  }
  steps.push(['move', ['move_cost'], rotation ? '⟨move cost⟩' : '⟨cost⟩',
    'move_cost(\n    ⟨source point⟩,\n    ⟨target point⟩ + ⟨offset vector⟩,\n)']);
  for (const [role, name] of [['source', source], ['target', target]]) {
    if (name === "'gripper'") {
      steps.push(['gripper-point', ['get_gripper_pos'], `⟨${role} point⟩`, 'get_gripper_pos()']);
    } else {
      steps.push(
        ['centroid', ['get_centroid'], `⟨${role} point⟩`, `get_centroid(⟨${role} cloud⟩)`],
        ['pc', ['get_pc'], `⟨${role} cloud⟩`, `get_pc(${name})`],
      );
    }
  }
  steps.push(['offset', [], '⟨offset vector⟩', `np.array(${offset})`]);
  if (rotation) {
    steps.push(
      ['rotate', ['rotate_cost'], '⟨rotation cost⟩', 'rotate_cost(⟨body cloud⟩, ⟨axis vector⟩, ⟨angle⟩)'],
      ['pc', ['get_pc'], '⟨body cloud⟩', rotation[1]],
      ['axis', ['get_axis'], '⟨axis vector⟩', 'get_axis(⟨spout cloud⟩)'],
      ['pc', ['get_pc'], '⟨spout cloud⟩', rotation[2]],
      ['rotate', ['rotate_cost'], '⟨angle⟩', rotation[3]],
    );
  }
  if (gripper) {
    steps.push(['gripper', [`gripper_${gripper[2]}`], '', '\n' + gripper[1]]);
  }
  return steps;
}

export function stageExpression(steps) {
  return steps.reduce((expression, [, , from, to]) =>
    from ? expression.replace(from, to) : expression + to, stageStart);
}
