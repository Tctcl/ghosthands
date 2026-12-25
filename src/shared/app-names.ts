/** App names by package, such as "Calculator" for com.google.android.calculator. */
export type AppNames = Readonly<Record<string, string>>;

const PACKAGE = /^[A-Za-z]\w*(\.[A-Za-z]\w*)+$/;

/**
 * Reads the list the scrcpy server prints with list_apps=true. Each line has a mark, the name and the
 * package. After a long name, the package is on a line of its own.
 */
export function parseAppList(output: string): AppNames {
  const names: Record<string, string> = {};
  let long: string | undefined;
  for (const line of output.split(/\r?\n/)) {
    const [, marked, rest] = /^\s*([*-] )?\s*(.*?)\s*$/.exec(line) ?? [];
    if (rest === undefined || rest === "") continue;
    if (marked === undefined) {
      if (long !== undefined && PACKAGE.test(rest)) names[rest] = long;
      long = undefined;
      continue;
    }
    const [, name, packageName] = /^(.+?)\s+(\S+)$/.exec(rest) ?? [];
    if (name !== undefined && packageName !== undefined && PACKAGE.test(packageName)) {
      names[packageName] = name;
      long = undefined;
    } else long = rest;
  }
  return names;
}

/** The app's name, or its package while the name isn't known. */
export function appName(packageName: string, names: AppNames): string {
  return Object.hasOwn(names, packageName) ? (names[packageName] ?? packageName) : packageName;
}

/** Puts names in place of packages in a sentence. */
export function withAppNames(text: string, names: AppNames): string {
  return text.replaceAll(/[A-Za-z]\w*(?:\.[A-Za-z]\w*)+/g, (found) => appName(found, names));
}
