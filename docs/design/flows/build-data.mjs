// Puts flow.json and the recordings into data.js, so the mock-ups open straight from disk.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
const at = (path) => new URL(path, import.meta.url);
const runs = readdirSync(at("runs/")).map((name) => JSON.parse(readFileSync(at(`runs/${name}/run.json`), "utf8")));
const flow = JSON.parse(readFileSync(at("flow.json"), "utf8"));
writeFileSync(at("data.js"), `window.GH_FLOW = ${JSON.stringify(flow)};\nwindow.GH_RUNS = ${JSON.stringify(runs)};\n`);
