const indexURL = "https://cdn.jsdelivr.net/pyodide/v0.27.7/full/";
let runtime;

async function readSource(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Could not load ${path}`);
  return response.text();
}

async function openPython() {
  importScripts(indexURL + "pyodide.js");
  const [python, ...sources] = await Promise.all([
    loadPyodide({ indexURL, packages: ["scipy"] }),
    ...["pose_helpers.py", "nextgoal_solver.py", "browser_adapter.py"].map(readSource),
  ]);
  python.runPython(sources.join("\n"));
  return python;
}

self.addEventListener("message", async ({ data }) => {
  try {
    runtime ??= openPython();
    const [python, program] = await Promise.all([runtime, readSource(data.stage + ".py")]);
    self.postMessage({ status: "Solving with SciPy…" });
    const solve = python.globals.get("solve_stage");
    try {
      self.postMessage({ result: JSON.parse(solve(JSON.stringify(data.scene), program)) });
    } finally {
      solve.destroy();
    }
  } catch (error) {
    self.postMessage({ error: error.message });
  }
});
