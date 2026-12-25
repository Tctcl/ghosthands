/** Shown once after an update. A new id shows it again, so change it together with the items. */
export const WHATS_NEW = {
  id: "alpha-6",
  title: "New in this version",
  items: [
    { title: "Agents read apps, not only pictures", text: "They get the text and values on the screen in milliseconds and can use named actions, so they are faster and need fewer screenshots." },
    { title: "An Apps page", text: "Settings, Apps shows what Ghosthands can read in each app, what agents learned about it and which helpers you allowed." },
    { title: "Helpers with a look inside", text: "Agents can write small helpers for an app. Each one waits for your OK, and the sidebar shows what it does in the background." },
    { title: "Fewer tokens", text: "Agents get a short list of tools and ask for the rest. Settings, Agents and permissions shows what each one used." },
    { title: "Activity in a sidebar", text: "Everything agents do is listed on the right. Shrink it or hide it when you need the space. It also stays in fullscreen now." },
    { title: "Record videos", text: "Record a phone's screen, with the agents' cursors if you like, or the whole app." },
  ],
} as const;
