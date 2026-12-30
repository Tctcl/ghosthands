import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { page, port, SECRET, startPages, stopPages } from "./test-pages.js";

const originalTake = process.env["GHOSTHANDS_TAKE"];

beforeAll(startPages);
afterAll(() => {
  if (originalTake === undefined) delete process.env["GHOSTHANDS_TAKE"];
  else process.env["GHOSTHANDS_TAKE"] = originalTake;
  stopPages();
});
afterEach(() => {
  if (originalTake === undefined) delete process.env["GHOSTHANDS_TAKE"];
  else process.env["GHOSTHANDS_TAKE"] = originalTake;
});

describe("the test pages", () => {
  const form =
    `<!doctype html><title>Form</title>
    <label>Size <select id="size" onchange="out.textContent='size '+this.value"><option value="s">Small</option><option value="m">Medium</option></select></label>
    <label><input type="checkbox" onchange="out.textContent='terms '+this.checked">Terms</label>
    <label>Name <input id="name" value="old" oninput="out.textContent='name '+this.value" onkeydown="if(event.key==='Enter')out.textContent='sent '+this.value"></label>
    <div onclick="out.textContent='div'">Plain div</div>
    <button disabled>Later</button>
    <p id="out">nothing yet</p>`;
  const shop = (): string =>
    `<!doctype html><title>Shop</title>
<h1>Your cart</h1>
<div id="list"><button id="buy" onclick="document.title='Clicked'">Check out</button></div>
<label>Voucher <input id="voucher"></label>
<label>Password <input type="password" value="${SECRET}"></label>
<a href="/shop/2">Next page</a>
<p id="clock">12:00</p>
<div style="height:1500px"></div>
<button id="far" onclick="this.textContent='Reached'">Far down</button>
<iframe src="http://localhost:${port}/frame" width="300" height="80"></iframe>`;
  const busy =
    `<!doctype html><title>Busy shop</title><div id="ads"></div><iframe src="/slow-ad" title="Ad"></iframe><script>setInterval(()=>{ads.innerHTML='<a href="#">Ad '+Date.now()+'</a>'},25)</script><form action="/busy-found"><label>Search <input type="search" name="q"></label><button>Go</button></form>`;
  const frame = `<!doctype html><button onclick="this.textContent='Frame clicked'">In frame</button>`;

  const text = async (name: string): Promise<string> => (await fetch(page(name))).text();

  it("stays byte for byte plain without a take", async () => {
    delete process.env["GHOSTHANDS_TAKE"];
    expect(await text("/form")).toBe(form);
    expect(await text("/shop/1")).toBe(shop());
    expect(await text("/busy")).toBe(busy);
    expect(await text("/frame")).toBe(frame);
  });

  it("styles the shop and form pages when a take is on, with the same elements", async () => {
    process.env["GHOSTHANDS_TAKE"] = "takes";
    const styledForm = await text("/form");
    const styledShop = await text("/shop/1");
    const styledBusy = await text("/busy");
    const styledProducts = await text("/busy-found");
    const styledLamp = await text("/busy-lamp");
    const styledFrame = await text("/frame");
    for (const html of [styledForm, styledShop, styledBusy, styledProducts, styledLamp]) {
      expect(html).toContain("<style>");
      expect(html).toContain("font-family:system-ui");
      expect(html).toContain('content:"Quietwell');
      expect(html).toContain("font-size:20px");
    }
    expect(styledForm).toContain('id="size"');
    expect(styledForm).toContain('id="name"');
    expect(styledForm).toContain('id="out"');
    expect(styledShop).toContain('id="buy"');
    expect(styledShop).toContain('id="far"');
    expect(styledShop).toContain(`value="${SECRET}"`);
    expect(styledBusy).toContain('name="q"');
    expect(styledProducts).toContain('id="list"');
    expect(styledLamp).toContain("In your cart: 1 lamp");
    expect(styledFrame).toContain("<style>");
    expect(styledFrame).toContain("button { width:100%");
  });
});
