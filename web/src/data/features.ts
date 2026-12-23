// What the site may claim. Keep in step with the status table in README.md and docs/device-support.md.
// A feature moves to "tested" only after a recorded run on the device named here.

export type Status = 'tested' | 'built' | 'planned';

export const statusLabel: Record<Status, string> = {
  tested: 'Tested',
  built: 'Built, not yet tested on hardware',
  planned: 'Planned',
};

export interface Feature {
  name: string;
  status: Status;
  on?: string;
}

export const features: Feature[] = [
  { name: 'Live screen, touch, scroll and typing', status: 'tested', on: 'Pixel 7 Pro, Nothing Phone (A059), Android emulator' },
  { name: 'Clipboard between PC and phone', status: 'tested', on: 'Pixel 7 Pro, Android emulator' },
  { name: 'Two-pane file browser with drag and drop', status: 'tested', on: 'Pixel 7 Pro, Nothing Phone (A059)' },
  { name: 'Extra virtual screens', status: 'tested', on: 'Pixel 7 Pro, Nothing Phone (A059)' },
  { name: 'Front and back camera live at the same time', status: 'tested', on: 'Pixel 7 Pro, Nothing Phone (A059)' },
  { name: 'Agent connection over MCP, with a permission prompt', status: 'tested', on: 'Android emulator' },
  { name: 'Agent cursors, presence badges, pause for all agents, action log', status: 'built' },
  { name: 'Script API, TypeScript and Python SDKs, test runner', status: 'built' },
  { name: 'Macros: record, edit, replay, schedule', status: 'built' },
  { name: 'Many-phone grid, one macro on several phones, broadcast input', status: 'built' },
  { name: 'Phone camera and microphone as a virtual camera and mic', status: 'built' },
  { name: 'Games mode: keys, mouse and gamepad mapped to touches', status: 'built' },
  { name: 'Rescue: Wi-Fi pairing, rehearsal on an emulator, copying files off', status: 'built' },
  { name: 'One-click adb download on Windows', status: 'built' },
  { name: 'Installers for Windows 10, Windows 11 and Linux (x64)', status: 'planned' },
  { name: 'Game macros and tools for agents that play games', status: 'planned' },
  { name: 'Camera, microphone and device audio streams for agents', status: 'planned' },
  { name: 'OBS browser source output', status: 'planned' },
  { name: 'Read-only mode per device', status: 'planned' },
];

export interface Phone {
  name: string;
  android: string;
  connection: string;
  worked: string;
}

export const phones: Phone[] = [
  { name: 'Pixel 7 Pro', android: '17', connection: 'USB and Wi-Fi', worked: 'Screen and input, files, both cameras at once, extra screen' },
  { name: 'Nothing Phone (A059)', android: '16', connection: 'Wi-Fi', worked: 'Screen and input, files, both cameras at once, extra screen' },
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
