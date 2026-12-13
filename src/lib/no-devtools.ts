/**
 * In dev, @openuidev/react-lang auto-mounts its "OpenUI Inspect" button. It sits on top of the
 * desk in screenshots and the demo video, so it's off unless the URL has ?inspect.
 * Must be imported before anything that imports @openuidev/react-lang.
 */
if (typeof window !== "undefined" && !new URLSearchParams(location.search).has("inspect")) {
  (globalThis as Record<symbol, unknown>)[Symbol.for("openui.devtools.autoMount")] = true;
}

export {};
