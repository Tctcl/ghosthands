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
      { title: 'Schedule it', text: 'Run a macro daily or every set number of minutes, on one or more phones, while the app is open.' },
      { title: 'Use it in tests', text: 'A runner plays macros and test files, and writes JUnit reports for CI.' },
    ],
    steps: ['Open Macros, press Record a macro and do the task on the phone.', 'Fix the steps in the list.', 'Run it, schedule it or call it from a script.'],
    limits: ['The app has to be open.', 'A macro you share runs on someone\'s real device. Read the steps before you run one.'],
    docs: [{ label: 'Macros', href: '/docs/macros/' }, { label: 'Script API', href: '/docs/script-api/' }, { label: 'SDKs', href: '/docs/sdks/' }],
  },
  {
    slug: 'agents',
    nav: 'Hand it to an agent',
    title: 'Let an agent use it. Watch every touch.',
    lead: 'Connect Claude Code, Codex, OpenCode, Cursor or another MCP client. Each agent gets its own cursor, and you decide what it may do.',
    status: 'built',
    statusNote: 'Questions, notifications, files and controls for each agent are tested on a Pixel 7 Pro, the permission prompt on the Android emulator. Cursors, the chat sidebar and pausing all agents at once are built and not yet tested on hardware.',
    shot: 'Two agent cursors on one phone, a permission prompt, then pause',
    points: [
      { title: 'One cursor each', text: 'Every agent has a colour and a name, drawn where it touches.' },
      { title: 'It asks first', text: 'The first time an agent wants a device, you allow it or you don\'t.' },
      { title: 'You come first', text: 'When you touch the device, your input wins and the agent waits.' },
      { title: 'One shortcut stops all', text: 'Ctrl+Alt+P pauses every agent on every device.' },
      { title: 'It asks when it\'s stuck', text: 'A card pops up for a login code, a choice or a password. Secret answers go only to that agent and are never logged.' },
      { title: 'Rules for each agent', text: 'Pause one, limit it to certain phones, take back a permission or disconnect it. The others carry on.' },
      { title: 'Look, don\'t touch', text: 'Mark a phone read-only, and agents and scripts can see its screen but not use it.' },
      { title: 'It can wait for a message', text: 'Agents can read notifications, or wait for one to arrive. That needs its own permission.' },
      { title: 'It can fetch files', text: 'Agents can copy files between the phone and one Ghosthands folder in your Downloads. Ghosthands gives them no other folder on your PC.' },
      { title: 'See what it saw', text: 'Open the screenshot behind each step. They stay in memory and agents can\'t read them back.' },
      { title: 'Chat next to the phone', text: 'Pick OpenCode, Claude Code, Gemini or Codex once in the settings. Then ask in the sidebar beside your screens.' },
      { title: 'A room of its own', text: 'Give an agent an extra screen on the phone, so your main screen stays yours.' },
    ],
    steps: ['Press Agent on the left. The chat opens beside your phone.', 'Choose an installed agent under Settings, Agents and permissions. Other MCP clients are set up on the same page.', 'Ask for something and answer the permission prompt.'],
    limits: ['Agents can make mistakes. Don\'t leave one alone with accounts or payments.', 'What an agent sees goes to the model you connected. Ghosthands itself has no cloud service.'],
    docs: [{ label: 'Connect an agent', href: '/docs/agents/' }, { label: 'Security', href: '/docs/security/' }],
  },
  {
    slug: 'rescue',
    nav: 'Rescue a broken phone',
    title: 'The screen is dead. Your files may not be.',
    lead: 'A guide for a phone you can\'t see: a USB keyboard and spoken feedback get you to Wi-Fi pairing. Then Ghosthands copies your files to the PC.',
    status: 'built',
    statusNote: 'Rescue is built and not yet tested on a real broken phone. Don\'t rely on it for your only copy.',
    shot: 'A phone with a dead screen, a keyboard, and its files arriving on the PC',
    points: [
      { title: 'Seven guided steps', text: 'From checking what still works to copying the files, one step at a time.' },
      { title: 'Rehearse first', text: 'Practise the blind part on an emulator that looks like your phone, then print the keys to press. This needs the Android SDK.' },
      { title: 'Pair over Wi-Fi', text: 'Turn on wireless debugging blind, then connect without a cable.' },
      { title: 'Unlock with a saved PIN', text: 'If you saved the PIN in Ghosthands before, it types it for you.' },
      { title: 'Copy the files', text: 'Photos in one step, or choose the folders and where they go.' },
    ],
    steps: ['Check that the phone still starts and makes a sound.', 'Plug in a USB keyboard with an OTG adapter and follow the rescue guide.', 'Open Broken screen or touch in the Connect window. It leads you to pairing and copying your files.'],
    limits: ['You need the PIN or password. Ghosthands does not get past a lock screen, remove an account or decrypt a phone.', 'Pattern locks usually can\'t be entered from a keyboard.'],
    docs: [{ label: 'Rescue guide', href: '/docs/rescue/' }],
  },
  {
    slug: 'camera',
    nav: 'Phone as webcam',
    title: 'Your phone has better cameras than your webcam.',
    lead: 'Use the front or back camera of your Android phone as a webcam on your PC. Free, open source and without a watermark.',
    status: 'tested',
    statusNote: 'Tested in OBS on Windows 11 with a Pixel 7 Pro and a Nothing Phone (A059), one camera at a time. Windows 10 and other programs, such as Discord, Teams and browsers, haven\'t been tried yet.',
    shot: 'Phone on a stand, both camera pictures live on the PC',
    demo: 'camera',
    points: [
      { title: 'Two cameras at once', text: 'Front and back live side by side in Ghosthands. Tested on a Pixel 7 Pro and a Nothing Phone (A059).' },
      { title: 'Front or back', text: 'Switch the camera right on the panel. Lens, resolution, frame rate and sound are in the panel\'s settings.' },
      { title: 'Always marked', text: 'The panel shows a live sign while a camera is on.' },
      { title: 'Agents and scripts too', text: 'They can start a camera and take a picture, after you allow that camera. The top bar shows who is using it.' },
      { title: 'Each one its own OBS source', text: 'Copy a panel\'s address into a Browser source in OBS. Screens and cameras of several phones work at once, without a driver. Tested with the Android emulator only.' },
      { title: 'Several in one picture', text: 'The combined camera puts screens and cameras side by side, in a grid or one in the corner.' },
    ],
    steps: ['Click the phone on the left and pick the front or back camera.', 'Start it, then press Share and choose Use as webcam.', 'Pick Ghosthands Camera as the video source in OBS.'],
    limits: ['Other programs see one Ghosthands Camera. To show several pictures there, use the combined camera. Nobody has tried that as a webcam yet.', 'OBS sources carry video only, no sound.', 'Not every phone can run both cameras at once.'],
    docs: [{ label: 'Camera, mic and speaker', href: '/docs/camera-and-audio/' }],
  },
  {
    slug: 'sound',
    nav: 'Route the sound',
    title: 'Plug any sound into anything.',
    lead: 'A patch panel for your phone and your PC. Use the phone as a microphone, play PC sound through it, or borrow the headset it\'s paired with.',
    status: 'built',
    statusNote: 'Sound routing is built and not yet tested on a real phone. Sound from the phone, including the microphone, needs alpha 5 or newer.',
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
    statusNote: 'Works on the Android emulator. Not yet tested on a real phone.',
    shot: 'Placing a joystick and two buttons over a game, then playing with a gamepad',
    points: [
      { title: 'Joystick and buttons', text: 'WASD or a stick moves a held touch.' },
      { title: 'Mouse look', text: 'Mouse movement becomes a drag that starts again at the edge.' },
      { title: 'A profile per game', text: 'Controls sit at the same place on any resolution.' },
      { title: 'Agents can play too', text: 'If you allow it, an agent uses your controls by name, such as the joystick and the jump button at once.' },
    ],
    steps: ['Open the game, then Game controls in the settings of the phone\'s panel.', 'Make a profile and drag the controls onto the screen.', 'Bind the keys, save and play.'],
    limits: ['Some online games ban key mapping. Check the rules of the game first.'],
    docs: [{ label: 'Games', href: '/docs/games/' }],
  },
  {
    slug: 'many-phones',
    nav: 'Many phones',
    title: 'Every phone on the desk, in one window.',
    lead: 'Put the screens of several phones next to each other, run one macro on all of them, or tap on one and let the others follow.',
    status: 'built',
    statusNote: 'Several phones on one canvas, and macros and input for more than one phone, are built and not yet tested on hardware.',
    shot: 'Several phones side by side, running the same macro',
    points: [
      { title: 'Side by side', text: 'Every phone, extra screen and camera is a live panel you can move and resize.' },
      { title: 'One macro, many phones', text: 'Tick the screens, pick a macro and run it on all of them. Or schedule it.' },
      { title: 'Tap once', text: 'Turn on Send my input to all ticked. What you tap, scroll or type on one goes to the others.' },
      { title: 'See who needs a break', text: 'Phones that run warm or low on battery are listed next to the macro.' },
    ],
    steps: ['Connect the phones over USB or Wi-Fi.', 'Click each one on the left and pick a screen.', 'Press Many phones above the canvas and tick the screens.'],
    limits: ['How many phones run well depends on your PC. There is no measured number yet.'],
    docs: [{ label: 'Rooms and many phones', href: '/docs/rooms-and-many-phones/' }],
  },
];
