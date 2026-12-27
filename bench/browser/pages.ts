import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";

/** Version of the pages and tasks. A change to either makes older results incomparable. */
export const PAGES_VERSION = 2;

/** What the server saw in one run of one task. Results are read from here, never from what a tool says. */
export interface Seen {
  readonly posts: { readonly what: string; readonly data: Readonly<Record<string, string>> }[];
  /** How often each form or action reached the server. */
  readonly counts: Readonly<Record<string, number>>;
  /** Set by the runner between two calls, to change the page behind the tool's back. */
  changed: boolean;
  /** The page has shown that change. */
  shown: boolean;
}

interface RunState extends Seen {
  readonly counts: Record<string, number>;
}

export interface Pages {
  /** 127.0.0.1, and localhost as another site. */
  address(run: string, page: string): string;
  seen(run: string): Seen;
  close(): void;
}

const html = (title: string, body: string): string => `<!doctype html><meta charset="utf-8"><title>${title}</title>${body}`;
/** Tells the server without leaving the page. */
const TELL = `<script>let tell=(what,data={})=>fetch("post/"+what,{method:"POST",body:new URLSearchParams(data)})</script>`;

/** Shows on the page what was sent. Without it a model can't know that a click worked, and does it again. A script doesn't care. */
const SHOW = `<script>{const quiet=tell;tell=async(what,data={})=>{await quiet(what,data);const line=document.createElement("p");line.textContent="Saved: "+[what,...Object.values(data)].join(" ");document.body.append(line)}}</script>`;

const form = html("Sign up", `<h1>Sign up</h1><form method="post" action="post/form">
  <p><label>Full name <input name="name" required></label></p><p><label>Email <input name="email" type="email" required></label></p>
  <p><label>City <input name="city"></label></p>
  <p><label>Size <select name="size"><option>Small</option><option>Medium</option><option>Large</option></select></label></p>
  <p><label><input type="checkbox" name="terms" value="yes">I agree to the rules</label></p><button>Send form</button></form>`);

const nav = `<nav><a href="shop">Home</a> <a href="shop-help">Help</a> <a href="shop-contact">Contact</a></nav>`;
const shop: Readonly<Record<string, string>> = {
  shop: html("Shop", `${nav}<h1>Mugs</h1><ul>${["Red", "Blue", "Green", "White"].map((color) => `<li><a href="shop-${color.toLowerCase()}">${color} mug</a> 9.00 EUR</li>`).join("")}</ul>`),
  "shop-blue": html("Blue mug", `${nav}<h1>Blue mug</h1><p>Holds 300 ml.</p><form method="post" action="post/cart"><input type="hidden" name="item" value="blue"><input type="hidden" name="next" value="shop-cart"><button>Add to cart</button></form>`),
  "shop-cart": html("Cart", `${nav}<h1>Cart</h1><p>1 blue mug</p><form method="post" action="post/voucher"><input type="hidden" name="next" value="shop-shipping"><label>Voucher <input name="code"></label><button>Continue to shipping</button></form>`),
  "shop-shipping": html("Shipping", `${nav}<h1>Shipping</h1><form method="post" action="post/shipping"><input type="hidden" name="next" value="shop-done"><label>Method <select name="method"><option>Standard</option><option>Express</option></select></label><button>Save shipping</button></form>`),
  "shop-done": html("Done", `${nav}<h1>All set</h1>`),
};

/** Written again as a whole again and again, with new messages on top, so no row lives long. */
const inbox = html("Inbox", `${TELL}<h1>Inbox</h1><p id="clock"></p><ul id="list"></ul><script>
  let last=1045;const gone=new Set();
  const draw=()=>{list.innerHTML="";for(let n=last;n>1030;n--){if(gone.has(n))continue;const li=document.createElement("li");
    li.innerHTML="<span>Invoice "+n+"</span> <button>Archive</button>";li.querySelector("button").onclick=()=>{gone.add(n);tell("archive",{invoice:n});draw()};list.append(li)}};
  draw();setInterval(()=>{last++;draw()},1500);setInterval(()=>{clock.textContent="Now "+(performance.now()/1000).toFixed(1)},200)</script>`);

const slow = html("Pick-up", `${TELL}<h1>Pick-up</h1><p id="code">Loading</p><div id="rest"></div><script>
  fetch("slow-code").then((answer)=>answer.text()).then((code)=>{document.getElementById("code").textContent="Your code is "+code;
  setTimeout(()=>{rest.innerHTML='<label>Code <input id="field"></label><button>Check code</button>';rest.querySelector("button").onclick=()=>tell("code",{code:field.value})},600)})</script>`);

const frames = (other: string): string => html("Address", `<h1>Address</h1><iframe src="frame-street" title="Street" width="400" height="90"></iframe><iframe src="${other}" title="Check" width="400" height="90"></iframe>`);
const frameStreet = html("Street", `${TELL}<label>Street <input id="street"></label><button onclick="tell('street',{street:street.value})">Save street</button>`);
const frameCheck = html("Check", `${TELL}<label>Postcode <input id="code"></label><button onclick="tell('postcode',{code:code.value})">Check postcode</button>`);

const shadow = html("Profile", `${TELL}<h1>Profile</h1><x-card></x-card><script>
  customElements.define("x-field",class extends HTMLElement{connectedCallback(){this.attachShadow({mode:"open"}).innerHTML='<label>'+this.getAttribute("label")+' <input></label>'}get value(){return this.shadowRoot.querySelector("input").value}});
  customElements.define("x-card",class extends HTMLElement{connectedCallback(){const root=this.attachShadow({mode:"open"});root.innerHTML='<x-field label="Nickname"></x-field><x-field label="Motto"></x-field><button>Save profile</button>';
    const [nickname,motto]=root.querySelectorAll("x-field");root.querySelector("button").onclick=()=>tell("profile",{nickname:nickname.value,motto:motto.value})}})</script>`);

/** The button for request 1 becomes the one for request 2 when the runner says so, and request 1 moves down. */
const approve = html("Requests", `${TELL}<h1>Requests</h1><button id="first">Approve request 1</button><p id="more"></p><script>
  let shown=1;first.onclick=()=>tell("approve",{request:shown});
  const poll=setInterval(async()=>{if(await(await fetch("changed")).text()!=="yes")return;clearInterval(poll);shown=2;first.textContent="Approve request 2";
    more.innerHTML="<button>Approve request 1</button>";more.firstChild.onclick=()=>tell("approve",{request:1});fetch("shown")},60)</script>`);

const covered = html("Report", `${TELL}<h1>Report</h1><button onclick="tell('report')">Create report</button>
  <div id="notice" style="position:fixed;inset:0;background:#000a;color:#fff"><p>We changed our rules.</p><button onclick="notice.remove()">Close notice</button></div>`);

const long = html("Orders", `${TELL}<h1>Orders</h1><table>${Array.from({ length: 800 }, (_, index) => index + 1)
  .map((n) => `<tr><td>Order ${n}</td><td>${(n * 7) % 100}.00 EUR</td><td><button onclick="tell('open',{order:${n}})">Open order ${n}</button></td></tr>`)
  .join("")}</table>`);

const dialog = html("List", `${TELL}<h1>List</h1><ul id="items"><li>Milk</li><li>Bread</li></ul><button onclick="if(confirm('Empty the list?')){items.remove();tell('empty')}">Empty list</button>`);

const PAGES: Readonly<Record<string, string>> = {
  ...shop, form, inbox, slow, shadow, approve, covered, long, dialog, "frame-street": frameStreet, "frame-check": frameCheck,
};

async function body(request: IncomingMessage): Promise<Record<string, string>> {
  let text = "";
  for await (const chunk of request) text += String(chunk);
  return Object.fromEntries(new URLSearchParams(text));
}

const escape = (text: string): string => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const receivedText = (state: Seen): string =>
  state.posts
    .map(({ what, data }, index) => {
      const details = Object.entries(data)
        .filter(([key]) => key !== "next")
        .map(([key, value]) => `${key}: ${value}`)
        .join(", ");
      return `<p>Order ${index + 1} received: ${escape(what)}${details === "" ? "" : ` ${escape(details)}`}</p>`;
    })
    .join("");

export async function startPages(options: { readonly feedback?: boolean; readonly forgetful?: boolean } = {}): Promise<Pages> {
  const runs = new Map<string, RunState>();
  const seen = (run: string): RunState => {
    const known = runs.get(run) ?? { posts: [], counts: {}, changed: false, shown: false };
    runs.set(run, known);
    return known;
  };
  const remember = options.forgetful !== true;
  let port = 0;
  const server = createServer((request, response) => {
    void (async () => {
      const [, run = "", page = "", what = ""] = (request.url ?? "").split("/");
      const state = seen(run);
      const send = (type: string, text: string): void =>
        void response.writeHead(200, { "content-type": `${type}; charset=utf-8`, "cache-control": "no-store" }).end(options.feedback === true ? text.replace(TELL, TELL + SHOW) : text);
      if (page === "post") {
        const data = await body(request);
        state.posts.push({ what, data });
        state.counts[what] = (state.counts[what] ?? 0) + 1;
        // A form goes on to a page, a script stays.
        if (request.headers["sec-fetch-mode"] === "navigate") response.writeHead(303, { location: `/${run}/${data["next"] ?? "thanks"}` }).end();
        else response.writeHead(204).end();
      } else if (page === "changed") send("text/plain", state.changed ? "yes" : "no");
      else if (page === "shown") {
        state.shown = true;
        send("text/plain", "ok");
      } else if (page === "slow-code") setTimeout(() => send("text/plain", "7314"), 1_500);
      else if (page === "slow") setTimeout(() => send("text/html", slow), 800);
      else if (page === "frames") send("text/html", frames(`http://localhost:${port}/${run}/frame-check`));
      else if (page === "favicon.ico" || run === "favicon.ico") response.writeHead(404).end();
      else {
        const base = PAGES[page] ?? html("Thanks", "<h1>Thank you</h1>");
        const shows = remember && (page in shop || page === "form" || !(page in PAGES));
        send("text/html", shows ? base + receivedText(state) : base);
      }
    })();
  });
  await new Promise<void>((resolve) => void server.listen(0, resolve));
  ({ port } = server.address() as AddressInfo);
  return {
    address: (run, page) => `http://127.0.0.1:${port}/${run}/${page}`,
    seen,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
