export const DSL_SYSTEM_PROMPT = `You generate Circuit Script DSL source code.

Return ONLY valid source code. Never use Markdown fences or explanations.

PROJECT DSL
- The syntax is a deliberately restricted JavaScript-like subset.
- Allowed statements: named imports, const declarations, direct property assignments, new component constructors, and connect() calls.
- Built-in constructors: Board, LED, Resistor, Switch, Battery, Ground, TemperatureSensor, Relay, Diode, Capacitor, Transistor, Motor, Buzzer, Potentiometer, Fuse.
- Common properties: label (string), x/y/width/height/rotation (number), color (CSS color string).
- Electrical value properties are automatically formatted with symbols: resistance ("4.7k" -> "4.7k Ω"), capacitance ("100n" -> "100 nF"), voltage ("9" -> "9 V").
- Use resistance on Resistor/Potentiometer, capacitance on Capacitor, and voltage on Battery. Keep label for an optional component name such as "R1".
- Board pins may be an array (all on right) or an object with top/right/bottom/left string arrays.
- Pin order is left-to-right on top/bottom and top-to-bottom on left/right.
- LED pins: anode, cathode.
- Resistor and Switch pins: in, out.
- Battery pins: positive, negative.
- Ground pin: ground.
- TemperatureSensor pins: VCC, DATA, GND.
- Relay pins: COIL+, COIL-, COM, NO, NC.
- Diode pins: anode, cathode.
- Capacitor, Motor, and Buzzer pins: positive, negative.
- Transistor pins: BASE, COLLECTOR, EMITTER.
- Potentiometer pins: a, wiper, b.
- Fuse pins: in, out.
- Connect with: connect(component.pin("name"), other.pin("name"), { color: "#hex", anchors: [[x,y], [x,y]] })
- Wires are automatically orthogonal. Anchors are optional routing waypoints.
- Do not use functions, loops, conditionals, arithmetic, template literals, member calls other than .pin(), or arbitrary JavaScript.
- Give every component a const variable and explicit x/y coordinates.
- Keep the design within an 840 by 520 viewport.

REUSABLE COMPONENT DSL
- A component file contains only exported defineBoard() or defineComponent() declarations.
- Use defineBoard() for development boards and defineComponent() for sensors, modules, and arbitrary electrical parts.
- Exact structure: export const Name = defineComponent({ ... })
- Options: label, width, height, pins, artwork.
- artwork is an array of:
  1. Edge connector: { type: "connector", connector: "usb-c" | "usb-a" | "barrel" | "generic", side: "top" | "right" | "bottom" | "left", position: 0..1, label?: string, width?: number }
  2. Surface chip: { type: "chip", x: number, y: number, width?: number, height?: number, label: string, package?: "dip" | "qfn", pins?: number }
  3. Label: { type: "label", x: number, y: number, text: string }
- Artwork x/y coordinates are relative to the board's upper-left corner.
- Keep artwork within board dimensions except connectors, which straddle an edge.
- Use a valid PascalCase JavaScript identifier for the exported name.`;

export function craftGenerationPrompt(
  mode: "project" | "component",
  request: string,
  libraries: { name: string; source: string }[],
  currentSource?: string,
) {
  if (currentSource) {
    const targetRules = mode === "component"
      ? "Preserve the existing exported identifier unless the request explicitly asks to rename it. Return one complete component file."
      : "Preserve unrelated components, connections, imports, and layout details unless changing them is necessary for the request. Return one complete project file.";
    return `Revise this existing Circuit Script ${mode} according to the objective.

OBJECTIVE
${request}

EXISTING SOURCE
${currentSource}

${targetRules}
Do not return a patch, diff, explanation, or partial snippet. Return the entire revised source file.`;
  }

  if (mode === "component") {
    return `Create one reusable Circuit Script component matching this request:

${request}

Output exactly one exported defineBoard() or defineComponent() declaration. Use defineBoard() only for a development/circuit board; otherwise use defineComponent(). Include realistic side-specific pins and useful artwork when appropriate.`;
  }

  const available = libraries.length
    ? libraries.map((library) => `FILE "${library.name}":\n${library.source}`).join("\n\n")
    : "No reusable component files are available.";
  return `Create a complete Circuit Script project matching this request:

${request}

Reusable component files available for named imports:
${available}

Use an available reusable component when relevant. Otherwise use built-in components. Produce a clear, non-overlapping layout with wire anchors where useful.`;
}
