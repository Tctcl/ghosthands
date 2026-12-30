/** Shown once after an update. A new id shows it again, so change it together with the items. */
export const WHATS_NEW = {
  id: "alpha-7",
  title: "New in this version",
  items: [
    { title: "Agents can use browsers", text: "An empty one, or a saved session that keeps its sign-ins. You watch every step and can take over. Turn it on in Settings, Agents and permissions." },
    { title: "Your own Chrome, Edge and Firefox", text: "Hand an agent one tab with the Ghosthands extension and take it back at any time. It never sees your other tabs." },
    { title: "Apps on this computer", text: "Agents can read and use an app you allow on Windows. They let go when you move the mouse or type." },
    { title: "Choose how much agents ask", text: "Ask, YOLO light or YOLO, for each agent. YOLO light still asks before risky steps." },
    { title: "Recorded runs", text: "See what a flow did as a tree, a timeline or side by side, without the text that was typed." },
  ],
} as const;
