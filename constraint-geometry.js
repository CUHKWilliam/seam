// Build the demonstration from the same semantic inputs sent to NextGoalSolver.
export const stageStart = 'cost = ⟨cost⟩';

function pointSteps(role, name) {
  const point = `⟨${role} point⟩`;
  if (name === 'gripper') return [['gripper-point', ['get_gripper_pos'], point, 'get_gripper_pos()']];
  const cloud = `⟨${role} cloud⟩`;
  return [
    ['centroid', ['get_centroid'], point, `get_centroid(${cloud})`],
    ['pc', ['get_pc'], cloud, `get_pc('${name}', -1)`],
  ];
}

export function deriveStage(stage) {
  const { move, rotation } = stage.input.semantic;
  const target = move.target === 'pot opening' ? 'teapot opening' : move.target;
  const steps = [];
  if (rotation) {
    steps.push(['sum', [], '⟨cost⟩', '⟨move cost⟩\ncost += ⟨rotation cost⟩']);
  }
  const offset = move.offset.map(value => Number(value.toFixed(6)));
  const shifted = offset.some(value => value !== 0);
  const destination = shifted ? '⟨target point⟩ + ⟨offset⟩' : '⟨target point⟩';
  steps.push(
    ['move', ['move_cost'], rotation ? '⟨move cost⟩' : '⟨cost⟩',
      `move_cost(\n    ⟨source point⟩,\n    ${destination}\n)`],
    ...pointSteps('source', move.source),
    ...pointSteps('target', target),
  );
  if (shifted) steps.push(['offset', [], '⟨offset⟩', `Vector(${offset.join(', ')})`]);
  if (rotation) {
    steps.push(
      ['rotate', ['rotate_cost'], '⟨rotation cost⟩', 'rotate_cost(⟨body⟩, ⟨axis⟩, ⟨degrees⟩)'],
      ['rotate', ['rotate_cost'], '⟨body⟩', "'cup body'"],
      ['axis', ['get_axis'], '⟨axis⟩', 'get_axis(⟨axis cloud⟩)'],
      ['pc', ['get_pc'], '⟨axis cloud⟩', `get_pc('${move.source}', rotation_reference)`],
      ['rotate', ['rotate_cost'], '⟨degrees⟩', String(rotation.angle_deg)],
    );
  }
  const action = stage.program.match(/\b(gripper_(?:open|close))(?:_cost)?\(\)\s*$/);
  if (action) steps.push(['gripper', [action[1]], '', `\n${action[1]}()`]);
  return steps;
}

export function stageExpression(steps) {
  return steps.reduce((expression, [, , from, to]) =>
    from ? expression.replace(from, to) : expression + to, stageStart);
}
