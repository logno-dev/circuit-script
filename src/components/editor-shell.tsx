"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CircuitCanvas, CircuitCanvasHandle } from "@/components/circuit-canvas";
import { CodeEditor, EditorTheme } from "@/components/code-editor";
import { Logo } from "@/components/auth-card";
import { addWireAnchor, Circuit, interpretProgressive, Point, setComponentPosition, setWireAnchor } from "@/lib/dsl";

type Diagram = { id: number; title: string; source: string; updated_at: string };
type ComponentFile = { id: number; name: string; source: string; updated_at: string };
type WorkspaceUser = { name: string; email: string; editorTheme?: string };
type CreateDialog = {
  kind: "project" | "component";
  value: string;
  template: "board" | "component";
  error: string;
  busy: boolean;
};
type CatalogBoard = { id: string; name: string; provider: string; description: string };
type AiMessage = { role: "assistant" | "user"; content: string; error?: boolean };

export function EditorShell() {
  const [diagram, setDiagram] = useState<Diagram | null>(null);
  const [diagrams, setDiagrams] = useState<Diagram[]>([]);
  const [files, setFiles] = useState<ComponentFile[]>([]);
  const [activeFile, setActiveFile] = useState<"layout" | number>("layout");
  const [user, setUser] = useState<WorkspaceUser | null>(null);
  const [loadingError, setLoadingError] = useState("");
  const [showDesign, setShowDesign] = useState(true);
  const [showCode, setShowCode] = useState(true);
  const [fileMenuOpen, setFileMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [createDialog, setCreateDialog] = useState<CreateDialog | null>(null);
  const [aiDialogOpen, setAiDialogOpen] = useState(false);
  const [aiApiKey, setAiApiKey] = useState("");
  const [aiModel, setAiModel] = useState("gpt-5-mini");
  const [aiConnected, setAiConnected] = useState(false);
  const [aiKeyHint, setAiKeyHint] = useState("");
  const [aiOperation, setAiOperation] = useState<"create" | "edit">("edit");
  const [aiMode, setAiMode] = useState<"project" | "component">("project");
  const [aiName, setAiName] = useState("");
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiError, setAiError] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiMessages, setAiMessages] = useState<AiMessage[]>([
    { role: "assistant", content: "Tell me what you want to build or change. I’ll apply each update to the active file." },
  ]);
  const [connectionError, setConnectionError] = useState("");
  const [connectionBusy, setConnectionBusy] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [catalogBoards, setCatalogBoards] = useState<CatalogBoard[]>([]);
  const [catalogBusy, setCatalogBusy] = useState("");
  const [catalogError, setCatalogError] = useState("");
  const [vimMode, setVimMode] = useState(true);
  const [editorTheme, setEditorTheme] = useState<EditorTheme>("contrast");
  const [saveState, setSaveState] = useState<"saved" | "saving" | "unsaved">("saved");
  const [formatStatus, setFormatStatus] = useState<{
    state: "formatted" | "unchanged" | "error";
    message?: string;
  } | null>(null);
  const [formatRequest, setFormatRequest] = useState(0);
  const saveTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const canvasRef = useRef<CircuitCanvasHandle>(null);
  const aiMessagesRef = useRef<HTMLDivElement>(null);
  const router = useRouter();

  useEffect(() => {
    (async () => {
      try {
        const statusResponse = await fetch("/api/status");
        if (!statusResponse.ok) throw new Error("Could not read workspace status.");
        const status = await statusResponse.json();
        if (!status.initialized) return void router.replace("/setup");
        if (!status.user) return void router.replace("/login");
         setUser(status.user);
         if (isEditorTheme(status.user.editorTheme)) setEditorTheme(status.user.editorTheme);
        const [diagramResponse, filesResponse] = await Promise.all([
          fetch("/api/diagram"),
          fetch("/api/components"),
        ]);
        if (diagramResponse.status === 401 || filesResponse.status === 401) return void router.replace("/login");
        if (!diagramResponse.ok) throw new Error("Could not load the active diagram.");
        if (!filesResponse.ok) throw new Error("Could not load reusable component files.");
        const { diagram: loaded, diagrams: loadedDiagrams } = await diagramResponse.json();
        const { files: loadedFiles } = await filesResponse.json();
        setDiagram(loaded);
        setDiagrams(Array.isArray(loadedDiagrams) ? loadedDiagrams : [loaded]);
        setFiles(Array.isArray(loadedFiles) ? loadedFiles : []);
      } catch (error) {
        setLoadingError(error instanceof Error ? error.message : "Could not load the workspace.");
      }
    })();
  }, [router]);

  useEffect(() => {
    if (!aiDialogOpen) return;
    const messages = aiMessagesRef.current;
    if (messages) messages.scrollTop = messages.scrollHeight;
  }, [aiBusy, aiDialogOpen, aiMessages]);

  const parsed = useMemo(() => {
    if (!diagram) return { circuit: { components: [], wires: [] } satisfies Circuit, error: "" };
    try {
      if (typeof activeFile === "number") {
        const componentFile = files.find((file) => file.id === activeFile);
        if (!componentFile) throw new Error("Component file was not found");
        const symbol = componentFile.source.match(/\bexport\s+const\s+([A-Za-z_$][\w$]*)/)?.[1];
        if (!symbol) throw new Error("Export a defineBoard() or defineComponent() definition to see its preview");
        const previewSource = `import { ${symbol} } from "${componentFile.name}"
const preview = new ${symbol}()
preview.x = 305
preview.y = 170`;
        const result = interpretProgressive(previewSource, files);
        return {
          circuit: result.circuit,
          error: result.errors.map((item) => `Line ${item.line}: ${item.message}`).join("\n"),
        };
      }
      const result = interpretProgressive(diagram.source, files);
      return {
        circuit: result.circuit,
        error: result.errors.map((item) => `Line ${item.line}: ${item.message}`).join("\n"),
      };
    } catch (error) {
      return { circuit: { components: [], wires: [] } satisfies Circuit, error: error instanceof Error ? error.message : "Could not parse source" };
    }
  }, [activeFile, diagram, files]);

  function queueSave(key: string, operation: () => Promise<Response>) {
    setSaveState("unsaved");
    const existing = saveTimers.current.get(key);
    if (existing) clearTimeout(existing);
    saveTimers.current.set(key, setTimeout(async () => {
      setSaveState("saving");
      const response = await operation();
      saveTimers.current.delete(key);
      setSaveState(response.ok ? "saved" : "unsaved");
    }, 900));
  }

  function updateDiagram(next: Diagram) {
    setDiagram(next);
    setDiagrams((current) => current.map((item) => item.id === next.id ? next : item));
    queueSave(`layout-${next.id}`, () => fetch("/api/diagram", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: next.id, title: next.title, source: next.source }),
    }));
  }

  function changeSource(nextSource: string) {
    if (!diagram) return;
    if (activeFile === "layout") {
      updateDiagram({ ...diagram, source: nextSource });
      return;
    }
    const file = files.find((item) => item.id === activeFile);
    if (!file) return;
    const nextFile = { ...file, source: nextSource };
    setFiles((current) => current.map((item) => item.id === file.id ? nextFile : item));
    queueSave(`component-${file.id}`, () => fetch("/api/components", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: file.id, source: nextSource }),
    }));
  }

  function showFormatStatus(status: "formatted" | "unchanged" | "error", message?: string) {
    setFormatStatus({ state: status, message });
    window.setTimeout(() => setFormatStatus(null), status === "error" ? 7000 : 2500);
  }

  function changeEditorTheme(theme: EditorTheme) {
    setEditorTheme(theme);
    void fetch("/api/preferences", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ editorTheme: theme }),
    });
  }

  function moveComponent(componentId: string, x: number, y: number) {
    if (!diagram || activeFile !== "layout") return;
    const component = parsed.circuit.components.find((item) => item.id === componentId);
    if (!component) return;
    updateDiagram({ ...diagram, source: setComponentPosition(diagram.source, component, x, y) });
  }

  function moveAnchor(wireIndex: number, anchorIndex: number, point: Point) {
    if (!diagram || activeFile !== "layout") return;
    const wire = parsed.circuit.wires[wireIndex];
    if (!wire) return;
    updateDiagram({ ...diagram, source: setWireAnchor(diagram.source, wire, anchorIndex, point) });
  }

  function insertAnchor(wireIndex: number, anchorIndex: number, point: Point) {
    if (!diagram || activeFile !== "layout") return;
    const wire = parsed.circuit.wires[wireIndex];
    if (!wire) return;
    updateDiagram({ ...diagram, source: addWireAnchor(diagram.source, wire, anchorIndex, point) });
  }

  async function createComponentFile(requestedName: string, template: "board" | "component") {
    const response = await fetch("/api/components", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: requestedName, template }),
    });
    const result = await response.json();
    if (!response.ok) {
      setCreateDialog((current) => current ? { ...current, busy: false, error: result.error ?? "Could not create component file." } : null);
      return;
    }
    setFiles((current) => [...current, result.file].sort((a, b) => a.name.localeCompare(b.name)));
    setActiveFile(result.file.id);
    setFileMenuOpen(false);
    setCreateDialog(null);
  }

  async function createProject(title: string) {
    const response = await fetch("/api/diagram", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title }),
    });
    const result = await response.json();
    if (!response.ok) {
      setCreateDialog((current) => current ? { ...current, busy: false, error: result.error ?? "Could not create project." } : null);
      return;
    }
    setDiagrams((current) => [result.diagram, ...current]);
    setDiagram(result.diagram);
    setActiveFile("layout");
    setFileMenuOpen(false);
    setCreateDialog(null);
  }

  function openCreateDialog(kind: CreateDialog["kind"]) {
    setFileMenuOpen(false);
    setCreateDialog({ kind, value: "", template: "component", error: "", busy: false });
  }

  function submitCreateDialog() {
    if (!createDialog || createDialog.busy) return;
    const value = createDialog.value.trim();
    if (!value) {
      setCreateDialog({ ...createDialog, error: "Enter a name." });
      return;
    }
    setCreateDialog({ ...createDialog, busy: true, error: "" });
    if (createDialog.kind === "project") void createProject(value);
    else void createComponentFile(value, createDialog.template);
  }

  async function loadAiConnection() {
    // Remove credentials saved by the earlier browser-only implementation.
    window.localStorage.removeItem("circuit-openai-key");
    window.localStorage.removeItem("circuit-openai-model");
    setAiApiKey("");
    setConnectionError("");
    setAiConnected(false);
    try {
      const response = await fetch("/api/ai/connection");
      const connection = await response.json();
      if (!response.ok) throw new Error(connection.error ?? "Could not read OpenAI connection.");
      setAiConnected(connection.connected);
      setAiKeyHint(connection.keyHint ?? "");
      setAiModel(connection.model ?? "gpt-5-mini");
      if (!connection.available) {
        setConnectionError("Set AUTH_SECRET to at least 32 characters and restart the app.");
        return false;
      }
      return connection.connected as boolean;
    } catch (error) {
      setConnectionError(error instanceof Error ? error.message : "Could not read OpenAI connection.");
      return false;
    }
  }

  async function openAiDialog() {
    setFileMenuOpen(false);
    setProfileMenuOpen(false);
    setAiError("");
    setAiDialogOpen(true);
    const connected = await loadAiConnection();
    if (!connected) setAiError("Connect an OpenAI API key from your profile menu before generating.");
  }

  async function toggleProfileMenu() {
    if (profileMenuOpen) {
      setProfileMenuOpen(false);
      return;
    }
    setFileMenuOpen(false);
    setConnectionError("");
    setProfileMenuOpen(true);
    await loadAiConnection();
  }

  async function generateWithAi() {
    if (!aiConnected) return void setAiError("Connect an OpenAI API key from your profile menu first.");
    if (aiOperation === "create" && !aiName.trim()) return void setAiError(`Enter a ${aiMode} name.`);
    if (aiPrompt.trim().length < 8) return void setAiError("Describe what you want to generate.");
    const submittedPrompt = aiPrompt.trim();
    const priorUserMessages = aiMessages.filter((message) => message.role === "user").map((message) => message.content);
    setAiBusy(true);
    setAiError("");
    setAiPrompt("");
    setAiMessages((current) => [...current, { role: "user", content: submittedPrompt }]);

    try {
      const effectiveMode: "project" | "component" = aiOperation === "edit"
        ? activeFile === "layout" ? "project" : "component"
        : aiMode;
      const targetId = effectiveMode === "project" ? diagram?.id : selectedComponentFile?.id;

      if (aiOperation === "edit") {
        const syncResponse = effectiveMode === "project"
          ? await fetch("/api/diagram", {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ id: diagram?.id, title: diagram?.title, source: diagram?.source }),
            })
          : await fetch("/api/components", {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ id: selectedComponentFile?.id, source: selectedComponentFile?.source }),
            });
        if (!syncResponse.ok) throw new Error(`Could not synchronize the current ${effectiveMode} before generation.`);
      }

      const response = await fetch("/api/ai/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          operation: aiOperation,
          mode: effectiveMode,
          targetId,
          prompt: submittedPrompt,
          history: priorUserMessages.slice(-6),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Generation failed.");

      if (aiOperation === "edit") {
        changeSource(result.source);
      } else if (aiMode === "project") {
        const createResponse = await fetch("/api/diagram", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title: aiName, source: result.source }),
        });
        const created = await createResponse.json();
        if (!createResponse.ok) throw new Error(created.error ?? "Could not save generated project.");
        setDiagrams((current) => [created.diagram, ...current]);
        setDiagram(created.diagram);
        setActiveFile("layout");
      } else {
        const createResponse = await fetch("/api/components", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: aiName }),
        });
        const created = await createResponse.json();
        if (!createResponse.ok) throw new Error(created.error ?? "Could not create component file.");
        const saveResponse = await fetch("/api/components", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: created.file.id, source: result.source }),
        });
        if (!saveResponse.ok) throw new Error("Could not save generated component source.");
        const generatedFile = { ...created.file, source: result.source };
        setFiles((current) => [...current, generatedFile].sort((a, b) => a.name.localeCompare(b.name)));
        setActiveFile(generatedFile.id);
      }
      setAiMessages((current) => [...current, {
        role: "assistant",
        content: aiOperation === "edit"
          ? `Done — I updated ${effectiveMode === "project" ? "the current project" : "this component"}. What would you like to adjust next?`
          : `Created the ${effectiveMode}. You can keep refining it here.`,
      }]);
      if (aiOperation === "create") {
        setAiOperation("edit");
        setAiName("");
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Generation failed.";
      setAiError(message);
      setAiMessages((current) => [...current, { role: "assistant", content: message, error: true }]);
    } finally {
      setAiBusy(false);
    }
  }

  async function saveOpenAiConnection() {
    if (!aiConnected && !aiApiKey.trim()) return void setConnectionError("Enter an OpenAI API key.");
    setConnectionBusy(true);
    setConnectionError("");
    try {
      const response = await fetch("/api/ai/connection", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          apiKey: aiApiKey.trim() || undefined,
          model: aiModel,
        }),
      });
      const connection = await response.json();
      if (!response.ok) throw new Error(connection.error ?? "Could not save OpenAI connection.");
      setAiConnected(true);
      setAiKeyHint(connection.keyHint ?? aiKeyHint);
      setAiApiKey("");
    } catch (error) {
      setConnectionError(error instanceof Error ? error.message : "Could not save OpenAI connection.");
    } finally {
      setConnectionBusy(false);
    }
  }

  async function disconnectOpenAi() {
    setConnectionBusy(true);
    const response = await fetch("/api/ai/connection", { method: "DELETE" });
    setConnectionBusy(false);
    if (!response.ok) return void setConnectionError("Could not remove the stored API key.");
    setAiConnected(false);
    setAiKeyHint("");
    setAiApiKey("");
    setConnectionError("");
  }

  async function openCatalog() {
    setFileMenuOpen(false);
    setCatalogError("");
    setCatalogOpen(true);
    try {
      const response = await fetch("/api/catalog");
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not load board catalog.");
      setCatalogBoards(result.boards);
    } catch (error) {
      setCatalogError(error instanceof Error ? error.message : "Could not load board catalog.");
    }
  }

  function finishBoardImport(file: ComponentFile) {
    setFiles((current) => [...current, file].sort((a, b) => a.name.localeCompare(b.name)));
    setActiveFile(file.id);
    setCatalogOpen(false);
    setCatalogBusy("");
  }

  async function importCatalogBoard(id: string) {
    setCatalogBusy(id);
    setCatalogError("");
    try {
      const response = await fetch("/api/catalog", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not import board.");
      finishBoardImport(result.file);
    } catch (error) {
      setCatalogBusy("");
      setCatalogError(error instanceof Error ? error.message : "Could not import board.");
    }
  }

  async function importFritzingFile(file: File) {
    setCatalogBusy("upload");
    setCatalogError("");
    const form = new FormData();
    form.set("file", file);
    try {
      const response = await fetch("/api/catalog", { method: "POST", body: form });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not import Fritzing part.");
      finishBoardImport(result.file);
    } catch (error) {
      setCatalogBusy("");
      setCatalogError(error instanceof Error ? error.message : "Could not import Fritzing part.");
    }
  }

  async function deleteProject(project: Diagram) {
    if (!window.confirm(`Delete "${project.title}"? This cannot be undone.`)) return;
    const response = await fetch(`/api/diagram?id=${project.id}`, { method: "DELETE" });
    const result = await response.json();
    if (!response.ok) return void window.alert(result.error ?? "Could not delete project.");
    const remaining = diagrams.filter((item) => item.id !== project.id);
    setDiagrams(remaining);
    if (diagram?.id === project.id) {
      setDiagram(remaining[0]);
      setActiveFile("layout");
    }
  }

  async function deleteComponentFile(file: ComponentFile) {
    if (!window.confirm(`Delete component "${file.name}"? Existing imports will stop working.`)) return;
    const response = await fetch(`/api/components?id=${file.id}`, { method: "DELETE" });
    const result = await response.json();
    if (!response.ok) return void window.alert(result.error ?? "Could not delete component file.");
    setFiles((current) => current.filter((item) => item.id !== file.id));
    if (activeFile === file.id) setActiveFile("layout");
  }

  function importComponent(file: ComponentFile) {
    if (!diagram) return;
    const symbol = file.source.match(/\bexport\s+const\s+([A-Za-z_$][\w$]*)/)?.[1];
    if (!symbol) return void window.alert("This component file does not contain an exported definition.");
    const doubleQuoted = `from "${file.name}"`;
    const singleQuoted = `from '${file.name}'`;
    if (diagram.source.includes(doubleQuoted) || diagram.source.includes(singleQuoted)) {
      setActiveFile("layout");
      setFileMenuOpen(false);
      return;
    }
    updateDiagram({ ...diagram, source: `import { ${symbol} } from "${file.name}"\n\n${diagram.source}` });
    setActiveFile("layout");
    setFileMenuOpen(false);
  }

  function openProject(project: Diagram) {
    setDiagram(project);
    setActiveFile("layout");
    setFileMenuOpen(false);
  }

  function openComponent(file: ComponentFile) {
    setActiveFile(file.id);
    setFileMenuOpen(false);
  }

  function togglePanel(panel: "design" | "code") {
    if (panel === "design") {
      setShowDesign((visible) => !visible || !showCode);
    } else {
      setShowCode((visible) => !visible || !showDesign);
    }
  }

  if (loadingError) return (
    <main className="loading-screen">
      <Logo />
      <b>Workspace failed to load</b>
      <span>{loadingError}</span>
      <button onClick={() => window.location.reload()}>Try again</button>
    </main>
  );
  if (!diagram || !user) return <main className="loading-screen"><Logo /><span>Loading workspace…</span></main>;
  const selectedComponentFile = typeof activeFile === "number" ? files.find((file) => file.id === activeFile) : undefined;
  const activeSource = selectedComponentFile?.source ?? diagram.source;

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand"><Logo /><span>CIRCUIT SCRIPT</span></div>
        <div className="document-title">
          <input
            value={selectedComponentFile ? `${selectedComponentFile.name}.js` : diagram.title}
            aria-label={selectedComponentFile ? "Component file name" : "Project file title"}
            readOnly={Boolean(selectedComponentFile)}
            onChange={(event) => {
              if (selectedComponentFile) return;
              const title = event.target.value;
              updateDiagram({ ...diagram, title });
            }}
          />
          <span className={`save-state ${saveState}`}>{saveState === "saved" ? "✓ Saved" : saveState === "saving" ? "Saving…" : "Unsaved"}</span>
        </div>
        <div className="top-actions">
          <button className={fileMenuOpen ? "active" : ""} onClick={() => { setProfileMenuOpen(false); setFileMenuOpen((open) => !open); }} title="Open file manager"><FilesIcon /><span>Files</span></button>
          <button className={aiDialogOpen ? "active" : ""} onClick={() => aiDialogOpen ? setAiDialogOpen(false) : void openAiDialog()} title="Chat with OpenAI"><AiIcon /><span>AI</span></button>
          <a className="top-action-link" href="/docs" target="_blank" rel="noopener noreferrer" title="Open DSL documentation in a new tab"><DocsIcon /><span>Docs</span></a>
          <button className={showCode ? "active" : ""} onClick={() => togglePanel("code")} title="Toggle code panel"><CodeIcon /><span>Code</span></button>
          <button className={showDesign ? "active" : ""} onClick={() => togglePanel("design")} title="Toggle design panel"><DesignIcon /><span>Design</span></button>
          <button className={`avatar ${profileMenuOpen ? "open" : ""}`} title="Account menu" onClick={() => void toggleProfileMenu()}>
            {user.name.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase()}
          </button>
        </div>
      </header>
      {fileMenuOpen && (
        <div className="file-menu-scrim" onMouseDown={() => setFileMenuOpen(false)}>
          <aside className="file-explorer file-popover" onMouseDown={(event) => event.stopPropagation()}>
            <div className="file-popover-title"><b>WORKSPACE FILES</b><button onClick={() => setFileMenuOpen(false)}>×</button></div>
            <FileSection title="PROJECTS" onAdd={() => openCreateDialog("project")}>
              {diagrams.map((project) => (
                <div className={`file-row ${activeFile === "layout" && project.id === diagram.id ? "active" : ""}`} key={project.id}>
                  <button className="file-name" onClick={() => openProject(project)} title={project.title}><span>◇</span>{project.title}</button>
                  <button className="file-action danger" onClick={() => deleteProject(project)} title="Delete project" aria-label={`Delete ${project.title}`}><DeleteIcon /></button>
                </div>
              ))}
            </FileSection>
            <FileSection title="COMPONENTS" onAdd={() => openCreateDialog("component")}>
              <button className="catalog-launch" onClick={() => void openCatalog()}><span>⇩</span> Import board</button>
              {files.length === 0 && <p className="empty-files">No components</p>}
              {files.map((file) => (
                <div className={`file-row ${activeFile === file.id ? "active" : ""}`} key={file.id}>
                  <button className="file-name" onClick={() => openComponent(file)} title={file.name}><span>▱</span>{file.name}.js</button>
                  <button className="file-action import" onClick={() => importComponent(file)} title="Import into active project">↳</button>
                  <button className="file-action danger" onClick={() => deleteComponentFile(file)} title="Delete component" aria-label={`Delete ${file.name}`}><DeleteIcon /></button>
                </div>
              ))}
            </FileSection>
          </aside>
        </div>
      )}
      {profileMenuOpen && (
        <div className="profile-menu-scrim" onMouseDown={() => setProfileMenuOpen(false)}>
          <aside className="profile-menu" onMouseDown={(event) => event.stopPropagation()}>
            <div className="profile-identity">
              <span className="profile-avatar">{user.name.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase()}</span>
              <div><b>{user.name}</b><span>{user.email}</span></div>
            </div>
            <div className="profile-ai-settings">
              <div className="profile-section-title"><b>OPENAI</b><span className={aiConnected ? "connected" : ""}>{aiConnected ? `CONNECTED · ${aiKeyHint}` : "NOT CONNECTED"}</span></div>
              <label>
                <span>{aiConnected ? "Replace API key" : "API key"}</span>
                <input
                  type="password"
                  value={aiApiKey}
                  placeholder={aiConnected ? `Stored key ending in ${aiKeyHint}` : "sk-…"}
                  onChange={(event) => setAiApiKey(event.target.value)}
                  disabled={connectionBusy}
                />
              </label>
              <label>
                <span>Model</span>
                <input value={aiModel} onChange={(event) => setAiModel(event.target.value)} disabled={connectionBusy} />
              </label>
              {connectionError && <p className="profile-connection-error">{connectionError}</p>}
              <div className="profile-ai-actions">
                {aiConnected && <button type="button" className="disconnect" onClick={() => void disconnectOpenAi()} disabled={connectionBusy}>Disconnect</button>}
                <button type="button" className="save" onClick={() => void saveOpenAiConnection()} disabled={connectionBusy}>
                  {connectionBusy ? "Saving…" : aiConnected ? "Save settings" : "Connect"}
                </button>
              </div>
            </div>
            <button className="signout-button" onClick={async () => { await fetch("/api/auth/logout", { method: "POST" }); router.replace("/login"); }}>
              <SignOutIcon /><span>Sign out</span>
            </button>
          </aside>
        </div>
      )}
      {createDialog && (
        <div className="modal-scrim" onMouseDown={() => !createDialog.busy && setCreateDialog(null)}>
          <form
            className="create-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-dialog-title"
            onSubmit={(event) => { event.preventDefault(); submitCreateDialog(); }}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <p className="eyebrow">{createDialog.kind === "project" ? "NEW PROJECT" : "NEW COMPONENT"}</p>
            <h2 id="create-dialog-title">{createDialog.kind === "project" ? "Name your project" : "Name your component"}</h2>
            <p className="create-modal-copy">
              {createDialog.kind === "project"
                ? "Create a new circuit layout in this workspace."
                : "Create a reusable general component or circuit board shared by your projects."}
            </p>
            {createDialog.kind === "component" && (
              <div className="ai-target secondary" role="group" aria-label="Component template">
                <button
                  type="button"
                  className={createDialog.template === "component" ? "active" : ""}
                  onClick={() => setCreateDialog({ ...createDialog, template: "component" })}
                >
                  General
                </button>
                <button
                  type="button"
                  className={createDialog.template === "board" ? "active" : ""}
                  onClick={() => setCreateDialog({ ...createDialog, template: "board" })}
                >
                  Board
                </button>
              </div>
            )}
            <label className="field">
              <span>{createDialog.kind === "project" ? "Project name" : "File name"}</span>
              <input
                autoFocus
                value={createDialog.value}
                placeholder={createDialog.kind === "project" ? "Sensor controller" : createDialog.template === "board" ? "arduino-nano" : "temperature-probe"}
                onChange={(event) => setCreateDialog({ ...createDialog, value: event.target.value, error: "" })}
                disabled={createDialog.busy}
              />
            </label>
            {createDialog.error && <p className="form-error">{createDialog.error}</p>}
            <div className="modal-actions">
              <button type="button" onClick={() => setCreateDialog(null)} disabled={createDialog.busy}>Cancel</button>
              <button type="submit" className="confirm" disabled={createDialog.busy}>
                {createDialog.busy ? "Creating…" : `Create ${createDialog.kind}`}
              </button>
            </div>
          </form>
        </div>
      )}
      {aiDialogOpen ? (
        <aside className="ai-chat" role="dialog" aria-label="AI circuit assistant">
          <header className="ai-chat-head">
            <div><span className="ai-chat-status" /><div><b>Circuit assistant</b><span>{aiConnected ? aiModel : "Not connected"}</span></div></div>
            <button onClick={() => setAiDialogOpen(false)} aria-label="Close AI chat">×</button>
          </header>
          <div className="ai-chat-options">
            <div className="ai-target" role="group" aria-label="Generation target">
              <button type="button" className={aiOperation === "edit" ? "active" : ""} onClick={() => setAiOperation("edit")} disabled={aiBusy}>Edit current</button>
              <button type="button" className={aiOperation === "create" ? "active" : ""} onClick={() => setAiOperation("create")} disabled={aiBusy}>Create new</button>
            </div>
            {aiOperation === "create" ? (
              <div className="ai-create-options">
                <div className="ai-target secondary" role="group" aria-label="New file type">
                  <button type="button" className={aiMode === "project" ? "active" : ""} onClick={() => setAiMode("project")} disabled={aiBusy}>Project</button>
                  <button type="button" className={aiMode === "component" ? "active" : ""} onClick={() => setAiMode("component")} disabled={aiBusy}>Component</button>
                </div>
                <input value={aiName} aria-label={`${aiMode} name`} placeholder={aiMode === "project" ? "Project name" : "Component name"} onChange={(event) => setAiName(event.target.value)} disabled={aiBusy} />
              </div>
            ) : (
              <div className="ai-chat-file"><span>EDITING</span><b>{selectedComponentFile ? `${selectedComponentFile.name}.js` : diagram.title}</b></div>
            )}
          </div>
          <div className="ai-chat-messages" ref={aiMessagesRef} aria-live="polite">
            {aiMessages.map((message, index) => (
              <div key={index} className={`ai-message ${message.role} ${message.error ? "error" : ""}`}>{message.content}</div>
            ))}
            {aiBusy && <div className="ai-message assistant working"><i /><i /><i /></div>}
          </div>
          <form className="ai-chat-composer" onSubmit={(event) => { event.preventDefault(); void generateWithAi(); }}>
            {aiError && <span className="ai-chat-error">{aiError}</span>}
            <div>
              <textarea
                autoFocus
                value={aiPrompt}
                rows={2}
                placeholder={aiOperation === "edit" ? "Ask for another change…" : `Describe the new ${aiMode}…`}
                onChange={(event) => { setAiPrompt(event.target.value); setAiError(""); }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    void generateWithAi();
                  }
                }}
                disabled={aiBusy}
              />
              <button type="submit" disabled={aiBusy || !aiPrompt.trim()} aria-label="Send message"><SendIcon /></button>
            </div>
            <small>Enter to send · Shift+Enter for a new line</small>
          </form>
        </aside>
      ) : (
        <button className="ai-chat-launcher" onClick={() => void openAiDialog()} aria-label="Open AI assistant"><AiIcon /></button>
      )}
      {catalogOpen && (
        <div className="modal-scrim" onMouseDown={() => !catalogBusy && setCatalogOpen(false)}>
          <section className="create-modal catalog-modal" role="dialog" aria-modal="true" aria-labelledby="catalog-title" onMouseDown={(event) => event.stopPropagation()}>
            <p className="eyebrow">DETERMINISTIC IMPORT</p>
            <h2 id="catalog-title">Import a board</h2>
            <p className="create-modal-copy">Create reusable DSL components from public pinout data or a local Fritzing part—no AI required.</p>
            <div className="catalog-list">
              {catalogBoards.map((board) => (
                <div className="catalog-card" key={board.id}>
                  <div><b>{board.name}</b><span>{board.provider} · {board.description}</span></div>
                  <button onClick={() => void importCatalogBoard(board.id)} disabled={Boolean(catalogBusy)}>
                    {catalogBusy === board.id ? "Importing…" : "Import"}
                  </button>
                </div>
              ))}
            </div>
            <div className="fritzing-import">
              <div><b>Fritzing part</b><span>Upload an .fzp definition or .fzpz archive.</span></div>
              <label className={catalogBusy ? "disabled" : ""}>
                {catalogBusy === "upload" ? "Importing…" : "Choose file"}
                <input
                  type="file"
                  accept=".fzp,.fzpz"
                  disabled={Boolean(catalogBusy)}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void importFritzingFile(file);
                  }}
                />
              </label>
            </div>
            <p className="catalog-license">Imports retain source and license comments. Verify attribution requirements before redistributing generated component libraries.</p>
            {catalogError && <p className="form-error">{catalogError}</p>}
            <div className="modal-actions"><button type="button" onClick={() => setCatalogOpen(false)} disabled={Boolean(catalogBusy)}>Close</button></div>
          </section>
        </div>
      )}
      <div className={`workspace ${showDesign && showCode ? "split" : "single"}`}>
        {showDesign && (
          <section className="design-panel">
            <div className="panel-head">
              <div><span className="status-dot" /><b>DESIGN</b><span className="item-count">{parsed.circuit.components.length} COMPONENTS</span><span className="wire-hint">DOUBLE-CLICK WIRE TO ADD NODE</span></div>
               <div className="panel-tools"><button onClick={() => canvasRef.current?.fitToView()} title="Fit to view" aria-label="Fit circuit to view">⌗</button><button title="Export SVG">⇩</button><button onClick={() => togglePanel("design")} title="Hide design">×</button></div>
            </div>
             <CircuitCanvas
               ref={canvasRef}
              key={`${diagram.id}-${activeFile}`}
              circuit={parsed.circuit}
              error={parsed.error}
              interactive={activeFile === "layout"}
              onMoveComponent={moveComponent}
              onMoveAnchor={moveAnchor}
              onAddAnchor={insertAnchor}
            />
          </section>
        )}
        {showCode && (
          <section className="code-panel">
            <div className="panel-head dark">
              <div><span className="status-dot accent" /><b>{selectedComponentFile ? `COMPONENTS/${selectedComponentFile.name}.JS` : `${diagram.title}/LAYOUT.JS`}</b></div>
              <div className="panel-tools">
                <select className="editor-theme-select" value={editorTheme} onChange={(event) => changeEditorTheme(event.target.value as EditorTheme)} aria-label="Code editor theme">
                  <optgroup label="Circuit Script">
                    <option value="contrast">High Contrast</option>
                    <option value="dark">Dark</option>
                    <option value="light">Light</option>
                  </optgroup>
                  <optgroup label="GitHub">
                    <option value="github-dark">GitHub Dark</option>
                    <option value="github-light">GitHub Light</option>
                  </optgroup>
                  <optgroup label="Popular">
                    <option value="kanagawa">Kanagawa</option>
                    <option value="catppuccin-mocha">Catppuccin Mocha</option>
                    <option value="catppuccin-latte">Catppuccin Latte</option>
                    <option value="one-dark">One Dark</option>
                    <option value="dracula">Dracula</option>
                    <option value="tokyo-night">Tokyo Night</option>
                    <option value="nord">Nord</option>
                    <option value="vscode-dark">VS Code Dark</option>
                    <option value="solarized-dark">Solarized Dark</option>
                    <option value="solarized-light">Solarized Light</option>
                  </optgroup>
                </select>
                <button className={vimMode ? "vim-on" : ""} onClick={() => setVimMode(!vimMode)}>VIM {vimMode ? "ON" : "OFF"}</button>
                <button title="Format source" onClick={() => setFormatRequest((current) => current + 1)}>FMT</button>
                <button title="Copy source" onClick={() => navigator.clipboard.writeText(activeSource)}>□</button>
                <button onClick={() => togglePanel("code")} title="Hide code">×</button>
              </div>
            </div>
            <CodeEditor value={activeSource} vimMode={vimMode} theme={editorTheme} libraries={files} onChange={changeSource} onFormatStatus={showFormatStatus} formatRequest={formatRequest} />
            <footer className="editor-status">
              <span>{parsed.error ? "● ERROR" : "● READY"}</span>
              <span title={formatStatus?.message}>
                {formatStatus?.state === "formatted"
                  ? "Formatted"
                  : formatStatus?.state === "unchanged"
                    ? "Already formatted"
                    : formatStatus?.state === "error"
                      ? `Format failed: ${formatStatus.message ?? "unknown error"}`
                      : "Auto-format: on blur"}
                &nbsp;&nbsp; Hover red markers for errors&nbsp;&nbsp; Shift-Alt-F: format&nbsp;&nbsp; Ctrl-Space: autocomplete
              </span>
            </footer>
          </section>
        )}
      </div>
    </main>
  );
}

function FileSection({ title, onAdd, children }: { title: string; onAdd: () => void; children: React.ReactNode }) {
  return (
    <section className="file-section">
      <header><b>{title}</b><button onClick={onAdd} title={`Create ${title.toLowerCase().slice(0, -1)}`}>+</button></header>
      {children}
    </section>
  );
}

function isEditorTheme(value: unknown): value is EditorTheme {
  return typeof value === "string" && [
    "contrast", "dark", "light", "github-dark", "github-light", "kanagawa",
    "catppuccin-mocha", "catppuccin-latte", "one-dark", "dracula",
    "tokyo-night", "nord", "vscode-dark", "solarized-dark", "solarized-light",
  ].includes(value);
}

function DesignIcon() { return <svg viewBox="0 0 18 18"><rect x="2" y="3" width="14" height="12" rx="1" /><path d="M7 3v12" /></svg>; }
function CodeIcon() { return <svg viewBox="0 0 18 18"><path d="M6.5 4L2 9l4.5 5M11.5 4L16 9l-4.5 5" /></svg>; }
function FilesIcon() { return <svg viewBox="0 0 18 18"><path d="M2.5 5.5h5l1.5 2h6.5v7h-13zM2.5 5.5v-2h5l1.5 2" /></svg>; }
function DeleteIcon() { return <svg viewBox="0 0 18 18"><path d="M4.5 5.5h9M7 5.5v-2h4v2M6 7.5v6M9 7.5v6M12 7.5v6M5 5.5l.7 10h6.6l.7-10" /></svg>; }
function AiIcon() { return <svg viewBox="0 0 18 18"><path d="M9 2.5l1.2 4.3L14.5 8l-4.3 1.2L9 13.5 7.8 9.2 3.5 8l4.3-1.2zM14 12l.5 1.5L16 14l-1.5.5L14 16l-.5-1.5L12 14l1.5-.5z" /></svg>; }
function SendIcon() { return <svg viewBox="0 0 18 18"><path d="M3 9l12-6-4 12-2-5zM9 10l6-7" /></svg>; }
function DocsIcon() { return <svg viewBox="0 0 18 18"><path d="M3 3.5h4.5A2.5 2.5 0 0110 6v8.5H5.5A2.5 2.5 0 003 15zM15 3.5h-2.5A2.5 2.5 0 0010 6v8.5h2.5A2.5 2.5 0 0115 15z" /></svg>; }
function SignOutIcon() { return <svg viewBox="0 0 18 18"><path d="M7 3H3v12h4M11 6l3 3-3 3M6 9h8" /></svg>; }
