import type { HandedTab } from "../shared/protocol.js";
import type { PopupMessage, PopupState } from "../core/controller.js";
import { getRawExtension } from "../web-ext.js";

function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (found === null) throw new Error(`Missing element ${id}.`);
  return found as unknown as T;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPopupState(value: unknown): value is PopupState {
  return isRecord(value) && isRecord(value.link) && Array.isArray(value.handed);
}

const raw = getRawExtension();
const statusDot = element<HTMLSpanElement>("statusDot");
const statusTitle = element<HTMLHeadingElement>("statusTitle");
const statusText = element<HTMLParagraphElement>("statusText");
const statusError = element<HTMLParagraphElement>("statusError");
const pairSection = element<HTMLElement>("pairSection");
const pairForm = element<HTMLFormElement>("pairForm");
const codeInput = element<HTMLInputElement>("codeInput");
const pairButton = element<HTMLButtonElement>("pairButton");
const activeTitle = element<HTMLParagraphElement>("activeTitle");
const activeAddress = element<HTMLParagraphElement>("activeAddress");
const handoverButton = element<HTMLButtonElement>("handoverButton");
const handoverNote = element<HTMLParagraphElement>("handoverNote");
const handedList = element<HTMLUListElement>("handedList");
const handedEmpty = element<HTMLParagraphElement>("handedEmpty");
const portForm = element<HTMLFormElement>("portForm");
const portInput = element<HTMLInputElement>("portInput");
const unpairButton = element<HTMLButtonElement>("unpairButton");
const message = element<HTMLParagraphElement>("message");

let latest: PopupState | undefined;
let portFilled = false;

function showMessage(text: string | undefined): void {
  if (text === undefined || text.length === 0) {
    message.textContent = "";
    message.hidden = true;
    return;
  }
  message.textContent = text;
  message.hidden = false;
}

async function request(messageToSend: PopupMessage): Promise<PopupState | undefined> {
  showMessage(undefined);
  try {
    const response: unknown = await raw.runtime.sendMessage(messageToSend);
    if (isPopupState(response)) {
      render(response);
      return response;
    }
    if (isRecord(response) && typeof response.error === "string") {
      showMessage(response.error);
      return undefined;
    }
    showMessage("The extension background didn't answer.");
    return undefined;
  } catch (error) {
    showMessage(error instanceof Error ? error.message : "The extension background didn't answer.");
    return undefined;
  }
}

function refresh(): Promise<PopupState | undefined> {
  return request({ ghosthandsPopup: "get" });
}

function renderHandedItem(tab: HandedTab): HTMLLIElement {
  const item = document.createElement("li");
  item.className = "handed-item";
  const text = document.createElement("div");
  text.className = "handed-text";
  const title = document.createElement("div");
  title.className = "handed-title";
  title.textContent = tab.title.length > 0 ? tab.title : tab.address;
  const address = document.createElement("div");
  address.className = "handed-address";
  address.textContent = tab.address;
  text.append(title, address);
  const button = document.createElement("button");
  button.type = "button";
  button.className = "secondary";
  button.textContent = "Take back";
  button.addEventListener("click", () => {
    void request({ ghosthandsPopup: "takeBack", tabId: tab.tab });
  });
  item.append(text, button);
  return item;
}

function render(state: PopupState): void {
  latest = state;
  const { link, activeTab, handed } = state;

  if (!link.paired) {
    statusTitle.textContent = "Not paired";
    statusText.textContent = "Start Ghosthands, then type the code it shows.";
    statusDot.className = "dot";
    pairSection.hidden = false;
  } else if (!link.connected) {
    statusTitle.textContent = "Not running";
    statusText.textContent = `Ghosthands isn't connected on port ${link.port}.`;
    statusDot.className = "dot error";
    pairSection.hidden = true;
  } else {
    statusTitle.textContent = "Connected";
    statusText.textContent = "Tabs you hand over can be used by agents. Every action is shown in the tab.";
    statusDot.className = "dot connected";
    pairSection.hidden = true;
  }
  if (link.error !== undefined && link.error.length > 0) {
    statusError.textContent = link.error;
    statusError.hidden = false;
  } else {
    statusError.textContent = "";
    statusError.hidden = true;
  }
  unpairButton.hidden = !link.paired;
  if (!portFilled || document.activeElement !== portInput) {
    portInput.value = String(link.port);
    portFilled = true;
  }

  if (activeTab === undefined) {
    activeTitle.textContent = "No tab selected";
    activeAddress.textContent = "";
    handoverButton.disabled = true;
    handoverButton.textContent = "Hand this tab to agents";
    handoverNote.textContent = "Open an http or https page first.";
  } else {
    activeTitle.textContent = activeTab.title.length > 0 ? activeTab.title : activeTab.address;
    activeAddress.textContent = activeTab.address;
    if (activeTab.handed) {
      handoverButton.disabled = false;
      handoverButton.textContent = "Take it back";
      handoverNote.textContent = "Agents can use this tab.";
    } else if (activeTab.canHandOver) {
      handoverButton.disabled = false;
      handoverButton.textContent = "Hand this tab to agents";
      handoverNote.textContent = "Agents can see and use this tab until you take it back.";
    } else {
      handoverButton.disabled = true;
      handoverButton.textContent = "Hand this tab to agents";
      handoverNote.textContent = activeTab.refusal ?? "This tab can't be handed over.";
    }
  }

  handedList.replaceChildren(...handed.map(renderHandedItem));
  handedEmpty.hidden = handed.length > 0;
}

pairForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const code = codeInput.value.trim();
  if (code.length === 0) {
    showMessage("Type the code Ghosthands shows.");
    return;
  }
  pairButton.disabled = true;
  void request({ ghosthandsPopup: "pair", code }).finally(() => {
    pairButton.disabled = false;
    codeInput.value = "";
  });
});

handoverButton.addEventListener("click", () => {
  const state = latest;
  if (state?.activeTab === undefined) return;
  if (state.activeTab.handed) {
    void request({ ghosthandsPopup: "takeBack", tabId: state.activeTab.tab });
  } else {
    void request({ ghosthandsPopup: "handOver", tabId: state.activeTab.tab });
  }
});

portForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const value = portInput.valueAsNumber;
  if (!Number.isInteger(value) || value < 1 || value > 65_535) {
    showMessage("Use a port from 1 to 65535.");
    return;
  }
  void request({ ghosthandsPopup: "setPort", port: value });
});

unpairButton.addEventListener("click", () => {
  void request({ ghosthandsPopup: "unpair" });
});

raw.runtime.onMessage.addListener((incoming) => {
  if (isRecord(incoming) && incoming.ghosthandsPopupChanged === true) void refresh();
  return undefined;
});

void refresh();
