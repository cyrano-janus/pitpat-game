/**
 * Laeuft ein Bauzeit-Werkzeug mit Vites Modulaufloesung.
 *
 * Warum nicht einfach `node tools/route/build.ts`: Node 24 kann zwar
 * TypeScript direkt ausfuehren, verlangt in ESM aber Dateiendungen in
 * relativen Importen. Der Streckenkern unter src/ nutzt den im Projekt
 * ueblichen endungslosen Bundler-Stil, und den soll ein Werkzeug nicht
 * aufbrechen - sonst haette das Werkzeug seinen Stil dem Spielcode
 * aufgezwungen.
 *
 * Vites ssrLoadModule loest genau so auf wie die App selbst. Kosten: keine
 * zusaetzliche Abhaengigkeit, vite liegt ohnehin da.
 *
 *   node tools/run.mjs tools/route/build.ts --spec ... --out ...
 */
import { createServer } from "vite";

const [, , entry, ...args] = process.argv;
if (!entry) {
  process.stderr.write("Aufruf: node tools/run.mjs <werkzeug.ts> [argumente]\n");
  process.exit(2);
}

const server = await createServer({
  server: { middlewareMode: true },
  appType: "custom",
  logLevel: "error",
});
try {
  const mod = await server.ssrLoadModule("/" + entry.replace(/^\.?\//, ""));
  if (typeof mod.main !== "function") {
    throw new Error(`${entry} exportiert kein main(args)`);
  }
  process.exitCode = (await mod.main(args)) ?? 0;
} catch (error) {
  process.stderr.write(`\n${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
} finally {
  await server.close();
}
