import { deriveStage, stageExpression, stageStart } from './constraint-geometry.js?v=20';

const recording = document.querySelector('#recording');
const recordingStatus = document.querySelector('#recording-status');
const recordings = { pot: 'Fit the pot lid', basket: 'Place the object in the basket', pour: 'Pour into the bowl' };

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

for (const button of document.querySelectorAll('[data-recording]')) {
  button.addEventListener('click', () => {
    if (button.getAttribute('aria-pressed') !== 'true') selectRecording(button.dataset.recording);
  });
}

recording.addEventListener('error', () => {
  recordingStatus.textContent = 'The recording could not be loaded.';
});

const assembly = document.querySelector('#pipeline-representation');
const pauseButton = document.querySelector('#assembly-pause');
const restartButton = document.querySelector('#assembly-restart');
const instruction = document.querySelector('#assembly-instruction');
const assemblyStatus = document.querySelector('#assembly-status');
const expressionEl = document.querySelector('#expression');
const vocabChips = assembly.querySelectorAll('[data-vocab]');
const grammarRows = assembly.querySelectorAll('[data-rule]');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
let assemblyTimer;
let assemblyVisible = false;

function renderAssembly(status, before, changed = '', after = '', rule = '', vocab = []) {
  assemblyStatus.textContent = status;
  for (const chip of vocabChips) chip.classList.toggle('is-active', vocab.includes(chip.dataset.vocab));
  for (const row of grammarRows) row.classList.toggle('is-active', row.dataset.rule === rule);
  expressionEl.replaceChildren(before);
  if (changed) {
    const mark = document.createElement('mark');
    mark.className = 'assembly-replacement';
    mark.textContent = changed;
    expressionEl.append(mark, after);
  }
}

let steps = [];
let cursor = 0;
let expression = stageStart;
let paused = false;

function scheduleStep() {
  clearTimeout(assemblyTimer);
  pauseButton.disabled = !steps.length || cursor === steps.length;
  pauseButton.textContent = paused ? 'Resume' : 'Pause';
  if (!assemblyVisible || paused || !steps.length || cursor === steps.length) return;
  assemblyTimer = setTimeout(advance, 780);
}

function advance() {
  const [rule, vocab, from, to] = steps[cursor++];
  const at = from ? expression.indexOf(from) : expression.length;
  const before = expression.slice(0, at);
  const after = expression.slice(at + from.length);
  const status = from ? from + ' → ' + to.trim().split('\n')[0] : 'Gripper action after motion';
  renderAssembly(status, before, to, after, rule, vocab);
  expression = before + to + after;
  if (cursor === steps.length) assemblyStatus.textContent = 'Complete stage program';
  scheduleStep();
}

function startAssembly() {
  paused = false;
  cursor = reducedMotion.matches ? steps.length : 0;
  expression = reducedMotion.matches ? stageExpression(steps) : stageStart;
  renderAssembly(cursor ? 'Complete stage program' : 'Start with the stage cost', expression);
  scheduleStep();
}

pauseButton.addEventListener('click', () => {
  paused = !paused;
  scheduleStep();
});
restartButton.addEventListener('click', startAssembly);
reducedMotion.addEventListener('change', startAssembly);
new IntersectionObserver(([entry]) => {
  assemblyVisible = entry.isIntersecting;
  scheduleStep();
}).observe(expressionEl);

// SEAM RAG Support Bank D = {(K_i, P_i)} matching Section 3.4 & seam/perception.py
function paperCase(key, aliases, slug) {
  return {
    key, aliases,
    queryResult: `query-${slug}-seam.png`,
    shots: [1, 2].map(number => ({
      img: `support-${slug}-paper-${number}.png`,
      caption: `Support ${number} · RGB and binary mask`,
    })),
  };
}

const SUPPORT_BANK = [
  { ...paperCase('cup spout', ['cup spout', 'spout of cup', 'cup pouring lip'], 'cup-spout'), totalShots: 10 },
  paperCase('teapot opening', ['teapot opening', 'opening of teapot', 'teapot mouth'], 'teapot-opening'),
  paperCase('flower stem', ['flower stem', 'stem of flower'], 'flower-stem'),
  {
    key: 'cup handle',
    aliases: ['cup handle', 'handle of cup', 'mug handle'],
    totalShots: 4,
    shots: [
      { img: 'support-cup-handle-1.jpg', caption: 'Shot 1 · cup handle mask' },
    ],
  },
  {
    key: 'bowl',
    aliases: ['bowl', 'body of bowl', 'bowl opening'],
    totalShots: 5,
    shots: [
      { img: 'support-bowl-1.jpg', caption: 'Shot 1 · bowl support mask' },
      { img: 'support-bowl-2.jpg', caption: 'Shot 2 · bowl support mask' },
    ],
  },
  {
    key: 'cup bottom',
    aliases: ['cup bottom', 'bottom of cup', 'cup base'],
    totalShots: 11,
    shots: [
      { img: 'support-cup-bottom-1.jpg', caption: 'Shot 1 · cup bottom mask' },
    ],
  },
  {
    key: 'water bottle opening',
    aliases: ['water bottle opening', 'bottle mouth', 'bottle rim'],
    totalShots: 1,
    shots: [],
  },
  {
    key: 'plate',
    aliases: ['plate', 'dish'],
    totalShots: 1,
    shots: [],
  },
];

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const curr = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr.push(Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost));
    }
    prev = curr;
  }
  return prev[b.length];
}

function normalizePhrase(text) {
  return text.toLowerCase().replace(/\b(the|a|an|of|on|in|to)\b/g, ' ').replace(/\s+/g, ' ').trim();
}

function scoreEntry(query, entry) {
  const qNorm = normalizePhrase(query);
  const qTokens = new Set(qNorm.split(' ').filter(Boolean));
  const qCanonical = [...qTokens].sort().join(' ');
  let bestDist = Infinity;
  let bestOverlap = -1;
  let bestAlias = entry.key;
  for (const alias of entry.aliases) {
    const aNorm = normalizePhrase(alias);
    const aTokens = aNorm.split(' ').filter(Boolean);
    const overlap = aTokens.filter(t => qTokens.has(t)).length;
    const dist = Math.min(levenshtein(qNorm, aNorm), levenshtein(qCanonical, [...aTokens].sort().join(' ')));
    if (overlap > bestOverlap || (overlap === bestOverlap && dist < bestDist)) {
      bestOverlap = overlap;
      bestDist = dist;
      bestAlias = alias;
    }
  }
  return { entry, overlap: bestOverlap, dist: bestDist, alias: bestAlias };
}

const partQuery = document.querySelector('#part-query');
const partMatch = document.querySelector('#part-match');
const ragOutput = document.querySelector('#rag-output');
const queryResult = ragOutput.querySelector('img');
const queryCaption = ragOutput.querySelector('figcaption');
const ragRanks = document.querySelector('#rag-ranks');
const ragPair = document.querySelector('#rag-pair');
const bankMeta = document.querySelector('#support-bank-meta');
const stageMask = document.querySelector('#stage-mask-example');
const partSource = document.querySelector('#part-source');
const stageOption = new Option('Stage geometry', 'stage');
partQuery.prepend(stageOption);
const ragSection = document.querySelector('#pipeline-rag');
const ragSupportLink = document.querySelector('#rag-support-link');
const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
let retrievalId = 0;

function pause(duration) {
  return new Promise(resolve => setTimeout(resolve, motion.matches ? 0 : duration));
}

async function playRetrieval(animate = true) {
  const id = ++retrievalId;
  const query = partQuery.value;
  ragRanks.replaceChildren();
  ragPair.replaceChildren();
  ragOutput.hidden = true;
  const useGeometry = query === 'stage';
  stageMask.hidden = !useGeometry;
  ragPair.hidden = useGeometry;
  ragRanks.hidden = useGeometry;
  ragSection.querySelector('.support-bank-header').hidden = useGeometry;
  ragSection.querySelector('.pipeline-link').hidden = useGeometry;
  ragSection.querySelector('h4').hidden = useGeometry;
  if (useGeometry) {
    partMatch.textContent = 'This stage uses recorded geometry. Select a bank example to explore retrieval.';
    return;
  }
  partMatch.textContent = `Query desc · “${query}”`;
  if (animate) await pause(240);
  if (id !== retrievalId) return;

  const scored = SUPPORT_BANK.map(entry => scoreEntry(query, entry)).sort(
    (a, b) => (b.overlap - a.overlap) || (a.dist - b.dist)
  );

  for (let i = 0; i < scored.length; i++) {
    const item = scored[i];
    const row = document.createElement('li');
    const left = document.createElement('span');
    const right = document.createElement('span');
    const shotWord = item.entry.totalShots === 1 ? 'shot' : 'shots';
    left.textContent = item.entry.totalShots ? `${item.entry.key} (${item.entry.totalShots} ${shotWord})` : item.entry.key;
    right.textContent = `overlap ${item.overlap} · edit dist ${item.dist}`;
    row.append(left, right);
    if (i === 0) row.classList.add('winner');
    ragRanks.append(row);
    if (animate && !motion.matches) {
      row.animate([{ opacity: 0 }, { opacity: 1 }], 180);
      await pause(110);
      if (id !== retrievalId) return;
    }
  }

  const winner = scored[0];
  partMatch.textContent = `Matched bank entry “${winner.entry.key}” (alias “${winner.alias}”, edit dist ${winner.dist})`;
  const shotCount = winner.entry.totalShots
    ? `Showing ${winner.entry.shots.length} of ${winner.entry.totalShots} support images`
    : `Showing ${winner.entry.shots.length} published support pairs`;
  bankMeta.textContent = winner.entry.queryResult
    ? `${shotCount} · RGB and binary mask examples from the appendix`
    : `${shotCount} · Support masks only. No published query prediction for this entry.`;

  ragPair.replaceChildren();
  for (const shot of winner.entry.shots) {
    const fig = document.createElement('figure');
    fig.className = 'paper-panel';
    const img = document.createElement('img');
    img.src = shot.img;
    img.alt = `${winner.entry.key} support RGB and binary mask`;
    const cap = document.createElement('figcaption');
    cap.textContent = shot.caption;
    fig.append(img, cap);
    ragPair.append(fig);
  }
  await Promise.all(Array.from(ragPair.querySelectorAll('img')).map(img => img.decode().catch(() => {})));
  if (id !== retrievalId) return;
  if (animate && !motion.matches) {
    ragPair.animate([{ opacity: .28 }, { opacity: 1 }], 320);
    await pause(750);
    if (id !== retrievalId) return;
  }
  if (winner.entry.queryResult) {
    queryResult.src = winner.entry.queryResult;
    queryResult.alt = `SEAM query image with the predicted ${winner.entry.key} mask highlighted in red`;
    queryCaption.textContent = `Query RGB with SEAM's predicted ${winner.entry.key} mask · Fig. 3`;
    await queryResult.decode().catch(() => {});
    if (id !== retrievalId) return;
    ragOutput.hidden = false;
    if (animate && !motion.matches) ragOutput.animate([{ opacity: 0 }, { opacity: 1 }], 360);
  }
}

partQuery.addEventListener('change', () => {
  partSource.textContent = partQuery.value === 'stage' ? stageOption.text : 'Exploring a support bank example';
  void playRetrieval(true);
});
ragSupportLink?.addEventListener('click', event => {
  event.preventDefault();
  const desired = ragSupportLink.dataset.query;
  if (desired && Array.from(partQuery.options).some(opt => opt.value === desired)) {
    partQuery.value = desired;
  }
  ragSection?.scrollIntoView({ behavior: motion.matches ? 'auto' : 'smooth', block: 'start' });
  void playRetrieval(true);
});

export function clearStage() {
  steps = [];
  scheduleStep();
  restartButton.disabled = true;
  renderAssembly('Loading stage…', '');
  instruction.textContent = '';
  retrievalId++;
  ragSupportLink.hidden = true;
  ragSection.hidden = true;
}

export function presentStage(stage, maskUrl, description) {
  steps = deriveStage(stage);
  instruction.textContent = description;
  restartButton.disabled = false;
  startAssembly();

  const { source, target } = stage.input.semantic.move;
  const part = source === 'cup spout' ? source : target;
  const query = {
    'cup handle': 'the handle of the cup',
    'cup spout': 'cup spout',
    'pot opening': 'teapot opening',
  }[part];
  const label = query === 'teapot opening' ? query : part;
  const entry = SUPPORT_BANK.find(item => item.key === label);
  stageOption.text = `Stage geometry · ${stage.title}`;
  stageMask.querySelector('img').src = maskUrl;
  stageMask.querySelector('figcaption').textContent = `${stage.title} · MuJoCo geometry IDs`;
  partSource.textContent = `Selected stage · ${stage.title}`;
  partQuery.value = query || 'stage';
  ragSection.hidden = false;
  void playRetrieval(false);

  ragSupportLink.hidden = !entry || !query;
  if (!query || !entry) return;
  ragSupportLink.dataset.query = query;
  const thumbnails = ragSupportLink.querySelectorAll('img');
  thumbnails.forEach((image, index) => {
    const shot = entry.shots[index];
    image.hidden = !shot;
    if (shot) {
      image.src = shot.img;
      image.alt = shot.caption;
    } else image.removeAttribute('src');
  });
  document.querySelector('#rag-support-label').textContent = `Support bank · ${label} ↑`;
  document.querySelector('#rag-support-sub').textContent = 'Reference images from the support bank';
}
