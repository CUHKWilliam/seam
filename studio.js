const viewSelect = document.querySelector('#view-select');
const panels = document.querySelectorAll('[data-view]');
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

viewSelect.addEventListener('change', () => {
  const view = viewSelect.value;
  for (const panel of panels) panel.hidden = panel.dataset.view !== view;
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

const partQuery = document.querySelector('#part-query');
const partMatch = document.querySelector('#part-match');
const supportRGB = document.querySelector('#support-rgb');
const supportMask = document.querySelector('#support-mask');
const supportEntries = { bowl: 'bowl', 'cup spout': 'cup-spout' };

const ragButton = document.querySelector('#play-rag');
const ragRanks = document.querySelector('#rag-ranks');
const ragPair = document.querySelector('#rag-pair');
const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
let retrievalId = 0;

function pause(duration) {
  return new Promise(resolve => setTimeout(resolve, motion.matches ? 0 : duration));
}

async function playRetrieval() {
  const id = ++retrievalId;
  const query = partQuery.value;
  ragRanks.replaceChildren();
  ragPair.style.opacity = '.22';
  const candidates = [];
  partMatch.textContent = `Query · “${query}”`;
  await pause(340);
  if (id !== retrievalId) return;

  // GeometryParserMatcher.retrieve_desc counts keyword matches and keeps
  // the first database entry on ties. This exhibit contains two entries.
  let winner;
  for (const description of Object.keys(supportEntries)) {
    const words = description.split(' ');
    const matches = words.filter(word => query.includes(word));
    const row = document.createElement('li');
    const term = document.createElement('span');
    const score = document.createElement('span');
    term.textContent = description;
    score.textContent = `${matches.length} keyword match${matches.length === 1 ? '' : 'es'}`;
    row.append(term, score);
    ragRanks.append(row);
    candidates.push(row);
    if (!winner || matches.length > winner.score) winner = { description, score: matches.length, row };
    partMatch.textContent = `Scoring database entries · ${candidates.length}/${Object.keys(supportEntries).length}`;
    if (!motion.matches) row.animate([{opacity: 0}, {opacity: 1}], 240);
    await pause(280);
    if (id !== retrievalId) return;
  }
  winner.row.classList.add('winner');
  partMatch.textContent = `Matched support entry · ${winner.description}`;
  const name = supportEntries[winner.description];
  supportRGB.src = `${name}-rgb.jpg`;
  supportRGB.alt = `RGB support image for ${winner.description}`;
  supportMask.src = `${name}-mask.png`;
  supportMask.alt = `Binary support mask for ${winner.description}`;
  await Promise.all([supportRGB.decode(), supportMask.decode()]).catch(() => {});
  if (id !== retrievalId) return;
  ragPair.style.opacity = '';
  if (!motion.matches) ragPair.animate([{opacity: .22}, {opacity: 1}], 420);
}

partQuery.addEventListener('change', playRetrieval);
ragButton.addEventListener('click', playRetrieval);
document.querySelector('#open-rag').addEventListener('click', () => {
  viewSelect.value = 'segmentation';
  viewSelect.dispatchEvent(new Event('change'));
  void playRetrieval();
});
