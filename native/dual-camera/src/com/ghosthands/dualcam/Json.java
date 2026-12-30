package com.ghosthands.dualcam;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Small JSON reader and writer with no Android dependency, so the pure tests can use it. */
public final class Json {
  private final String text;
  private int at;

  private Json(String text) {
    this.text = text;
  }

  public static Object parse(String text) {
    if (text == null) throw new IllegalArgumentException("JSON is missing.");
    Json parser = new Json(text);
    parser.skipSpace();
    Object value = parser.readValue();
    parser.skipSpace();
    if (parser.at != text.length()) throw new IllegalArgumentException("Unexpected text after the JSON value.");
    return value;
  }

  public static String stringify(Object value) {
    StringBuilder out = new StringBuilder();
    write(out, value);
    return out.toString();
  }

  public static Map<String, Object> object() {
    return new LinkedHashMap<>();
  }

  public static Map<String, Object> object(Object... pairs) {
    if (pairs.length % 2 != 0) throw new IllegalArgumentException("A JSON object needs key and value pairs.");
    Map<String, Object> result = new LinkedHashMap<>();
    for (int index = 0; index < pairs.length; index += 2) {
      if (!(pairs[index] instanceof String key)) throw new IllegalArgumentException("JSON keys must be strings.");
      result.put(key, pairs[index + 1]);
    }
    return result;
  }

  public static List<Object> list(Object... items) {
    List<Object> result = new ArrayList<>();
    for (Object item : items) result.add(item);
    return result;
  }

  @SuppressWarnings("unchecked")
  public static Map<String, Object> asObject(Object value, String what) {
    if (value instanceof Map<?, ?> map) return (Map<String, Object>) map;
    throw new IllegalArgumentException(what + " must be a JSON object.");
  }

  @SuppressWarnings("unchecked")
  public static List<Object> asArray(Object value, String what) {
    if (value instanceof List<?> list) return (List<Object>) list;
    throw new IllegalArgumentException(what + " must be a JSON array.");
  }

  private static void write(StringBuilder out, Object value) {
    if (value == null) {
      out.append("null");
    } else if (value instanceof String text) {
      writeString(out, text);
    } else if (value instanceof Boolean bool) {
      out.append(bool ? "true" : "false");
    } else if (value instanceof Number number) {
      writeNumber(out, number);
    } else if (value instanceof Map<?, ?> map) {
      out.append('{');
      boolean first = true;
      for (Map.Entry<?, ?> entry : map.entrySet()) {
        if (!first) out.append(',');
        first = false;
        writeString(out, String.valueOf(entry.getKey()));
        out.append(':');
        write(out, entry.getValue());
      }
      out.append('}');
    } else if (value instanceof Iterable<?> items) {
      out.append('[');
      boolean first = true;
      for (Object item : items) {
        if (!first) out.append(',');
        first = false;
        write(out, item);
      }
      out.append(']');
    } else {
      throw new IllegalArgumentException("Value cannot be written as JSON: " + value.getClass().getName());
    }
  }

  private static void writeString(StringBuilder out, String text) {
    out.append('"');
    for (int index = 0; index < text.length(); index++) {
      char ch = text.charAt(index);
      switch (ch) {
        case '"' -> out.append("\\\"");
        case '\\' -> out.append("\\\\");
        case '\b' -> out.append("\\b");
        case '\f' -> out.append("\\f");
        case '\n' -> out.append("\\n");
        case '\r' -> out.append("\\r");
        case '\t' -> out.append("\\t");
        default -> {
          if (ch < 0x20) {
            out.append(String.format("\\u%04x", (int) ch));
          } else {
            out.append(ch);
          }
        }
      }
    }
    out.append('"');
  }

  private static void writeNumber(StringBuilder out, Number number) {
    if (number instanceof Long || number instanceof Integer || number instanceof Short || number instanceof Byte) {
      out.append(number.longValue());
      return;
    }
    double value = number.doubleValue();
    if (Double.isNaN(value) || Double.isInfinite(value)) throw new IllegalArgumentException("JSON numbers must be finite.");
    if (value == Math.rint(value) && Math.abs(value) < 1e15) {
      out.append((long) value);
      return;
    }
    out.append(Double.toString(value));
  }

  private void skipSpace() {
    while (at < text.length()) {
      char ch = text.charAt(at);
      if (ch != ' ' && ch != '\n' && ch != '\r' && ch != '\t') break;
      at++;
    }
  }

  private Object readValue() {
    skipSpace();
    if (at >= text.length()) throw new IllegalArgumentException("JSON ends too early.");
    char ch = text.charAt(at);
    return switch (ch) {
      case '{' -> readObject();
      case '[' -> readArray();
      case '"' -> readString();
      case 't' -> readWord("true", Boolean.TRUE);
      case 'f' -> readWord("false", Boolean.FALSE);
      case 'n' -> readWord("null", null);
      default -> readNumber();
    };
  }

  private Object readWord(String word, Object value) {
    if (!text.startsWith(word, at)) throw new IllegalArgumentException("Unexpected JSON value at " + at + ".");
    at += word.length();
    return value;
  }

  private Map<String, Object> readObject() {
    at++;
    Map<String, Object> result = new LinkedHashMap<>();
    skipSpace();
    if (peek('}')) {
      at++;
      return result;
    }
    while (true) {
      skipSpace();
      if (!peek('"')) throw new IllegalArgumentException("JSON object key must be a string at " + at + ".");
      String key = readString();
      skipSpace();
      if (!peek(':')) throw new IllegalArgumentException("Expected ':' at " + at + ".");
      at++;
      result.put(key, readValue());
      skipSpace();
      if (peek('}')) {
        at++;
        return result;
      }
      if (!peek(',')) throw new IllegalArgumentException("Expected ',' or '}' at " + at + ".");
      at++;
    }
  }

  private List<Object> readArray() {
    at++;
    List<Object> result = new ArrayList<>();
    skipSpace();
    if (peek(']')) {
      at++;
      return result;
    }
    while (true) {
      result.add(readValue());
      skipSpace();
      if (peek(']')) {
        at++;
        return result;
      }
      if (!peek(',')) throw new IllegalArgumentException("Expected ',' or ']' at " + at + ".");
      at++;
    }
  }

  private String readString() {
    at++;
    StringBuilder out = new StringBuilder();
    while (at < text.length()) {
      char ch = text.charAt(at++);
      if (ch == '"') return out.toString();
      if (ch == '\\') {
        if (at >= text.length()) throw new IllegalArgumentException("JSON string ends inside an escape.");
        char escaped = text.charAt(at++);
        switch (escaped) {
          case '"' -> out.append('"');
          case '\\' -> out.append('\\');
          case '/' -> out.append('/');
          case 'b' -> out.append('\b');
          case 'f' -> out.append('\f');
          case 'n' -> out.append('\n');
          case 'r' -> out.append('\r');
          case 't' -> out.append('\t');
          case 'u' -> {
            if (at + 4 > text.length()) throw new IllegalArgumentException("JSON unicode escape is too short.");
            String hex = text.substring(at, at + 4);
            at += 4;
            try {
              out.append((char) Integer.parseInt(hex, 16));
            } catch (NumberFormatException error) {
              throw new IllegalArgumentException("JSON unicode escape is not valid.");
            }
          }
          default -> throw new IllegalArgumentException("Unknown JSON escape: \\" + escaped);
        }
      } else if (ch < 0x20) {
        throw new IllegalArgumentException("Control character in a JSON string.");
      } else {
        out.append(ch);
      }
    }
    throw new IllegalArgumentException("JSON string has no closing quote.");
  }

  private Object readNumber() {
    int start = at;
    if (peek('-')) at++;
    while (at < text.length() && isNumberPart(text.charAt(at))) at++;
    if (at == start) throw new IllegalArgumentException("Unexpected character at " + at + ".");
    String token = text.substring(start, at);
    boolean isInteger = token.indexOf('.') < 0 && token.indexOf('e') < 0 && token.indexOf('E') < 0;
    try {
      if (isInteger) {
        try {
          return Long.parseLong(token);
        } catch (NumberFormatException ignored) {
          return Double.parseDouble(token);
        }
      }
      double value = Double.parseDouble(token);
      if (Double.isNaN(value) || Double.isInfinite(value)) throw new IllegalArgumentException("JSON number is out of range.");
      return value;
    } catch (NumberFormatException error) {
      throw new IllegalArgumentException("Invalid JSON number: " + token);
    }
  }

  private static boolean isNumberPart(char ch) {
    return (ch >= '0' && ch <= '9') || ch == '.' || ch == '-' || ch == '+' || ch == 'e' || ch == 'E';
  }

  private boolean peek(char expected) {
    return at < text.length() && text.charAt(at) == expected;
  }
}
