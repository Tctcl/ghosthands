package com.ghosthands.dualcam;

import java.util.ArrayList;
import java.util.List;

/** One photo command: still pictures in a row or a bracket, JPEG and/or RAW. */
public final class PhotoRequest {
  public String format = "jpeg";
  public int quality = 95;
  public int count = 1;
  public List<Double> bracket;
  public boolean flash;

  public int shots() {
    return bracket != null ? bracket.size() : count;
  }

  public int formats() {
    if ("both".equals(format)) return 2;
    if ("jpeg".equals(format) || "raw".equals(format)) return 1;
    return 0;
  }

  public int totalPictures() {
    return shots() * formats();
  }

  public boolean wantsJpeg() {
    return "jpeg".equals(format) || "both".equals(format);
  }

  public boolean wantsRaw() {
    return "raw".equals(format) || "both".equals(format);
  }

  public List<Double> offsets() {
    List<Double> result = new ArrayList<>();
    if (bracket != null) {
      result.addAll(bracket);
    } else {
      for (int index = 0; index < count; index++) result.add(0.0);
    }
    return result;
  }
}
