// What the site may claim. Keep in step with the status table in README.md and docs/device-support.md.
// A feature moves to "tested" only after a recorded run on the device named here.

export type Status = 'tested' | 'built' | 'planned';

export const statusLabel: Record<Status, string> = {
  tested: 'Tested',
  built: 'Built, not yet tested on hardware',
  planned: 'Planned',
};

export const areas = ['Agents', 'Browsers and PC', 'Use it', 'Automate it', 'Camera and sound', 'Games', 'Fix it', 'Get it'] as const;

export interface Feature {
  area: (typeof areas)[number];
  /** Two to four words, for the board on the start page. */
  short: string;
  name: string;
  status: Status;
  on?: string;
}

const bothPhones = 'Pixel 7 Pro, Nothing Phone (A059)';

export const features: Feature[] = [
  { area: 'Use it', short: 'Live screen and touch', name: 'Live screen, touch, scroll and typing', status: 'tested', on: `${bothPhones}, Android emulator` },
  { area: 'Use it', short: 'File browser', name: 'Two-pane file browser with drag and drop', status: 'tested', on: bothPhones },
  { area: 'Use it', short: 'Extra screens', name: 'Extra virtual screens', status: 'tested', on: bothPhones },
  { area: 'Use it', short: 'Clipboard', name: 'Clipboard between PC and phone', status: 'tested', on: 'Pixel 7 Pro, Android emulator' },
  { area: 'Use it', short: 'Panel canvas', name: 'Canvas of panels, with pop-out windows, saved layouts and a command bar', status: 'built' },
  { area: 'Use it', short: 'QR pairing', name: 'Wi-Fi pairing by QR code, one-click switch from USB', status: 'built' },
  { area: 'Use it', short: 'Finds your phone again', name: 'Remembered Wi-Fi phones are found again when their address changes', status: 'tested', on: 'Nothing Phone (A059)' },
  { area: 'Use it', short: 'Unlock from the PC', name: 'Unlock button with an encrypted, saved PIN', status: 'built' },
  { area: 'Use it', short: 'Many phones at once', name: 'Several phones side by side, with one macro or your own input on all you tick', status: 'built' },
  { area: 'Use it', short: 'Your own shortcuts', name: 'Change the shortcuts, or add your own for macros, texts and agent requests', status: 'built' },
  { area: 'Use it', short: 'Wakes the screen', name: 'Says when the phone\'s screen is off, and brings the picture back', status: 'tested', on: 'Pixel 7 Pro' },
  { area: 'Use it', short: 'Read-only mode', name: 'Read-only phones: agents and scripts can look, not touch', status: 'built' },
  { area: 'Agents', short: 'Agents ask first', name: 'Agent connection over MCP, with a permission prompt', status: 'tested', on: 'Android emulator' },
  { area: 'Agents', short: 'Agent cursors', name: 'A cursor for each agent and a list of everything it did', status: 'tested', on: 'Pixel 7 Pro, Windows 11' },
  { area: 'Agents', short: 'Many steps at once', name: 'Agents do up to 20 taps, texts and keys on a phone in one call', status: 'tested', on: 'Pixel 7 Pro' },
  { area: 'Agents', short: 'Take over any time', name: 'Take over in the middle of a task, and the agent stops', status: 'tested', on: 'Windows 11' },
  { area: 'Agents', short: 'Pause all agents', name: 'One shortcut that pauses every agent, and an action log', status: 'built' },
  { area: 'Agents', short: 'Agents ask you', name: 'Agents ask you a question and wait for the answer', status: 'tested', on: 'Pixel 7 Pro' },
  { area: 'Agents', short: 'See what it saw', name: 'The picture behind each agent step', status: 'tested', on: 'Pixel 7 Pro' },
  { area: 'Agents', short: 'Control each agent', name: 'Pause one agent, limit it to chosen phones or disconnect it', status: 'tested', on: 'Pixel 7 Pro' },
  { area: 'Agents', short: 'Agents read notifications', name: 'Agents read phone notifications and wait for one to arrive', status: 'tested', on: 'Pixel 7 Pro' },
  { area: 'Agents', short: 'Agents copy files', name: 'Agents list, read and copy phone files', status: 'tested', on: 'Pixel 7 Pro' },
  { area: 'Agents', short: 'Agents wait', name: 'Agents wait until the screen changes or settles', status: 'tested', on: 'Pixel 7 Pro' },
  { area: 'Agents', short: 'Runs in the tray', name: 'Keeps working in the tray, with a small live window that shows the work and asks you', status: 'tested', on: 'Windows 11' },
  { area: 'Agents', short: 'Agents in the app', name: 'Chat with OpenCode, Claude Code, Gemini or Codex in a sidebar', status: 'tested', on: 'Pixel 7 Pro, with OpenCode' },
  { area: 'Agents', short: 'Agents see and hear', name: 'Agents take camera pictures and record up to 30 seconds of sound', status: 'built' },
  { area: 'Browsers and PC', short: 'Agents use a browser', name: 'Agents use a browser that Ghosthands starts: open, read, click, type and fill in forms', status: 'tested', on: 'Windows 11' },
  { area: 'Browsers and PC', short: 'Your own tabs', name: 'Hand an agent one tab of your own Firefox, Chrome or Edge, with your sign-ins', status: 'tested', on: 'Firefox on Windows 11' },
  { area: 'Browsers and PC', short: 'Compares products', name: 'Agents read up to ten pages at once and compare tests and prices, with sources', status: 'tested', on: 'Windows 11' },
  { area: 'Browsers and PC', short: 'Agents use programs', name: 'Agents use programs on your PC with the mouse and keyboard, on Windows', status: 'tested', on: 'Windows 11, with a small test program' },
  { area: 'Automate it', short: 'Macros', name: 'Macros on phones, in browsers and in programs: record, edit and replay', status: 'tested', on: 'Pixel 7 Pro, Windows 11' },
  { area: 'Automate it', short: 'Macros from an agent', name: 'Save what an agent just did as a macro, and replay it without AI', status: 'tested', on: 'Pixel 7 Pro, Windows 11' },
  { area: 'Automate it', short: 'Scheduled macros', name: 'Run macros on a schedule on phones and in browsers', status: 'tested', on: 'Windows 11, in a browser' },
  { area: 'Automate it', short: 'Script API', name: 'Script API, TypeScript and Python SDKs, test runner', status: 'built' },
  { area: 'Camera and sound', short: 'Both cameras at once', name: 'Front and back camera live at the same time', status: 'tested', on: bothPhones },
  { area: 'Camera and sound', short: 'Pro camera', name: 'Every back lens, manual ISO, shutter, focus and white balance, RAW photos and video in 4K at 60 fps', status: 'tested', on: 'Pixel 7 Pro' },
  { area: 'Camera and sound', short: 'Webcam in OBS', name: 'Phone camera as a webcam in OBS on Windows 11, one camera at a time', status: 'tested', on: bothPhones },
  { area: 'Camera and sound', short: 'Webcam elsewhere', name: 'Phone camera as a webcam in other programs and on Windows 10', status: 'built' },
  { area: 'Camera and sound', short: 'Virtual mic', name: 'Phone microphone as a microphone on the PC', status: 'built' },
  { area: 'Camera and sound', short: 'Phone as speaker', name: 'PC sound on the phone, or on a headset paired with it', status: 'built' },
  { area: 'Camera and sound', short: 'Audio patch panel', name: 'Patch panel that links phone and PC sound, with levels and mute', status: 'built' },
  { area: 'Camera and sound', short: 'OBS sources', name: 'Every phone screen and camera as its own source in OBS, video only', status: 'built' },
  { area: 'Camera and sound', short: 'Combined camera', name: 'Several screens and cameras in one picture, for OBS or as the webcam', status: 'built' },
  { area: 'Games', short: 'Keys and gamepad', name: 'Keys, mouse and gamepad mapped to touches in games', status: 'built' },
  { area: 'Games', short: 'Agents that play', name: 'Agents use your game controls by name, also as macro steps', status: 'built' },
  { area: 'Fix it', short: 'Dead-screen rescue', name: 'Rescue: seven guided steps, a rehearsal on an emulator, and copying files off', status: 'built' },
  { area: 'Fix it', short: 'Device doctor', name: 'Device doctor: finds connection and setup problems and offers fixes', status: 'built' },
  { area: 'Get it', short: 'adb download', name: 'One-click adb download on Windows', status: 'built' },
  { area: 'Get it', short: 'Windows installer', name: 'Windows installer', status: 'tested', on: 'Windows 11' },
  { area: 'Get it', short: 'Linux packages', name: 'AppImage, deb and rpm for Linux (x64)', status: 'built' },
  { area: 'Get it', short: 'Package managers', name: 'winget, Scoop and AUR', status: 'planned' },
];

export interface Phone {
  name: string;
  android: string;
  connection: string;
  worked: string[];
}

const worked = ['Screen and input', 'Files', 'Both cameras at once', 'Extra screen'];

export const phones: Phone[] = [
  { name: 'Pixel 7 Pro', android: '17', connection: 'USB and Wi-Fi', worked },
  { name: 'Nothing Phone (A059)', android: '16', connection: 'Wi-Fi', worked },
];

export type DeviceKind = 'phone' | 'browser' | 'computer' | 'handheld' | 'console' | 'tv' | 'headset' | 'reader';

export interface Device {
  kind: DeviceKind;
  name: string;
  /** Lit on the shelf. True only when support is tested on real hardware. */
  works: boolean;
  state: string;
  text: string;
}

export const devices: Device[] = [
  { kind: 'phone', name: 'Android phones', works: true, state: 'Works today', text: 'See the screen, touch it, type, move files, open extra screens and use every camera. Tested on two phones so far.' },
  { kind: 'browser', name: 'Browsers', works: true, state: 'Works, early', text: 'An agent gets a browser of its own, or one tab of yours. It asks about every website first. You turn this on in the app.' },
  { kind: 'computer', name: 'Your PC', works: true, state: 'Works, early', text: 'An agent uses programs with the mouse and keyboard, and lets go when you move the mouse. Windows only, and you turn it on in the app.' },
  { kind: 'handheld', name: 'Handheld consoles', works: false, state: 'Next kind', text: 'The next kind of device, after Android 1.0. It gets its own release once it has been tested on real hardware.' },
  { kind: 'console', name: 'Home consoles', works: false, state: 'Later', text: 'Not started. The plan is to see the picture and send controller input from your PC.' },
  { kind: 'tv', name: 'TVs and boxes', works: false, state: 'Later', text: 'Not started. A remote you can type on, script and hand to an agent.' },
  { kind: 'headset', name: 'Headsets', works: false, state: 'Later', text: 'Not started. Being looked at for flat panels and settings, not for playing in VR.' },
  { kind: 'reader', name: 'E-readers', works: false, state: 'Later', text: 'Not started. A small screen that would be good to script.' },
];
