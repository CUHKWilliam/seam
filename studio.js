import { centroidBinding, rotationBinding } from './constraint-geometry.js';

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

const STAGE_PROGRAMS = {
  "pour": "cost = move_cost(\n    'cup spout', 'bowl center',\n    relative_pos=[0.0098, 0.0006, 0.2058],\n)\ncost += rotate_cost('cup body', 'cup spout', -80)",
  "lid": "cost = move_cost(\n    'lid center', 'pot opening',\n    relative_pos=[0.0000, -0.0000, 0.0120],\n)\ngripper_open()",
  "basket": "cost = move_cost(\n    'object center', 'basket opening',\n    relative_pos=[0.0000, 0.0000, -0.0311],\n)\ngripper_open()"
};

const assembly = document.querySelector('#pipeline-representation');
const assemblyTask = document.querySelector('#assembly-task');
const assemblyStatus = document.querySelector('#assembly-status');
const expressionEl = document.querySelector('#expression');
const bindingPanel = document.querySelector('#assembly-bindings');
const bindingCode = document.querySelector('#assembly-geometry');
const vocabChips = assembly.querySelectorAll('[data-vocab]');
const grammarRows = assembly.querySelectorAll('[data-rule]');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
let assemblyTimer;
let assemblyVisible = false;

function deriveStage(program) {
  const [, source, target, offset] = program.match(/move_cost\(\s*('[^']+'), ('[^']+'),\s*relative_pos=(\[[^\]]+\])/);
  const rotation = program.match(/rotate_cost\(('[^']+'), ('[^']+'), (-?\d+)\)/);
  const steps = [];
  if (rotation) {
    steps.push(['sum', [], '⟨cost⟩', '⟨move cost⟩\ncost += ⟨rotation cost⟩']);
  }
  steps.push(
    ['move', ['move_cost'], rotation ? '⟨move cost⟩' : '⟨cost⟩',
      'move_cost(\n    ⟨source⟩, ⟨target⟩,\n    relative_pos=⟨offset⟩,\n)'],
    ['centroid', ['get_pc', 'get_centroid'], '⟨source⟩', source, centroidBinding('source', source.slice(1, -1))],
    ['centroid', ['get_pc', 'get_centroid'], '⟨target⟩', target, centroidBinding('target', target.slice(1, -1))],
    ['offset', [], '⟨offset⟩', offset],
  );
  if (rotation) {
    steps.push(
      ['rotate', ['rotate_cost'], '⟨rotation cost⟩', 'rotate_cost(⟨part⟩, ⟨axis part⟩, ⟨angle⟩)'],
      ['rotate', ['rotate_cost'], '⟨part⟩', rotation[1]],
      ['pc', ['get_pc'], '⟨axis part⟩', rotation[2],
        rotationBinding(rotation[2].slice(1, -1))],
      ['rotate', ['rotate_cost'], '⟨angle⟩', rotation[3]],
    );
  } else {
    steps.push(['gripper', ['gripper_open'], '', '\ngripper_open()']);
  }
  return steps;
}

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

function startAssembly() {
  clearTimeout(assemblyTimer);
  const program = STAGE_PROGRAMS[assemblyTask.value];
  const steps = deriveStage(program);
  const bindings = [];
  function showBindings() {
    bindingPanel.hidden = bindings.length === 0;
    bindingCode.textContent = bindings.join('\n');
  }
  if (reducedMotion.matches) {
    bindings.push(...steps.map(step => step[4]).filter(Boolean));
    showBindings();
    renderAssembly('Complete stage program', program);
    return;
  }
  showBindings();
  let expression = 'cost = ⟨cost⟩';
  renderAssembly('Start with the stage cost rule', expression);
  if (!assemblyVisible) return;
  let index = 0;

  function advance() {
    if (index === steps.length) {
      renderAssembly('Complete stage program', expression);
      assemblyTimer = setTimeout(startAssembly, 4300);
      return;
    }
    const [rule, vocab, from, to, binding] = steps[index++];
    if (binding) {
      bindings.push(binding);
      showBindings();
    }
    const at = from ? expression.indexOf(from) : expression.length;
    const before = expression.slice(0, at);
    const after = expression.slice(at + from.length);
    const status = from ? from + ' → ' + to.trim().split('\n')[0] : 'Release after solving the cost';
    renderAssembly(status, before, to, after, rule, vocab);
    expression = before + to + after;
    assemblyTimer = setTimeout(advance, 1050);
  }
  assemblyTimer = setTimeout(advance, 950);
}

assemblyTask.addEventListener('change', startAssembly);
reducedMotion.addEventListener('change', startAssembly);
const assemblyObserver = new IntersectionObserver(([entry]) => {
  assemblyVisible = entry.isIntersecting;
  startAssembly();
});
assemblyObserver.observe(expressionEl);
startAssembly();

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
    : `${shotCount} · Green shows the binary support mask`;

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

partQuery.addEventListener('change', () => void playRetrieval(true));
ragSupportLink?.addEventListener('click', event => {
  event.preventDefault();
  const desired = ragSupportLink.dataset.query;
  if (desired && Array.from(partQuery.options).some(opt => opt.value === desired)) {
    partQuery.value = desired;
  }
  ragSection?.scrollIntoView({ behavior: motion.matches ? 'auto' : 'smooth', block: 'start' });
  void playRetrieval(true);
});

const retrievalObserver = new IntersectionObserver(([entry]) => {
  if (!entry.isIntersecting) return;
  retrievalObserver.disconnect();
  if (retrievalId === 0) void playRetrieval(true);
});
retrievalObserver.observe(partQuery);
