export const stageStart = 'cost = ⟨cost⟩';

export function deriveStage(program) {
  const [, source, target, offset] = program.match(
    /move_cost\(\s*('[^']+'), ('[^']+'),\s*relative_pos=(\[[^\]]+\])/,
  );
  const rotation = program.match(/rotate_cost\(get_pc\(('[^']+')\), get_pc\(('[^']+')\), (-?\d+)\)/);
  const gripper = program.match(/\n(gripper_(open|close)\(\))$/);
  const steps = [];
  if (rotation) {
    steps.push(['sum', [], '⟨cost⟩', '⟨move cost⟩\n\n⟨rotation residual⟩']);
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
      ['rotate', ['rotate_cost'], '⟨rotation residual⟩', [
        'spout_ref = ⟨reference spout cloud⟩',
        'pivot = ⟨pivot coordinates⟩',
        'axis = ⟨axis components⟩',
        'axis = axis * np.sign(axis[np.argmax(np.abs(axis))]) / np.linalg.norm(axis)',
        'rotation = Rotation.from_rotvec(np.deg2rad(⟨angle⟩) * axis)',
        'body_goal = rotation.apply(⟨reference body cloud⟩ - pivot) + pivot',
        'cost += np.linalg.norm(⟨current body cloud⟩ - body_goal, axis=1).sum()',
      ].join('\n')],
      ['pc', ['get_pc'], '⟨reference spout cloud⟩', `get_pc(${spout}, -2)`],
      ['centroid', ['get_centroid'], '⟨pivot coordinates⟩', 'get_centroid(spout_ref).point'],
      ['axis', ['get_axis'], '⟨axis components⟩', 'get_axis(spout_ref).vector'],
      ['rotate', ['rotate_cost'], '⟨angle⟩', angle],
      ['pc', ['get_pc'], '⟨reference body cloud⟩', `get_pc(${body}, -2)`],
      ['pc', ['get_pc'], '⟨current body cloud⟩', `get_pc(${body}, -1)`],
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
