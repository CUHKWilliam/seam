const viewSelect = document.querySelector('#view-select');
const panels = document.querySelectorAll('[data-view]');
const recording = document.querySelector('#recording');
const recordingStatus = document.querySelector('#recording-status');
const recordings = { pot: 'Pot lid', basket: 'Basket', pour: 'Pouring' };

function selectRecording(key) {
  recording.pause();
  recording.poster = `seam-${key}.jpg`;
  recording.src = `seam-${key}.mp4`;
  recording.setAttribute('aria-label', `SEAM recording · ${recordings[key]}`);
  recordingStatus.textContent = recordings[key];
  for (const button of document.querySelectorAll('[data-recording]')) {
    button.setAttribute('aria-pressed', String(button.dataset.recording === key));
  }
}

viewSelect.addEventListener('change', () => {
  const view = viewSelect.value;
  for (const panel of panels) panel.hidden = panel.dataset.view !== view;
  if (view === 'replay' && !recording.hasAttribute('src')) selectRecording('pot');
  if (view !== 'replay') recording.pause();
});

for (const button of document.querySelectorAll('[data-recording]')) {
  button.addEventListener('click', () => {
    if (button.getAttribute('aria-pressed') !== 'true') selectRecording(button.dataset.recording);
  });
}

recording.addEventListener('error', () => {
  recordingStatus.textContent = 'The recording could not be loaded.';
});

const axis = 'parallel_cost(\n    get_axis("pen"),\n    get_axis("penholder")\n)';
const move = 'move_cost(\n    get_centroid("pen"),\n    get_centroid("penholder"),\n    offset=clearance_offset\n)';
const expressions = {
  axis: [axis, 'Two object-part axes supply the vectors for an orientation cost.'],
  move: [move, 'Part centroids and a clearance offset specify the relative target position.'],
  sum: [`(\n${axis}\n+\n${move}\n)`, 'Adding the two scalar costs lets the pose optimizer consider alignment and placement together.']
};

const costButtons = document.querySelectorAll('[data-cost]');
for (const button of costButtons) {
  button.addEventListener('click', () => {
    const [expression, detail] = expressions[button.dataset.cost];
    document.querySelector('#expression').textContent = expression;
    document.querySelector('#expression-detail').textContent = detail;
    for (const option of costButtons) option.setAttribute('aria-pressed', String(option === button));
  });
}

const alignButton = document.querySelector('#solve-align');
const tiltButton = document.querySelector('#solve-tilt');
const resetButton = document.querySelector('#solve-reset');
const solveStatus = document.querySelector('#solve-status');
const solveResult = document.querySelector('#solve-result');
const plot = document.querySelector('#solve-plot');
const context = plot.getContext('2d');
const colors = ['#c46a04', '#087450', '#1765bd'];

let initialScene;
let scene;
let worker;
let pendingStage;
let completedStage;

function showScene() {
  context.clearRect(0, 0, plot.width, plot.height);
  const cloudEntries = Object.values(scene.clouds);
  const points = [...cloudEntries.flat(), scene.pose];
  for (const [view, axis, horizontal] of [['Top · X/Y', 1, 24], ['Side · X/Z', 2, 498]]) {
    const xMin = Math.min(-0.15, ...points.map(point => point[0])) - 0.04;
    const xMax = Math.max(0.45, ...points.map(point => point[0])) + 0.04;
    const yMin = Math.min(axis === 1 ? -0.24 : 0, ...points.map(point => point[axis])) - 0.04;
    const yMax = Math.max(axis === 1 ? 0.20 : 0.38, ...points.map(point => point[axis])) + 0.04;
    const scale = Math.min(390 / (xMax - xMin), 320 / (yMax - yMin));
    context.fillStyle = '#eef5ef';
    context.fillRect(horizontal, 52, 438, 382);
    context.fillStyle = '#142820';
    context.font = 'bold 30px system-ui';
    context.fillText(view, horizontal, 35);

    function drawPoint(point, color, radius) {
      context.beginPath();
      const x = horizontal + 24 + (point[0] - xMin) * scale;
      const y = 409 - (point[axis] - yMin) * scale;
      context.arc(x, y, radius, 0, Math.PI * 2);
      context.fillStyle = color;
      context.fill();
    }

    cloudEntries.forEach((cloud, index) => {
      for (const point of cloud) drawPoint(point, colors[index], 7);
    });
    drawPoint(scene.pose, '#783cb1', 10);
  }
}

function updateSolveButtons() {
  alignButton.disabled = !scene || !!pendingStage || !!completedStage;
  tiltButton.disabled = !scene || !!pendingStage || completedStage !== 'align';
  resetButton.disabled = !scene || !!pendingStage || !completedStage;
}

function resetScene() {
  scene = initialScene;
  completedStage = undefined;
  solveStatus.textContent = 'Ready. Solve the cup-spout alignment first.';
  solveResult.hidden = true;
  showScene();
  updateSolveButtons();
}

function receiveSolveResult({ data }) {
  if (data.status) {
    solveStatus.textContent = data.status;
    return;
  }
  if (data.result) {
    scene = data.result;
    completedStage = pendingStage;
    solveStatus.textContent = completedStage === 'align' ? 'Alignment solved. Continue to the tilt stage.' : 'Tilt subgoal solved.';
    const xyz = scene.pose.slice(0, 3).map(value => value.toFixed(4)).join(', ');
    const residuals = scene.residuals.map(value => value.toExponential(2)).join(', ');
    solveResult.textContent = `Gripper XYZ (m)  [${xyz}]\nStage residuals  [${residuals}]`;
    solveResult.hidden = false;
    showScene();
  } else {
    solveStatus.textContent = `Solver failed. ${data.error}`;
    worker?.terminate();
    worker = undefined;
  }
  pendingStage = undefined;
  updateSolveButtons();
}

function runStage(stage) {
  pendingStage = stage;
  updateSolveButtons();
  solveStatus.textContent = worker ? 'Preparing stage…' : 'Loading Python and SciPy…';
  try {
    if (!worker) {
      worker = new Worker(new URL('./worker.js', import.meta.url));
      worker.onmessage = receiveSolveResult;
      worker.onerror = event => receiveSolveResult({ data: { error: event.message || 'Worker startup failed.' } });
    }
    worker.postMessage({ scene, stage });
  } catch (error) {
    receiveSolveResult({ data: { error: error.message } });
  }
}

alignButton.addEventListener('click', () => runStage('align'));
tiltButton.addEventListener('click', () => runStage('tilt'));
resetButton.addEventListener('click', resetScene);
fetch(new URL('./scene.json', import.meta.url)).then(response => {
  if (!response.ok) throw new Error('Could not load the example point clouds.');
  return response.json();
}).then(fixture => {
  initialScene = fixture;
  resetScene();
}).catch(error => { solveStatus.textContent = error.message; });

const partQuery = document.querySelector('#part-query');
const partMatch = document.querySelector('#part-match');
const supportRGB = document.querySelector('#support-rgb');
const supportMask = document.querySelector('#support-mask');
const supportEntries = { bowl: 'bowl', 'cup spout': 'cup-spout' };

partQuery.addEventListener('change', () => {
  // GeometryParserMatcher.retrieve_desc counts keyword matches and keeps
  // the first database entry on ties. This exhibit contains two entries.
  let bestMatch;
  let bestScore = -1;
  for (const description of Object.keys(supportEntries)) {
    const score = description.split(' ').filter(word => partQuery.value.includes(word)).length;
    if (score > bestScore) {
      bestMatch = description;
      bestScore = score;
    }
  }
  const name = supportEntries[bestMatch];
  supportRGB.src = `${name}-rgb.jpg`;
  supportRGB.alt = `RGB support image for ${bestMatch}`;
  supportMask.src = `${name}-mask.png`;
  supportMask.alt = `Binary support mask for ${bestMatch}`;
  partMatch.textContent = `Matched support entry · ${bestMatch}`;
});
