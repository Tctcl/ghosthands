import { describe, expect, it } from "vitest";
import { notificationMatches, parseNotifications, type PhoneNotification } from "./notifications.js";

const SAMPLE = `  Notification List:
    NotificationRecord(0x00110416: pkg=com.android.shell user=UserHandle{0} id=2020 tag=ghosthands_test importance=3 key=0|com.android.shell|2020|ghosthands_test|2000: Notification(channel=shell_cmd shortcut=null contentView=null vibrate=null sound=null defaults=0 flags=0 color=0x00000000 vis=PRIVATE template=android.app.Notification$BigTextStyle))
      uid=2000 userId=0
      opPkg=com.android.shell
      flags=0
      key=0|com.android.shell|2020|ghosthands_test|2000
      groupKey=0|com.android.shell|2020|ghosthands_test|2000
      notification=
            when=1798018496516/1798018496516
            tickerText=null
            extras={
                android.title=String (Ghosthands test)
                android.reduced.images=Boolean (true)
                android.text=String (Test notification; safe to swipe away)
                android.showWhen=Boolean (true)
                android.bigText=null
            }
      stats=SingleNotificationStats{posttimeElapsedMs=53646882}
      mCreationTimeMs=1798018496522
      mUpdateTimeMs=1798018496522
      effectiveNotificationChannel=NotificationChannel{mId='shell_cmd', mName=Shell command}
`;

const MULTI = `  Notification List:
    NotificationRecord(0x1: pkg=com.example.chat user=UserHandle{0} id=1 tag=msg importance=3 key=0|com.example.chat|1|msg|100: Notification(channel=chat flags=ONGOING_EVENT|NO_CLEAR))
      opPkg=com.example.chat
      flags=ONGOING_EVENT|NO_CLEAR
      key=0|com.example.chat|1|msg|100
      notification=
            when=1700000004000/1700000004000
            extras={
                android.title=String (Chat [group])
                android.text=String (short)
                android.bigText=String (Long message with [brackets]
and a second line)
            }
      mUpdateTimeMs=1700000004000
    NotificationRecord(0x2: pkg=com.example.otp user=UserHandle{0} id=2 tag=null importance=4 key=0|com.example.otp|2|null|101: Notification(channel=otp flags=2))
      opPkg=com.example.otp
      flags=2
      key=0|com.example.otp|2|null|101
      notification=
            when=0/0
            extras={
                android.title=SpannableString (Login code)
                android.text=String (482913)
                android.bigText=null
            }
      mUpdateTimeMs=1700000005000
    NotificationRecord(0x3: pkg=com.example.chat user=UserHandle{0} id=3 tag=summary importance=3 key=0|com.example.chat|3|summary|100: Notification(channel=chat flags=GROUP_SUMMARY))
      opPkg=com.example.chat
      flags=GROUP_SUMMARY
      key=0|com.example.chat|3|summary|100
      notification=
            when=1700000003500/1700000003500
            extras={
                android.title=String (2 new messages)
                android.text=null
            }
      mUpdateTimeMs=1700000003500
    NotificationRecord(0x4: pkg=com.example.summary user=UserHandle{0} id=4 tag=summary importance=3 key=0|com.example.summary|4|summary|102: Notification(channel=chat flags=512))
      opPkg=com.example.summary
      flags=512
      key=0|com.example.summary|4|summary|102
      notification=
            when=1700000003000/1700000003000
            extras={
                android.title=String (Summary with text)
                android.text=String (2 new messages)
            }
      mUpdateTimeMs=1700000003000
    NotificationRecord(0x5: pkg=com.example.broken user=UserHandle{0} id=5 tag=null importance=3)
      opPkg=com.example.broken
      notification=
            when=1700000006000/1700000006000
            extras={
                android.title=String (No key)
            }
    NotificationRecord(0x6: pkg=com.example.empty user=UserHandle{0} id=6 tag=null importance=3 key=0|com.example.empty|6|null|103: Notification(channel=quiet flags=66))
      opPkg=com.example.empty
      flags=66
      key=0|com.example.empty|6|null|103
      notification=
            when=1700000002000/1700000002000
            extras={
                android.title=null
            }
      mUpdateTimeMs=1700000002000
    NotificationRecord(0x7: pkg=com.example.old user=UserHandle{0} id=7 tag=null importance=3 key=0|com.example.old|7|null|104: Notification(channel=quiet flags=0))
      opPkg=com.example.old
      flags=0
      key=0|com.example.old|7|null|104
      notification=
            when=1700000001000/1700000001000
            extras={
                android.title=String (Old)
                android.text=String (still here)
            }
      mUpdateTimeMs=1700000001000
  Snoozed notifications:
    NotificationRecord(0x8: pkg=com.example.snoozed user=UserHandle{0} id=8 tag=null importance=3 key=0|com.example.snoozed|8|null|105: Notification(channel=x flags=0))
      opPkg=com.example.snoozed
      flags=0
      key=0|com.example.snoozed|8|null|105
      notification=
            when=1700000009000/1700000009000
            extras={
                android.title=String (Snoozed secret)
                android.text=String (ignore me)
            }
  Archive:
    NotificationRecord(0x9: pkg=com.example.archive user=UserHandle{0} id=9 tag=null importance=3 key=0|com.example.archive|9|null|106: Notification(channel=x flags=0))
      opPkg=com.example.archive
      flags=0
      key=0|com.example.archive|9|null|106
      notification=
            when=1700000009000/1700000009000
            extras={
                android.title=String (Archived secret)
                android.text=String (ignore me too)
            }
  Ranking:
    com.example.chat: importance=3
`;

describe("parseNotifications", () => {
  it("parses the real Android 16 and 17 sample", () => {
    expect(parseNotifications(SAMPLE)).toEqual([
      {
        key: "0|com.android.shell|2020|ghosthands_test|2000",
        package: "com.android.shell",
        title: "Ghosthands test",
        text: "Test notification; safe to swipe away",
        time: new Date(1798018496516).toISOString(),
        ongoing: false,
      },
    ]);
  });

  it("parses records newest first with flags, bigText, multiline values, nulls and skipped summaries", () => {
    const parsed = parseNotifications(MULTI);
    expect(parsed.map((item) => item.package)).toEqual([
      "com.example.otp",
      "com.example.chat",
      "com.example.summary",
      "com.example.empty",
      "com.example.old",
    ]);
    expect(parsed[0]).toEqual({
      key: "0|com.example.otp|2|null|101",
      package: "com.example.otp",
      title: "Login code",
      text: "482913",
      time: new Date(1700000005000).toISOString(),
      ongoing: true,
    });
    expect(parsed[1]).toEqual({
      key: "0|com.example.chat|1|msg|100",
      package: "com.example.chat",
      title: "Chat [group]",
      text: "Long message with [brackets]\nand a second line",
      time: new Date(1700000004000).toISOString(),
      ongoing: true,
    });
    expect(parsed[2]).toMatchObject({
      package: "com.example.summary",
      title: "Summary with text",
      text: "2 new messages",
    });
    expect(parsed[3]).toMatchObject({
      package: "com.example.empty",
      title: "",
      text: "",
      ongoing: true,
    });
    expect(parsed[4]).toMatchObject({ package: "com.example.old", title: "Old", text: "still here" });
    expect(parsed.some((item) => item.package === "com.example.broken")).toBe(false);
    expect(parsed.some((item) => item.package === "com.example.snoozed")).toBe(false);
    expect(parsed.some((item) => item.package === "com.example.archive")).toBe(false);
    expect(parsed.some((item) => item.text.includes("2 new messages") && item.package === "com.example.chat")).toBe(false);
  });

  it("returns an empty list for strange or empty output and never throws", () => {
    expect(parseNotifications("")).toEqual([]);
    expect(parseNotifications("no notification section here")).toEqual([]);
    expect(parseNotifications("  Notification List:\n    NotificationRecord(garbage")).toEqual([]);
  });

  it("matches package and case-insensitive title or text", () => {
    const item: PhoneNotification = {
      key: "k",
      package: "com.example.chat",
      title: "New message from Sam",
      text: "Your login code is 123456",
      time: new Date(1700000000000).toISOString(),
      ongoing: false,
    };
    expect(notificationMatches(item, {})).toBe(true);
    expect(notificationMatches(item, { package: "com.example.chat" })).toBe(true);
    expect(notificationMatches(item, { package: "com.example.other" })).toBe(false);
    expect(notificationMatches(item, { contains: "LOGIN CODE" })).toBe(true);
    expect(notificationMatches(item, { contains: "sam" })).toBe(true);
    expect(notificationMatches(item, { contains: "missing" })).toBe(false);
  });

  it("reads messages with unbalanced brackets, line breaks and heading-like lines", () => {
    const record = (id: number, title: string, text: string) => [
      `    NotificationRecord(0x0f38b9de: pkg=com.chat user=UserHandle{0} id=${id} importance=3 key=0|com.chat|${id}|null|10100: Notification(channel=c))`,
      "      flags=0",
      `      key=0|com.chat|${id}|null|10100`,
      "            when=1798019696192/1798019696192",
      "            extras={",
      `                android.title=String (${title})`,
      "                android.reduced.images=Boolean (true)",
      `                android.text=String (${text})`,
      "                android.showWhen=Boolean (true)",
      "                android.bigText=null",
      "            }",
      "      mUpdateTimeMs=1798019696193",
    ];
    const text = "line one :)\nShopping list:\nArchive (invalid option) :(";
    const output = ["Current Notification Manager state:", "  Notification List:", ...record(1, "Sam :(", text), ...record(2, "Next", "second"), "", "  Snoozed notifications:"].join("\n");
    const parsed = parseNotifications(output);
    expect(parsed.map((item) => [item.title, item.text])).toEqual([["Sam :(", text], ["Next", "second"]]);
  });
});
