# Circuit Script

A small local-first wiring layout editor with a JavaScript-like DSL, SVG design view, CodeMirror/Vim editor, SQLite storage, and account recovery through Resend.

## Run locally

Requires Node.js 22.5 or newer (the app uses Node's built-in SQLite module).

```bash
pnpm install
cp .env.example .env.local
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000). A fresh database opens the first-user setup flow. If port 3000 is already occupied:

```bash
pnpm dev -- -p 3107
```

The database is created at `data/circuit-script.db`.

## Email configuration

Password resets use Resend's HTTP API. Set these values in `.env.local`:

```dotenv
APP_URL=http://localhost:3000
AUTH_SECRET=replace-with-at-least-32-random-characters
RESEND_API_KEY=re_...
EMAIL_FROM=Circuit Script <circuits@your-verified-domain.com>
```

Without a Resend key, development reset links are printed in the server console.
Generate an encryption secret with `openssl rand -base64 32`. Keep this value
stable: changing it makes stored OpenAI credentials unreadable.

## DSL

Supported components are `Board`, `LED`, `Resistor`, `Switch`, `Battery`, and `Ground`.

```js
const board = new Board()
board.x = 100
board.y = 140
board.pins = ["5V", "GND", "D9"]

const led = new LED()
led.x = 600
led.y = 140
led.color = "#e44732"

connect(board.pin("D9"), led.pin("anode"), {
  color: "#e44732",
  anchors: [[380, 210], [380, 172]]
})
```

Common component properties:

- `x`, `y`, `width`, `height`
- `label`
- `rotation`
- `color`
- `pins` (boards)

Board pins can be assigned to individual sides. Top and bottom arrays run from
left to right; left and right arrays run from top to bottom:

```js
board.pins = {
  top: ["A0", "A1", "A2"],
  right: ["D9", "D10"],
  bottom: ["GND", "VIN"],
  left: ["5V", "3V3"]
}
```

The older `board.pins = ["5V", "GND"]` form remains supported and places all
pins on the right side.

Connections accept `color` and an `anchors` array of `[x, y]` points. The parser intentionally supports only this restricted JavaScript-like subset; it does not execute arbitrary JavaScript.

All wires use orthogonal (Manhattan) routing, so segments are always horizontal
or vertical. Without anchors, Circuit Script chooses right-angle positions
automatically based on the connected pins. Add anchors when a wire needs to pass
through a specific corridor or route around a component:

```js
connect(board.pin("D9"), led.pin("anode"), {
  anchors: [[380, 210], [380, 120], [560, 120]]
})
```

Anchors are waypoints rather than individual corners. If an anchor is diagonal
from the previous point, the renderer inserts the required right angle
automatically.

### Electrical values

Use semantic value properties instead of typing unit symbols into labels:

```js
const resistor = new Resistor()
resistor.resistance = "4.7k" // renders 4.7k Ω
resistor.label = "R1"        // renders R1 · 4.7k Ω

const capacitor = new Capacitor({ capacitance: "100n" })
const battery = new Battery({ voltage: "9" })
```

Resistance also accepts embedded notation such as `"4k7"`. Capacitance accepts
common prefixes such as `"100n"` and `"4.7u"`; micro is rendered as `µ`.

## Viewport editing

The design viewport and DSL source stay synchronized:

- Drag a component to update its `x` and `y` properties.
- Connected wires follow and reroute while the component moves.
- Drag a visible wire anchor to update its coordinate in the `anchors` array.
- Double-click a wire segment to create an anchor at that exact point.
- Hold Ctrl/⌘ and use the mouse wheel to zoom around the pointer.
- Drag empty canvas space to pan the viewport.

The live viewport uses progressive interpretation: invalid statements are
reported and skipped while independent valid components and connections
continue rendering. Strict validation is still used for saved AI output and
reusable component definitions.

Valid DSL source is formatted automatically with Prettier when the code editor
loses focus. Use `Shift+Alt+F` (`Shift+Option+F` on macOS) to format immediately.
Incomplete or invalid source is left untouched.

CodeMirror also validates JavaScript syntax while you type. Syntax problems are
shown with red underlines and gutter markers; hover a marker for details.
Parentheses, brackets, braces, and quotes are paired automatically.

Wire anchors are shown as small outlined circles. Automatic elbows are not
stored as anchors; add an anchor in the DSL when a bend needs direct control.

## Reusable components

Create a component from the Files menu and choose **General** for sensors,
modules, relays, and arbitrary parts, or **Board** for development boards.
General definitions can expose any named, side-specific pins:

```js
export const WaterproofProbe = defineComponent({
  label: "WATERPROOF TEMP PROBE",
  width: 150,
  height: 72,
  pins: {
    left: ["VCC", "DATA", "GND"]
  },
  artwork: [
    { type: "label", x: 22, y: 40, text: "DS18B20" }
  ]
})
```

Boards use `defineBoard()` and support the same pin layout plus board artwork:

```js
export const ArduinoNano = defineBoard({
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
})
```

Import it by its component file name in `layout.js`, then position and connect
instances like any built-in component:

```js
import { ArduinoNano } from "arduino-nano"

const controller = new ArduinoNano()
controller.x = 120
controller.y = 140

const led = new LED()
connect(controller.pin("D9"), led.pin("anode"))
```

Reusable component files are stored in the same local SQLite database and are
available to all diagrams owned by that user.

### Board artwork

Board definitions support simple illustration primitives in an `artwork` array.
Artwork coordinates are relative to the board's upper-left corner.

Edge connectors use a side and a normalized position from `0` to `1`:

```js
{
  type: "connector",
  connector: "usb-c", // usb-c, usb-a, barrel, or generic
  side: "top",        // top, right, bottom, or left
  position: 0.65,
  label: "USB"
}
```

Surface chips use relative dimensions and can be rendered as `dip` or `qfn`
packages:

```js
{
  type: "chip",
  x: 72,
  y: 55,
  width: 80,
  height: 48,
  label: "RP2040",
  package: "qfn",
  pins: 16
}
```

Simple silkscreen-style labels are also available:

```js
{ type: "label", x: 18, y: 150, text: "REV A" }
```

## File explorer

The editor sidebar separates files into:

- **Projects** — create, open, and delete circuit layouts.
- **Components** — create, edit, import, and delete reusable component or board definitions.

Select a project to make it the active viewer layout. Select a component to edit
its definition. The `↳` action beside a component inserts its named import into
the active project and returns to `layout.js`. At least one project is always
kept in the workspace.

CodeMirror also provides DSL-aware completion. Type `import` or press
`Ctrl+Space` to complete reusable component imports, exported symbols, import
paths, constructors, connection snippets, and common properties.

## OpenAI generation

Configure the OpenAI API key and model from the profile menu. The top-bar
**AI** action can then generate complete project layouts or reusable board
definitions from a focused objective prompt. It can also revise the currently
open project or component. For edits, the complete current source is supplied
to the model and the returned replacement is validated before it is applied.
Circuit Script supplies the model with the complete DSL contract and available
reusable component definitions.

The API key is encrypted using AES-256-GCM with a key derived from
`AUTH_SECRET`. SQLite stores only ciphertext, a random initialization vector,
an authentication tag, and the final four-character hint. The plaintext key is
decrypted only when making an authenticated OpenAI request.

## Deterministic board imports

Choose **Import board** under Components in the Files menu to create reusable
boards without AI:

- The built-in Pinout.xyz catalog currently supports Raspberry Pi 1 B+,
  Raspberry Pi 4, and Raspberry Pi 5. Their 40-pin headers are converted with
  physical pin numbers and source attribution.
- Fritzing `.fzp` definitions and `.fzpz` archives can be uploaded. Connector
  metadata is converted into named pins and a reusable `defineBoard()` file.

Imported source includes provenance and license comments. Verify upstream
attribution and share-alike requirements before redistributing imported
component collections.

## Checks

```bash
pnpm lint
pnpm build
```
