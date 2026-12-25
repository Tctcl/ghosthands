package com.ghosthands.reader;

import android.accessibilityservice.AccessibilityServiceInfo;
import android.app.UiAutomation;
import android.graphics.Rect;
import android.os.Build;
import android.os.HandlerThread;
import android.os.Looper;
import android.os.SystemClock;
import android.util.SparseArray;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityWindowInfo;
import java.io.BufferedReader;
import java.io.FileDescriptor;
import java.io.FileOutputStream;
import java.io.InputStreamReader;
import java.io.PrintStream;
import java.lang.reflect.Constructor;
import java.lang.reflect.Method;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Reads the screen's elements for Ghosthands, started through adb with app_process.
 *
 * It stays running, so a read takes milliseconds instead of the seconds that starting
 * `uiautomator dump` costs. It only reads. Commands come in on stdin, one per line:
 *   look DISPLAY                          the elements on that display now (0 is the phone's own)
 *   settle EVENTS FIRST QUIET MAX DISPLAY wait up to FIRST ms for something newer than event
 *                                         number EVENTS, then until QUIET ms pass without a
 *                                         change (at most MAX ms), then the elements
 *   quit
 * Each answer is one header line, the elements as uiautomator writes them, and "GH end".
 * It exits when stdin closes.
 */
public final class ScreenReaderServer {
  private static final int MAX_DEPTH = 80;
  /** Android's node cache follows events. Clearing it now and then guards against a missed one. */
  private static final long CACHE_MS = 2000;

  private ScreenReaderServer() {}

  public static void main(String[] args) {
    try {
      serve();
      System.exit(0);
    } catch (Throwable error) {
      System.out.println("GH failed " + error);
      System.out.flush();
      System.exit(1);
    }
  }

  private static void serve() throws Exception {
    // The accessibility client posts to the main looper, which must exist.
    Looper.prepareMainLooper();
    HandlerThread thread = new HandlerThread("ghosthands-reader");
    thread.start();
    final UiAutomation automation = connect(thread.getLooper());
    final AtomicLong changedAt = new AtomicLong(SystemClock.uptimeMillis());
    final AtomicInteger events = new AtomicInteger();
    automation.setOnAccessibilityEventListener(event -> {
      changedAt.set(SystemClock.uptimeMillis());
      events.incrementAndGet();
    });

    PrintStream out = new PrintStream(new FileOutputStream(FileDescriptor.out), false, "UTF-8");
    BufferedReader in = new BufferedReader(new InputStreamReader(System.in, "UTF-8"));
    out.println("GH ready");
    out.flush();
    long clearedAt = 0;
    String line;
    while ((line = in.readLine()) != null) {
      String[] parts = line.trim().split(" ");
      if (parts[0].equals("quit")) break;
      if (parts[0].equals("settle") && parts.length == 6) {
        settle(changedAt, events, Integer.parseInt(parts[1]), Long.parseLong(parts[2]), Long.parseLong(parts[3]),
            Long.parseLong(parts[4]));
      } else if (!parts[0].equals("look") || parts.length != 2) {
        continue;
      }
      long now = SystemClock.uptimeMillis();
      if (now - clearedAt > CACHE_MS) {
        clearCache(automation);
        clearedAt = now;
      }
      int seen = events.get();
      StringBuilder xml = new StringBuilder(32 * 1024);
      int display = Integer.parseInt(parts[parts.length - 1]);
      AccessibilityNodeInfo root = rootOn(automation, display);
      if (root != null) write(root, xml, 0, 0);
      int[] size = displaySize(display);
      out.println("GH screen " + size[0] + " " + size[1] + " " + seen);
      out.println("<hierarchy>" + xml + "</hierarchy>");
      out.println("GH end");
      out.flush();
    }
  }

  private static void settle(
      AtomicLong changedAt, AtomicInteger events, int after, long firstMs, long quietMs, long maxMs)
      throws InterruptedException {
    long begin = SystemClock.uptimeMillis();
    while (events.get() <= after && SystemClock.uptimeMillis() - begin < firstMs) Thread.sleep(8);
    if (events.get() <= after) return;
    while (SystemClock.uptimeMillis() - begin < maxMs && SystemClock.uptimeMillis() - changedAt.get() < quietMs) {
      Thread.sleep(8);
    }
  }

  /** Hidden constructors, the same ones the uiautomator command uses. */
  private static UiAutomation connect(Looper looper) throws Exception {
    Class<?> connectionType = Class.forName("android.app.IUiAutomationConnection");
    Constructor<?> connection = Class.forName("android.app.UiAutomationConnection").getDeclaredConstructor();
    connection.setAccessible(true);
    Constructor<UiAutomation> constructor = UiAutomation.class.getDeclaredConstructor(Looper.class, connectionType);
    constructor.setAccessible(true);
    UiAutomation automation = constructor.newInstance(looper, connection.newInstance());
    // Keeps the user's own accessibility services running, such as TalkBack.
    Method connect = UiAutomation.class.getDeclaredMethod("connect", int.class);
    connect.setAccessible(true);
    connect.invoke(automation, UiAutomation.FLAG_DONT_SUPPRESS_ACCESSIBILITY_SERVICES);
    AccessibilityServiceInfo info = automation.getServiceInfo();
    info.flags |= AccessibilityServiceInfo.FLAG_INCLUDE_NOT_IMPORTANT_VIEWS
        | AccessibilityServiceInfo.FLAG_REPORT_VIEW_IDS
        | AccessibilityServiceInfo.FLAG_RETRIEVE_INTERACTIVE_WINDOWS;
    automation.setServiceInfo(info);
    return automation;
  }

  /**
   * The window to read on one display. The active window can be on another display, for example when
   * an agent works on its own screen while the user uses the phone.
   */
  private static AccessibilityNodeInfo rootOn(UiAutomation automation, int display) {
    AccessibilityNodeInfo active = automation.getRootInActiveWindow();
    // Before Android 11 there is no list of windows for other displays.
    if (Build.VERSION.SDK_INT < 30) return display == 0 ? active : null;
    SparseArray<List<AccessibilityWindowInfo>> all = automation.getWindowsOnAllDisplays();
    List<AccessibilityWindowInfo> windows = all.get(display);
    if (windows == null || windows.isEmpty()) return display == 0 ? active : null;
    AccessibilityNodeInfo best = null;
    int bestRank = -1;
    // The list goes from the top window down, so the first of equal rank wins.
    for (AccessibilityWindowInfo window : windows) {
      if (active != null && window.getId() == active.getWindowId()) return active;
      int rank = window.isFocused() ? 2 : window.getType() == AccessibilityWindowInfo.TYPE_APPLICATION ? 1 : 0;
      if (rank <= bestRank) continue;
      AccessibilityNodeInfo root = window.getRoot();
      if (root == null) continue;
      best = root;
      bestRank = rank;
    }
    return best;
  }

  private static void clearCache(UiAutomation automation) {
    try {
      Method clear = UiAutomation.class.getMethod("clearCache");
      clear.invoke(automation);
    } catch (ReflectiveOperationException missing) {
      // Before Android 14 the cache has no public way to clear it, and events keep it current.
    }
  }

  private static int[] displaySize(int display) throws ReflectiveOperationException {
    Class<?> type = Class.forName("android.hardware.display.DisplayManagerGlobal");
    Object global = type.getMethod("getInstance").invoke(null);
    Object info = type.getMethod("getDisplayInfo", int.class).invoke(global, display);
    Class<?> infoType = info.getClass();
    return new int[] {infoType.getField("logicalWidth").getInt(info), infoType.getField("logicalHeight").getInt(info)};
  }

  private static void write(AccessibilityNodeInfo node, StringBuilder out, int index, int depth) {
    if (depth > MAX_DEPTH || !node.isVisibleToUser()) return;
    Rect r = new Rect();
    node.getBoundsInScreen(r);
    out.append("<node index=\"").append(index).append('"');
    attribute(out, "text", node.getText());
    attribute(out, "resource-id", node.getViewIdResourceName());
    attribute(out, "class", node.getClassName());
    attribute(out, "package", node.getPackageName());
    attribute(out, "content-desc", node.getContentDescription());
    flag(out, "checkable", node.isCheckable());
    flag(out, "checked", node.isChecked());
    flag(out, "clickable", node.isClickable());
    flag(out, "enabled", node.isEnabled());
    flag(out, "focused", node.isFocused());
    flag(out, "scrollable", node.isScrollable());
    flag(out, "long-clickable", node.isLongClickable());
    flag(out, "password", node.isPassword());
    flag(out, "selected", node.isSelected());
    flag(out, "visible-to-user", true);
    out.append(" bounds=\"[").append(r.left).append(',').append(r.top).append("][").append(r.right).append(',')
        .append(r.bottom).append("]\">");
    for (int i = 0; i < node.getChildCount(); i++) {
      AccessibilityNodeInfo child = node.getChild(i);
      if (child != null) write(child, out, i, depth + 1);
    }
    out.append("</node>");
  }

  private static void flag(StringBuilder out, String name, boolean value) {
    out.append(' ').append(name).append("=\"").append(value).append('"');
  }

  private static void attribute(StringBuilder out, String name, CharSequence value) {
    out.append(' ').append(name).append("=\"");
    for (int i = 0; value != null && i < value.length(); i++) {
      char c = value.charAt(i);
      switch (c) {
        case '&': out.append("&amp;"); break;
        case '<': out.append("&lt;"); break;
        case '>': out.append("&gt;"); break;
        case '"': out.append("&quot;"); break;
        case '\n': out.append("&#10;"); break;
        default:
          // Other control characters would break the line protocol and aren't valid in XML.
          out.append(c < ' ' ? ' ' : c);
      }
    }
    out.append('"');
  }
}
