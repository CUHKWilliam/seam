export const stageStart = 'cost = ⟨cost⟩';

export function deriveStage(program) {
  const [, source, target, offset] = program.match(
    /move_cost\(\s*('[^']+'), ('[^']+'),\s*relative_pos=(\[[^\]]+\])/,
  );
  // Older Studio recordings store both part names inside get_pc calls.
  const rotation = program.match(/rotate_cost\(get_pc\(('[^']+')\), get_pc\(('[^']+')\), (-?\d+(?:\.\d+)?)\)/)
    ?? program.match(/rotate_cost\(('[^']+'), get_axis\(get_point_cloud\(('[^']+'), -2\)\), (-?\d+(?:\.\d+)?)\)/);
  const gripper = program.match(/\n(gripper_(open|close)\(\))$/);
  const steps = [];
  if (rotation) {
    steps.push(['sum', [], '⟨cost⟩', '⟨move cost⟩\ncost += ⟨rotation cost⟩']);
  }
  steps.push(['move', ['move_cost'], rotation ? '⟨move cost⟩' : '⟨cost⟩',
    'np.linalg.norm(\n    ⟨source coordinates⟩\n    - (⟨target coordinates⟩ + ⟨offset vector⟩)\n)']);
  // Captures use the older part name for the teapot's opening rim.
  const targetPart = target === "'pot opening'" ? "'teapot opening'" : target;
  for (const [role, name] of [['source', source], ['target', targetPart]]) {
    steps.push(
      ['centroid', ['get_centroid'], `⟨${role} coordinates⟩`, `get_centroid(⟨${role} cloud⟩).point`],
      ['pc', ['get_pc'], `⟨${role} cloud⟩`, `get_pc(${name}, -1)`],
    );
  }
  steps.push(['offset', [], '⟨offset vector⟩', `np.array(${offset})`]);
  if (rotation) {
    const [, body, spout, angle] = rotation;
    steps.push(
      ['rotate', ['rotate_cost'], '⟨rotation cost⟩', 'rotate_cost(⟨body part⟩, ⟨axis vector⟩, ⟨angle⟩)'],
      ['rotate', ['rotate_cost'], '⟨body part⟩', body],
      ['axis', ['get_axis'], '⟨axis vector⟩', 'get_axis(⟨reference cloud⟩)'],
      ['pc', ['get_pc'], '⟨reference cloud⟩', `get_point_cloud(${spout}, -2)`],
      ['rotate', ['rotate_cost'], '⟨angle⟩', angle],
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
