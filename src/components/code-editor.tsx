"use client";

import { useEffect, useRef } from "react";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { javascript } from "@codemirror/lang-javascript";
import { defaultHighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { Compartment, EditorState } from "@codemirror/state";
import { drawSelection, EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from "@codemirror/view";
import { vim } from "@replit/codemirror-vim";

export function CodeEditor({ value, vimMode, onChange }: { value: string; vimMode: boolean; onChange: (source: string) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const vimCompartment = useRef(new Compartment());
  const onChangeRef = useRef(onChange);
  const applyingExternalChange = useRef(false);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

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
          keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
          vimCompartment.current.of(vimMode ? vim() : []),
          EditorView.lineWrapping,
          EditorView.updateListener.of((update) => {
            if (update.docChanged && !applyingExternalChange.current) onChangeRef.current(update.state.doc.toString());
          }),
          EditorView.theme({
            "&": { height: "100%", background: "#191a18", color: "#e8e8df", fontSize: "13px" },
            ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "1.7" },
            ".cm-content": { padding: "14px 0 80px" },
            ".cm-gutters": { background: "#191a18", color: "#696b65", border: "none", minWidth: "46px" },
            ".cm-activeLine, .cm-activeLineGutter": { background: "#22231f" },
            ".cm-cursor": { borderLeftColor: "#94aaa8" },
            ".cm-selectionBackground, ::selection": { background: "#414536 !important" },
            ".cm-vim-panel": { background: "#252621", color: "#a8bfbc" },
            ".tok-keyword": { color: "#a8bfbc" },
            ".tok-string": { color: "#a8d5ba" },
            ".tok-comment": { color: "#73766e", fontStyle: "italic" },
            ".tok-number": { color: "#ef9f76" },
            ".tok-variableName": { color: "#e8e8df" },
            ".tok-typeName, .tok-className": { color: "#88c0d0" },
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
    const editor = view.current;
    if (!editor || editor.state.doc.toString() === value) return;
    applyingExternalChange.current = true;
    editor.dispatch({
      changes: { from: 0, to: editor.state.doc.length, insert: value },
    });
    applyingExternalChange.current = false;
  }, [value]);

  return <div className="code-editor" ref={host} />;
}
