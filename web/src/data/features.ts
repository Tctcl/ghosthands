// What the site may claim. Keep in step with the status table in README.md and docs/device-support.md.
// A feature moves to "tested" only after a recorded run on the device named here.

export type Status = 'tested' | 'built' | 'planned';

export const statusLabel: Record<Status, string> = {
  tested: 'Tested',
  built: 'Built, not yet tested on hardware',
  planned: 'Planned',
};

export const areas = ['Use it', 'Agents', 'Automate it', 'Camera and sound', 'Games', 'Fix it', 'Get it'] as const;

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
  { area: 'Use it', short: 'Many-phone grid', name: 'Many-phone grid, with your input sent to several phones', status: 'built' },
  { area: 'Use it', short: 'Read-only mode', name: 'Read-only mode per device', status: 'planned' },
  { area: 'Agents', short: 'Agents ask first', name: 'Agent connection over MCP, with a permission prompt', status: 'tested', on: 'Android emulator' },
  { area: 'Agents', short: 'Agent cursors and pause', name: 'Agent cursors, presence badges, pause for all agents, action log', status: 'built' },
  { area: 'Agents', short: 'Agents ask you', name: 'Agents ask you a question and wait for the answer', status: 'tested', on: 'Pixel 7 Pro' },
  { area: 'Agents', short: 'See what it saw', name: 'The picture behind each agent step', status: 'tested', on: 'Pixel 7 Pro' },
  { area: 'Agents', short: 'Control each agent', name: 'Pause one agent, limit it to chosen phones or disconnect it', status: 'tested', on: 'Pixel 7 Pro' },
  { area: 'Agents', short: 'Agents read notifications', name: 'Agents read phone notifications and wait for one to arrive', status: 'tested', on: 'Pixel 7 Pro' },
  { area: 'Agents', short: 'Agents copy files', name: 'Agents list, read and copy phone files', status: 'tested', on: 'Pixel 7 Pro' },
  { area: 'Agents', short: 'Agents wait', name: 'Agents wait until the screen changes or settles', status: 'tested', on: 'Pixel 7 Pro' },
  { area: 'Agents', short: 'Tray and notifications', name: 'Tray icon and a notification when an agent needs you', status: 'built' },
  { area: 'Agents', short: 'Agents in the app', name: 'OpenCode, Claude Code, Gemini and Codex running inside the app', status: 'built' },
  { area: 'Agents', short: 'Live camera for agents', name: 'Camera, microphone and device audio streams for agents', status: 'planned' },
  { area: 'Automate it', short: 'Macros', name: 'Macros: record, edit, replay, schedule, run on several phones', status: 'built' },
  { area: 'Automate it', short: 'Script API', name: 'Script API, TypeScript and Python SDKs, test runner', status: 'built' },
  { area: 'Camera and sound', short: 'Both cameras at once', name: 'Front and back camera live at the same time', status: 'tested', on: bothPhones },
  { area: 'Camera and sound', short: 'Webcam in OBS', name: 'Phone camera as a webcam in OBS on Windows 11, one camera at a time', status: 'tested', on: bothPhones },
  { area: 'Camera and sound', short: 'Webcam elsewhere', name: 'Phone camera as a webcam in other programs and on Windows 10', status: 'built' },
  { area: 'Camera and sound', short: 'Virtual mic', name: 'Phone microphone as a microphone on the PC', status: 'built' },
  { area: 'Camera and sound', short: 'Phone as speaker', name: 'PC sound on the phone, or on a headset paired with it', status: 'built' },
  { area: 'Camera and sound', short: 'Audio patch panel', name: 'Patch panel that links phone and PC sound, with levels and mute', status: 'built' },
  { area: 'Camera and sound', short: 'OBS sources', name: 'Front camera, back camera and screen as sources in OBS', status: 'planned' },
  { area: 'Games', short: 'Keys and gamepad', name: 'Games mode: keys, mouse and gamepad mapped to touches', status: 'built' },
  { area: 'Games', short: 'Agents that play', name: 'Game macros and tools for agents that play games', status: 'planned' },
  { area: 'Fix it', short: 'Dead-screen rescue', name: 'Rescue: Wi-Fi pairing, rehearsal on an emulator, copying files off', status: 'built' },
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

export type DeviceKind = 'phone' | 'handheld' | 'console' | 'tv' | 'headset' | 'reader';

export interface Device {
  kind: DeviceKind;
  name: string;
  /** Lit on the shelf. True only when support is tested on real hardware. */
  works: boolean;
  state: string;
  text: string;
}

export const devices: Device[] = [
  { kind: 'phone', name: 'Android phones', works: true, state: 'Works today', text: 'See the screen, touch it, type, move files, open extra screens and watch both cameras. Tested on two phones so far.' },
  { kind: 'handheld', name: 'Handheld consoles', works: false, state: 'Next kind', text: 'The next kind of device, after Android 1.0. It gets its own release once it has been tested on real hardware.' },
  { kind: 'console', name: 'Home consoles', works: false, state: 'Later', text: 'Not started. The plan is to see the picture and send controller input from your PC.' },
  { kind: 'tv', name: 'TVs and boxes', works: false, state: 'Later', text: 'Not started. A remote you can type on, script and hand to an agent.' },
  { kind: 'headset', name: 'Headsets', works: false, state: 'Later', text: 'Not started. Being looked at for flat panels and settings, not for playing in VR.' },
  { kind: 'reader', name: 'E-readers', works: false, state: 'Later', text: 'Not started. A small screen that would be good to script.' },
];
