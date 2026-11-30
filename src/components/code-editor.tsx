"use client";

import { useEffect, useRef } from "react";
import { autocompletion, closeBrackets, closeBracketsKeymap, CompletionContext, CompletionResult, snippetCompletion } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { javascript } from "@codemirror/lang-javascript";
import { defaultHighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { Diagnostic, linter, lintGutter } from "@codemirror/lint";
import { Compartment, EditorState, Prec } from "@codemirror/state";
import { drawSelection, EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from "@codemirror/view";
import { parse } from "acorn";
import { format } from "prettier/standalone";
import babelPlugin from "prettier/plugins/babel";
import estreePlugin from "prettier/plugins/estree";
import { githubDark, githubLight } from "@uiw/codemirror-theme-github";
import { catppuccinLatte, catppuccinMocha } from "@catppuccin/codemirror";
import { oneDark } from "@codemirror/theme-one-dark";
import { dracula } from "@uiw/codemirror-theme-dracula";
import { nord } from "@uiw/codemirror-theme-nord";
import { tokyoNight } from "@uiw/codemirror-theme-tokyo-night";
import { vscodeDark } from "@uiw/codemirror-theme-vscode";
import { solarizedDark, solarizedLight } from "@uiw/codemirror-theme-solarized";
import { vim } from "@replit/codemirror-vim";

type ComponentLibrary = { name: string; source: string };
export type EditorTheme =
  | "contrast"
  | "dark"
  | "light"
  | "github-dark"
  | "github-light"
  | "kanagawa"
  | "catppuccin-mocha"
  | "catppuccin-latte"
  | "one-dark"
  | "dracula"
  | "tokyo-night"
  | "nord"
  | "vscode-dark"
  | "solarized-dark"
  | "solarized-light";

export function CodeEditor({
  value,
  vimMode,
  theme,
  libraries,
  onChange,
  onFormatStatus,
  formatRequest = 0,
}: {
  value: string;
  vimMode: boolean;
  theme: EditorTheme;
  libraries: ComponentLibrary[];
  onChange: (source: string) => void;
  onFormatStatus?: (status: "formatted" | "unchanged" | "error", message?: string) => void;
  formatRequest?: number;
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const vimCompartment = useRef(new Compartment());
  const completionCompartment = useRef(new Compartment());
  const themeCompartment = useRef(new Compartment());
  const onChangeRef = useRef(onChange);
  const onFormatStatusRef = useRef(onFormatStatus);
  const applyingExternalChange = useRef(false);

  useEffect(() => {
    onChangeRef.current = onChange;
    onFormatStatusRef.current = onFormatStatus;
  }, [onChange, onFormatStatus]);

  useEffect(() => {
    if (!host.current) return;
    const editor = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          history(),
          drawSelection(),
          highlightActiveLine(),
          syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
          javascript(),
          closeBrackets(),
          lintGutter(),
          linter(javascriptSyntaxDiagnostics, { delay: 350 }),
          Prec.highest(keymap.of([
            {
              key: "Shift-Alt-f",
              run: (target) => {
                void formatEditor(target, onFormatStatusRef.current);
                return true;
              },
            },
            {
              key: "Mod-Shift-f",
              run: (target) => {
                void formatEditor(target, onFormatStatusRef.current);
                return true;
              },
            },
          ])),
          keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...historyKeymap, indentWithTab]),
          vimCompartment.current.of(vimMode ? vim() : []),
          completionCompartment.current.of(autocompletion({
            override: [dslCompletionSource(libraries)],
            activateOnTyping: true,
          })),
          themeCompartment.current.of(editorTheme(theme)),
          EditorView.lineWrapping,
          EditorView.updateListener.of((update) => {
            if (update.docChanged && !applyingExternalChange.current) onChangeRef.current(update.state.doc.toString());
            if (update.focusChanged && !update.view.hasFocus) {
              void formatEditor(update.view, onFormatStatusRef.current);
            }
          }),
        ],
      }),
    });
    view.current = editor;
    return () => editor.destroy();
    // The editor owns its document after first render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    view.current?.dispatch({ effects: vimCompartment.current.reconfigure(vimMode ? vim() : []) });
  }, [vimMode]);

  useEffect(() => {
    view.current?.dispatch({
      effects: completionCompartment.current.reconfigure(autocompletion({
        override: [dslCompletionSource(libraries)],
        activateOnTyping: true,
      })),
    });
  }, [libraries]);

  useEffect(() => {
    view.current?.dispatch({
      effects: themeCompartment.current.reconfigure(editorTheme(theme)),
    });
  }, [theme]);

  useEffect(() => {
    const editor = view.current;
    if (!editor || editor.state.doc.toString() === value) return;
    applyingExternalChange.current = true;
    editor.dispatch({
      changes: { from: 0, to: editor.state.doc.length, insert: value },
    });
    applyingExternalChange.current = false;
  }, [value]);

  useEffect(() => {
    if (formatRequest > 0 && view.current) {
      void formatEditor(view.current, onFormatStatusRef.current);
    }
  }, [formatRequest]);

  return <div className="code-editor" ref={host} />;
}

async function formatEditor(
  editor: EditorView,
  onStatus?: (status: "formatted" | "unchanged" | "error", message?: string) => void,
) {
  const source = editor.state.doc.toString();
  try {
    const formatted = await format(source, {
      parser: "babel",
      plugins: [babelPlugin, estreePlugin],
      semi: false,
      printWidth: 100,
      tabWidth: 2,
      trailingComma: "all",
    });
    if (editor.state.doc.toString() !== source) return;
    if (formatted === source) {
      onStatus?.("unchanged");
      return;
    }
    const cursor = Math.min(editor.state.selection.main.head, formatted.length);
    editor.dispatch({
      changes: { from: 0, to: source.length, insert: formatted },
      selection: { anchor: cursor },
    });
    onStatus?.("formatted");
  } catch (error) {
    console.error("Could not format Circuit Script source", error);
    const syntaxError = error as Error & {
      loc?: { start?: { line?: number; column?: number } };
    };
    const lineNumber = syntaxError.loc?.start?.line;
    const column = syntaxError.loc?.start?.column;
    if (typeof lineNumber === "number" && typeof column === "number") {
      const line = editor.state.doc.line(Math.max(1, Math.min(lineNumber, editor.state.doc.lines)));
      const position = Math.min(line.to, line.from + column);
      editor.dispatch({
        selection: { anchor: position },
        effects: EditorView.scrollIntoView(position, { y: "center" }),
      });
    }
    const rawMessage = error instanceof Error
      ? error.message.split("\n")[0]
      : "Unknown formatter error";
    const expectedComma = rawMessage.match(/^Unexpected token, expected "," \((\d+):(\d+)\)$/);
    const message = expectedComma
      ? `Expected a comma before line ${expectedComma[1]}, column ${expectedComma[2]}; check the previous value`
      : rawMessage;
    onStatus?.("error", message);
  }
}

function javascriptSyntaxDiagnostics(view: EditorView): Diagnostic[] {
  const source = view.state.doc.toString();
  try {
    parse(source, { ecmaVersion: "latest", sourceType: "module" });
    return [];
  } catch (error) {
    const syntaxError = error as SyntaxError & { pos?: number };
    const position = Math.max(0, Math.min(syntaxError.pos ?? 0, source.length));
    const from = position === source.length ? Math.max(0, position - 1) : position;
    const to = Math.min(source.length, Math.max(from + 1, position + 1));
    const rawMessage = syntaxError.message.replace(/\s*\(\d+:\d+\)\s*$/, "");
    const message = rawMessage === "Unexpected token"
      ? "Unexpected token. Check for a missing comma before this point, or an unmatched quote, bracket, or parenthesis."
      : rawMessage;
    return [{ from, to, severity: "error", message }];
  }
}

function editorTheme(theme: EditorTheme) {
  const baseLayout = EditorView.theme({
    "&": { height: "100%", fontSize: "13px" },
    ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "1.7" },
    ".cm-content": { padding: "14px 0 80px" },
    ".cm-gutters": { minWidth: "46px" },
  });
  if (theme === "github-dark") return [baseLayout, githubDark];
  if (theme === "github-light") return [baseLayout, githubLight];
  if (theme === "catppuccin-mocha") return [baseLayout, catppuccinMocha];
  if (theme === "catppuccin-latte") return [baseLayout, catppuccinLatte];
  if (theme === "one-dark") return [baseLayout, oneDark];
  if (theme === "dracula") return [baseLayout, dracula];
  if (theme === "tokyo-night") return [baseLayout, tokyoNight];
  if (theme === "nord") return [baseLayout, nord];
  if (theme === "vscode-dark") return [baseLayout, vscodeDark];
  if (theme === "solarized-dark") return [baseLayout, solarizedDark];
  if (theme === "solarized-light") return [baseLayout, solarizedLight];

  const palette = {
    contrast: {
      background: "#090a09",
      foreground: "#f7f7f2",
      gutter: "#111210",
      gutterText: "#a1a59c",
      activeLine: "#20231f",
      selection: "#3b536b",
      cursor: "#ffffff",
      panel: "#151714",
      keyword: "#79c7ff",
      string: "#f2b8dc",
      comment: "#a8ada3",
      number: "#ffca6e",
      variable: "#f7f7f2",
      type: "#c9b8ff",
    },
    dark: {
      background: "#191a18",
      foreground: "#e8e8df",
      gutter: "#191a18",
      gutterText: "#85887f",
      activeLine: "#262823",
      selection: "#414d55",
      cursor: "#b8cfcb",
      panel: "#252621",
      keyword: "#9ebfcd",
      string: "#c1d5b4",
      comment: "#858980",
      number: "#e6a57d",
      variable: "#e8e8df",
      type: "#b9afd5",
    },
    light: {
      background: "#fbfbf8",
      foreground: "#20211f",
      gutter: "#f0f0eb",
      gutterText: "#74776e",
      activeLine: "#e9eeeC",
      selection: "#bad8ef",
      cursor: "#111111",
      panel: "#eeeeE8",
      keyword: "#005cc5",
      string: "#8a3e00",
      comment: "#68706b",
      number: "#a33a00",
      variable: "#20211f",
      type: "#6842a0",
    },
    kanagawa: {
      background: "#1f1f28",
      foreground: "#dcd7ba",
      gutter: "#16161d",
      gutterText: "#727169",
      activeLine: "#2a2a37",
      selection: "#2d4f67",
      cursor: "#c8c093",
      panel: "#16161d",
      keyword: "#957fb8",
      string: "#98bb6c",
      comment: "#727169",
      number: "#d27e99",
      variable: "#dcd7ba",
      type: "#7e9cd8",
    },
  }[theme];

  return [baseLayout, EditorView.theme({
    "&": { background: palette.background, color: palette.foreground },
    ".cm-content": { caretColor: palette.cursor },
    ".cm-gutters": { background: palette.gutter, color: palette.gutterText, border: "none" },
    ".cm-activeLine, .cm-activeLineGutter": { background: palette.activeLine },
    ".cm-cursor, .cm-dropCursor": { borderLeftColor: palette.cursor },
    ".cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection": { background: `${palette.selection} !important` },
    ".cm-panels, .cm-vim-panel": { background: palette.panel, color: palette.foreground },
    ".cm-tooltip": { background: palette.panel, color: palette.foreground, borderColor: palette.gutterText },
    ".cm-tooltip-autocomplete ul li[aria-selected]": { background: palette.selection, color: palette.foreground },
    ".tok-keyword, .tok-operatorKeyword": { color: palette.keyword, fontWeight: "600" },
    ".tok-string, .tok-regexp": { color: palette.string },
    ".tok-comment": { color: palette.comment, fontStyle: "italic" },
    ".tok-number, .tok-bool, .tok-null": { color: palette.number },
    ".tok-variableName, .tok-propertyName": { color: palette.variable },
    ".tok-typeName, .tok-className, .tok-definitionKeyword": { color: palette.type },
  }, { dark: theme !== "light" })];
}

function dslCompletionSource(libraries: ComponentLibrary[]) {
  const reusable = libraries.flatMap((library) => {
    const symbols = [...library.source.matchAll(/\bexport\s+const\s+([A-Za-z_$][\w$]*)/g)].map((match) => match[1]);
    return symbols.map((symbol) => ({ symbol, file: library.name }));
  });

  return (context: CompletionContext): CompletionResult | null => {
    const line = context.state.doc.lineAt(context.pos);
    const before = line.text.slice(0, context.pos - line.from);

    const importStart = before.match(/^(\s*)(?:imp\w*|import\s*)$/);
    if (importStart && reusable.length) {
      return {
        from: line.from + importStart[1].length,
        options: reusable.map(({ symbol, file }) => ({
          label: `import { ${symbol} } from "${file}"`,
          displayLabel: symbol,
          detail: `import from "${file}"`,
          type: "keyword",
          apply: `import { ${symbol} } from "${file}"`,
        })),
      };
    }

    const importedSymbol = before.match(/\bimport\s*\{\s*([A-Za-z_$][\w$]*)?$/);
    if (importedSymbol && reusable.length) {
      const partial = importedSymbol[1] ?? "";
      return {
        from: context.pos - partial.length,
        options: reusable.map(({ symbol, file }) => ({
          label: symbol,
          detail: `from "${file}"`,
          type: "class",
        })),
      };
    }

    const importPath = before.match(/\bfrom\s+(["'])([^"']*)$/);
    if (importPath && libraries.length) {
      const partial = importPath[2];
      const quote = importPath[1];
      const nextCharacter = context.state.sliceDoc(context.pos, context.pos + 1);
      return {
        from: context.pos - partial.length,
        options: libraries.map((library) => ({
          label: library.name,
          detail: "component file",
          type: "text",
          apply: `${library.name}${nextCharacter === quote ? "" : quote}`,
        })),
      };
    }

    const word = context.matchBefore(/[A-Za-z_$][\w$]*/);
    if (!word || (!context.explicit && !word.text)) return null;
    const constructors = [
      "Board", "LED", "Resistor", "Switch", "Battery", "Ground",
      "TemperatureSensor", "Relay", "Diode", "Capacitor", "Transistor",
      "Motor", "Buzzer", "Potentiometer", "Fuse",
    ];
    return {
      from: word.from,
      options: [
        ...constructors.map((label) => ({ label, type: "class", detail: "built-in component" })),
        ...reusable.map(({ symbol, file }) => ({ label: symbol, type: "class", detail: `import from "${file}"` })),
        snippetCompletion('connect(${from}.pin("${pin}"), ${to}.pin("${pin}"), {\n  color: "#222222",\n  anchors: []\n})', {
          label: "connect",
          type: "function",
          detail: "connect two component pins",
        }),
        { label: "label", type: "property" },
        { label: "x", type: "property" },
        { label: "y", type: "property" },
        { label: "width", type: "property" },
        { label: "height", type: "property" },
        { label: "color", type: "property" },
        { label: "resistance", type: "property", detail: 'e.g. "4.7k" or "4k7"' },
        { label: "capacitance", type: "property", detail: 'e.g. "100n" or "4.7u"' },
        { label: "voltage", type: "property", detail: 'e.g. "9" or "3.3V"' },
        { label: "pins", type: "property" },
        { label: "artwork", type: "property" },
      ],
    };
  };
}
