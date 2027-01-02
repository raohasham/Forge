import { useLayoutEffect, useRef } from 'react'
import * as m from 'monaco-editor/esm/vs/editor/editor.api.js'
import 'monaco-editor/esm/vs/editor/edcore.main.js'
import 'monaco-editor/esm/vs/basic-languages/typescript/typescript.contribution.js'
import 'monaco-editor/esm/vs/basic-languages/javascript/javascript.contribution.js'
import 'monaco-editor/esm/vs/basic-languages/html/html.contribution.js'
import 'monaco-editor/esm/vs/basic-languages/css/css.contribution.js'
import 'monaco-editor/esm/vs/basic-languages/python/python.contribution.js'
import 'monaco-editor/esm/vs/basic-languages/markdown/markdown.contribution.js'
import 'monaco-editor/esm/vs/basic-languages/sql/sql.contribution.js'
import * as tsService from 'monaco-editor/esm/vs/language/typescript/monaco.contribution.js'
import 'monaco-editor/esm/vs/language/json/monaco.contribution.js'
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker'
import TSWorker from 'monaco-editor/esm/vs/language/typescript/ts.worker?worker'
import JSONWorker from 'monaco-editor/esm/vs/language/json/json.worker?worker'
import { ext, type Workspace } from '../model'

globalThis.MonacoEnvironment = {
  getWorker(_, label) {
    if (label === 'javascript' || label === 'typescript') return new TSWorker()
    if (label === 'json') return new JSONWorker()
    return new EditorWorker()
  },
}
const ts = tsService as typeof import('monaco-editor').typescript
for (const defaults of [ts.typescriptDefaults, ts.javascriptDefaults]) {
  defaults.setCompilerOptions({
    jsx: ts.JsxEmit.ReactJSX,
    allowJs: true,
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
  })
  defaults.setDiagnosticsOptions({ noSemanticValidation: true })
}
m.editor.defineTheme('forge', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: '', foreground: 'D1D8E7' },
    { token: 'keyword', foreground: 'C795F9' },
    { token: 'keyword.control', foreground: 'C795F9' },
    { token: 'type.identifier', foreground: '6DD9CA' },
    { token: 'identifier', foreground: 'B0CFFF' },
    { token: 'string', foreground: 'A4D88C' },
    { token: 'number', foreground: 'FFB878' },
    { token: 'delimiter', foreground: 'CDD5E5' },
    { token: 'comment', foreground: '758195', fontStyle: 'italic' },
    { token: 'tag', foreground: 'F58F9C' },
    { token: 'attribute.name', foreground: 'F4BD86' },
  ],
  colors: {
    'editor.background': '#101217',
    'editor.foreground': '#d1d8e7',
    'editorLineNumber.foreground': '#606a7e',
    'editorLineNumber.activeForeground': '#c4cde0',
    'editor.lineHighlightBackground': '#181b23',
    'editor.lineHighlightBorder': '#00000000',
    'editorIndentGuide.background1': '#222732',
    'editorIndentGuide.activeBackground1': '#343b4b',
    'editor.selectionBackground': '#294267',
    'editorCursor.foreground': '#85b6ff',
    'editorWidget.background': '#181c24',
    'scrollbarSlider.background': '#67718740',
    'editorOverviewRuler.border': '#00000000',
  },
})
export const languages: Record<string, string> = {
  tsx: 'typescript',
  ts: 'typescript',
  jsx: 'javascript',
  js: 'javascript',
  mjs: 'javascript',
  css: 'css',
  md: 'markdown',
  py: 'python',
  html: 'html',
  htm: 'html',
  json: 'json',
  sql: 'sql',
  svg: 'html',
}

export default function Editor(props: {
  w: Workspace
  change: (file: string, value: string) => void
  position: (s: string) => void
  size: number
  wrap: boolean
  jump?: { path: string; line?: number }
}) {
  const el = useRef<HTMLDivElement>(null)
  const editor = useRef<m.editor.IStandaloneCodeEditor | null>(null)
  const states = useRef(new Map<string, m.editor.ICodeEditorViewState>())
  const latest = useRef(props)
  latest.current = props
  const { w, size, wrap, jump } = props
  useLayoutEffect(() => {
    const instance = m.editor.create(el.current!, {
      model: null,
      occurrencesHighlight: 'off',
      theme: 'forge',
      automaticLayout: true,
      minimap: { enabled: false },
      fontFamily: '"JetBrains Mono", monospace',
      fontSize: size,
      lineHeight: Math.round(size * 1.72),
      padding: { top: 13 },
      lineNumbersMinChars: 3,
      scrollBeyondLastLine: false,
      tabSize: 2,
      wordWrap: wrap ? 'on' : 'off',
      scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8 },
      renderLineHighlight: 'all',
      bracketPairColorization: { enabled: false },
      stickyScroll: { enabled: false },
      overviewRulerLanes: 0,
      fixedOverflowWidgets: true,
      contextmenu: true,
      ariaLabel: 'Code editor',
    })
    editor.current = instance
    // Monaco omits a leading BOM by default. Preserve it in both directions.
    instance.onDidChangeModelContent(() => {
      const model = instance.getModel()
      if (model) latest.current.change(model.uri.path.slice(1), model.getValue(undefined, true))
    })
    instance.onDidChangeCursorPosition(({ position: p }) =>
      latest.current.position('Ln ' + p.lineNumber + ', Col ' + p.column),
    )
    return () => {
      instance.dispose()
      m.editor.getModels().forEach((model) => model.dispose())
    }
  }, [])
  useLayoutEffect(() => {
    editor.current?.updateOptions({
      fontSize: size,
      lineHeight: Math.round(size * 1.72),
      wordWrap: wrap ? 'on' : 'off',
    })
  }, [size, wrap])
  useLayoutEffect(() => {
    const e = editor.current!
    for (const model of m.editor.getModels()) {
      if (model.uri.scheme !== 'file') continue
      const path = model.uri.path.slice(1)
      if (!Object.hasOwn(w.files, path)) {
        model.dispose()
        states.current.delete(model.uri.path)
      } else if (model.getValue(undefined, true) !== w.files[path]) model.setValue(w.files[path])
    }
    if (!w.active) {
      e.setModel(null)
      return
    }
    const uri = m.Uri.file('/' + w.active)
    const model =
      m.editor.getModel(uri) ??
      m.editor.createModel(w.files[w.active], languages[ext(w.active)] ?? 'plaintext', uri)
    if (model !== e.getModel()) {
      const view = e.saveViewState()
      if (view && e.getModel()) states.current.set(e.getModel()!.uri.path, view)
      e.setModel(model)
      e.restoreViewState(states.current.get(uri.path) ?? null)
    }
  }, [w.files, w.active])
  useLayoutEffect(() => {
    if (jump && jump.path === w.active) {
      const e = editor.current!
      if (jump.line) {
        e.setPosition({ lineNumber: jump.line, column: 1 })
        e.revealLineInCenter(jump.line)
      }
      e.focus()
    }
  }, [jump])
  return <div ref={el} className="monaco-host" />
}

// Transient diff models use Monaco's in-memory scheme, separate from workspace files.
export function Diff({ path, before, after }: { path: string; before: string; after: string }) {
  const host = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const editor = m.editor.createDiffEditor(host.current!, {
      readOnly: true,
      theme: 'forge',
      automaticLayout: true,
      originalEditable: false,
      renderSideBySide: window.innerWidth > 850,
      occurrencesHighlight: 'off',
      minimap: { enabled: false },
      fontSize: 13,
      scrollBeyondLastLine: false,
    })
    // Read-only comparisons have no file URI. Keep them out of TS/JS project diagnostics.
    const syntax = languages[ext(path)]
    const language = ['typescript', 'javascript'].includes(syntax) ? 'plaintext' : syntax
    const original = m.editor.createModel(before, language)
    const modified = m.editor.createModel(after, language)
    editor.setModel({ original, modified })
    return () => {
      editor.dispose()
      original.dispose()
      modified.dispose()
    }
  }, [path, before, after])
  return <div className="diff" ref={host} />
}
