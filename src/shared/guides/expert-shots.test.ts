import { describe, expect, it } from "vitest";
import {
  EXPERT_SHOTS_GUIDE,
  EXPERT_SHOTS_GUIDE_LINE,
  EXPERT_SHOTS_PROMPT,
  expertShotsPromptText,
} from "./expert-shots.js";

describe("expert shots guide", () => {
  it("stays short, names the tools and has no em dashes", () => {
    expect(EXPERT_SHOTS_GUIDE.split("\n").length).toBeLessThanOrEqual(60);
    expect(EXPERT_SHOTS_GUIDE).not.toContain("—");
    for (const tool of ["camera_lenses", "set_camera", "take_photo", "camera_picture", "record_camera"]) {
      expect(EXPERT_SHOTS_GUIDE).toContain(tool);
    }
  });

  it("covers the workflow and every subject", () => {
    for (const part of [
      "Look at the scene",
      "Pick the lens",
      "Set light first",
      "Focus last",
      "Take the photo",
      "Zoom into the result",
      "clipped highlights",
      "closest_focus_m",
      "upright picture",
      "one video frame",
      "brightening after the sensor",
      "RAW takes several seconds over Wi-Fi",
      "Product",
      "Portrait",
      "Night",
      "Macro",
      "Moving",
      "Document",
    ]) {
      expect(EXPERT_SHOTS_GUIDE).toContain(part);
    }
  });

  it("fills prompt values in as data", () => {
    expect(EXPERT_SHOTS_PROMPT.name).toBe("expert_shots");
    expect(EXPERT_SHOTS_GUIDE_LINE).toContain('read_knowledge with guide: "expert-shots"');
    const text = expertShotsPromptText({ subject: "a watch", kind: "product" });
    expect(text).toContain('Subject: "a watch"');
    expect(text).toContain('Kind: "product"');
    expect(text).toContain(EXPERT_SHOTS_GUIDE);
    expect(expertShotsPromptText({})).toContain(EXPERT_SHOTS_GUIDE);
  });
});
