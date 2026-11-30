import Link from "next/link";
import { Logo } from "@/components/auth-card";

const componentExample = `const led = new LED()
led.label = "STATUS"
led.x = 620
led.y = 140
led.color = "#d44a3a"`;

const valueExample = `const resistor = new Resistor()
resistor.resistance = "4.7k"
resistor.label = "R1"

const capacitor = new Capacitor({
  capacitance: "100n"
})

const supply = new Battery({
  voltage: "9"
})`;

const pinExample = `const board = new Board()
board.label = "CONTROLLER"
board.x = 100
board.y = 120
board.width = 230
board.height = 180
board.pins = {
  top: ["A0", "A1", "A2"],
  right: ["D9", "D10"],
  bottom: ["GND", "VIN"],
  left: ["5V", "3V3"]
}`;

const wireExample = `connect(board.pin("D9"), led.pin("anode"), {
  color: "#d44a3a",
  anchors: [
    [380, 210],
    [380, 140]
  ]
})`;

const boardDefinition = `export const ArduinoNano = defineBoard({
  label: "ARDUINO NANO",
  width: 230,
  height: 180,
  pins: {
    top: ["A0", "A1"],
    right: ["D9", "D10"],
    bottom: ["GND"],
    left: ["5V", "3V3"]
  },
  artwork: [
    {
      type: "connector",
      connector: "usb-c",
      side: "left",
      position: 0.5,
      label: "USB"
    },
    {
      type: "chip",
      x: 78,
      y: 58,
      width: 74,
      height: 46,
      label: "ATMEGA328P",
      package: "qfn"
    }
  ]
})`;

const customDefinition = `export const WaterproofProbe = defineComponent({
  label: "WATERPROOF TEMP PROBE",
  width: 150,
  height: 72,
  pins: {
    left: ["VCC", "DATA", "GND"]
  },
  artwork: [
    { type: "label", x: 22, y: 40, text: "DS18B20" }
  ]
})`;

const importExample = `import { ArduinoNano } from "arduino-nano"

const controller = new ArduinoNano()
controller.x = 120
controller.y = 140

connect(controller.pin("D9"), led.pin("anode"))`;

export default function DocsPage() {
  return (
    <main className="docs-page">
      <header className="docs-header">
        <div className="brand"><Logo /><span>CIRCUIT SCRIPT</span><i>/</i><b>REFERENCE</b></div>
        <Link href="/" className="docs-back">← Back to editor</Link>
      </header>

      <div className="docs-layout">
        <aside className="docs-nav">
          <p>DSL REFERENCE</p>
          <a href="#overview">Overview</a>
          <a href="#components">Components</a>
          <a href="#properties">Properties</a>
          <a href="#board-pins">Board pins</a>
          <a href="#connections">Connections</a>
          <a href="#reusable-boards">Reusable components</a>
          <a href="#artwork">Board artwork</a>
          <a href="#viewport">Viewport editing</a>
          <a href="#files">Workspace files</a>
          <a href="#board-imports">Board imports</a>
          <a href="#ai-generation">AI generation</a>
        </aside>

        <article className="docs-content">
          <section id="overview" className="docs-hero">
            <p className="docs-eyebrow">CIRCUIT SCRIPT DSL</p>
            <h1>Reference sheet</h1>
            <p>Define components, pinouts, board illustrations, and orthogonally routed wiring with a restricted JavaScript-like syntax.</p>
            <div className="docs-note"><b>Safe by design</b><span>The DSL accepts declarations, property assignments, imports, component constructors, pin references, and connections. It does not execute arbitrary JavaScript.</span></div>
          </section>

          <DocSection id="components" number="01" title="Components">
            <p>Create a component with <code>new ComponentType()</code>, assign it to a variable, then configure its properties.</p>
            <CodeBlock code={componentExample} />
            <div className="reference-grid component-grid">
              {[
                ["Board", 'Pins are referenced by their configured names.'],
                ["LED", 'Pins: "anode", "cathode".'],
                ["Resistor", 'Pins: "in", "out".'],
                ["Switch", 'Pins: "in", "out".'],
                ["Battery", 'Pins: "positive", "negative".'],
                ["Ground", 'Pin: "ground".'],
                ["TemperatureSensor", 'Pins: "VCC", "DATA", "GND".'],
                ["Relay", 'Pins: "COIL+", "COIL-", "COM", "NO", "NC".'],
                ["Diode", 'Pins: "anode", "cathode".'],
                ["Capacitor", 'Pins: "positive", "negative".'],
                ["Transistor", 'Pins: "BASE", "COLLECTOR", "EMITTER".'],
                ["Motor", 'Pins: "positive", "negative".'],
                ["Buzzer", 'Pins: "positive", "negative".'],
                ["Potentiometer", 'Pins: "a", "wiper", "b".'],
                ["Fuse", 'Pins: "in", "out".'],
              ].map(([name, detail]) => <div key={name}><code>{name}</code><span>{detail}</span></div>)}
            </div>
          </DocSection>

          <DocSection id="properties" number="02" title="Component properties">
            <ReferenceTable rows={[
              ["x, y", "number", "Position in viewport coordinates."],
              ["width, height", "number", "Component dimensions."],
              ["label", "string", "Visible component label."],
              ["color", "string", "CSS color used by supported components."],
              ["resistance", "string | number", 'Formats resistor/potentiometer values, e.g. "4.7k" → "4.7k Ω".'],
              ["capacitance", "string | number", 'Formats capacitor values, e.g. "100n" → "100 nF".'],
              ["voltage", "string | number", 'Formats voltage ratings, e.g. "9" → "9 V".'],
              ["rotation", "number", "Rotation metadata in degrees."],
              ["pins", "array | object", "Board pin names and side placement."],
              ["artwork", "array", "Board illustration primitives."],
            ]} />
            <h3>Electrical values</h3>
            <CodeBlock code={valueExample} />
            <p className="docs-small">Metric prefixes are normalized automatically. Resistance also accepts embedded notation such as <code>&quot;4k7&quot;</code>. A custom <code>label</code> is shown alongside the formatted value, for example <code>R1 · 4.7k Ω</code>.</p>
          </DocSection>

          <DocSection id="board-pins" number="03" title="Board pins">
            <p>Group pins by board side. Top and bottom run left-to-right; left and right run top-to-bottom.</p>
            <CodeBlock code={pinExample} />
            <p className="docs-small">The shorthand <code>board.pins = [&quot;5V&quot;, &quot;GND&quot;]</code> remains supported and places every pin on the right.</p>
          </DocSection>

          <DocSection id="connections" number="04" title="Connections and routing">
            <p>Connect two pin references with <code>connect()</code>. Wires always use horizontal and vertical segments.</p>
            <CodeBlock code={wireExample} />
            <ReferenceTable rows={[
              ["color", "string", "Wire color. Defaults to black."],
              ["anchors", "[x, y][]", "Waypoints used to route around components."],
            ]} />
            <p className="docs-small">Anchors are waypoints, not individual elbows. Circuit Script inserts any additional right angles required to reach them.</p>
          </DocSection>

          <DocSection id="reusable-boards" number="05" title="Reusable components">
            <p>Create a component file from the Files menu. Choose <b>General</b> for sensors, modules, and arbitrary electrical parts, or <b>Board</b> for development boards.</p>
            <h3>General component</h3>
            <CodeBlock code={customDefinition} />
            <p className="docs-small"><code>defineComponent()</code> accepts arbitrary named pins on any side. Instances use the exported name as their constructor.</p>
            <h3>Development board</h3>
            <CodeBlock code={boardDefinition} />
            <h3>Import into a project</h3>
            <CodeBlock code={importExample} />
            <p className="docs-small">The import path is the component file name without <code>.js</code>. The Files menu’s <b>↳</b> action inserts this import automatically. Type <code>import</code> or press <code>Ctrl+Space</code> to select from valid component imports.</p>
          </DocSection>

          <DocSection id="artwork" number="06" title="Board artwork">
            <h3>Edge connector</h3>
            <ReferenceTable rows={[
              ["type", '"connector"', "Selects the connector primitive."],
              ["connector", "string", "usb-c, usb-a, barrel, or generic."],
              ["side", "string", "top, right, bottom, or left."],
              ["position", "0–1", "Normalized position along the edge."],
              ["label", "string", "Optional connector label."],
              ["width", "number", "Optional connector width."],
            ]} />
            <h3>Surface chip</h3>
            <ReferenceTable rows={[
              ["type", '"chip"', "Selects the chip primitive."],
              ["x, y", "number", "Position relative to the board."],
              ["width, height", "number", "Package dimensions."],
              ["label", "string", "Text printed inside the chip."],
              ["package", "string", "dip or qfn."],
              ["pins", "number", "Illustrated DIP pin count."],
            ]} />
            <h3>Silkscreen label</h3>
            <CodeBlock code={`{ type: "label", x: 18, y: 150, text: "REV A" }`} />
          </DocSection>

          <DocSection id="viewport" number="07" title="Viewport editing">
            <ul className="docs-list">
              <li>Drag a project component to update its <code>x</code> and <code>y</code> properties.</li>
              <li>Connected wires reroute as components move.</li>
              <li>Drag outlined wire anchors to update the corresponding coordinate.</li>
              <li>Double-click an existing wire segment to insert a new anchor at that exact location.</li>
              <li>Hold <code>Ctrl</code> or <code>⌘</code> and use the mouse wheel to zoom around the pointer.</li>
              <li>Drag empty canvas space to pan the viewport.</li>
              <li>Component files show a centered, non-draggable preview.</li>
              <li>Text and viewport edits are synchronized and autosaved.</li>
              <li>Valid source is formatted automatically when the editor loses focus. Press <code>Shift+Alt+F</code> (or <code>Shift+Option+F</code> on macOS) to format immediately.</li>
              <li>Syntax errors receive red underlines and gutter markers while you type. Hover a marker for a parser explanation.</li>
              <li>Parentheses, brackets, braces, and quotes are paired automatically, with paired deletion and closing-character skip-over.</li>
              <li>Invalid DSL statements are reported and skipped while other valid statements continue rendering.</li>
            </ul>
          </DocSection>

          <DocSection id="files" number="08" title="Workspace files">
            <p>The top-bar <b>Files</b> menu manages project layouts and reusable component definitions.</p>
            <div className="reference-grid">
              <div><code>Projects</code><span>Create, switch, and delete complete circuit layouts.</span></div>
              <div><code>Components</code><span>Create, preview, import, and delete reusable boards.</span></div>
            </div>
          </DocSection>

          <DocSection id="board-imports" number="09" title="Board imports">
            <p>Choose <b>Import board</b> in the Files menu to create reusable components deterministically without AI.</p>
            <div className="reference-grid">
              <div><code>Pinout.xyz</code><span>Built-in Raspberry Pi catalog with physical GPIO pin numbers, source attribution, and simplified board artwork.</span></div>
              <div><code>Fritzing</code><span>Upload an .fzp definition or .fzpz archive. Connector metadata is converted into named board pins.</span></div>
            </div>
            <p className="docs-small">Imported definitions retain source and license comments. Public datasets and Fritzing artwork may require attribution or share-alike licensing when redistributed.</p>
          </DocSection>

          <DocSection id="ai-generation" number="10" title="AI generation">
            <p>Use the top-bar <b>AI</b> action to generate a complete project or reusable board through the OpenAI Responses API.</p>
            <ul className="docs-list">
              <li>Configure an OpenAI API key and compatible text-generation model from the profile menu.</li>
              <li>Choose <b>Edit current</b> to revise the open project or component while preserving unrelated source.</li>
              <li>Choose <b>Create new</b> to generate a new project or component definition.</li>
              <li>Describe the electronics, pinouts, artwork, layout, or changes you need.</li>
              <li>The server injects the DSL reference and available reusable component definitions.</li>
              <li>Complete generated source is parsed and validated before a file is created or replaced.</li>
            </ul>
            <p className="docs-small">The API key and model are managed from the profile menu. The key is encrypted with AES-256-GCM using the server’s <code>AUTH_SECRET</code>. Only ciphertext, an initialization vector, and authentication tag are stored in SQLite.</p>
          </DocSection>
        </article>
      </div>
    </main>
  );
}

function DocSection({ id, number, title, children }: { id: string; number: string; title: string; children: React.ReactNode }) {
  return <section id={id} className="doc-section"><div className="doc-heading"><span>{number}</span><h2>{title}</h2></div>{children}</section>;
}

function CodeBlock({ code }: { code: string }) {
  return <pre className="docs-code"><code>{code}</code></pre>;
}

function ReferenceTable({ rows }: { rows: string[][] }) {
  return <div className="reference-table">{rows.map(([name, type, detail]) => <div key={name}><code>{name}</code><span>{type}</span><p>{detail}</p></div>)}</div>;
}
