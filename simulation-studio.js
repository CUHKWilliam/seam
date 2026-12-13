import { clearStage, presentStage } from './studio.js?v=20';
import { deriveStage, stageExpression } from './constraint-geometry.js?v=20';

const task = document.querySelector('#simulation-task');
const stages = document.querySelector('#simulation-stages');
const status = document.querySelector('#simulation-status');
const rgb = document.querySelector('#simulation-rgb');
const mask = document.querySelector('#simulation-mask');
const maskRGB = document.querySelector('#simulation-mask-rgb');
const maskPhase = document.querySelector('#mask-phase');
const maskLegend = document.querySelector('#mask-legend');
const trajectoryHost = document.querySelector('#trajectory-view');
const tracePhase = document.querySelector('#optimization-phase');
const graspAxisNote = document.querySelector('#grasp-axis-note');
const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
const code = document.querySelector('#simulation-code');
const result = document.querySelector('#simulation-result');
const run = document.querySelector('#simulation-run');
const assemblyTask = document.querySelector('#assembly-task');
const assemblyStage = document.querySelector('#assembly-stage');
const previous = document.querySelector('#previous-stage');
const next = document.querySelector('#next-stage');
const replay = document.querySelector('#replay-stage');
const explanation = document.querySelector('#stage-explanation');
const solverDescription = document.querySelector('#solver-description');
assemblyTask.replaceChildren(...Array.from(task.options, option => option.cloneNode(true)));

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

function maskSummary(stage) {
  const [movingPixels, targetPixels] = stage.mask_pixels;
  if (task.value === 'pour' && stage.input.semantic.move.source === 'cup spout' && !movingPixels) {
    return 'Cup spout hidden in this camera · See its axis in the 3D view';
  }
  if (task.value !== 'lid') return `${movingPixels} moving-part px · ${targetPixels} receptacle px`;
  return targetPixels ? `${targetPixels} visible rim px · MuJoCo geometry` : 'Rim occluded by the lid';
}

function showStage(index, executed = false, solved) {
  activeStage = index;
  const stage = recording.stages[index];
  for (const [position, button] of Array.from(stages.children).entries()) {
    button.setAttribute('aria-pressed', String(position === index));
  }
  maskRGB.src = directory + stage.mask.replace('-mask.jpg', '-rgb.jpg');
  mask.src = directory + stage.mask + (task.value === 'lid' ? '?v=11' : '');
  const lidAlignment = task.value === 'lid' && stage.input.semantic.move.source === 'lid center';
  maskPhase.textContent = maskSummary(stage);
  const pour = task.value === 'pour';
  const [movingPixels, targetPixels] = stage.mask_pixels;
  const cupPart = index < 3 ? 'cup handle' : 'cup spout';
  maskLegend.textContent = pour
    ? [movingPixels && `Magenta: ${cupPart}`, targetPixels && 'Cyan: bowl rim'].filter(Boolean).join(' · ')
    : task.value === 'lid'
    ? (lidAlignment ? 'Magenta: lid disc · Amber: opening rim · Crosses: alignment centers' : 'Magenta: lid knob · Amber: opening rim')
    : 'Green: moving part · Blue: receptacle';
  const { move, rotation } = stage.input.semantic;
  const step = `Stage ${index + 1} of ${recording.stages.length} · ${stage.title}`;
  const reference = rotation
    ? ` Both tilts share the pre-tilt pose (rotation_reference). Target: ${rotation.angle_deg}° from that pose.`
    : '';
  explanation.textContent = step + reference;
  solverDescription.textContent = rotation
    ? 'Live pose solve · spout position and wrist-frame alignment. The recorded spout axis and absolute angle set the target orientation.'
    : 'Live pose solve · distance between stage anchors and signed wrist-frame alignment. Offsets are in meters.';
  assemblyStage.value = String(index);
  previous.disabled = index === 0;
  next.disabled = index === recording.stages.length - 1;
  if (!executed && !solved) presentStage(stage, mask.src, step + reference);
  const target = pour && move.source === 'cup spout'
    ? move.target_xyz.map((value, axis) => value + move.offset[axis])
    : (lidAlignment ? move.target_xyz : null);
  trajectory?.setAlignmentTarget(target, rotation?.axis);
  const grasp = pour && index === 1;
  trajectory?.setGraspAxes(grasp);
  graspAxisNote.hidden = !grasp;
  if (!executed) {
    rgb.currentTime = stage.start;
    trajectory?.showStage(motionCapture.frames[frameNumber(stage.start)]);
  }
  if (history.get(index)?.length && !executed) {
    const trace = history.get(index);
    drawTrace(trace, trace.length, stage.goal);
  } else if (!executed) {
    tracePhase.textContent = 'Press Run task to trace the solve.';
  }
  code.textContent = stageExpression(deriveStage(stage));
  const pose = (solved || stage).goal.slice(0, 3).map(value => value.toFixed(3));
  const residuals = (solved || stage).cost.map(value => value.toExponential(2));
  const centerOffset = task.value === 'lid' ? recording.evidence.xy_error_m : null;
  result.textContent = [
    solved ? 'Live SciPy NextGoalSolver' : 'Captured SciPy NextGoalSolver',
    `Goal XYZ (m)  [${pose.join(', ')}]`,
    `Position error (m)  ${residuals[0]}`,
    `Wrist frame error (m)  ${residuals[1]}`,
    executed ? `Measured tracking error  ${(stage.tracking_error * 1000).toFixed(1)} mm` : '',
    pour && index === 1 && Number.isFinite(recording.evidence.jaw_handle_grasp_angle_deg)
      ? `Closing axis to handle axis  ${recording.evidence.jaw_handle_grasp_angle_deg.toFixed(1)}° (recorded)` : '',
    pour && index === recording.stages.length - 1 ? `Cup retained · ${recording.evidence.particles_in_bowl}/${recording.evidence.particle_count} particles in bowl (recorded)` : '',
    lidAlignment && centerOffset != null && stage.program.includes('gripper_open') ? `Final lid-to-opening XY offset  ${(centerOffset * 1000).toFixed(1)} mm (recorded)` : '',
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
  run.disabled = replay.disabled = false;
}

async function loadTask() {
  endPlayback();
  const id = ++loadId;
  recording = undefined;
  clearStage();
  assemblyTask.value = task.value;
  assemblyStage.replaceChildren();
  previous.disabled = next.disabled = replay.disabled = assemblyStage.disabled = true;
  explanation.textContent = solverDescription.textContent = '';
  maskPhase.textContent = maskLegend.textContent = '';
  graspAxisNote.hidden = true;
  tracePhase.textContent = '';
  directory = new URL(`simulation-${task.value}-`, document.baseURI).href;
  const dir = directory;
  run.disabled = true;
  stages.replaceChildren();
  history.clear();
  trajectoryHost.setAttribute("aria-busy", "true");
  maskRGB.removeAttribute('src');
  mask.removeAttribute('src');
  rgb.removeAttribute('src');
  rgb.removeAttribute('poster');
  rgb.load();
  code.textContent = result.textContent = '';
  status.textContent = 'Loading simulation…';
  try {
    loadingTrajectory ??= import('./trajectory-view.js?v=21')
      .then(({ createTrajectoryView }) => createTrajectoryView(trajectoryHost))
      .catch(() => null);
    const lid = task.value === 'lid';
    const capturePrefix = lid ? 'opening-' : (task.value === 'pour' ? 'spout-' : '');
    const runFile = capturePrefix + 'run.json' + (lid ? '?v=11' : task.value === 'pour' ? '?v=13' : '');
    const responses = await Promise.all([fetch(dir + runFile), fetch(dir + capturePrefix + 'motion.json')]);
    if (responses.some(response => !response.ok)) throw new Error('The simulation recording could not be loaded.');
    const [data, captured, viewport] = await Promise.all([...responses.map(response => response.json()), loadingTrajectory]);
    if (id !== loadId) return;
    if (!data.success || !data.stages.length) throw new Error('This recording has no successful execution.');
    if (!captured.frames?.length || !(captured.fps > 0)) throw new Error('Missing motion capture.');
    for (const stage of data.stages) {
      if (!stage.input?.semantic?.move || !(stage.end > stage.start)) {
        throw new Error(`Incomplete stage: ${stage.title}`);
      }
    }
    recording = data;
    motionCapture = captured;
    trajectory = viewport;
    trajectoryHost.setAttribute("aria-busy", "false");
    if (trajectory) trajectory.setTask(task.value, captured.frames[0]);
    else trajectoryHost.textContent = 'WebGL is unavailable. Use the simulation RGB panel.';
    rgb.src = dir + data.rgb;
    if (data.poster) rgb.poster = dir + data.poster;
    data.stages.forEach((stage, index) => {
      assemblyStage.add(new Option(`${index + 1}. ${stage.title}`, String(index)));
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = stage.title;
      button.addEventListener('click', () => selectStage(index));
      stages.append(button);
    });
    assemblyStage.disabled = false;
    showStage(0);
    ready();
  } catch (error) {
    if (id !== loadId) return;
    trajectoryHost.setAttribute('aria-busy', 'false');
    status.textContent = error.message;
    stages.replaceChildren();
    document.querySelector('#assembly-status').textContent = error.message;
  }
}

async function animateMask() {
  maskAnimation?.cancel();
  const stage = recording.stages[activeStage];
  const id = playbackId;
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
    maskPhase.textContent = maskSummary(stage);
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
  if (!worker) worker = new Worker(new URL('./worker.js?v=21', import.meta.url));
  const solver = worker;
  return new Promise((resolve, reject) => {
    const fail = error => finish(reject, error);
    const receive = ({ data }) => {
      if (data.id !== id) return;
      if (data.error) fail(new Error(data.error));
      else if (!data.result?.goal || !Array.isArray(data.result.trace)) {
        fail(new Error('Incomplete response from the pose solver.'));
      } else finish(resolve, data.result);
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
  run.disabled = replay.disabled = true;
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
    ready(stop < recording.stages.length - 1 ? 'Stage complete.' : 'Final stage complete.');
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
function selectStage(index) {
  endPlayback();
  showStage(index);
  ready('Stage selected. Replay stage to solve and watch this step.');
}

previous.addEventListener('click', () => selectStage(activeStage - 1));
next.addEventListener('click', () => selectStage(activeStage + 1));
replay.addEventListener('click', () => play(activeStage, activeStage));
assemblyStage.addEventListener('change', () => selectStage(Number(assemblyStage.value)));
assemblyTask.addEventListener('change', () => {
  task.value = assemblyTask.value;
  void loadTask();
});
task.addEventListener('change', loadTask);
loadTask();
