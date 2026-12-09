const task = document.querySelector('#simulation-task');
const stages = document.querySelector('#simulation-stages');
const status = document.querySelector('#simulation-status');
const rgb = document.querySelector('#simulation-rgb');
const mask = document.querySelector('#simulation-mask');
const maskRGB = document.querySelector('#simulation-mask-rgb');
const maskPhase = document.querySelector('#mask-phase');
const playMask = document.querySelector('#play-mask');
const trajectoryHost = document.querySelector('#trajectory-view');
const tracePhase = document.querySelector('#optimization-phase');
const replayOptimization = document.querySelector('#replay-optimization');
const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
const code = document.querySelector('#simulation-code');
const result = document.querySelector('#simulation-result');
const run = document.querySelector('#simulation-run');
const ragSupportLink = document.querySelector('#rag-support-link');
const simSupport1 = document.querySelector('#sim-support-1');
const simSupport2 = document.querySelector('#sim-support-2');
const ragSupportLabel = document.querySelector('#rag-support-label');

let recording;
let directory;
let activeStage = 0;
let range;
let loadId = 0;
let playbackId = 0;
let worker;
let trajectory;
let loadingTrajectory;
let motionCapture;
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
  if (ragSupportLink) {
    let entry;
    if (task.value === 'pour' && index < 3) {
      entry = { query: 'the handle of the cup', img1: 'support-cup-handle-1.jpg', img2: 'support-cup-spout-1.jpg', label: 'RAG support bank · “the handle of the cup” ↑' };
    } else if (task.value === 'pour') {
      entry = { query: 'the spout of the cup', img1: 'support-cup-spout-1.jpg', img2: 'support-cup-spout-2.jpg', label: 'RAG support bank · “the spout of the cup” ↑' };
    } else {
      entry = { query: 'the body of the bowl', img1: 'support-bowl-1.jpg', img2: 'support-bowl-2.jpg', label: 'RAG support bank · “the body of the bowl” ↑' };
    }
    ragSupportLink.dataset.query = entry.query;
    simSupport1.src = entry.img1;
    simSupport2.src = entry.img2;
    ragSupportLabel.textContent = entry.label;
  }
  if (!executed) trajectory?.showStage(motionCapture.frames[frameNumber(stage.start)]);
  if (history.has(index) && !executed) {
    const trace = history.get(index);
    drawTrace(trace, trace.length, stage.goal);
  } else if (!executed) {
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
  playMask.disabled = false;
  replayOptimization.disabled = false;
}

async function loadTask() {
  endPlayback();
  const id = ++loadId;
  directory = new URL(`simulation-${task.value}-`, document.baseURI).href;
  const dir = directory;
  run.disabled = true;
  stages.replaceChildren();
  history.clear();
  trajectoryHost.setAttribute("aria-busy", "true");
  playMask.disabled = replayOptimization.disabled = true;
  maskRGB.removeAttribute('src');
  mask.removeAttribute('src');
  rgb.removeAttribute('src');
  rgb.removeAttribute('poster');
  rgb.load();
  code.textContent = result.textContent = '';
  status.textContent = 'Loading simulation…';
  try {
    loadingTrajectory ??= import('./trajectory-view.js')
      .then(({ createTrajectoryView }) => createTrajectoryView(trajectoryHost))
      .catch(() => null);
    const responses = await Promise.all([fetch(dir + 'run.json'), fetch(dir + 'motion.json')]);
    if (responses.some(response => !response.ok)) throw new Error('The simulation recording could not be loaded.');
    const [data, captured, viewport] = await Promise.all([...responses.map(response => response.json()), loadingTrajectory]);
    if (id !== loadId) return;
    if (!data.success || !data.stages.length) throw new Error('This recording has no successful execution.');
    recording = data;
    motionCapture = captured;
    trajectory = viewport;
    trajectoryHost.setAttribute("aria-busy", "false");
    if (trajectory) trajectory.setTask(task.value, captured.frames[0]);
    else trajectoryHost.textContent = 'WebGL is unavailable. Use the simulation RGB panel.';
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

function frameNumber(time) {
  return Math.min(motionCapture.frames.length - 1, Math.round(time * motionCapture.fps));
}

function drawTrace(trace, count, goal) {
  const row = trace[count - 1];
  const start = frameNumber(recording.stages[activeStage].start);
  trajectory?.showTrial(trace, count, goal, motionCapture.frames[start].fingers);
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
  run.disabled = replayOptimization.disabled = true;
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
    trajectory?.beginExecution(stage.goal, motionCapture.frames[frameNumber(stage.start)].fingers);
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
  const firstFrame = frameNumber(stage.start);
  const lastFrame = frameNumber(stage.end);
  const measuredFrame = Math.min(lastFrame, Math.max(firstFrame, Math.floor(rgb.currentTime * motionCapture.fps + 1.001)));
  trajectory?.execute(motionCapture.frames, firstFrame, measuredFrame);
  if (rgb.currentTime >= stage.end - .025 || rgb.ended) {
    trajectory?.execute(motionCapture.frames, firstFrame, lastFrame);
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
  run.disabled = replayOptimization.disabled = true;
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
task.addEventListener('change', loadTask);
loadTask();
