/** Shown once after an update. A new id shows it again, so change it together with the items. */
export const WHATS_NEW = {
  id: "alpha-7",
  title: "New in this version",
  items: [
    { title: "Agents can use browsers", text: "An empty browser or a saved session that keeps its sign-ins. You watch every step and can take over. Turn it on in Connect or Settings." },
    { title: "Your own Chrome, Edge and Firefox", text: "Hand an agent one tab with the Ghosthands extension and take it back when you like. It never sees your other tabs." },
    { title: "Read several pages in one call", text: "Agents can read up to 10 pages in one call and get their text, product data, links or matching parts." },
    { title: "Many steps on a phone", text: "Agents can tap, type, scroll and open in up to 20 steps in one call." },
    { title: "Compare products", text: "Agents can read search results and offers as a list, and the compare_products prompt guides tests and prices with sources and dates. Tested in code with real Chrome and Firefox." },
    { title: "Picture names", text: "When a shop is shown only as a logo, browser_read writes the logo's name into the page text and list rows." },
    { title: "Apps on this computer", text: "Agents can read and use an app you allow on Windows. They let go when you move the mouse or type." },
    { title: "Helpers on every device", text: "Agents can write helpers for apps, websites and desktop programs. Each waits for your OK unless you allow helpers in YOLO." },
    { title: "Fast rules for games", text: "Adapters can look on every new frame while rules run and replay changed rules on the last moments without touching the phone." },
    { title: "Macros on every device", text: "Record and run macros on phones, browsers and programs from a side panel. One macro can use several devices, and schedules run it for you." },
    { title: "Choose how much agents ask", text: "Ask, YOLO light or YOLO, for each agent. YOLO light still asks before risky steps." },
    { title: "Keep running in the tray", text: "Turn it on in Settings, General. Closing the window then leaves Ghosthands running for your agents, with a small window that shows what they do." },
    { title: "Recorded runs", text: "See what a flow did as a tree, a timeline or side by side, without the text that was typed." },
  ],
} as const;
