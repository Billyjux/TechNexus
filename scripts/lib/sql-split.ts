/**
 * Splits a SQL file into individual statements.
 *
 * Naive splitting on ";" corrupts this schema: it is full of `do $$ … $$;`
 * blocks and `$$`-quoted function bodies that legally contain semicolons. This
 * tracks dollar-quote tags, string literals, identifiers and both comment forms
 * so each statement can be executed — and reported on — separately.
 */
export interface SqlStatement {
  sql: string;
  /** 1-based line where the statement starts, for error reporting. */
  line: number;
}

export function splitSqlStatements(input: string): SqlStatement[] {
  const statements: SqlStatement[] = [];
  let buffer = "";
  let line = 1;
  let startLine = 1;

  let inSingle = false;
  let inDouble = false;
  let inLineComment = false;
  let inBlockComment = false;
  let dollarTag: string | null = null;

  const push = () => {
    const trimmed = buffer.trim();
    if (trimmed) statements.push({ sql: trimmed, line: startLine });
    buffer = "";
    startLine = line;
  };

  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    const next = input[i + 1];
    if (char === "\n") line++;

    if (inLineComment) {
      buffer += char;
      if (char === "\n") inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      buffer += char;
      if (char === "*" && next === "/") {
        buffer += next;
        i++;
        inBlockComment = false;
      }
      continue;
    }
    if (dollarTag) {
      buffer += char;
      if (char === "$" && input.startsWith(dollarTag, i)) {
        buffer += input.slice(i + 1, i + dollarTag.length);
        i += dollarTag.length - 1;
        dollarTag = null;
      }
      continue;
    }
    if (inSingle) {
      buffer += char;
      // '' is an escaped quote, not a terminator.
      if (char === "'" && next === "'") {
        buffer += next;
        i++;
      } else if (char === "'") {
        inSingle = false;
      }
      continue;
    }
    if (inDouble) {
      buffer += char;
      if (char === '"') inDouble = false;
      continue;
    }

    if (char === "-" && next === "-") {
      inLineComment = true;
      buffer += char;
      continue;
    }
    if (char === "/" && next === "*") {
      inBlockComment = true;
      buffer += char;
      continue;
    }
    if (char === "'") {
      inSingle = true;
      buffer += char;
      continue;
    }
    if (char === '"') {
      inDouble = true;
      buffer += char;
      continue;
    }
    if (char === "$") {
      // Opening dollar quote: $$ or $tag$
      const match = /^\$[A-Za-z_][A-Za-z0-9_]*\$|^\$\$/.exec(input.slice(i));
      if (match) {
        dollarTag = match[0];
        buffer += dollarTag;
        i += dollarTag.length - 1;
        continue;
      }
    }
    if (char === ";") {
      buffer += char;
      push();
      continue;
    }
    buffer += char;
  }

  push();
  return statements;
}
