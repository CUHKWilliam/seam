const task = document.querySelector('#simulation-task');
const stages = document.querySelector('#simulation-stages');
const status = document.querySelector('#simulation-status');
const rgb = document.querySelector('#simulation-rgb');
const mask = document.querySelector('#simulation-mask');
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

function showStage(index, executed = false, solved) {
  activeStage = index;
  const stage = recording.stages[index];
  for (const [position, button] of Array.from(stages.children).entries()) {
    button.setAttribute('aria-pressed', String(position === index));
  }
  mask.src = directory + stage.mask;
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
  rgb.pause();
  range = undefined;
}

function ready(message = 'Ready to replay the optimized simulation trace.') {
  status.textContent = message;
  run.disabled = false;
  step.disabled = false;
  reset.disabled = false;
}

async function loadTask() {
  endPlayback();
  const id = ++loadId;
  directory = new URL(`simulation-${task.value}-`, document.baseURI).href;
  const dir = directory;
  run.disabled = step.disabled = reset.disabled = true;
  stages.replaceChildren();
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
  run.disabled = step.disabled = true;
  status.textContent = `Optimizing · ${stage.title}`;
  try {
    const solved = await solveStage(stage, id);
    if (id !== playbackId) return;
    const difference = Math.hypot(...solved.goal.slice(0, 3).map((value, index) => value - stage.goal[index]));
    const alignment = Math.abs(solved.goal.slice(3).reduce((sum, value, index) => sum + value * stage.goal[index + 3], 0));
    if (!Number.isFinite(difference) || difference > .002 || !(alignment >= .999)) {
      throw new Error('The browser solution differs from the captured target pose.');
    }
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
  if (view.value !== 'solver') endPlayback();
});
loadTask();
