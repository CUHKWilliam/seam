const indexURL = 'https://cdn.jsdelivr.net/pyodide/v0.27.7/full/';
let runtime;

async function getSource(filename) {
  const response = await fetch(filename);
  if (!response.ok) throw new Error(`Could not read ${filename}`);
  return response.text();
}

async function openPython() {
  importScripts(indexURL + 'pyodide.js');
  const files = ['pose_helpers.py', 'nextgoal_solver.py', 'browser_adapter.py', 'scene_constraints.py'];
  const [python, ...source] = await Promise.all([
    loadPyodide({ indexURL, packages: ['scipy'] }),
    ...files.map(getSource),
  ]);
  python.runPython(source.join('\n'));
  return python;
}

self.addEventListener('message', async ({ data }) => {
  try {
    runtime ??= openPython();
    const python = await runtime;
    const solve = python.globals.get('solve_request');
    try {
      self.postMessage({ id: data.id, result: JSON.parse(solve(JSON.stringify(data.input))) });
    } finally {
      solve.destroy();
    }
  } catch (error) {
    self.postMessage({ id: data.id, error: error.message });
  }
});
