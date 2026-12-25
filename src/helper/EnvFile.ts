import { existsSync, readFileSync } from "fs";

// apply.env is sourced by bash in dbFlow (dbFlow ADR 0008: env files hold only
// assignments), so dbFlux reads it the way bash does, not the way dotenv does:
//   - [export ]NAME=value lines, also indented, with an optional " # comment"
//   - a value is 'single quoted' (literal), "double quoted" (\ escapes $ ` " \,
//     $NAME and ${NAME} are expanded) or unquoted (\ escapes any character, a #
//     after a space starts a comment, $NAME and ${NAME} are expanded)
//   - a # inside quotes is part of the value
//   - a reference is resolved from the assignments above it, then from the
//     environment; one that is set nowhere is empty, like in bash
// Anything else (arrays, values spanning several lines, command substitutions)
// is skipped: dbFlow refuses such a file anyway.

export interface IEnvFile {
  // the values as bash sees them after sourcing the file
  values: Record<string, string>;
  // the value as written in the file (quotes kept, comment removed), for names
  // whose value refers to a variable: the config panel saves it back as written
  references: Record<string, string>;
}

const assignment = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$/;
const namePattern = /^[A-Za-z_][A-Za-z0-9_]*/;

class UnsupportedValue extends Error {}

export function parseEnvFile(content: string, environment: NodeJS.ProcessEnv = process.env): IEnvFile {
  const values: Record<string, string> = {};
  const references: Record<string, string> = {};
  const lookup = (name: string) => values[name] ?? environment[name] ?? "";

  for (const rawLine of content.split("\n")) {
    const line = rawLine.replace(/\r$/, "");
    const match = assignment.exec(line);
    if (!match) {
      continue;
    }
    try {
      const parsed = parseValue(match[2], lookup);
      values[match[1]] = parsed.value;
      if (parsed.refersToVariable) {
        references[match[1]] = parsed.source;
      } else {
        delete references[match[1]];
      }
    } catch (e) {
      if (!(e instanceof UnsupportedValue)) {
        throw e;
      }
    }
  }

  return { values, references };
}

export function readEnvFile(file: string, environment: NodeJS.ProcessEnv = process.env): IEnvFile {
  if (!existsSync(file)) {
    return { values: {}, references: {} };
  }
  return parseEnvFile(readFileSync(file, "utf8"), environment);
}

function parseValue(text: string, lookup: (name: string) => string): { value: string, source: string, refersToVariable: boolean } {
  let value = "";
  let refersToVariable = false;
  let i = 0;

  // like bash, an unquoted ~ at the start of a value is the home directory
  if (text === "~" || text.startsWith("~/")) {
    value = lookup("HOME");
    refersToVariable = true;
    i = 1;
  }

  const expand = (): void => {
    // text[i] is a $
    const rest = text.substring(i + 1);
    const plain = namePattern.exec(rest);
    if (plain) {
      value += lookup(plain[0]);
      i += 1 + plain[0].length;
      refersToVariable = true;
      return;
    }
    if (rest.startsWith("{")) {
      const braced = /^\{([A-Za-z_][A-Za-z0-9_]*)\}/.exec(rest);
      if (!braced) {
        // ${NAME:-x}, ${!NAME}, ... is more than a reference
        throw new UnsupportedValue();
      }
      value += lookup(braced[1]);
      i += 1 + braced[0].length;
      refersToVariable = true;
      return;
    }
    if (rest.startsWith("(") || rest.startsWith("[")) {
      throw new UnsupportedValue();
    }
    // a $ followed by anything else stays a $
    value += "$";
    i += 1;
  };

  while (i < text.length) {
    const c = text[i];
    if (/\s/.test(c)) {
      break;
    }
    if (c === "'") {
      const end = text.indexOf("'", i + 1);
      if (end < 0) {
        throw new UnsupportedValue();
      }
      value += text.substring(i + 1, end);
      i = end + 1;
    } else if (c === "\"") {
      i += 1;
      for (;;) {
        if (i >= text.length) {
          throw new UnsupportedValue();
        }
        const d = text[i];
        if (d === "\"") {
          i += 1;
          break;
        }
        if (d === "\\" && i + 1 < text.length && "$`\"\\".includes(text[i + 1])) {
          value += text[i + 1];
          i += 2;
        } else if (d === "$") {
          expand();
        } else if (d === "`") {
          throw new UnsupportedValue();
        } else {
          value += d;
          i += 1;
        }
      }
    } else if (c === "\\") {
      if (i + 1 < text.length) {
        value += text[i + 1];
      }
      i += 2;
    } else if (c === "$") {
      expand();
    } else if ("`;&|<>()".includes(c)) {
      throw new UnsupportedValue();
    } else {
      value += c;
      i += 1;
    }
  }

  const source = text.substring(0, i);
  const remainder = text.substring(i);
  // after the value only blanks and a comment may follow
  if (remainder.trim() !== "" && !/^\s+#/.test(remainder)) {
    throw new UnsupportedValue();
  }
  return { value, source, refersToVariable };
}

// like dbFlow's encode_pwd: base64 of the value plus a newline, on one line
export function encodePassword(password: string): string {
  return "!" + Buffer.from(password + "\n", "utf8").toString("base64");
}

// the assignment value written to apply.env, like dbFlow's setup.sh: NAME="!<base64>"
export function encodedPasswordAssignmentValue(password: string): string {
  return `"${encodePassword(password)}"`;
}

// a value starting with ! is base64 encoded (written by dbFlow or dbFlux), the
// newline the encoder appended is removed
export function decodePassword(value: string): string {
  return value.startsWith("!") ? Buffer.from(value.substring(1), "base64").toString("utf8").replace(/(\r?\n)+$/, "") : value;
}

// the value of a password in apply.env, like dbFlow's decode_or_write_back_pwd: decoded when
// it starts with an ! after sourcing, also when it came from a reference (${CI_SECRET})
export function passwordFromEnvFile(envFile: IEnvFile, name: string): string | undefined {
  const value = envFile.values[name];
  return value === undefined ? undefined : decodePassword(value);
}

// a value as dbFlow's env_assignment writes it: in double quotes when it holds anything but plain
// characters, so that sourcing apply.env gives the value back
export function envAssignmentValue(value: string): string {
  return /^[A-Za-z0-9_./:,@%+=-]*$/.test(value) ? value : `"${value.replace(/[\\"$`]/g, "\\$&")}"`;
}
