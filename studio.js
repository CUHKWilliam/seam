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

const ASSEMBLY_PROGRAMS = {
  pen: [
    {
      rule: 'sum',
      vocab: [],
      note: 'Expand stage goal into orientation + placement costs',
      expr: 'cost = <align_cost> + <place_cost>',
      code: '# Rule: cost -> cost + cost\ncost = (\n    <align_cost>\n    + <place_cost>\n)',
    },
    {
      rule: 'axis',
      vocab: ['get_axis'],
      note: 'Extract typed direction vectors from pen and penholder',
      expr: 'get_axis("pen") -> vec,  get_axis("penholder") -> vec',
      code: 'v_pen = get_axis("pen")            # -> Vector\nv_holder = get_axis("penholder")   # -> Vector',
    },
    {
      rule: 'parallel',
      vocab: ['parallel_cost', 'get_axis'],
      note: 'Compose orientation cost from the two vectors',
      expr: 'parallel_cost(vec, vec) -> cost',
      code: 'cost = (\n    parallel_cost(get_axis("pen"), get_axis("penholder"))\n    + <place_cost>\n)',
    },
    {
      rule: 'centroid',
      vocab: ['get_centroid'],
      note: 'Query 3D centroids of pen tip and holder opening',
      expr: 'get_centroid("pen") -> pt,  get_centroid("penholder") -> pt',
      code: 'cost = (\n    parallel_cost(get_axis("pen"), get_axis("penholder"))\n    + move_cost(get_centroid("pen"), get_centroid("penholder") + <offset>)\n)',
    },
    {
      rule: 'move',
      vocab: ['move_cost', 'get_centroid', 'parallel_cost', 'get_axis'],
      note: 'Apply clearance offset (pt -> pt + offset) and bind move_cost',
      expr: 'move_cost(pt, pt + offset) -> cost',
      code: 'cost = (\n    parallel_cost(get_axis("pen"), get_axis("penholder"))\n    + move_cost(\n        get_centroid("pen"),\n        get_centroid("penholder") + [0, 0, 0.08]\n    )\n)',
    },
  ],
  lid: [
    {
      rule: 'sum',
      vocab: [],
      note: 'Expand lid placement into upright alignment + seating + release',
      expr: 'cost = <align_cost> + <seat_cost> + <release>',
      code: '# Rule: cost -> cost + cost\ncost = <align_cost> + <seat_cost> + <release>',
    },
    {
      rule: 'parallel',
      vocab: ['parallel_cost', 'get_axis'],
      note: 'Align lid normal axis with pot opening axis',
      expr: 'parallel_cost(get_axis("lid"), get_axis("pot opening")) -> cost',
      code: 'cost = (\n    parallel_cost(get_axis("lid"), get_axis("pot opening"))\n    + <seat_cost>\n)',
    },
    {
      rule: 'move',
      vocab: ['move_cost', 'get_centroid'],
      note: 'Translate lid center directly onto pot opening centroid',
      expr: 'move_cost(get_centroid("lid"), get_centroid("pot opening") + [0, 0, 0.007])',
      code: 'cost = (\n    parallel_cost(get_axis("lid"), get_axis("pot opening"))\n    + move_cost(\n        get_centroid("lid"),\n        get_centroid("pot opening") + [0, 0, 0.007]\n    )\n)',
    },
    {
      rule: 'gripper',
      vocab: ['gripper_open', 'move_cost', 'parallel_cost', 'get_axis', 'get_centroid'],
      note: 'Append gripper_open() once the lid is seated',
      expr: 'cost + gripper_open()',
      code: 'cost = (\n    parallel_cost(get_axis("lid"), get_axis("pot opening"))\n    + move_cost(\n        get_centroid("lid"),\n        get_centroid("pot opening") + [0, 0, 0.007]\n    )\n    + gripper_open()\n)',
    },
  ],
  pour: [
    {
      rule: 'sum',
      vocab: [],
      note: 'Expand pouring stage into spout positioning + cup tilt',
      expr: 'cost = <position_cost> + <tilt_cost>',
      code: '# Rule: cost -> cost + cost\ncost = <position_cost> + <tilt_cost>',
    },
    {
      rule: 'offset',
      vocab: ['get_centroid'],
      note: 'Compute target point 18.5 cm above the bowl center',
      expr: 'get_centroid("bowl center") + [-0.032, 0, 0.185] -> pt',
      code: 'target = get_centroid("bowl center") + [-0.032, 0, 0.185]',
    },
    {
      rule: 'move',
      vocab: ['move_cost', 'get_centroid'],
      note: 'Keep cup spout positioned over the bowl opening',
      expr: 'move_cost(get_centroid("cup spout"), target) -> cost',
      code: 'cost = (\n    move_cost(\n        get_centroid("cup spout"),\n        get_centroid("bowl center") + [-0.032, 0, 0.185]\n    )\n    + <tilt_cost>\n)',
    },
    {
      rule: 'rotate',
      vocab: ['rotate_cost', 'move_cost', 'get_centroid'],
      note: 'Compose rotate_cost around the Y pouring axis (105 deg)',
      expr: 'rotate_cost("cup", [0, 1, 0], 105) -> cost',
      code: 'cost = (\n    move_cost(\n        get_centroid("cup spout"),\n        get_centroid("bowl center") + [-0.032, 0, 0.185]\n    )\n    + rotate_cost("cup", [0, 1, 0], 105)\n)',
    },
  ],
};

const assemblyTask = document.querySelector('#assembly-task');
const playAssemblyBtn = document.querySelector('#play-assembly');
const assemblyStatus = document.querySelector('#assembly-status');
const derivationSteps = document.querySelector('#derivation-steps');
const expressionEl = document.querySelector('#expression');
const vocabChips = document.querySelectorAll('#vocab-chips [data-vocab]');
const grammarRows = document.querySelectorAll('#grammar-rules [data-rule]');
let assemblyId = 0;

function highlightVG(activeVocab, activeRule) {
  const activeSet = new Set(activeVocab);
  for (const chip of vocabChips) {
    chip.classList.toggle('is-active', activeSet.has(chip.dataset.vocab));
  }
  for (const row of grammarRows) {
    row.classList.toggle('is-active', row.dataset.rule === activeRule);
  }
}

async function playAssembly(animate = true) {
  const id = ++assemblyId;
  const steps = ASSEMBLY_PROGRAMS[assemblyTask.value];
  derivationSteps.replaceChildren();
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    highlightVG(s.vocab, s.rule);
    assemblyStatus.textContent = `Step ${i + 1}/${steps.length} · ${s.note}`;
    expressionEl.textContent = s.code;
    const li = document.createElement('li');
    li.innerHTML = `<code>${s.expr.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</code>`;
    derivationSteps.append(li);
    for (const prev of derivationSteps.children) prev.classList.remove('current');
    li.classList.add('current');
    if (animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      li.animate([{ opacity: 0, transform: 'translateX(-6px)' }, { opacity: 1, transform: 'translateX(0)' }], 240);
      await new Promise(r => setTimeout(r, 780));
      if (id !== assemblyId) return;
    }
  }
  assemblyStatus.textContent = `Assembled valid SEAM program (${steps.length} grammar steps).`;
}

assemblyTask?.addEventListener('change', () => void playAssembly(true));
playAssemblyBtn?.addEventListener('click', () => void playAssembly(true));
void playAssembly(false);

// SEAM RAG Support Bank D = {(K_i, P_i)} matching Section 3.4 & seam/perception.py
const SUPPORT_BANK = [
  {
    key: 'cup spout',
    aliases: ['cup spout', 'spout of cup', 'cup pouring lip'],
    totalShots: 10,
    shots: [
      { img: 'support-cup-spout-1.jpg', caption: 'Shot 1 · spout lip (opposite handle)' },
      { img: 'support-cup-spout-2.jpg', caption: 'Shot 2 · spout lip on mug' },
      { img: 'support-cup-spout-3.jpg', caption: 'Shot 3 · spout lip (flipped view)' },
    ],
  },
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
const ragButton = document.querySelector('#play-rag');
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
  if (animate) ragPair.style.opacity = '.28';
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
    left.textContent = `${item.entry.key} (${item.entry.totalShots} ${shotWord})`;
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
  bankMeta.textContent = `Showing ${winner.entry.shots.length} of ${winner.entry.totalShots} support pairs in database/${winner.entry.key}/ (green = binary support mask)`;

  ragPair.replaceChildren();
  for (const shot of winner.entry.shots) {
    const fig = document.createElement('figure');
    fig.className = 'paper-panel';
    const img = document.createElement('img');
    img.src = shot.img;
    img.alt = `${winner.entry.key} support image with binary mask overlay`;
    const cap = document.createElement('figcaption');
    cap.textContent = shot.caption;
    fig.append(img, cap);
    ragPair.append(fig);
  }
  await Promise.all(Array.from(ragPair.querySelectorAll('img')).map(img => img.decode().catch(() => {})));
  if (id !== retrievalId) return;
  ragPair.style.opacity = '';
  if (animate && !motion.matches) ragPair.animate([{ opacity: .28 }, { opacity: 1 }], 320);
}

partQuery.addEventListener('change', () => void playRetrieval(true));
ragButton.addEventListener('click', () => void playRetrieval(true));
ragSupportLink?.addEventListener('click', event => {
  event.preventDefault();
  const desired = ragSupportLink.dataset.query;
  if (desired && Array.from(partQuery.options).some(opt => opt.value === desired)) {
    partQuery.value = desired;
  }
  ragSection?.scrollIntoView({ behavior: motion.matches ? 'auto' : 'smooth', block: 'start' });
  void playRetrieval(true);
});

void playRetrieval(false);
