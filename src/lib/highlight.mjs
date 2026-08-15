import {
  createHighlighter,
  defineLanguage,
} from "@tanstack/highlight/core";
import { plaintext } from "@tanstack/highlight/languages/plaintext";
import { createThemeCss } from "@tanstack/highlight/theme";
import { githubDarkTheme } from "@tanstack/highlight/themes/github-dark";
import { githubLightTheme } from "@tanstack/highlight/themes/github-light";

const ODIN_KEYWORDS = new Set(
  "auto_cast bit_field bit_set break case cast context continue defer distinct do dynamic else enum fallthrough for foreign if import in map matrix not_in or_else or_return or_continue or_break package proc return struct switch transmute type_of typeid union using when where".split(" "),
);
const ODIN_TYPES = new Set(
  "any bool b8 b16 b32 b64 byte cstring int i8 i16 i32 i64 i128 uint u8 u16 u32 u64 u128 uintptr f16 f32 f64 complex32 complex64 complex128 quaternion64 quaternion128 quaternion256 rawptr rune string typeid".split(" "),
);
const ODIN_LITERALS = new Set("true false nil".split(" "));
const ODIN_BUILTINS = new Set(
  "abs align_of append cap card clamp clear complex conj delete delete_key expand_to_tuple free free_all imag inject_at jmag kmag len make max min new new_clone offset_of ordered_remove pop raw_data real reserve resize shrink size_of soa_unzip soa_zip swizzle type_info_of type_of typeid_of unordered_remove".split(" "),
);

const C_KEYWORDS = new Set(
  "auto break case const continue default do else enum extern for goto if inline register restrict return sizeof static struct switch typedef union volatile while".split(" "),
);
const C_TYPES = new Set(
  "bool char double float int int8_t int16_t int32_t int64_t long ptrdiff_t short signed size_t uint8_t uint16_t uint32_t uint64_t unsigned void wchar_t".split(" "),
);

function scanQuoted(code, start, quote) {
  let index = start + 1;
  while (index < code.length) {
    if (quote !== "`" && code[index] === "\\") {
      index += 2;
      continue;
    }
    if (code[index] === quote) return index + 1;
    index += 1;
  }
  return code.length;
}

function scanBlockComment(code, start) {
  let index = start + 2;
  let depth = 1;
  while (index < code.length && depth > 0) {
    if (code.startsWith("/*", index)) {
      depth += 1;
      index += 2;
    } else if (code.startsWith("*/", index)) {
      depth -= 1;
      index += 2;
    } else {
      index += 1;
    }
  }
  return index;
}

function tokenizeCLike(code, { keywords, types, literals = new Set(), builtins = new Set(), directives = false }) {
  const ranges = [];
  let index = 0;

  const add = (start, end, className) => {
    ranges.push({ start, end, className });
    index = end;
  };

  while (index < code.length) {
    if (code.startsWith("//", index)) {
      const end = code.indexOf("\n", index);
      add(index, end === -1 ? code.length : end, "comment");
      continue;
    }
    if (code.startsWith("/*", index)) {
      add(index, scanBlockComment(code, index), "comment");
      continue;
    }

    const character = code[index];
    if (character === '"' || character === "'" || character === "`") {
      add(index, scanQuoted(code, index, character), "string");
      continue;
    }

    if (directives && (character === "#" || character === "@")) {
      const match = code.slice(index).match(character === "#" ? /^#\+?[A-Za-z_][\w-]*/ : /^@\(?[A-Za-z_][\w-]*/);
      if (match) {
        add(index, index + match[0].length, "meta");
        continue;
      }
    }

    if (/\d/.test(character)) {
      const match = code.slice(index).match(/^(?:0[xX][\dA-Fa-f_]+|0[bB][01_]+|0[oO][0-7_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d[\d_]*)?)(?:[ijk])?/);
      if (match) {
        add(index, index + match[0].length, "number");
        continue;
      }
    }

    if (/[A-Za-z_]/.test(character)) {
      const match = code.slice(index).match(/^[A-Za-z_][A-Za-z0-9_]*/);
      if (match) {
        const word = match[0];
        const end = index + word.length;
        const rest = code.slice(end);
        const previous = code.slice(0, index).match(/\S(?=\s*$)/)?.[0];
        let className;
        if (keywords.has(word)) className = "keyword";
        else if (types.has(word)) className = "type";
        else if (literals.has(word)) className = "literal";
        else if (builtins.has(word) || /^\s*::\s*proc\b/.test(rest) || /^\s*\(/.test(rest)) className = "function";
        else if (previous === ".") className = "property";
        if (className) {
          add(index, end, className);
          continue;
        }
        index = end;
        continue;
      }
    }

    if (/[+\-*/%=&|!<>~^?:]/.test(character)) {
      const match = code.slice(index).match(/^(?:\.\.<|\.\.=|::|:=|->|==|!=|<=|>=|&&|\|\||<<|>>|&~|%%|~=|\+=|-=|\*=|\/=|%=|&=|\|=|~=|<<=|>>=|[+\-*/%=&|!<>~^?:])/);
      if (match) {
        add(index, index + match[0].length, "operator");
        continue;
      }
    }

    index += 1;
  }

  return ranges;
}

export const odin = defineLanguage({
  name: "odin",
  aliases: ["odinlang", "odin-lang"],
  tokenize(code) {
    return tokenizeCLike(code, {
      keywords: ODIN_KEYWORDS,
      types: ODIN_TYPES,
      literals: ODIN_LITERALS,
      builtins: ODIN_BUILTINS,
      directives: true,
    });
  },
});

const c = defineLanguage({
  name: "c",
  tokenize(code) {
    return tokenizeCLike(code, { keywords: C_KEYWORDS, types: C_TYPES });
  },
});

const ASM_INSTRUCTIONS = new Set(
  "add and call cmp dec div imul inc jmp lea mov mul neg nop not or pop push ret sar shl shr sub test xor".split(" "),
);

const x86asm = defineLanguage({
  name: "x86asm",
  aliases: ["asm"],
  tokenize(code) {
    const ranges = [];
    const pattern = /;[^\n]*|\b(?:0x[\dA-Fa-f]+|\d+)\b|\b[A-Za-z_][\w]*\b/g;
    let match;
    while ((match = pattern.exec(code))) {
      const value = match[0];
      const lower = value.toLowerCase();
      let className;
      if (value.startsWith(";")) className = "comment";
      else if (/^(?:0x[\dA-Fa-f]+|\d+)$/.test(value)) className = "number";
      else if (ASM_INSTRUCTIONS.has(lower)) className = "keyword";
      else if (/^(?:[re]?(?:ax|bx|cx|dx|si|di|sp|bp)|r\d+[dwb]?)$/.test(lower)) className = "variable";
      if (className) ranges.push({ start: match.index, end: match.index + value.length, className });
    }
    return ranges;
  },
});

export const highlighter = createHighlighter({
  languages: [odin, c, x86asm, plaintext],
});

export const highlightThemeCss = createThemeCss({
  themes: [
    { selector: ".odin-article", theme: githubLightTheme },
    { selector: ".dark-mode .odin-article", theme: githubDarkTheme },
  ],
  codeBlockSelector: ".th-code",
});
