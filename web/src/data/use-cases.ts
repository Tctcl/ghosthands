import type { Status } from './features';

export interface UseCase {
  slug: string;
  nav: string;
  title: string;
  lead: string;
  status: Status;
  statusNote: string;
  shot: string;
  demo?: 'camera' | 'sound';
  /** Name of a finished recording in public/media. Replaces the placeholder. */
  video?: string;
  points: { title: string; text: string }[];
  steps: string[];
  limits: string[];
  docs: { label: string; href: string }[];
}

export const useCases: UseCase[] = [
  {
    slug: 'use',
    nav: 'Use it from your PC',
    title: 'Your phone, under your mouse and keyboard.',
    lead: 'Open the live screen in a window. Click to touch, type with your real keyboard and drag files across.',
    status: 'tested',
    statusNote: 'Screen, input, files and extra screens are tested on a Pixel 7 Pro and a Nothing Phone (A059). The clipboard is tested on the Pixel.',
    shot: 'Typing a new contact on the live phone screen, then dragging a picture from the PC onto the phone',
    video: 'use',
    points: [
      { title: 'Type for real', text: 'Enter, Backspace, arrows and shortcuts go to the phone. Paste from your PC with Ctrl+V.' },
      { title: 'Move files', text: 'Phone on one side, PC on the other. Drag files either way.' },
      { title: 'Open an extra screen', text: 'Start an app on a second, virtual screen while the main one stays free. Some apps refuse this and open on the main screen.' },
      { title: 'Watch both cameras', text: 'Front and back camera live at the same time, next to the screen.' },
    ],
    steps: ['Turn on USB debugging on the phone.', 'Plug it in, or pair over Wi-Fi.', 'Click the phone in the list. Nothing opens before you do.'],
    limits: ['Banking apps and other protected windows show black. Android blocks them and Ghosthands does not get around that.', 'Needs adb, Google\'s tool for talking to Android devices.'],
    docs: [{ label: 'Getting started', href: '/docs/getting-started/' }, { label: 'Secure screens', href: '/docs/secure-screens/' }],
  },
  {
    slug: 'automate',
    nav: 'Automate it',
    title: 'Do it once. Replay it after that.',
    lead: 'Record a chore as a macro, or write a script against the local API. Both work on what is on the screen, not on fixed pixels.',
    status: 'built',
    statusNote: 'Macros, the script API and the SDKs are built and not yet tested on hardware. The SDKs are in the repository, not on npm or PyPI.',
    shot: 'Recording a macro, editing one step, then replaying it',
    points: [
      { title: 'Record and edit', text: 'Every tap becomes a step you can rename, move, retry or delete.' },
      { title: 'Aim at things', text: 'A step finds a button by its text or id, so it still works on another screen size.' },
      { title: 'Schedule it', text: 'Run a macro daily or every set number of minutes, while the app is open.' },
      { title: 'Use it in tests', text: 'A runner plays macros and test files, and writes JUnit reports for CI.' },
    ],
    steps: ['Press Record on a screen and do the task.', 'Fix the steps in the list.', 'Run it, schedule it or call it from a script.'],
    limits: ['The app has to be open.', 'A macro you share runs on someone\'s real device. Read the steps before you run one.'],
    docs: [{ label: 'Macros', href: '/docs/macros/' }, { label: 'Script API', href: '/docs/script-api/' }, { label: 'SDKs', href: '/docs/sdks/' }],
  },
  {
    slug: 'agents',
    nav: 'Hand it to an agent',
    title: 'Let an agent use it. Watch every touch.',
    lead: 'Connect Claude Code, Codex, OpenCode, Cursor or another MCP client. Each agent gets its own cursor, and you decide what it may do.',
    status: 'built',
    statusNote: 'Questions, notifications, files and controls for each agent are tested on a Pixel 7 Pro, the permission prompt on the Android emulator. Cursors, badges and pausing all agents at once are built and not yet tested on hardware.',
    shot: 'Two agent cursors on one phone, a permission prompt, then pause',
    points: [
      { title: 'One cursor each', text: 'Every agent has a colour and a name, drawn where it touches.' },
      { title: 'It asks first', text: 'The first time an agent wants a device, you allow it or you don\'t.' },
      { title: 'You come first', text: 'When you touch the device, your input wins and the agent waits.' },
      { title: 'One shortcut stops all', text: 'Ctrl+Alt+P pauses every agent on every device.' },
      { title: 'It asks when it\'s stuck', text: 'A card pops up for a login code, a choice or a password. Secret answers go only to that agent and are never logged.' },
      { title: 'Rules for each agent', text: 'Pause one, limit it to certain phones, take back a permission or disconnect it. The others carry on.' },
      { title: 'It can wait for a message', text: 'Agents can read notifications, or wait for one to arrive. That needs its own permission.' },
      { title: 'It can fetch files', text: 'Agents can copy files between the phone and one Ghosthands folder in your Downloads. Ghosthands gives them no other folder on your PC.' },
      { title: 'See what it saw', text: 'Open the screenshot behind each step. They stay in memory and agents can\'t read them back.' },
      { title: 'Inside the app', text: 'Run OpenCode, Claude Code, Gemini or Codex right next to the phone.' },
      { title: 'A room of its own', text: 'Give an agent an extra screen on the phone, so your main screen stays yours.' },
    ],
    steps: ['Open Agents and press Configure agents.', 'Pick your client. Ghosthands adds itself and backs up the old file.', 'Ask the agent for something and answer the prompt.'],
    limits: ['Agents can make mistakes. Don\'t leave one alone with accounts or payments.', 'What an agent sees goes to the model you connected. Ghosthands itself has no cloud service.'],
    docs: [{ label: 'Connect an agent', href: '/docs/agents/' }, { label: 'Security', href: '/docs/security/' }],
  },
  {
    slug: 'rescue',
    nav: 'Rescue a broken phone',
    title: 'The screen is dead. Your files may not be.',
    lead: 'A step-by-step route for a phone you can\'t see or touch: a USB keyboard, spoken feedback, Wi-Fi pairing, then copying files to your PC.',
    status: 'built',
    statusNote: 'The rescue tools are built and not yet tested on a real broken phone. Don\'t rely on them for your only copy.',
    shot: 'A phone with a dead screen, a keyboard, and its files arriving on the PC',
    points: [
      { title: 'Practise first', text: 'Rehearse the key presses on an emulator that stands in for your phone.' },
      { title: 'Hear where you are', text: 'TalkBack on the phone and spoken steps on the PC replace the screen.' },
      { title: 'Pair over Wi-Fi', text: 'Turn on wireless debugging blind, then connect without a cable.' },
      { title: 'Copy the files', text: 'Choose the folders and where they go.' },
    ],
    steps: ['Check that the phone still starts and makes a sound.', 'Plug in a USB keyboard with an OTG adapter.', 'Follow the seven steps in the Rescue panel.'],
    limits: ['You need the PIN or password. Ghosthands does not get past a lock screen, remove an account or decrypt a phone.', 'Pattern locks usually can\'t be entered from a keyboard.'],
    docs: [{ label: 'Rescue guide', href: '/docs/rescue/' }],
  },
  {
    slug: 'camera',
    nav: 'Phone as webcam',
    title: 'Your phone has better cameras than your webcam.',
    lead: 'Watch the front and back camera live at once, and hand either one to Discord, Teams, OBS or a browser as a normal webcam.',
    status: 'built',
    statusNote: 'Both cameras live at once are tested on a Pixel 7 Pro and a Nothing Phone (A059). Using them as a webcam in other programs is built and not yet tested.',
    shot: 'Phone on a stand, its picture live in a video call',
    demo: 'camera',
    points: [
      { title: 'Two cameras at once', text: 'Front and back run side by side, on phones that allow it. Your face and your desk in one go.' },
      { title: 'A webcam with a name', text: 'Other programs list it under the phone it comes from, such as Ghosthands Camera (Pixel 7 Pro).' },
      { title: 'Pick the picture', text: 'Choose the camera, the resolution and the frame rate.' },
      { title: 'Always marked', text: 'A live badge shows while a camera is on, and says who started it.' },
      { title: 'Agents and scripts too', text: 'They can start and stop a camera, after you allow that camera.' },
      { title: 'Next to the screen', text: 'Put a camera panel beside the phone\'s screen on the canvas.' },
    ],
    steps: ['Pick a phone, a camera and a resolution.', 'Follow the driver checklist for your system.', 'Choose the Ghosthands camera in your call.'],
    limits: ['On Windows 10, programs that only use Media Foundation, such as the Windows Camera app, won\'t see it.', 'Linux needs v4l2loopback and ffmpeg. You install those yourself.'],
    docs: [{ label: 'Camera, mic and speaker', href: '/docs/camera-and-audio/' }],
  },
  {
    slug: 'sound',
    nav: 'Route the sound',
    title: 'Plug any sound into anything.',
    lead: 'A patch panel for your phone and your PC. Use the phone as a microphone, play PC sound through it, or borrow the headset it\'s paired with.',
    status: 'built',
    statusNote: 'Sound routing is built and not yet tested on hardware.',
    shot: 'Linking the phone mic to a virtual mic, then talking in a call',
    demo: 'sound',
    points: [
      { title: 'Phone as microphone', text: 'Calls and recorders on your PC pick it like any other mic.' },
      { title: 'Phone as speaker', text: 'Send one app to the phone, or copy everything your PC plays.' },
      { title: 'Borrow a headset', text: 'A Bluetooth headset paired with the phone shows up as its own mic and output.' },
      { title: 'See it, mute it', text: 'Every link has a level meter and a mute button.' },
      { title: 'Hear the phone on the PC', text: 'Play the phone\'s apps and media on your computer.' },
      { title: 'Your defaults stay put', text: 'Ghosthands never changes the default sound device of your PC.' },
    ],
    steps: ['Open the audio page and pick a port on the phone.', 'Choose where it goes on the PC.', 'Select the virtual mic or speaker in your program.'],
    limits: ['One microphone and one speaker link run at a time.', 'Needs VB-Cable on Windows or PipeWire on Linux. Ghosthands doesn\'t install drivers.', 'Sound over Wi-Fi arrives a little late. There is no measured number yet.'],
    docs: [{ label: 'Camera, mic and speaker', href: '/docs/camera-and-audio/' }],
  },
  {
    slug: 'games',
    nav: 'Play phone games',
    title: 'Touch controls, on keys and a gamepad.',
    lead: 'Put controls over the game, bind each one to a key, the mouse or a gamepad, and keep a profile per game.',
    status: 'built',
    statusNote: 'Games mode is built and not yet tested on hardware.',
    shot: 'Placing a joystick and two buttons over a game, then playing with a gamepad',
    points: [
      { title: 'Joystick and buttons', text: 'WASD or a stick moves a held touch. Up to ten touches at once.' },
      { title: 'Mouse look', text: 'Mouse movement becomes a drag that starts again at the edge.' },
      { title: 'A profile per game', text: 'Controls sit at the same place on any resolution.' },
      { title: 'Your input only', text: 'These are your own key presses, not an agent\'s.' },
    ],
    steps: ['Open the game and press New profile.', 'Place the controls on the screen.', 'Bind the keys and play.'],
    limits: ['Some online games ban key mapping. Check the rules of the game first.'],
    docs: [{ label: 'Games', href: '/docs/games/' }],
  },
  {
    slug: 'many-phones',
    nav: 'Many phones',
    title: 'Every phone on the desk, in one window.',
    lead: 'See all open screens in a grid, run one macro on several phones, or send the same tap to each of them.',
    status: 'built',
    statusNote: 'The grid, bulk runs and broadcast input are built and not yet tested on hardware.',
    shot: 'Grid with several phones running the same macro',
    points: [
      { title: 'One grid', text: 'Every phone and extra screen is a live tile.' },
      { title: 'Run on many', text: 'Select tiles and start one macro on all of them.' },
      { title: 'Type once', text: 'Broadcast sends your taps, keys and text to each selected screen.' },
      { title: 'See their health', text: 'Connection, screen and battery for every phone.' },
    ],
    steps: ['Connect the phones over USB or Wi-Fi.', 'Open Grid and select tiles.', 'Run a macro or turn on broadcast.'],
    limits: ['How many phones run well depends on your PC. There is no measured number yet.'],
    docs: [{ label: 'Rooms and many phones', href: '/docs/rooms-and-many-phones/' }],
  },
];
