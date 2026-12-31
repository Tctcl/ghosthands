// Titles for search results and browser tabs. They say what people search for; the pages keep their own headlines.
// Same rule as everywhere: no claim that the page itself doesn't back up.

/** Start page. Other titles get "| Ghosthands" added. */
export const homeTitle = 'Ghosthands: let AI agents use your phone, browser and PC';
export const homeTitleDe = 'Ghosthands: KI-Agenten an Handy, Browser und PC lassen';

export const pageTitles: Record<string, string> = {
  use: 'Control your Android phone from your PC',
  automate: 'Macros and scripts for Android phones, browsers and Windows programs',
  agents: 'Let AI agents control your Android phone, browser and PC (MCP)',
  browser: 'Let an AI agent use your browser and Windows programs (MCP)',
  rescue: 'Get files off a phone with a broken screen',
  camera: 'Use your Android phone as a webcam in OBS',
  sound: 'Use your phone as a PC microphone or speaker',
  games: 'Play Android games with keyboard and gamepad',
  'many-phones': 'Control several Android phones from one PC',
};

type Titles = Record<string, string>;

/** By the page's path in the docs. Pages that aren't listed keep their own title. */
export const docTitles: { en: Titles; de: Titles } = {
  en: {
    '': 'Documentation: control Android from a PC',
    adb: 'Set up adb and USB debugging',
    agents: 'Connect Claude Code, Codex or another MCP client to a phone',
    'camera-and-audio': 'Android phone as webcam and microphone on a PC',
    'compared-with-scrcpy': 'Compared with scrcpy, Vysor, Phone Link and DroidCam',
    faq: 'Questions and answers',
    games: 'Android games with keyboard, mouse and gamepad',
    'getting-started': 'Connect your Android phone to your PC',
    install: 'Install on Windows and Linux',
    macros: 'Record and replay macros on Android',
    rescue: 'Rescue an Android phone with a dead screen',
    'rooms-and-many-phones': 'Control many Android phones at once',
    'script-api': 'Script API for Android automation',
    sdks: 'TypeScript and Python SDKs for Android automation',
    'secure-screens': 'Why some Android screens stay black',
    security: 'Security and permissions for agents',
  },
  de: {
    '': 'Doku: Android-Handy am PC steuern',
    adb: 'adb und USB-Debugging einrichten',
    agents: 'KI-Agenten per MCP mit dem Handy verbinden',
    'camera-and-audio': 'Android-Handy als Webcam und Mikrofon am PC',
    'compared-with-scrcpy': 'Vergleich mit scrcpy, Vysor, Phone Link und DroidCam',
    faq: 'Fragen und Antworten',
    games: 'Android-Spiele mit Tastatur, Maus und Gamepad',
    'getting-started': 'Android-Handy mit dem PC verbinden',
    install: 'Installation unter Windows und Linux',
    macros: 'Makros auf Android aufnehmen und abspielen',
    rescue: 'Android-Handy mit defektem Display retten',
    'rooms-and-many-phones': 'Viele Android-Handys gleichzeitig steuern',
    'script-api': 'Script-API für Android-Automatisierung',
    sdks: 'SDKs für TypeScript und Python',
    'secure-screens': 'Warum manche Android-Bildschirme schwarz bleiben',
    security: 'Sicherheit und Rechte für Agenten',
  },
};
