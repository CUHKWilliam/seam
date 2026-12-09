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
