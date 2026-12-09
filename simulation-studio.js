const task = document.querySelector('#simulation-task');
const stages = document.querySelector('#simulation-stages');
const status = document.querySelector('#simulation-status');
const rgb = document.querySelector('#simulation-rgb');
const mask = document.querySelector('#simulation-mask');
const maskRGB = document.querySelector('#simulation-mask-rgb');
const maskPhase = document.querySelector('#mask-phase');
const playMask = document.querySelector('#play-mask');
const tracePlot = document.querySelector('#optimization-trace');
const tracePhase = document.querySelector('#optimization-phase');
const replayOptimization = document.querySelector('#replay-optimization');
const ctx = tracePlot.getContext('2d');
const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
const code = document.querySelector('#simulation-code');
const result = document.querySelector('#simulation-result');
const run = document.querySelector('#simulation-run');
const step = document.querySelector('#simulation-step');
const reset = document.querySelector('#simulation-reset');
const view = document.querySelector('#view-select');

let recording;
let directory;
let activeStage = 0;
let range;
let loadId = 0;
let playbackId = 0;
let worker;
let maskAnimation;
const history = new Map();

function showStage(index, executed = false, solved) {
  activeStage = index;
  const stage = recording.stages[index];
  for (const [position, button] of Array.from(stages.children).entries()) {
    button.setAttribute('aria-pressed', String(position === index));
  }
  maskRGB.src = directory + stage.mask.replace('-mask.jpg', '-rgb.jpg');
  mask.src = directory + stage.mask;
  maskPhase.textContent = `${stage.mask_pixels[0]} moving-part px · ${stage.mask_pixels[1]} receptacle px`;
  if (history.has(index)) {
    const trace = history.get(index);
    drawTrace(trace, trace.length, stage.goal);
  } else {
    ctx.clearRect(0, 0, tracePlot.width, tracePlot.height);
    tracePhase.textContent = 'Run a stage to trace the solve.';
  }
  code.textContent = stage.program;
  const pose = (solved || stage).goal.slice(0, 3).map(value => value.toFixed(3));
  const residuals = (solved || stage).cost.map(value => value.toExponential(2));
  result.textContent = [
    solved ? 'Live SciPy NextGoalSolver' : 'Captured SciPy NextGoalSolver',
    `Goal XYZ (m)  [${pose.join(', ')}]`,
    `Residuals      [${residuals.join(', ')}]`,
    executed ? `Measured tracking error  ${(stage.tracking_error * 1000).toFixed(1)} mm` : '',
  ].filter(Boolean).join('\n');
}

function endPlayback() {
  playbackId += 1;
  maskAnimation?.cancel();
  rgb.pause();
  range = undefined;
}

function ready(message = 'Ready to replay the optimized simulation trace.') {
  status.textContent = message;
  run.disabled = false;
  step.disabled = false;
  reset.disabled = false;
  playMask.disabled = false;
  replayOptimization.disabled = false;
}

async function loadTask() {
  endPlayback();
  const id = ++loadId;
  directory = new URL(`simulation-${task.value}-`, document.baseURI).href;
  const dir = directory;
  run.disabled = step.disabled = reset.disabled = true;
  stages.replaceChildren();
  history.clear();
  playMask.disabled = replayOptimization.disabled = true;
  maskRGB.removeAttribute('src');
  mask.removeAttribute('src');
  rgb.removeAttribute('src');
  rgb.removeAttribute('poster');
  rgb.load();
  code.textContent = result.textContent = '';
  status.textContent = 'Loading simulation…';
  try {
    const response = await fetch(dir + 'run.json');
    if (!response.ok) throw new Error('The simulation recording could not be loaded.');
    const data = await response.json();
    if (id !== loadId) return;
    if (!data.success || !data.stages.length) throw new Error('This recording has no successful execution.');
    recording = data;
    rgb.src = dir + data.rgb;
    if (data.poster) rgb.poster = dir + data.poster;
    data.stages.forEach((stage, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = stage.title;
      button.addEventListener('click', () => {
        endPlayback();
        showStage(index);
        ready('Stage selected. Start playback to see its execution.');
      });
      stages.append(button);
    });
    showStage(0);
    ready();
  } catch (error) {
    if (id === loadId) status.textContent = error.message;
  }
}

async function animateMask() {
  maskAnimation?.cancel();
  const stage = recording.stages[activeStage];
  const id = playbackId;
  const pixels = stage.mask_pixels;
  maskPhase.textContent = 'Reading MuJoCo geom IDs…';
  await Promise.all([maskRGB.decode(), mask.decode()]).catch(() => {});
  if (playbackId !== id) return;
  const animation = mask.animate([
    { clipPath: 'inset(0 100% 0 0)', offset: 0 },
    { clipPath: 'inset(0 100% 0 0)', offset: .23 },
    { clipPath: 'inset(0 0 0 0)', offset: 1 },
  ], { duration: motion.matches ? 0 : 780, easing: 'ease-in-out' });
  maskAnimation = animation;
  await animation.finished.catch(() => {});
  if (maskAnimation === animation && playbackId === id) {
    maskPhase.textContent = `${pixels[0]} moving-part px · ${pixels[1]} receptacle px`;
  }
}

function drawTrace(trace, count, goal) {
  const first = trace[0];
  const last = trace.at(-1);
  const row = trace[count - 1];
  const log = value => Math.log10(Math.max(value, 1e-12));
  const low = log(last[1]) - .12;
  const span = Math.max(.1, log(first[1]) - low);
  const evaluations = (last[0] - first[0]) || 1;
  const points = [goal, ...trace.map(sample => sample.slice(2, 5))];
  const xMin = Math.min(...points.map(point => point[0]));
  const yMin = Math.min(...points.map(point => point[1]));
  const xSpan = Math.max(.01, Math.max(...points.map(point => point[0])) - xMin);
  const ySpan = Math.max(.01, Math.max(...points.map(point => point[1])) - yMin);
  const plotCost = sample => [30 + 205 * (sample[0] - first[0]) / evaluations,
    174 - 116 * (log(sample[1]) - low) / span];
  const plotXY = point => [288 + 200 * (point[0] - xMin) / xSpan, 174 - 116 * (point[1] - yMin) / ySpan];

  ctx.clearRect(0, 0, 520, 236);
  ctx.font = '17px system-ui';
  ctx.fillStyle = '#d7f3e4';
  ctx.fillText('Best cost · log scale', 30, 31);
  ctx.fillText('Candidate pose · XY', 288, 31);
  ctx.fillStyle = '#214136';
  ctx.fillRect(26, 45, 217, 143);
  ctx.fillRect(282, 45, 218, 143);

  function line(transform, color) {
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      const [x, y] = transform(trace[i]);
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  function marker([x, y], color, size) {
    ctx.beginPath();
    ctx.arc(x, y, size, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }

  line(plotCost, '#74d8a5');
  line(sample => plotXY(sample.slice(2, 5)), '#83c7fb');
  marker(plotXY(goal), '#ffe298', 6);
  marker(plotCost(row), '#74d8a5', 5);
  marker(plotXY(row.slice(2, 5)), '#83c7fb', 5);
  ctx.fillStyle = '#d7f3e4';
  ctx.font = '15px system-ui';
  ctx.fillText('Objective evaluations', 30, 213);
  ctx.fillText('Gold marker · solved goal', 288, 213);
  tracePhase.textContent = `Evaluation ${row[0]} · cost ${row[1].toExponential(2)}`;
}

function animateTrace(trace, goal, id) {
  if (!trace.length) return Promise.resolve();
  if (motion.matches || trace.length === 1) {
    drawTrace(trace, trace.length, goal);
    return Promise.resolve();
  }
  return new Promise(resolve => {
    let previous;
    let elapsed = 0;
    const duration = 1150;
    function frame(now) {
      if (playbackId !== id) {
        resolve();
        return;
      }
      elapsed = Math.min(duration, elapsed + Math.min(now - (previous ?? now), 50));
      previous = now;
      const count = 1 + Math.floor(elapsed / duration * (trace.length - 1));
      drawTrace(trace, count, goal);
      if (elapsed < duration) requestAnimationFrame(frame);
      else resolve();
    }
    requestAnimationFrame(frame);
  });
}

function solveStage(stage, id) {
  if (!worker) worker = new Worker(new URL('./worker.js', import.meta.url));
  const solver = worker;
  return new Promise((resolve, reject) => {
    const fail = error => finish(reject, error);
    const receive = ({ data }) => {
      if (data.id !== id) return;
      if (data.error) fail(new Error(data.error));
      else finish(resolve, data.result);
    };
    function finish(callback, value) {
      clearTimeout(timer);
      solver.removeEventListener('message', receive);
      solver.removeEventListener('error', fail);
      callback(value);
    }
    const timer = setTimeout(() => fail(new Error('Python solver startup timed out.')), 90000);
    solver.addEventListener('message', receive);
    solver.addEventListener('error', fail);
    solver.postMessage({ id, input: stage.input });
  });
}

async function play(start, stop) {
  endPlayback();
  const id = playbackId;
  const stage = recording.stages[start];
  showStage(start);
  run.disabled = step.disabled = replayOptimization.disabled = true;
  status.textContent = `Optimizing · ${stage.title}`;
  try {
    const [solved] = await Promise.all([solveStage(stage, id), animateMask()]);
    if (id !== playbackId) return;
    const difference = Math.hypot(...solved.goal.slice(0, 3).map((value, index) => value - stage.goal[index]));
    const alignment = Math.abs(solved.goal.slice(3).reduce((sum, value, index) => sum + value * stage.goal[index + 3], 0));
    if (!Number.isFinite(difference) || difference > .002 || !(alignment >= .999)) {
      throw new Error('The browser solution differs from the captured target pose.');
    }
    history.set(start, solved.trace);
    status.textContent = `Showing optimizer progress · ${stage.title}`;
    await animateTrace(solved.trace, stage.goal, id);
    if (id !== playbackId) return;
    showStage(start, false, solved);
    range = { start, stop, solved };
    status.textContent = `Replaying measured execution · ${stage.title}`;
    rgb.currentTime = stage.start;
    await rgb.play();
  } catch (error) {
    if (id !== playbackId) return;
    worker?.terminate();
    worker = undefined;
    endPlayback();
    ready(error.message || 'Playback could not start. Press Run to retry.');
  }
}

function updatePlayback() {
  if (!range || rgb.seeking) return;
  const { start, stop, solved } = range;
  const stage = recording.stages[start];
  if (rgb.currentTime >= stage.end - .025 || rgb.ended) {
    endPlayback();
    showStage(start, true, solved);
    if (start < stop) {
      void play(start + 1, stop);
      return;
    }
    ready(stop === recording.stages.length - 1 ? 'Simulation complete.' : 'Stage complete.');
  }
}

if ('requestVideoFrameCallback' in rgb) {
  const frame = () => {
    updatePlayback();
    rgb.requestVideoFrameCallback(frame);
  };
  rgb.requestVideoFrameCallback(frame);
} else {
  rgb.addEventListener('timeupdate', updatePlayback);
}
rgb.addEventListener('ended', updatePlayback);
playMask.addEventListener('click', () => void animateMask());
replayOptimization.addEventListener('click', async () => {
  endPlayback();
  const id = playbackId;
  const index = activeStage;
  const stage = recording.stages[index];
  run.disabled = step.disabled = replayOptimization.disabled = true;
  status.textContent = `Tracing optimization · ${stage.title}`;
  try {
    const trace = history.get(index) || (await solveStage(stage, id)).trace;
    if (playbackId !== id) return;
    history.set(index, trace);
    await animateTrace(trace, stage.goal, id);
    if (playbackId === id) ready('Optimization trace complete.');
  } catch (error) {
    if (playbackId !== id) return;
    worker?.terminate();
    worker = undefined;
    ready(error.message);
  }
});
run.addEventListener('click', () => play(0, recording.stages.length - 1));
step.addEventListener('click', () => play(activeStage, activeStage));
reset.addEventListener('click', () => {
  endPlayback();
  rgb.currentTime = 0;
  showStage(0);
  ready();
});
task.addEventListener('change', loadTask);
view.addEventListener('change', () => {
  if (view.value !== 'solver') {
    endPlayback();
    if (recording) ready();
  }
});
loadTask();
