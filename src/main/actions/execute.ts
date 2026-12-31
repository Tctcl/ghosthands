import { HELPER_GUIDE } from "../../shared/written-helpers.js";
import { ADAPTER_GUIDE } from "../../shared/adapters/guide.js";
import { COMPARE_PRODUCTS_GUIDE, COMPARE_PRODUCTS_GUIDE_LINE } from "../../shared/guides/compare-products.js";
import { EXPERT_SHOTS_GUIDE } from "../../shared/guides/expert-shots.js";
import { AgentError, type AgentHub } from "../agents/hub.js";
import type { AgentSession } from "../agents/identity.js";
import type { MacroStep } from "../../shared/macros.js";
import type { ElementSelector } from "../qa.js";
import {
  achieveInputSchema,
  askUserInputSchema,
  booleanish,
  broadcastRequestSchema,
  clearAppDataInputSchema,
  clearTextInputSchema,
  closeRoomInputSchema,
  connectAdbInfoInputSchema,
  connectMdnsServicesInputSchema,
  connectSerialSchema,
  connectUsbDevicesInputSchema,
  copyFileToPcInputSchema,
  copyFileToPhoneInputSchema,
  createNamedTokenInputSchema,
  deleteMacroInputSchema,
  doActionsInputSchema,
  goToInputSchema,
  listAdaptersInputSchema,
  readStateInputSchema,
  readKnowledgeInputSchema,
  saveAdapterInputSchema,
  saveHelperInputSchema,
  saveKnowledgeInputSchema,
  setRulesInputSchema,
  rulesReplayInputSchema,
  teachAdapterInputSchema,
  waitStateInputSchema,
  emulatorCreateSchema,
  exportMacroInputSchema,
  fastbootIdentifySchema,
  fastbootRebootSchema,
  findElementInputSchema,
  getTokenInputSchema,
  importMacroInputSchema,
  installApkInputSchema,
  keyInputSchema,
  launchAppInputSchema,
  listDisplaysInputSchema,
  listFilesInputSchema,
  listPackagesInputSchema,
  listNotificationsInputSchema,
  logcatInputSchema,
  longPressInputSchema,
  manualConnectSchema,
  numberish,
  openRoomInputSchema,
  openSettingsInputSchema,
  openUriInputSchema,
  phoneActInputSchema,
  pullFolderSchema,
  qrPairSchema,
  readFileInputSchema,
  rehearsalExportInputSchema,
  rehearsalRecordInputSchema,
  rehearsalRunInputSchema,
  rescueListFoldersInputSchema,
  rescueProgressInputSchema,
  revokeNamedTokenInputSchema,
  revokePermissionInputSchema,
  runMacroInputSchema,
  saveMacroInputSchema,
  screenQualityInputSchema,
  scrollInputSchema,
  serialInputSchema,
  setClipboardInputSchema,
  setCursorInputSchema,
  setNicknameInputSchema,
  setOrientationInputSchema,
  speakSchema,
  speechInfoInputSchema,
  cameraPictureInputSchema,
  cameraLensesInputSchema,
  setCameraInputSchema,
  takePhotoInputSchema,
  recordCameraInputSchema,
  listenInputSchema,
  readTextInputSchema,
  screenshotInputSchema,
  transcribeInputSchema,
  playGameInputSchema,
  startCameraInputSchema,
  startScreenInputSchema,
  startVirtualDisplayInputSchema,
  stopCameraInputSchema,
  stopScreenInputSchema,
  swipeInputSchema,
  tapElementInputSchema,
  tapInputSchema,
  typeTextInputSchema,
  unlockInputSchema,
  updateMacroInputSchema,
  waitForChangeInputSchema,
  waitForElementInputSchema,
  waitForIdleInputSchema,
  waitForNotificationInputSchema,
  wifiConnectInputSchema,
  wifiDeviceAddressInputSchema,
  wifiDeviceEnabledInputSchema,
  wifiPairSchema,
  switchBackupSavesSchema,
  switchChooseFilesSchema,
  switchChooseFolderSchema,
  switchCopyFromSchema,
  switchCopyToSchema,
  switchHbmenuFixSchema,
  switchInputActionSchema,
  switchInstallHomebrewSchema,
  switchListFilesSchema,
  switchNetworkInstallSchema,
  switchOpenHbmenuSchema,
  switchProbeSchema,
  switchPullAlbumSchema,
  switchReleaseCheckSchema,
  switchRestoreSavesSchema,
  switchScreenshotSchema,
  switchSdInstallSchema,
  doctorListInputSchema,
  doctorCheckInputSchema,
  doctorFixInputSchema,
} from "../../shared/actions/schemas.js";
import { actionById } from "../../shared/actions/registry.js";
import { SWITCH_ENABLED } from "../../shared/features.js";
import type { Device } from "../../shared/devices.js";
import type { SwitchInputAction } from "../../shared/switch.js";

export interface ActionContext {
  readonly hub: AgentHub;
  readonly agent: AgentSession;
  /** Internal user-driven calls skip the one-shot user-click gate. */
  readonly skipUserClick?: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

interface DeviceDisplayInput {
  readonly serial?: string | undefined;
  readonly device?: string | undefined;
  readonly display?: string | undefined;
  readonly room?: string | undefined;
}

function displayOf(value: DeviceDisplayInput): string | undefined {
  return value.display ?? value.room;
}

function serialOf(value: DeviceDisplayInput): string | undefined {
  return value.serial ?? value.device;
}

function selectorOf(value: {
  readonly text?: string | undefined;
  readonly resource_id?: string | undefined;
  readonly content_description?: string | undefined;
  readonly class?: string | undefined;
}): ElementSelector {
  return {
    ...(value.text === undefined ? {} : { text: value.text }),
    ...(value.resource_id === undefined ? {} : { resourceId: value.resource_id }),
    ...(value.content_description === undefined ? {} : { description: value.content_description }),
    ...(value.class === undefined ? {} : { className: value.class }),
  };
}

function serialFromInput(input: unknown): string | undefined {
  if (!isRecord(input)) return undefined;
  const value = input["serial"] ?? input["device"] ?? input["ip"];
  return typeof value === "string" ? value : undefined;
}

async function deviceResult(
  hub: AgentHub,
  agent: AgentSession,
  device: Device,
  settle: boolean | undefined,
  display: string | undefined,
): Promise<{ readonly device: Device; readonly ui_tree?: string }> {
  if (settle !== true) return { device };
  const tree = await hub.settleUiTree(agent, device, display);
  return { device, ui_tree: tree };
}

/** Refuses a device kind this build does not offer yet, for calls from agents and scripts. */
export function assertDeviceKindOffered(input: unknown, switchEnabled: boolean = SWITCH_ENABLED): void {
  if (switchEnabled || typeof input !== "object" || input === null || !("kind" in input)) return;
  if (input.kind === "switch") throw new AgentError("This version of Ghosthands works with Android devices only.");
}

/**
 * Runs one registry action through the hub. Permissions, pause, user-input holds,
 * cursors, locks and the action log all happen in the hub; this layer only checks the
 * shared input schema, the one-shot user-click rule and routes to the hub method.
 */
export async function executeAction(ctx: ActionContext, id: string, rawInput: unknown): Promise<unknown> {
  const action = actionById(id);
  if (action === undefined) throw new AgentError(`Unknown action ${id}.`);
  const input = action.input.parse(rawInput);
  ctx.hub.assertAgentCanAct(ctx.agent);
  const inputSerial = serialFromInput(input);
  if (inputSerial !== undefined) ctx.hub.assertAgentPhoneAllowed(ctx.agent, inputSerial);
  if (action.needsUserClick && ctx.skipUserClick !== true) {
    await ctx.hub.requireUserClick(
      ctx.agent,
      action.id,
      action.title,
      action.permission === "admin" ? "admin" : "rescue",
      serialFromInput(input),
      JSON.stringify(input),
    );
  }
  const { hub, agent } = ctx;
  switch (id) {
    case "list_devices":
      return { devices: await hub.listDevicesForAgent(agent) };
    case "device_health": {
      const data = serialInputSchema.parse(input);
      return { devices: await hub.deviceHealth(agent, data.serial) };
    }
    case "set_nickname": {
      const data = setNicknameInputSchema.parse(input);
      const renamed = hub.setNickname(agent, data.nickname);
      return { nickname: renamed.nickname };
    }
    case "set_cursor": {
      const data = setCursorInputSchema.parse(input);
      return hub.setCursor(agent, {
        ...(data.color === undefined ? {} : { color: data.color }),
        ...(data.hat === undefined ? {} : { hat: data.hat }),
        ...(data.face === undefined ? {} : { face: data.face }),
      });
    }
    case "open_room": {
      const data = openRoomInputSchema.parse(input);
      const app = data.package ?? data.app;
      if (app === undefined) throw new AgentError("Pass package (or app) with an app package name such as com.android.chrome.");
      const room = await hub.openRoom(agent, data.serial ?? data.device, app, {
        ...(data.width === undefined ? {} : { width: data.width }),
        ...(data.height === undefined ? {} : { height: data.height }),
        ...(data.dpi === undefined ? {} : { dpi: data.dpi }),
        ...(data.keep_screen_off === undefined ? {} : { keepScreenOff: data.keep_screen_off }),
      });
      return { room };
    }
    case "list_rooms":
      getTokenInputSchema.parse(input);
      return { rooms: hub.listRoomsForAgent(agent) };
    case "close_room": {
      const data = closeRoomInputSchema.parse(input);
      const roomId = data.room ?? data.display;
      if (roomId === undefined) throw new AgentError("Pass room with a room id from list_rooms.");
      const room = await hub.closeRoom(agent, roomId);
      return { ok: true as const, room };
    }
    case "screenshot": {
      const data = screenshotInputSchema.parse(input);
      return hub.screenshot(agent, serialOf(data), displayOf(data), data.area);
    }
    case "screen_state": {
      const data = tapInputSchema.pick({ serial: true, device: true, display: true, room: true }).parse(input);
      return hub.screenState(agent, serialOf(data), displayOf(data));
    }
    case "ui_tree": {
      const data = tapInputSchema.pick({ serial: true, device: true, display: true, room: true }).parse(input);
      return hub.uiTree(agent, serialOf(data), displayOf(data));
    }
    case "find_element": {
      const data = findElementInputSchema.parse(input);
      return hub.findElements(agent, serialOf(data), selectorOf(data), displayOf(data));
    }
    case "wait_for_element": {
      const data = waitForElementInputSchema.parse(input);
      return hub.waitForElement(
        agent,
        serialOf(data),
        selectorOf(data),
        data.timeout_ms ?? data.timeout ?? 5000,
        displayOf(data),
      );
    }
    case "wait_for_change": {
      const data = waitForChangeInputSchema.parse(input);
      return hub.waitForChange(agent, serialOf(data), data.timeout_ms, displayOf(data));
    }
    case "wait_for_idle": {
      const data = waitForIdleInputSchema.parse(input);
      return hub.waitForIdle(agent, serialOf(data), data.quiet_ms, data.timeout_ms, displayOf(data));
    }
    case "ask_user": {
      const data = askUserInputSchema.parse(input);
      return hub.askUser(agent, {
        ...(data.question === undefined ? {} : { question: data.question }),
        ...(data.choices === undefined ? {} : { choices: data.choices }),
        ...(data.allow_text === undefined ? {} : { allowText: data.allow_text }),
        ...(data.secret === undefined ? {} : { secret: data.secret }),
        ...(data.serial === undefined ? {} : { serial: data.serial }),
        timeoutMs: data.timeout_s * 1000,
        ...(data.question_id === undefined ? {} : { questionId: data.question_id }),
      });
    }
    case "list_packages": {
      const data = listPackagesInputSchema.parse(input);
      const result = await hub.listPackages(
        agent,
        serialOf(data),
        booleanish(data.third_party_only, true),
        displayOf(data),
      );
      return { device: result.device, packages: result.packages };
    }
    case "tap": {
      const data = tapInputSchema.parse(input);
      const display = displayOf(data);
      const device = await hub.tap(agent, serialOf(data), { x: data.x, y: data.y }, display);
      return deviceResult(hub, agent, device, data.then_ui_tree, display);
    }
    case "tap_element": {
      const data = tapElementInputSchema.parse(input);
      const display = displayOf(data);
      const serial = serialOf(data);
      const device =
        data.index !== undefined
          ? await hub.tapElement(agent, serial, data.index, display)
          : await hub.tapElementBySelector(agent, serial, selectorOf(data), display);
      return deviceResult(hub, agent, device, data.then_ui_tree, display);
    }
    case "phone_act": {
      const data = phoneActInputSchema.parse(input);
      return hub.phoneAct(agent, serialOf(data), data.actions, displayOf(data));
    }
    case "long_press": {
      const data = longPressInputSchema.parse(input);
      const display = displayOf(data);
      const device = await hub.longPress(
        agent,
        serialOf(data),
        { x: data.x, y: data.y },
        data.duration_ms,
        display,
      );
      return deviceResult(hub, agent, device, undefined, display);
    }
    case "swipe": {
      const data = swipeInputSchema.parse(input);
      const display = displayOf(data);
      const device = await hub.swipe(
        agent,
        serialOf(data),
        { x: data.x1, y: data.y1 },
        { x: data.x2, y: data.y2 },
        data.duration_ms,
        display,
      );
      return deviceResult(hub, agent, device, data.then_ui_tree, display);
    }
    case "scroll": {
      const data = scrollInputSchema.parse(input);
      const display = displayOf(data);
      const at = data.x !== undefined && data.y !== undefined ? { x: data.x, y: data.y } : undefined;
      const device = await hub.scroll(agent, serialOf(data), data.direction, data.amount, at, display);
      return deviceResult(hub, agent, device, data.then_ui_tree, display);
    }
    case "type_text": {
      const data = typeTextInputSchema.parse(input);
      const display = displayOf(data);
      const device = await hub.typeText(agent, serialOf(data), data.text, display);
      return deviceResult(hub, agent, device, data.then_ui_tree, display);
    }
    case "clear_text": {
      const data = clearTextInputSchema.parse(input);
      const display = displayOf(data);
      const device = await hub.clearText(agent, serialOf(data), display);
      return deviceResult(hub, agent, device, undefined, display);
    }
    case "key": {
      const data = keyInputSchema.parse(input);
      const display = displayOf(data);
      const device = await hub.key(agent, serialOf(data), data.key, display);
      return deviceResult(hub, agent, device, data.then_ui_tree, display);
    }
    case "launch_app": {
      const data = launchAppInputSchema.parse(input);
      const display = displayOf(data);
      const device = await hub.launchApp(agent, serialOf(data), data.package, display);
      const [result, knowledge] = await Promise.all([
        deviceResult(hub, agent, device, data.then_ui_tree, display),
        hub.knowledgeBrief(device.serial, data.package),
      ]);
      return { ...result, ...(knowledge === undefined ? {} : { knowledge }) };
    }
    case "open_uri": {
      const data = openUriInputSchema.parse(input);
      const display = displayOf(data);
      const device = await hub.openUri(agent, serialOf(data), data.uri, display);
      return deviceResult(hub, agent, device, undefined, display);
    }
    case "open_settings": {
      const data = openSettingsInputSchema.parse(input);
      const display = displayOf(data);
      const device = await hub.openSettings(agent, serialOf(data), data.page, display);
      return deviceResult(hub, agent, device, undefined, display);
    }
    case "install_apk": {
      const data = installApkInputSchema.parse(input);
      const device = await hub.installApk(agent, data.serial, data.path);
      return deviceResult(hub, agent, device, undefined, undefined);
    }
    case "clear_app_data": {
      const data = clearAppDataInputSchema.parse(input);
      const device = await hub.clearAppData(agent, data.serial, data.package);
      return deviceResult(hub, agent, device, undefined, undefined);
    }
    case "logcat": {
      const data = logcatInputSchema.parse(input);
      const lines = numberish(data.lines) ?? 200;
      const result = await hub.logcat(
        agent,
        serialOf(data),
        {
          lines,
          ...(data.tag === undefined ? {} : { tag: data.tag }),
          ...(data.package === undefined ? {} : { package: data.package }),
        },
        displayOf(data),
      );
      return { device: result.device, lines: result.lines };
    }
    case "get_clipboard": {
      const data = tapInputSchema.pick({ serial: true, device: true, display: true, room: true }).parse(input);
      return hub.getClipboard(agent, serialOf(data), displayOf(data));
    }
    case "set_clipboard": {
      const data = setClipboardInputSchema.parse(input);
      const display = displayOf(data);
      const device = await hub.setClipboard(agent, serialOf(data), data.text, display);
      return deviceResult(hub, agent, device, undefined, display);
    }
    case "list_notifications": {
      const data = listNotificationsInputSchema.parse(input);
      return hub.listNotifications(agent, data.serial, {
        ...(data.package === undefined ? {} : { package: data.package }),
        limit: numberish(data.limit) ?? 20,
      });
    }
    case "wait_for_notification": {
      const data = waitForNotificationInputSchema.parse(input);
      return hub.waitForNotification(agent, data.serial, {
        ...(data.package === undefined ? {} : { package: data.package }),
        ...(data.contains === undefined ? {} : { contains: data.contains }),
        timeoutMs: data.timeout_ms,
      });
    }
    case "list_files": {
      const data = listFilesInputSchema.parse(input);
      return hub.listFiles(agent, data.serial, data.path);
    }
    case "read_file": {
      const data = readFileInputSchema.parse(input);
      return hub.readFile(agent, data.serial, data.path);
    }
    case "copy_file_to_pc": {
      const data = copyFileToPcInputSchema.parse(input);
      return hub.copyFileToPc(agent, data.serial, data.path);
    }
    case "copy_file_to_phone": {
      const data = copyFileToPhoneInputSchema.parse(input);
      return hub.copyFileToPhone(agent, data.serial, {
        ...(data.file === undefined ? {} : { file: data.file }),
        ...(data.text === undefined ? {} : { text: data.text }),
        ...(data.name === undefined ? {} : { name: data.name }),
        path: data.path,
        ...(data.overwrite === undefined ? {} : { overwrite: data.overwrite }),
      });
    }
    case "camera_status": {
      const data = serialInputSchema.parse(input);
      return hub.cameraStatus(data.serial, agent);
    }
    case "start_camera": {
      const data = startCameraInputSchema.parse(input);
      const result = await hub.startCamera(agent, data.serial, {
        ...(data.camera === undefined ? {} : { camera: data.camera }),
        ...(data.audio_only === undefined ? {} : { audioOnly: data.audio_only }),
        ...(data.audio_source === undefined ? {} : { audioSource: data.audio_source }),
        ...(data.width === undefined ? {} : { width: data.width }),
        ...(data.height === undefined ? {} : { height: data.height }),
        ...(data.fps === undefined ? {} : { fps: data.fps }),
        ...(data.sample_rate === undefined ? {} : { audioSampleRate: data.sample_rate }),
        ...(data.channels === undefined ? {} : { audioChannels: data.channels }),
        ...(data.buffer_ms === undefined ? {} : { audioBufferMs: data.buffer_ms }),
        ...(data.lens === undefined ? {} : { lens: data.lens }),
        ...(data.zoom === undefined ? {} : { zoom: data.zoom }),
        ...(data.iso === undefined ? {} : { iso: data.iso }),
        ...(data.shutter === undefined ? {} : { shutter: data.shutter }),
        ...(data.ev === undefined ? {} : { ev: data.ev }),
        ...(data.focus === undefined ? {} : { focus: data.focus }),
        ...(data.white_balance === undefined ? {} : { white_balance: data.white_balance }),
        ...(data.torch === undefined ? {} : { torch: data.torch }),
        ...(data.stabilization === undefined ? {} : { stabilization: data.stabilization }),
        ...(data.size === undefined ? {} : { size: data.size }),
        ...(data.bitrate === undefined ? {} : { bitrate: data.bitrate }),
        ...(data.locks === undefined ? {} : { locks: data.locks }),
        ...(data.noise_reduction === undefined ? {} : { noise_reduction: data.noise_reduction }),
        ...(data.sharpening === undefined ? {} : { sharpening: data.sharpening }),
      });
      return result;
    }
    case "camera_picture": {
      const data = cameraPictureInputSchema.parse(input);
      return hub.cameraPicture(agent, data.serial, data.camera);
    }
    case "camera_lenses": {
      const data = cameraLensesInputSchema.parse(input);
      return hub.cameraLenses(agent, data.serial ?? data.device);
    }
    case "set_camera": {
      const data = setCameraInputSchema.parse(input);
      const { serial, device, ...friendly } = data;
      return hub.setCamera(agent, serial ?? device, friendly);
    }
    case "take_photo": {
      const data = takePhotoInputSchema.parse(input);
      return hub.takePhoto(
        agent,
        data.serial ?? data.device,
        {
          format: data.format,
          quality: data.quality,
          count: data.count,
          ...(data.bracket === undefined ? {} : { bracket: data.bracket }),
          flash: data.flash,
        },
        data.size,
      );
    }
    case "record_camera": {
      const data = recordCameraInputSchema.parse(input);
      return hub.recordCamera(agent, data.serial ?? data.device, data.action);
    }
    case "listen": {
      const data = listenInputSchema.parse(input);
      return hub.listen(agent, data.serial, {
        ...(data.source === undefined ? {} : { source: data.source }),
        ...(data.seconds === undefined ? {} : { seconds: data.seconds }),
      });
    }
    case "transcribe": {
      const data = transcribeInputSchema.parse(input);
      return hub.transcribe(agent, data.serial, {
        ...(data.source === undefined ? {} : { source: data.source }),
        ...(data.seconds === undefined ? {} : { seconds: data.seconds }),
        ...(data.language === undefined ? {} : { language: data.language }),
      });
    }
    case "read_text": {
      const data = readTextInputSchema.parse(input);
      return hub.readText(agent, serialOf(data), data.area, displayOf(data));
    }
    case "list_game_profiles":
      getTokenInputSchema.parse(input);
      return { profiles: hub.listGameProfiles() };
    case "go_to": {
      const data = goToInputSchema.parse(input);
      return hub.goTo(agent, serialOf(data), data.destination, data.package);
    }
    case "achieve": {
      const data = achieveInputSchema.parse(input);
      return hub.achieve(agent, serialOf(data), {
        goal: data.goal,
        ...(data.package === undefined ? {} : { package: data.package }),
        doneWhen: {
          text: data.done_when.text,
          ...(data.done_when.checked === undefined ? {} : { checked: data.done_when.checked }),
        },
        ...(data.values === undefined ? {} : { values: data.values }),
      });
    }
    case "list_adapters": {
      const data = listAdaptersInputSchema.parse(input);
      const adapters = [...hub.helperSummaries(), ...hub.listAdapters()].filter((adapter) => data.package === undefined || adapter.package === data.package);
      const maps = hub.listMaps().filter((map) => data.package === undefined || map.package === data.package);
      return {
        adapters,
        maps,
        ...(data.guide === true ? { guide: `${ADAPTER_GUIDE}\n\n${HELPER_GUIDE}\n\n${COMPARE_PRODUCTS_GUIDE_LINE}` } : {}),
      };
    }
    case "save_adapter":
      return { adapter: hub.saveAdapter(agent, saveAdapterInputSchema.parse(input).adapter) };
    case "save_helper": {
      const { serial: _serial, ...helper } = saveHelperInputSchema.parse(input);
      return hub.saveHelper(agent, _serial, helper);
    }
    case "read_knowledge": {
      const data = readKnowledgeInputSchema.parse(input);
      if (data.guide !== undefined) {
        return { pages: [], guide: data.guide === "expert-shots" ? EXPERT_SHOTS_GUIDE : COMPARE_PRODUCTS_GUIDE };
      }
      return hub.readKnowledge(
        agent,
        serialOf(data),
        {
          ...(data.package === undefined ? {} : { package: data.package }),
          ...(data.search === undefined ? {} : { search: data.search }),
          ...(data.scope === undefined ? {} : { scope: data.scope }),
          ...(data.browser === undefined ? {} : { browser: data.browser }),
          ...(data.app === undefined ? {} : { app: data.app }),
        },
        displayOf(data),
      );
    }
    case "save_knowledge": {
      const data = saveKnowledgeInputSchema.parse(input);
      return hub.saveKnowledge(agent, serialOf(data), data, displayOf(data));
    }
    case "teach_adapter": {
      const data = teachAdapterInputSchema.parse(input);
      return hub.teachAdapter(
        agent,
        serialOf(data),
        { package: data.package, set: data.set, area: data.area, text: data.text, label: data.label, ink: data.ink, replace: data.replace },
        displayOf(data),
      );
    }
    case "read_state": {
      const data = readStateInputSchema.parse(input);
      return hub.readState(agent, serialOf(data), data.seconds ?? 0, displayOf(data));
    }
    case "wait_state": {
      const data = waitStateInputSchema.parse(input);
      return hub.waitState(agent, serialOf(data), data.condition, data.timeout_ms, displayOf(data));
    }
    case "do_actions": {
      const data = doActionsInputSchema.parse(input);
      return hub.doActions(agent, serialOf(data), data.moves, data.timeout_ms, displayOf(data));
    }
    case "set_rules": {
      const data = setRulesInputSchema.parse(input);
      return hub.setRules(agent, serialOf(data), { on: data.on, rules: data.rules, seconds: data.seconds }, displayOf(data));
    }
    case "rules_replay": {
      const data = rulesReplayInputSchema.parse(input);
      return hub.rulesReplay(agent, serialOf(data), { package: data.package, rules: data.rules, moment: data.moment }, displayOf(data));
    }
    case "play_game": {
      const data = playGameInputSchema.parse(input);
      const moves = data.moves.map(({ hold_ms: holdMs, start_ms: startMs, control, direction }) => ({
        control,
        ...(direction === undefined ? {} : { direction }),
        ...(holdMs === undefined ? {} : { holdMs }),
        ...(startMs === undefined ? {} : { startMs }),
      }));
      return hub.playGame(agent, serialOf(data), moves, data.package, displayOf(data));
    }
    case "stop_camera": {
      const data = stopCameraInputSchema.parse(input);
      return hub.stopCamera(agent, data.serial);
    }
    case "audio_setup_plan":
      getTokenInputSchema.parse(input);
      return hub.audioSetupPlan(agent);
    case "audio_status": {
      const data = serialInputSchema.parse(input);
      return hub.audioStatus(agent, data.serial);
    }
    case "audio_route": {
      const data = serialInputSchema.parse(input);
      return hub.audioRoute(agent, data.serial);
    }
    case "start_phone_mic": {
      const data = serialInputSchema.parse(input);
      return hub.startPhoneMic(agent, data.serial);
    }
    case "stop_phone_mic": {
      const data = serialInputSchema.parse(input);
      return hub.stopPhoneMic(agent, data.serial);
    }
    case "start_phone_speaker": {
      const data = serialInputSchema.parse(input);
      return hub.startPhoneSpeaker(agent, data.serial);
    }
    case "stop_phone_speaker": {
      const data = serialInputSchema.parse(input);
      return hub.stopPhoneSpeaker(agent, data.serial);
    }
    case "list_macros":
      getTokenInputSchema.parse(input);
      return { macros: hub.listMacros() };
    case "run_macro": {
      const data = runMacroInputSchema.parse(input);
      if (data.devices !== undefined) {
        return hub.runMacroWithDevices(agent, data.name, data.devices, data.params ?? {});
      }
      const macro = hub.findMacro(data.name);
      if (macro === undefined) {
        return hub.runMacro(
          agent,
          serialOf(data),
          data.name,
          data.params ?? {},
          displayOf(data),
        );
      }
      const nonPhone = macro.devices.filter((slot) => slot.kind !== "phone");
      if (nonPhone.length > 0) {
        const list = macro.devices
          .map((slot) => {
            const example = slot.kind === "phone" ? "SERIAL1" : slot.kind === "browser" ? "new" : "<program id>";
            return `{"slot":"${slot.id}","device":"${example}"}`;
          })
          .join(", ");
        throw new AgentError(
          `This macro needs ${nonPhone.map((slot) => `${slot.id} (${slot.kind})`).join(", ")}. Give every slot with devices: [${list}]. For a browser, new opens an empty one and saved:<name> opens a saved session.`,
        );
      }
      const phoneSlots = macro.devices.filter((slot) => slot.kind === "phone");
      if (phoneSlots.length > 1) {
        throw new AgentError(
          "This macro uses more than one phone. Start it with devices so each slot can have its own phone.",
        );
      }
      const phoneSlot = phoneSlots[0];
      if (phoneSlot === undefined) {
        return hub.runMacro(
          agent,
          serialOf(data),
          data.name,
          data.params ?? {},
          displayOf(data),
        );
      }
      const choice = await hub.resolvePhoneMacroChoice(
        agent,
        serialOf(data),
        phoneSlot.id,
        displayOf(data),
      );
      return hub.runMacroWithDevices(agent, data.name, [choice], data.params ?? {});
    }
    case "save_macro": {
      const data = saveMacroInputSchema.parse(input);
      let steps: readonly MacroStep[] = data.steps ?? [];
      let devices = data.devices;
      let notes: readonly string[] = [];
      if (data.last !== undefined) {
        const draft = await hub.lastMacroStepsFor(agent, data.last.device);
        notes = draft.notes;
        devices ??= [...draft.devices];
        let picked = draft.steps;
        if (typeof data.last.steps === "number") {
          picked = picked.slice(-data.last.steps);
        } else if (data.last.steps !== undefined) {
          picked = [...picked, ...data.last.steps];
        }
        if (picked.length === 0) {
          throw new AgentError(
            `No last steps from ${data.last.device} for you yet. Use the serial, browser id or program name you worked with there. If you did nothing there yet, do the steps once first.`,
          );
        }
        steps = picked;
      }
      const macro = hub.saveMacro(
        agent.nickname,
        data.name,
        steps,
        {
          ...(data.about === undefined ? {} : { about: data.about }),
          ...(devices === undefined ? {} : { devices }),
        },
        { agent: true },
      );
      return { macro, ...(notes.length === 0 ? {} : { notes }) };
    }
    case "update_macro": {
      const data = updateMacroInputSchema.parse(input);
      const patch = {
        ...(data.name === undefined ? {} : { name: data.name }),
        ...(data.about === undefined ? {} : { about: data.about }),
        ...(data.devices === undefined ? {} : { devices: data.devices }),
        ...(data.steps === undefined ? {} : { steps: data.steps }),
      };
      return { macro: hub.updateMacro(data.id, patch, agent.nickname, { agent: true }) };
    }
    case "delete_macro": {
      const data = deleteMacroInputSchema.parse(input);
      const deleted = hub.deleteMacro(data.id);
      if (!deleted) throw new AgentError(`No macro with id ${data.id}. Refresh the list and try again.`);
      return { ok: true as const };
    }
    case "export_macro": {
      const data = exportMacroInputSchema.parse(input);
      const reference = data.id ?? data.name;
      if (reference === undefined) throw new AgentError("Give a macro name or id.");
      return { macro: hub.exportMacro(reference) };
    }
    case "import_macro": {
      const data = importMacroInputSchema.parse(input);
      return { macro: hub.importMacro(data, { agent }) };
    }
    case "start_screen": {
      const data = startScreenInputSchema.parse(input);
      const device = await hub.startScreen(
        agent,
        data.serial,
        data.display,
        data.keep_screen_off === undefined ? {} : { keepScreenOff: data.keep_screen_off },
      );
      return { device };
    }
    case "list_displays": {
      const data = listDisplaysInputSchema.parse(input);
      return hub.listDisplays(agent, serialOf(data));
    }
    case "start_virtual_display": {
      const data = startVirtualDisplayInputSchema.parse(input);
      const app = data.package ?? data.app;
      return hub.startVirtualDisplay(agent, serialOf(data), {
        ...(data.width === undefined ? {} : { width: data.width }),
        ...(data.height === undefined ? {} : { height: data.height }),
        ...(data.dpi === undefined ? {} : { dpi: data.dpi }),
        ...(app === undefined ? {} : { app }),
        ...(data.keep_screen_off === undefined ? {} : { keepScreenOff: data.keep_screen_off }),
      });
    }
    case "unlock": {
      const data = unlockInputSchema.parse(input);
      return hub.unlock(agent, serialOf(data));
    }
    case "stop_screen": {
      const data = stopScreenInputSchema.parse(input);
      return hub.stopScreen(agent, data.serial, data.display);
    }
    case "set_screen_quality": {
      const data = screenQualityInputSchema.parse(input);
      return hub.setScreenQuality(agent, data.serial, data.display, data.quality);
    }
    case "set_orientation": {
      const data = setOrientationInputSchema.parse(input);
      return hub.setOrientation(agent, serialOf(data), data.orientation);
    }
    case "broadcast_input": {
      const data = broadcastRequestSchema.parse(input);
      const targets = data.targets.map((target) => ({
        serial: target.serial,
        ...(target.display === undefined ? {} : { display: target.display }),
      }));
      return hub.broadcastInput(agent, targets, data.input);
    }
    case "list_named_tokens":
      getTokenInputSchema.parse(input);
      return hub.adminListNamedTokens(agent);
    case "create_named_token": {
      const data = createNamedTokenInputSchema.parse(input);
      return hub.adminCreateNamedToken(agent, data.name);
    }
    case "revoke_named_token": {
      const data = revokeNamedTokenInputSchema.parse(input);
      return hub.adminRevokeNamedToken(agent, data.id);
    }
    case "regenerate_token":
      getTokenInputSchema.parse(input);
      return hub.adminRegenerateToken(agent);
    case "get_token":
      getTokenInputSchema.parse(input);
      return hub.adminGetToken(agent);
    case "revoke_permission": {
      const data = revokePermissionInputSchema.parse(input);
      return hub.adminRevokePermission(agent, data.id);
    }
    case "wifi_pair": {
      const data = wifiPairSchema.parse(input);
      return hub.wifiPair(agent, data);
    }
    case "wifi_connect": {
      const data = wifiConnectInputSchema.parse(input);
      return hub.wifiConnect(agent, data);
    }
    case "fastboot_identify": {
      const data = fastbootIdentifySchema.parse(input);
      return hub.fastbootIdentify(agent, data.serial);
    }
    case "fastboot_reboot": {
      const data = fastbootRebootSchema.parse(input);
      return hub.fastbootReboot(agent, data.serial);
    }
    case "emulator_info": {
      const data = emulatorCreateSchema.parse(input);
      return hub.emulatorInfo(agent, data.product);
    }
    case "emulator_create": {
      const data = emulatorCreateSchema.parse(input);
      return hub.emulatorCreate(agent, data.product);
    }
    case "rescue_list_folders": {
      const data = rescueListFoldersInputSchema.parse(input);
      return hub.rescueListFolders(agent, data.serial);
    }
    case "rescue_choose_folder":
      getTokenInputSchema.parse(input);
      return hub.rescueChooseFolder(agent);
    case "rescue_pull_folder": {
      const data = pullFolderSchema.parse(input);
      return hub.rescuePullFolder(agent, data.serial, data.folder);
    }
    case "speech_info":
      speechInfoInputSchema.parse(input);
      return hub.speechInfo(agent);
    case "speak": {
      const data = speakSchema.parse(input);
      return hub.speak(agent, data.text);
    }
    case "rehearsal_record": {
      const data = rehearsalRecordInputSchema.parse(input);
      const macro = await hub.rehearsalRecord(agent, data.name, data.steps);
      return { macro };
    }
    case "rehearsal_run": {
      const data = rehearsalRunInputSchema.parse(input);
      return hub.rehearsalRun(agent, data.serial, data.name, data.params ?? {}, displayOf(data));
    }
    case "rehearsal_export": {
      const data = rehearsalExportInputSchema.parse(input);
      const reference = data.id ?? data.name;
      if (reference === undefined) throw new AgentError("Give a macro name or id.");
      return hub.rehearsalExport(agent, reference);
    }
    case "rescue_progress":
      rescueProgressInputSchema.parse(input);
      return hub.rescueProgress(agent);
    case "connect_adb_info":
      connectAdbInfoInputSchema.parse(input);
      return hub.connectAdbInfo(agent);
    case "connect_usb_devices":
      connectUsbDevicesInputSchema.parse(input);
      return hub.detectUsbDevices(agent);
    case "connect_mdns_services":
      connectMdnsServicesInputSchema.parse(input);
      return hub.listMdnsServices(agent);
    case "connect_qr_pair": {
      const data = qrPairSchema.parse(input);
      return hub.pairWithQr(agent, data);
    }
    case "connect_switch_wifi": {
      const data = connectSerialSchema.parse(input);
      return hub.switchWiredToWifi(agent, data.serial);
    }
    case "connect_manual": {
      const data = manualConnectSchema.parse(input);
      return hub.connectManual(agent, data.address);
    }
    case "list_wifi_devices":
      getTokenInputSchema.parse(input);
      return hub.listWifiDevices(agent);
    case "set_wifi_device_enabled": {
      const data = wifiDeviceEnabledInputSchema.parse(input);
      return hub.setWifiDeviceEnabled(agent, data.address, data.enabled);
    }
    case "forget_wifi_device": {
      const data = wifiDeviceAddressInputSchema.parse(input);
      return hub.forgetWifiDevice(agent, data.address);
    }
    case "switch_probe": {
      const data = switchProbeSchema.parse(input);
      return hub.switchProbe(agent, data.ip);
    }
    case "switch_screenshot": {
      const data = switchScreenshotSchema.parse(input);
      return hub.switchScreenshot(agent, data.ip);
    }
    case "switch_input": {
      const data = switchInputActionSchema.parse(input);
      let inputAction: SwitchInputAction;
      switch (data.kind) {
        case "tap":
        case "touch":
          inputAction = { kind: data.kind, x: data.x, y: data.y };
          break;
        case "button_press":
        case "button_release":
          inputAction = { kind: data.kind, button: data.button };
          break;
        case "stick":
          inputAction = {
            kind: "stick",
            ...(data.stick === undefined ? {} : { stick: data.stick }),
            x: data.x,
            y: data.y,
          };
          break;
      }
      return hub.switchInput(agent, data.ip, inputAction);
    }
    case "switch_release_check": {
      const data = switchReleaseCheckSchema.parse(input);
      return hub.switchReleaseCheck(agent, data.ip);
    }
    case "switch_choose_folder":
      switchChooseFolderSchema.parse(input);
      return hub.switchChooseFolder(agent);
    case "switch_sd_install": {
      const data = switchSdInstallSchema.parse(input);
      return hub.switchSdInstall(agent, data.project);
    }
    case "switch_list_files": {
      const data = switchListFilesSchema.parse(input);
      return hub.switchListFiles(agent, data.ip, data.path);
    }
    case "switch_copy_from_switch": {
      const data = switchCopyFromSchema.parse(input);
      return hub.switchCopyFromSwitch(agent, data.ip, data.remote_path, data.local_path);
    }
    case "switch_copy_to_switch": {
      const data = switchCopyToSchema.parse(input);
      return hub.switchCopyToSwitch(agent, data.ip, data.local_path, data.remote_path);
    }
    case "switch_backup_saves": {
      const data = switchBackupSavesSchema.parse(input);
      return hub.switchBackupSaves(agent, data.ip, data.remote_folder, data.local_folder);
    }
    case "switch_restore_saves": {
      const data = switchRestoreSavesSchema.parse(input);
      return hub.switchRestoreSaves(agent, data.ip, data.local_folder, data.remote_folder);
    }
    case "switch_install_homebrew": {
      const data = switchInstallHomebrewSchema.parse(input);
      return hub.switchInstallHomebrew(agent, data.ip, data.local_path);
    }
    case "switch_pull_album": {
      const data = switchPullAlbumSchema.parse(input);
      return hub.switchPullAlbum(agent, data.ip, data.local_folder);
    }
    case "switch_choose_install_files":
      switchChooseFilesSchema.parse(input);
      return hub.switchChooseInstallFiles(agent);
    case "switch_network_install": {
      const data = switchNetworkInstallSchema.parse(input);
      return hub.switchNetworkInstall(agent, data.ip, data.local_paths);
    }
    case "switch_hbmenu_fix": {
      const data = switchHbmenuFixSchema.parse(input);
      return hub.switchHbmenuFix(agent, data.ip);
    }
    case "switch_open_hbmenu": {
      const data = switchOpenHbmenuSchema.parse(input);
      return hub.switchOpenHbmenu(agent, data.ip);
    }
    case "doctor_list": {
      const data = doctorListInputSchema.parse(input);
      return hub.doctorList(agent, {
        kind: data.kind,
        id: data.kind === "switch" ? (data.ip ?? "") : (data.serial ?? ""),
      });
    }
    case "doctor_check": {
      const data = doctorCheckInputSchema.parse(input);
      return hub.doctorCheck(
        agent,
        {
          kind: data.kind,
          id: data.kind === "switch" ? (data.ip ?? "") : (data.serial ?? ""),
        },
        data.check_id,
      );
    }
    case "doctor_fix": {
      const data = doctorFixInputSchema.parse(input);
      return hub.doctorFix(
        agent,
        {
          kind: data.kind,
          id: data.kind === "switch" ? (data.ip ?? "") : (data.serial ?? ""),
        },
        data.fix_id,
      );
    }
    default:
      throw new AgentError(`Action ${id} is not implemented.`);
  }
}
