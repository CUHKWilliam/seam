const indexURL = 'https://cdn.jsdelivr.net/pyodide/v0.27.7/full/';
let runtime;

async function getSource(filename) {
  const response = await fetch(filename);
  if (!response.ok) throw new Error(`Could not read ${filename}`);
  return response.text();
}

async function openPython() {
  importScripts(indexURL + 'pyodide.js');
  // Vendored from CUHKWilliam/SEAM-release at 0ad26fc82fba9ee544bf9595c67c7d7c1e301bb5.
  const modules = ['geometry', 'transforms', 'solver'];
  const [python, adapter, ...sources] = await Promise.all([
    loadPyodide({ indexURL, packages: ['scipy'] }),
    getSource('scene_constraints.py?v=20'),
    ...modules.map(name => getSource(`seam-${name}.py?v=20`)),
  ]);
  const directory = python.FS.cwd() + '/seam';
  python.FS.mkdirTree(directory);
  python.FS.writeFile(directory + '/__init__.py', '');
  modules.forEach((name, index) => python.FS.writeFile(`${directory}/${name}.py`, sources[index]));
  python.runPython(adapter);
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
    self.postMessage({ id: data.id, error: error.message || `Python runtime error (${error.errno ?? String(error)})` });
  }
});
