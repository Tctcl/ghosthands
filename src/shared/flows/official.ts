import type { Flow } from "./format.js";

/** The official flow "small-models-first", as in docs/design/flows/flow.json. */
export const smallModelsFirstFlow: Flow = {
  format: 1,
  id: "small-models-first",
  title: "Small models first",
  root: {
    id: "goal",
    piece: "first_that_works",
    title: "Reach the goal",
    about: "Tries each branch from top to bottom until one works.",
    children: [
      {
        id: "remembered",
        piece: "replay",
        title: "Remembered steps",
        about: "Repeats what worked before, checked against the screen.",
      },
      {
        id: "small-models",
        piece: "repeat",
        title: "Small models",
        about: "Goes round until the goal is met, at most 12 times.",
        settings: { max_steps: 12 },
        children: [
          {
            id: "read",
            piece: "read_screen",
            title: "Read the screen",
            about: "Lists what is on the screen as text.",
            settings: { wait_for_page: true },
          },
          {
            id: "done",
            piece: "check_done",
            title: "Goal met?",
            about: "Code compares the screen with done_when. No model decides this.",
          },
          {
            id: "list",
            piece: "list_choices",
            title: "List choices",
            about: "Everything that can be done here, without what was tried before.",
          },
          {
            id: "pick",
            piece: "first_that_works",
            title: "Pick one",
            about: "Asks the fast model first.",
            children: [
              {
                id: "pick_fast",
                piece: "decision_model",
                title: "d1-2B",
                about: "Very fast. Says how sure it is.",
                settings: { needs: 0.5 },
              },
              {
                id: "pick_careful",
                piece: "chat_model",
                title: "Qwen3.5-4B",
                about: "Slower and more often right. Asked when d1 isn't sure.",
              },
            ],
          },
          {
            id: "act",
            piece: "act",
            title: "Do it",
            about: "Taps, scrolls or goes back.",
          },
        ],
      },
      {
        id: "agent",
        piece: "hand_back",
        title: "Hand back to the agent",
        about: "With what was tried, what is on the screen and why it stopped.",
      },
    ],
  },
};

export const officialFlows: readonly Flow[] = [smallModelsFirstFlow];

/**
 * How a remembered way is repeated today, for showing recordings of it. The hub does this in code of its own, so
 * this flow describes it and can't be started. It becomes a real flow when `achieve` moves onto the engine.
 */
export const rememberedWayFlow: Flow = {
  format: 1,
  id: "remembered-way",
  title: "Remembered way",
  root: {
    id: "goal",
    piece: "first_that_works",
    title: "Reach the goal",
    about: "Repeats what worked before, or hands back.",
    children: [
      {
        id: "way",
        piece: "repeat",
        title: "Remembered way",
        about: "One step after the other, each checked against the screen.",
        settings: { max_steps: 12 },
        children: [
          { id: "read", piece: "read_screen", title: "Read the screen", about: "Lists what is on the screen as text." },
          { id: "done", piece: "check_done", title: "Goal met?", about: "Code compares the screen with done_when." },
          { id: "act", piece: "act", title: "Next step", about: "Does the remembered step. No model is asked." },
        ],
      },
      {
        id: "agent",
        piece: "hand_back",
        title: "Hand back to the agent",
        about: "When a step doesn't fit the screen, or would send or change something.",
      },
    ],
  },
};
