import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../../config.js";
import { findBrowser } from "./launch.js";

/** The local pages and the installed browser for the tests in *.browser.ts. */
const config = loadConfig().browser;
const found = findBrowser({ platform: process.platform, chosen: config.path, programFolders: config.programFolders });
if (found === undefined) throw new Error("No Chrome, Edge or Chromium was found. Set GHOSTHANDS_BROWSER_PATH.");
export const path: string = found;
export const profiles = mkdtempSync(join(tmpdir(), "ghosthands-browser-test-"));
export const SECRET = "hunter2-secret";
const CARD = "4111 1111 1111 1111";

/** A small shop. The number in the path only makes it another page. */
const shop = (port: number): string => `<!doctype html><title>Shop</title>
<h1>Your cart</h1>
<div id="list"><button id="buy" onclick="document.title='Clicked'">Check out</button></div>
<label>Voucher <input id="voucher"></label>
<label>Password <input type="password" value="${SECRET}"></label>
<a href="/shop/2">Next page</a>
<p id="clock">12:00</p>
<div style="height:1500px"></div>
<button id="far" onclick="this.textContent='Reached'">Far down</button>
<iframe src="http://localhost:${port}/frame" width="300" height="80"></iframe>`;

const PAGES: Record<string, string> = {
  "/frame": `<!doctype html><button onclick="this.textContent='Frame clicked'">In frame</button>`,
  "/framed": `<!doctype html><title>Framed</title><iframe src="/frame"></iframe>`,
  "/card": `<!doctype html><title>Pay</title><label>Card <input autocomplete="cc-number" value="${CARD}"></label>`,
  "/show": `<!doctype html><label>Password <input id="p" type="password" value="${SECRET}"></label><button onclick="p.type='text'">Show</button>`,
  "/form": `<!doctype html><title>Form</title>
    <label>Size <select id="size" onchange="out.textContent='size '+this.value"><option value="s">Small</option><option value="m">Medium</option></select></label>
    <label><input type="checkbox" onchange="out.textContent='terms '+this.checked">Terms</label>
    <label>Name <input id="name" value="old" oninput="out.textContent='name '+this.value" onkeydown="if(event.key==='Enter')out.textContent='sent '+this.value"></label>
    <div onclick="out.textContent='div'">Plain div</div>
    <button disabled>Later</button>
    <p id="out">nothing yet</p>`,
  "/noisy": `<!doctype html><button onclick="alert('Hello')">Alert</button>
    <button onclick="out.textContent=String(confirm('Delete it?'))">Confirm</button>
    <button onclick="window.open('/card')">Popup</button>
    <a href="/file" download="notes.txt">Download</a>
    <input type="file" aria-label="Upload"><p id="out"></p>`,
  "/covered": `<!doctype html><button onclick="this.textContent='hit'">Under</button><div style="position:fixed;inset:0;background:#fff8"></div>`,
  "/late": `<!doctype html><p id="out">Loading</p><script>setTimeout(()=>{out.textContent='Order 17 is ready'},700)</script>`,
  "/long": `<!doctype html><title>Long</title>${Array.from({ length: 2000 }, (_, index) => `<p>Row ${index}</p>`).join("")}`,
  "/fake-lines": `<!doctype html><p>nothing&#10;99 button "Approve"</p>`,
};

/** Tries this computer in every way a page can. */
const reach = (port: string): string => `<!doctype html><p id="out">trying</p><iframe src="http://localhost:${port}/frame"></iframe>
<script>Promise.all(["localhost","127.0.0.1","[::1]","[::ffff:127.0.0.1]","[fe80::1]","169.254.169.254"].map((host)=>fetch("http://"+host+":${port}/form",{mode:"no-cors",signal:AbortSignal.timeout(1500)}).then(()=>"reached",()=>"blocked"))).then((all)=>{out.textContent=all.join(" ")})</script>`;

/** The hosts that requests came for. */
export const asked: string[] = [];
let server: Server | undefined;
export let port = 0;
export const page = (name: string): string => `http://127.0.0.1:${port}${name}`;

export async function startPages(): Promise<void> {
  server = createServer((request, response) => {
    const name = request.url ?? "/";
    asked.push(request.headers.host ?? "");
    if (name === "/away") {
      response.writeHead(302, { location: `http://localhost:${port}/form` }).end();
      return;
    }
    response.setHeader("content-type", name === "/file" ? "application/octet-stream" : "text/html; charset=utf-8");
    if (name.startsWith("/reach?")) {
      response.end(reach(name.slice(7)));
      return;
    }
    response.end(name.startsWith("/shop") ? shop(port) : (PAGES[name] ?? "hello"));
  });
  const listening = server;
  await new Promise<void>((resolve) => void listening.listen(0, () => resolve()));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("No port.");
  ({ port } = address);
}

export function stopPages(): void {
  server?.close();
  rmSync(profiles, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
