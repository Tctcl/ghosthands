import { describe, expect, it } from "vitest";
import {
  formatScreenState,
  parseFocusedWindowSecure,
  parseForegroundApp,
  parseKeyguardShowing,
  parseKeyboardShown,
  parseOrientation,
  parseWakefulness,
} from "./screen-state.js";

const windowDump = `WINDOW MANAGER DISPLAY CONTENTS (dumpsys window displays)
  Display: mDisplayId=0 rootTaskId=1
WINDOW MANAGER WINDOWS (dumpsys window windows)
  Window #0: Window{1a2b3c4 u0 com.android.launcher3/com.android.launcher3.uioverrides.QuickstepLauncher}:
    mDisplayId=0 rootTaskId=1 mSession=Session{9c1a2b3 1234:u0a10123}
    mAttrs={(0,0)(fillxfill) sim={adjust=pan-forward} ty=BASE_APPLICATION fmt=TRANSLUCENT
      fl=LAYOUT_IN_SCREEN LAYOUT_INSET_DECOR FULLSCREEN HARDWARE_ACCELERATED
      pfl=FORCE_DRAW_STATUS_BAR_ICON}
    mHasSurface=true
  Window #1: Window{5e6f7a8 u0 com.example.bank/com.example.bank.MainActivity}:
    mDisplayId=0 rootTaskId=2 mSession=Session{4d5e6f7 5678:u0a10124}
    mAttrs={(0,0)(fillxfill) sim={adjust=pan-forward} ty=BASE_APPLICATION fmt=TRANSLUCENT
      fl=LAYOUT_IN_SCREEN SECURE HARDWARE_ACCELERATED
      pfl=FORCE_DRAW_STATUS_BAR_ICON}
    mHasSurface=true
  mCurrentFocus=Window{5e6f7a8 u0 com.example.bank/com.example.bank.MainActivity}
  mFocusedApp=ActivityRecord{9a8b7c6 u0 com.example.bank/.MainActivity t42}
`;

const inputDump = (orientation: number) => `INPUT MANAGER STATE (NORMAL):
  Interactive: true
  Input Reader State:
    Device 0: touchscreen
      Viewport INTERNAL: displayId=0, orientation=${orientation}, logicalFrame=[0, 0, 1080, 2400]
  Input Dispatcher State:
    DispatchEnabled: true
    SurfaceOrientation: ${orientation}
    FocusedApplication: name='com.example.bank', dispatchingTimeout=5000ms
`;

describe("parseForegroundApp", () => {
  it("reads package and activity from mCurrentFocus", () => {
    expect(parseForegroundApp(windowDump)).toEqual({
      app: "com.example.bank",
      activity: "com.example.bank.MainActivity",
    });
  });

  it("falls back to mFocusedApp and expands a shorthand activity", () => {
    const output = `WINDOW MANAGER WINDOWS (dumpsys window windows)
  mCurrentFocus=null
  mFocusedApp=ActivityRecord{7d8e9f0 u0 com.example.mail/.ComposeActivity t17}
`;
    expect(parseForegroundApp(output)).toEqual({
      app: "com.example.mail",
      activity: "com.example.mail.ComposeActivity",
    });
  });

  it("skips a focus window without an app component", () => {
    const output = `  mCurrentFocus=Window{abc123 u0 StatusBar}
  mFocusedApp=ActivityRecord{def456 u0 com.example.app/com.example.app.MainActivity t5}
`;
    expect(parseForegroundApp(output)).toEqual({
      app: "com.example.app",
      activity: "com.example.app.MainActivity",
    });
  });

  it("returns undefined when neither line names an app", () => {
    expect(parseForegroundApp("WINDOW MANAGER WINDOWS\n  mCurrentFocus=null\n")).toBeUndefined();
    expect(parseForegroundApp("")).toBeUndefined();
  });
});

describe("parseKeyboardShown", () => {
  it("reads mInputShown true and false", () => {
    const shown = `INPUT METHOD MANAGER (dumpsys input_method)
  mCurMethodId=com.google.android.inputmethod.latin/com.android.inputmethod.latin.LatinIME
  mCurId=com.google.android.inputmethod.latin/.LatinIME:1234
  mInputShown=true
  mIsInputViewShown=true
  mShowRequested=true
`;
    expect(parseKeyboardShown(shown)).toBe(true);
    expect(parseKeyboardShown(shown.replace("mInputShown=true", "mInputShown=false"))).toBe(false);
  });

  it("returns undefined when the line is missing", () => {
    expect(parseKeyboardShown("INPUT METHOD MANAGER\n  mCurMethodId=null\n")).toBeUndefined();
  });
});

describe("parseWakefulness", () => {
  it("reads Awake, Asleep and Dozing", () => {
    for (const state of ["Awake", "Asleep", "Dozing"] as const) {
      const output = `POWER MANAGER (dumpsys power)
  mWakefulness=${state}
  mWakefulnessChanging=false
  mIsPowered=true
`;
      expect(parseWakefulness(output)).toBe(state);
    }
  });

  it("returns undefined for unknown or missing states", () => {
    expect(parseWakefulness("POWER MANAGER\n  mWakefulness=Dreaming\n")).toBeUndefined();
    expect(parseWakefulness("POWER MANAGER\n  mIsPowered=true\n")).toBeUndefined();
  });
});

describe("parseKeyguardShowing", () => {
  it("reads isKeyguardShowing", () => {
    expect(parseKeyguardShowing("WINDOW MANAGER POLICY STATE\n  isKeyguardShowing=true\n  isKeyguardOccluded=false\n")).toBe(true);
    expect(parseKeyguardShowing("WINDOW MANAGER POLICY STATE\n  isKeyguardShowing=false\n")).toBe(false);
  });

  it("reads mDreamingLockscreen and mShowingLockscreen", () => {
    expect(parseKeyguardShowing("  mDreamingLockscreen=true\n  mShowingLockscreen=false\n")).toBe(true);
    expect(parseKeyguardShowing("  mDreamingLockscreen=false\n")).toBe(false);
  });

  it("reads KeyguardController showing lines", () => {
    const output = `  KeyguardController:
    mKeyguardShowing=true
    mKeyguardOccluded=false
    mDismissalRequested=false
`;
    expect(parseKeyguardShowing(output)).toBe(true);
    expect(parseKeyguardShowing("  KeyguardController:\n    showing=false\n")).toBe(false);
  });

  it("returns undefined when no keyguard line is present", () => {
    expect(parseKeyguardShowing("WINDOW MANAGER WINDOWS\n  mCurrentFocus=null\n")).toBeUndefined();
  });
});

describe("parseOrientation", () => {
  it("maps SurfaceOrientation 0..3 to portrait or landscape", () => {
    expect(parseOrientation(inputDump(0))).toBe("portrait");
    expect(parseOrientation(inputDump(1))).toBe("landscape");
    expect(parseOrientation(inputDump(2))).toBe("portrait");
    expect(parseOrientation(inputDump(3))).toBe("landscape");
  });

  it("returns undefined when orientation is missing or out of range", () => {
    expect(parseOrientation("Input Dispatcher State:\n  SurfaceOrientation: 4\n")).toBeUndefined();
    expect(parseOrientation("Input Dispatcher State:\n  DispatchEnabled: true\n")).toBeUndefined();
  });
});

describe("parseFocusedWindowSecure", () => {
  it("reports a SECURE flag on the focused window", () => {
    expect(parseFocusedWindowSecure(windowDump)).toBe(true);
  });

  it("does not use another window's SECURE flag", () => {
    const launcherFocused = windowDump
      .replace(
        "mCurrentFocus=Window{5e6f7a8 u0 com.example.bank/com.example.bank.MainActivity}",
        "mCurrentFocus=Window{1a2b3c4 u0 com.android.launcher3/com.android.launcher3.uioverrides.QuickstepLauncher}",
      )
      .replace(
        "mFocusedApp=ActivityRecord{9a8b7c6 u0 com.example.bank/.MainActivity t42}",
        "mFocusedApp=ActivityRecord{9a8b7c6 u0 com.android.launcher3/.uioverrides.QuickstepLauncher t1}",
      );
    expect(parseFocusedWindowSecure(launcherFocused)).toBe(false);
  });

  it("falls back to mFocusedApp when mCurrentFocus is null", () => {
    const output = windowDump.replace(
      "mCurrentFocus=Window{5e6f7a8 u0 com.example.bank/com.example.bank.MainActivity}",
      "mCurrentFocus=null",
    );
    expect(parseFocusedWindowSecure(output)).toBe(true);
  });

  it("returns undefined when the focused window or its flags cannot be found", () => {
    expect(parseFocusedWindowSecure("WINDOW MANAGER WINDOWS\n  mCurrentFocus=null\n")).toBeUndefined();
    const noFlags = windowDump.replace(/\bfl=[^\n]*/g, "");
    expect(parseFocusedWindowSecure(noFlags)).toBeUndefined();
  });
});

describe("formatScreenState", () => {
  it("prints compact lines with yes/no/unknown values", () => {
    expect(
      formatScreenState({
        app: "com.example.bank",
        activity: "com.example.bank.MainActivity",
        keyboardShown: false,
        wakefulness: "Awake",
        locked: false,
        orientation: "portrait",
        secure: true,
      }),
    ).toBe(
      [
        "app: com.example.bank",
        "activity: com.example.bank.MainActivity",
        "keyboard shown: no",
        "awake: yes",
        "locked: no",
        "orientation: portrait",
        "secure: yes",
      ].join("\n"),
    );
  });

  it("marks missing values as unknown and treats Dozing as not awake", () => {
    const text = formatScreenState({
      app: undefined,
      activity: undefined,
      keyboardShown: undefined,
      wakefulness: "Dozing",
      locked: undefined,
      orientation: undefined,
      secure: undefined,
    });
    expect(text).toContain("app: unknown");
    expect(text).toContain("keyboard shown: unknown");
    expect(text).toContain("awake: no");
    expect(text).toContain("locked: unknown");
    expect(text).toContain("orientation: unknown");
    expect(text).toContain("secure: unknown");
  });
});
