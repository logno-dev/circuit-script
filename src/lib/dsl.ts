import { parse } from "acorn";
import { parse as parseLoose } from "acorn-loose";

export type Point = [number, number];
export type ComponentKind =
  | "Board"
  | "LED"
  | "Resistor"
  | "Switch"
  | "Battery"
  | "Ground"
  | "TemperatureSensor"
  | "Relay"
  | "Diode"
  | "Capacitor"
  | "Transistor"
  | "Motor"
  | "Buzzer"
  | "Potentiometer"
  | "Fuse"
  | "Custom";
export type PinSide = "top" | "right" | "bottom" | "left";
export type PinLayout = string[] | Partial<Record<PinSide, string[]>>;
export type ComponentLibrary = { name: string; source: string };
export type BoardArtwork =
  | {
      type: "connector";
      connector?: "usb-c" | "usb-a" | "barrel" | "generic";
      side: PinSide;
      position: number;
      label?: string;
      width?: number;
    }
  | {
      type: "chip";
      x: number;
      y: number;
      width?: number;
      height?: number;
      label: string;
      package?: "dip" | "qfn";
      pins?: number;
    }
  | {
      type: "label";
      x: number;
      y: number;
      text: string;
    };
export type CircuitComponent = {
  id: string;
  variable?: string;
  kind: ComponentKind;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  color?: string;
  resistance?: string | number;
  capacitance?: string | number;
  voltage?: string | number;
  pins?: PinLayout;
  artwork?: BoardArtwork[];
};
export type PinRef = { componentId: string; pin: string };
export type Wire = {
  from: PinRef;
  to: PinRef;
  color: string;
  anchors: Point[];
  anchorRange?: [number, number];
  optionsRange?: [number, number];
  callRange: [number, number];
};
export type Circuit = { components: CircuitComponent[]; wires: Wire[] };
export type DslError = { line: number; message: string };

const kinds = new Set<ComponentKind>([
  "Board", "LED", "Resistor", "Switch", "Battery", "Ground",
  "TemperatureSensor", "Relay", "Diode", "Capacitor", "Transistor",
  "Motor", "Buzzer", "Potentiometer", "Fuse", "Custom",
]);
const editable = new Set([
  "label", "x", "y", "width", "height", "rotation", "color",
  "resistance", "capacitance", "voltage", "pins", "artwork",
]);

const defaults: Record<ComponentKind, Omit<CircuitComponent, "id" | "kind">> = {
  Board: { label: "BOARD", x: 100, y: 100, width: 220, height: 180, rotation: 0, pins: ["5V", "GND", "D9"] },
  LED: { label: "LED", x: 500, y: 100, width: 64, height: 64, rotation: 0, color: "#222222" },
  Resistor: { label: "1 kΩ", x: 380, y: 180, width: 110, height: 36, rotation: 0 },
  Switch: { label: "SWITCH", x: 450, y: 280, width: 90, height: 48, rotation: 0 },
  Battery: { label: "9V", x: 100, y: 360, width: 75, height: 90, rotation: 0 },
  Ground: { label: "GND", x: 550, y: 380, width: 50, height: 50, rotation: 0 },
  TemperatureSensor: {
    label: "TEMP SENSOR", x: 460, y: 100, width: 100, height: 75, rotation: 0,
    pins: { bottom: ["VCC", "DATA", "GND"] },
  },
  Relay: {
    label: "RELAY", x: 430, y: 220, width: 125, height: 86, rotation: 0,
    pins: { left: ["COIL+", "COIL-"], right: ["COM", "NO", "NC"] },
  },
  Diode: { label: "DIODE", x: 430, y: 150, width: 90, height: 40, rotation: 0 },
  Capacitor: { label: "CAPACITOR", x: 430, y: 150, width: 80, height: 50, rotation: 0 },
  Transistor: {
    label: "TRANSISTOR", x: 430, y: 150, width: 85, height: 80, rotation: 0,
    pins: { left: ["BASE"], right: ["COLLECTOR", "EMITTER"] },
  },
  Motor: { label: "MOTOR", x: 430, y: 150, width: 80, height: 70, rotation: 0 },
  Buzzer: { label: "BUZZER", x: 430, y: 150, width: 75, height: 65, rotation: 0 },
  Potentiometer: { label: "POT", x: 430, y: 150, width: 110, height: 55, rotation: 0 },
  Fuse: { label: "FUSE", x: 430, y: 150, width: 90, height: 40, rotation: 0 },
  Custom: {
    label: "COMPONENT", x: 430, y: 150, width: 110, height: 80, rotation: 0,
    pins: { left: ["IN"], right: ["OUT"] },
  },
};

// Acorn's AST is deliberately narrowed at runtime; unsupported JavaScript is rejected.
function runInterpreter(source: string, libraries: ComponentLibrary[], tolerant: boolean) {
  const parsedProgram = tolerant
    ? parseLoose(source, { ecmaVersion: "latest", sourceType: "module", locations: true })
    : parse(source, { ecmaVersion: "latest", sourceType: "module", locations: true });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const program: any = parsedProgram;
  const components: CircuitComponent[] = [];
  const wires: Wire[] = [];
  const errors: DslError[] = [];
  const scope = new Map<string, unknown>();
  const availableLibraries = new Map(libraries.map((library) => [library.name, library.source]));
  const importedComponents = new Map<string, Partial<CircuitComponent>>();

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const value = (node: any): unknown => {
    if (!node) return undefined;
    if (node.type === "Literal") return node.value;
    if (node.type === "Identifier") {
      if (!scope.has(node.name)) throw new Error(`Unknown name "${node.name}"`);
      return scope.get(node.name);
    }
    if (node.type === "ArrayExpression") return node.elements.map(value);
    if (node.type === "ObjectExpression") {
      return Object.fromEntries(node.properties.map(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (property: any) => {
          if (property.type !== "Property" || property.computed || property.kind !== "init") throw new Error("Only plain object properties are supported");
          return [property.key.name ?? property.key.value, value(property.value)];
        },
      ));
    }
    if (node.type === "UnaryExpression" && node.operator === "-" && typeof value(node.argument) === "number") {
      return -(value(node.argument) as number);
    }
    if (node.type === "NewExpression") {
      const constructorName = node.callee?.name as string;
      const definition = importedComponents.get(constructorName);
      const kind = (definition?.kind ?? constructorName) as ComponentKind;
      if (!kinds.has(kind)) throw new Error(`Unknown component "${constructorName}"`);
      const component: CircuitComponent = {
        id: `component-${components.length + 1}`,
        kind,
        ...structuredClone(defaults[kind]),
        ...structuredClone(definition ?? {}),
      };
      const options = node.arguments[0] ? value(node.arguments[0]) : undefined;
      if (options && typeof options === "object" && !Array.isArray(options)) {
        for (const [key, option] of Object.entries(options)) {
          if (editable.has(key)) Object.assign(component, { [key]: option });
        }
      }
      components.push(component);
      return component;
    }
    if (node.type === "CallExpression" && node.callee.type === "MemberExpression") {
      const component = value(node.callee.object) as CircuitComponent;
      const method = node.callee.property.name;
      if (!component?.id || method !== "pin") throw new Error("Only component.pin(name) method calls are supported");
      const pin = value(node.arguments[0]);
      if (typeof pin !== "string") throw new Error("Pin name must be a string");
      return { componentId: component.id, pin } satisfies PinRef;
    }
    if (node.type === "CallExpression" && node.callee.type === "Identifier" && node.callee.name === "connect") {
      const from = value(node.arguments[0]) as PinRef;
      const to = value(node.arguments[1]) as PinRef;
      const options = (node.arguments[2] ? value(node.arguments[2]) : {}) as { color?: string; anchors?: unknown };
      if (!from?.componentId || !to?.componentId) throw new Error("connect() requires two pin references");
      const anchors = validateWireAnchors(options.anchors);
      const optionsNode = node.arguments[2];
      const anchorsProperty = optionsNode?.type === "ObjectExpression"
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ? optionsNode.properties.find((property: any) => (property.key?.name ?? property.key?.value) === "anchors")
        : undefined;
      const anchorRange: [number, number] | undefined = anchorsProperty?.value
        ? [anchorsProperty.value.start, anchorsProperty.value.end]
        : undefined;
      const optionsRange: [number, number] | undefined = optionsNode
        ? [optionsNode.start, optionsNode.end]
        : undefined;
      wires.push({
        from,
        to,
        color: options.color ?? "#222222",
        anchors,
        anchorRange,
        optionsRange,
        callRange: [node.start, node.end],
      });
      return undefined;
    }
    throw new Error(`Unsupported expression: ${node.type}`);
  };

  for (const statement of program.body) {
    try {
    if (statement.type === "ImportDeclaration") {
      const libraryName = String(statement.source.value);
      const librarySource = availableLibraries.get(libraryName);
      if (!librarySource) throw new Error(`Component file "${libraryName}" was not found`);
      const definitions = parseComponentFile(librarySource);
      for (const specifier of statement.specifiers) {
        if (specifier.type !== "ImportSpecifier") throw new Error("Use named imports for component files");
        const importedName = specifier.imported.name ?? specifier.imported.value;
        const definition = definitions.get(importedName);
        if (!definition) throw new Error(`"${importedName}" is not exported by "${libraryName}"`);
        importedComponents.set(specifier.local.name, definition);
      }
      continue;
    }
    if (statement.type === "VariableDeclaration") {
      for (const declaration of statement.declarations) {
        if (declaration.id.type !== "Identifier" || !declaration.init) throw new Error("Invalid variable declaration");
        const initialValue = value(declaration.init);
        if (initialValue && typeof initialValue === "object" && "id" in initialValue) {
          (initialValue as CircuitComponent).variable = declaration.id.name;
        }
        scope.set(declaration.id.name, initialValue);
      }
      continue;
    }
    if (statement.type === "ExpressionStatement") {
      const expression = statement.expression;
      if (expression.type === "AssignmentExpression" && expression.operator === "=" && expression.left.type === "MemberExpression") {
        const target = value(expression.left.object) as CircuitComponent;
        const property = expression.left.property.type === "Identifier" ? expression.left.property.name : String(value(expression.left.property));
        if (!target?.id || !editable.has(property)) throw new Error(`Property "${property}" cannot be set`);
        Object.assign(target, { [property]: value(expression.right) });
      } else {
        value(expression);
      }
      continue;
    }
    throw new Error(`Unsupported statement: ${statement.type}`);
    } catch (error) {
      if (!tolerant) throw error;
      errors.push({
        line: statement.loc?.start.line ?? 1,
        message: error instanceof Error ? error.message : "Invalid DSL statement",
      });
    }
  }
  return { circuit: { components, wires } satisfies Circuit, errors };
}

export function interpret(source: string, libraries: ComponentLibrary[] = []): Circuit {
  return runInterpreter(source, libraries, false).circuit;
}

export function interpretProgressive(source: string, libraries: ComponentLibrary[] = []) {
  return runInterpreter(source, libraries, true);
}

function validateWireAnchors(value: unknown): Point[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error("Wire anchors must be an array of [x, y] points");
  return value.map((point) => {
    if (
      !Array.isArray(point)
      || point.length !== 2
      || typeof point[0] !== "number"
      || !Number.isFinite(point[0])
      || typeof point[1] !== "number"
      || !Number.isFinite(point[1])
    ) {
      throw new Error("Each wire anchor must be a complete [x, y] point");
    }
    return [point[0], point[1]] satisfies Point;
  });
}

export function formatResistance(value: string | number) {
  return formatScaledValue(value, "Ω", { r: "", k: "k", m: "M", g: "G", t: "T" }, true);
}

export function formatCapacitance(value: string | number) {
  return formatScaledValue(value, "F", { p: "p", n: "n", u: "µ", m: "m", k: "k" }, false, true);
}

export function formatVoltage(value: string | number) {
  return formatScaledValue(value, "V", { u: "µ", m: "m", k: "k" }, false, true);
}

function formatScaledValue(
  value: string | number,
  unit: string,
  prefixes: Record<string, string>,
  embeddedDecimal = false,
  prefixWithUnit = false,
) {
  if (typeof value === "number") return `${value} ${unit}`;
  const stripped = value.trim()
    .replaceAll("µ", "u")
    .replace(new RegExp(`\\s*(?:${unit}|ohms?|farads?|volts?)\\s*$`, "i"), "")
    .trim();
  if (embeddedDecimal) {
    const embedded = stripped.match(/^(\d+)([rRkKmMgGtT])(\d+)$/);
    if (embedded) {
      const prefix = prefixes[embedded[2].toLowerCase()];
      if (prefix !== undefined) return `${embedded[1]}.${embedded[3]}${prefix} ${unit}`;
    }
  }
  const match = stripped.match(/^(\d+(?:\.\d+)?)\s*([a-zA-Z]?)$/);
  if (!match) return `${stripped || value} ${unit}`;
  if (!match[2]) return `${match[1]} ${unit}`;
  const prefix = prefixes[match[2].toLowerCase()];
  if (prefix === undefined) return `${stripped} ${unit}`;
  return prefixWithUnit ? `${match[1]} ${prefix}${unit}` : `${match[1]}${prefix} ${unit}`;
}

export function pinPosition(component: CircuitComponent, pin: string): Point {
  if (component.kind === "Board" || component.kind === "Custom" || (component.pins && !Array.isArray(component.pins))) {
    const located = boardPins(component).find((item) => item.pin === pin) ?? { pin, side: "right" as PinSide, index: 0, count: 1 };
    const horizontalPosition = component.x + ((located.index + 1) * component.width) / (located.count + 1);
    const verticalPosition = component.y + ((located.index + 1) * component.height) / (located.count + 1);
    if (located.side === "top") return [horizontalPosition, component.y];
    if (located.side === "bottom") return [horizontalPosition, component.y + component.height];
    if (located.side === "left") return [component.x, verticalPosition];
    return [component.x + component.width, verticalPosition];
  }
  if (component.kind === "LED") return pin === "anode" ? [component.x, component.y + 32] : [component.x + 64, component.y + 32];
  if (component.kind === "Resistor" || component.kind === "Switch") {
    return pin === "in" ? [component.x, component.y + component.height / 2] : [component.x + component.width, component.y + component.height / 2];
  }
  if (component.kind === "Diode") return pin === "anode" ? [component.x, component.y + component.height / 2] : [component.x + component.width, component.y + component.height / 2];
  if (component.kind === "Capacitor" || component.kind === "Motor" || component.kind === "Buzzer") {
    return pin === "positive" ? [component.x, component.y + component.height / 2] : [component.x + component.width, component.y + component.height / 2];
  }
  if (component.kind === "Potentiometer") {
    if (pin === "a") return [component.x, component.y + component.height / 2];
    if (pin === "b") return [component.x + component.width, component.y + component.height / 2];
    return [component.x + component.width / 2, component.y];
  }
  if (component.kind === "Fuse") return pin === "in" ? [component.x, component.y + component.height / 2] : [component.x + component.width, component.y + component.height / 2];
  if (component.kind === "Battery") return pin === "positive" ? [component.x + 20, component.y] : [component.x + 55, component.y];
  return [component.x + component.width / 2, component.y];
}

type Axis = "horizontal" | "vertical";
type PinDirection = "top" | "right" | "bottom" | "left";

function pinDirection(component: CircuitComponent, pin: string): PinDirection {
  if (component.kind === "Board" || component.kind === "Custom" || (component.pins && !Array.isArray(component.pins))) {
    return boardPins(component).find((item) => item.pin === pin)?.side ?? "right";
  }
  if (component.kind === "Battery" || component.kind === "Ground") return "top";
  if (component.kind === "Potentiometer" && pin === "wiper") return "top";
  return pin === "in" || pin === "anode" || pin === "positive" || pin === "a" || pin === "BASE"
    ? "left"
    : "right";
}

function pinAxis(component: CircuitComponent, pin: string): Axis {
  const direction = pinDirection(component, pin);
  return direction === "top" || direction === "bottom" ? "vertical" : "horizontal";
}

function pinLead(component: CircuitComponent, pin: string, distance = 16): Point {
  const [x, y] = pinPosition(component, pin);
  switch (pinDirection(component, pin)) {
    case "top": return [x, y - distance];
    case "right": return [x + distance, y];
    case "bottom": return [x, y + distance];
    case "left": return [x - distance, y];
  }
}

/**
 * Converts connection waypoints into a Manhattan path. Anchors remain user
 * controlled waypoints; any diagonal gap around them receives an automatic elbow.
 */
export function orthogonalRoute(
  from: CircuitComponent,
  fromPin: string,
  to: CircuitComponent,
  toPin: string,
  anchors: Point[],
): Point[] {
  const start = pinPosition(from, fromPin);
  const end = pinPosition(to, toPin);
  const startLead = pinLead(from, fromPin);
  const endLead = pinLead(to, toPin);

  if (!anchors.length) {
    const startAxis = pinAxis(from, fromPin);
    const endAxis = pinAxis(to, toPin);
    if (startLead[0] === endLead[0] || startLead[1] === endLead[1]) {
      return simplifyRoute([start, startLead, endLead, end], [1, 2]);
    }
    if (startAxis === "horizontal" && endAxis === "horizontal") {
      const middleX = (startLead[0] + endLead[0]) / 2;
      const points: Point[] = [start, startLead, [middleX, startLead[1]], [middleX, endLead[1]], endLead, end];
      return simplifyRoute(points, [1, points.length - 2]);
    }
    if (startAxis === "vertical" && endAxis === "vertical") {
      const middleY = (startLead[1] + endLead[1]) / 2;
      const points: Point[] = [start, startLead, [startLead[0], middleY], [endLead[0], middleY], endLead, end];
      return simplifyRoute(points, [1, points.length - 2]);
    }
    const corner: Point = startAxis === "horizontal"
      ? [endLead[0], startLead[1]]
      : [startLead[0], endLead[1]];
    const points = [start, startLead, corner, endLead, end];
    return simplifyRoute(points, [1, points.length - 2]);
  }

  const waypoints = [startLead, ...anchors, endLead];
  const routed: Point[] = [start];
  routed.push(startLead);
  for (let index = 0; index < waypoints.length - 1; index++) {
    const current = waypoints[index];
    const next = waypoints[index + 1];
    if (current[0] !== next[0] && current[1] !== next[1]) {
      let elbow: Point;
      if (index === 0) {
        elbow = pinAxis(from, fromPin) === "horizontal"
          ? [next[0], current[1]]
          : [current[0], next[1]];
      } else if (index === waypoints.length - 2) {
        elbow = pinAxis(to, toPin) === "horizontal"
          ? [current[0], next[1]]
          : [next[0], current[1]];
      } else {
        elbow = [next[0], current[1]];
      }
      routed.push(elbow);
    }
    routed.push(next);
  }
  routed.push(end);
  return simplifyRoute(routed, [1, routed.length - 2]);
}

function simplifyRoute(points: Point[], preserveIndices: number[] = []) {
  return points.filter((point, index, all) => {
    const previous = all[index - 1];
    const next = all[index + 1];
    if (previous && point[0] === previous[0] && point[1] === previous[1]) return false;
    if (preserveIndices.includes(index)) return true;
    if (!previous || !next) return true;
    const horizontallyCollinear = previous[1] === point[1] && point[1] === next[1];
    const verticallyCollinear = previous[0] === point[0] && point[0] === next[0];
    return !horizontallyCollinear && !verticallyCollinear;
  });
}

export function setComponentPosition(source: string, component: CircuitComponent, x: number, y: number) {
  if (!component.variable) return source;
  let updated = setNumericProperty(source, component.variable, "x", Math.round(x));
  updated = setNumericProperty(updated, component.variable, "y", Math.round(y));
  return updated;
}

function setNumericProperty(source: string, variable: string, property: "x" | "y", value: number) {
  const escaped = variable.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(
    `(^[\\t ]*${escaped}\\.${property}[\\t ]*=[\\t ]*)-?\\d+(?:\\.\\d+)?`,
    "m",
  );
  if (pattern.test(source)) return source.replace(pattern, `$1${value}`);
  return `${source.trimEnd()}\n${variable}.${property} = ${value}\n`;
}

export function setWireAnchor(source: string, wire: Wire, anchorIndex: number, point: Point) {
  if (!wire.anchorRange) return source;
  const anchors = wire.anchors.map((anchor, index) => index === anchorIndex
    ? [Math.round(point[0]), Math.round(point[1])] satisfies Point
    : anchor);
  const [start, end] = wire.anchorRange;
  return `${source.slice(0, start)}${JSON.stringify(anchors)}${source.slice(end)}`;
}

export function addWireAnchor(source: string, wire: Wire, anchorIndex: number, point: Point) {
  const anchors = [...wire.anchors];
  anchors.splice(anchorIndex, 0, [Math.round(point[0]), Math.round(point[1])]);
  const serialized = JSON.stringify(anchors);
  if (wire.anchorRange) {
    const [start, end] = wire.anchorRange;
    return `${source.slice(0, start)}${serialized}${source.slice(end)}`;
  }
  if (wire.optionsRange && source[wire.optionsRange[0]] === "{") {
    const [start, end] = wire.optionsRange;
    const body = source.slice(start + 1, end - 1).trim();
    const insertion = `${body ? ", " : ""}anchors: ${serialized}`;
    return `${source.slice(0, end - 1)}${insertion}${source.slice(end - 1)}`;
  }
  if (!wire.optionsRange) {
    const insertAt = wire.callRange[1] - 1;
    return `${source.slice(0, insertAt)}, { anchors: ${serialized} }${source.slice(insertAt)}`;
  }
  return source;
}

export function projectPointToWire(
  from: CircuitComponent,
  fromPin: string,
  to: CircuitComponent,
  toPin: string,
  anchors: Point[],
  pointer: Point,
) {
  const route = orthogonalRoute(from, fromPin, to, toPin, anchors);
  const closest = closestPointOnRoute(route, pointer);
  const anchorDistances = anchors.map((anchor) => distanceAlongRoute(route, anchor));
  return {
    point: [Math.round(closest.point[0]), Math.round(closest.point[1])] satisfies Point,
    anchorIndex: anchorDistances.filter((distance) => distance <= closest.distance).length,
  };
}

function closestPointOnRoute(route: Point[], pointer: Point) {
  let best = { point: route[0], distance: 0, squaredDistance: Number.POSITIVE_INFINITY };
  let traveled = 0;
  for (let index = 0; index < route.length - 1; index++) {
    const start = route[index];
    const end = route[index + 1];
    const horizontal = start[1] === end[1];
    const point: Point = horizontal
      ? [Math.max(Math.min(pointer[0], Math.max(start[0], end[0])), Math.min(start[0], end[0])), start[1]]
      : [start[0], Math.max(Math.min(pointer[1], Math.max(start[1], end[1])), Math.min(start[1], end[1]))];
    const squaredDistance = (pointer[0] - point[0]) ** 2 + (pointer[1] - point[1]) ** 2;
    if (squaredDistance < best.squaredDistance) {
      best = {
        point,
        distance: traveled + Math.abs(point[0] - start[0]) + Math.abs(point[1] - start[1]),
        squaredDistance,
      };
    }
    traveled += Math.abs(end[0] - start[0]) + Math.abs(end[1] - start[1]);
  }
  return best;
}

function distanceAlongRoute(route: Point[], point: Point) {
  let traveled = 0;
  for (let index = 0; index < route.length - 1; index++) {
    const start = route[index];
    const end = route[index + 1];
    const onHorizontal = start[1] === end[1] && point[1] === start[1] && between(point[0], start[0], end[0]);
    const onVertical = start[0] === end[0] && point[0] === start[0] && between(point[1], start[1], end[1]);
    if (onHorizontal || onVertical) {
      return traveled + Math.abs(point[0] - start[0]) + Math.abs(point[1] - start[1]);
    }
    traveled += Math.abs(end[0] - start[0]) + Math.abs(end[1] - start[1]);
  }
  return traveled;
}

function between(value: number, start: number, end: number) {
  return value >= Math.min(start, end) && value <= Math.max(start, end);
}

export function boardPins(component: CircuitComponent) {
  const pins = component.pins ?? ["5V", "GND", "D9"];
  const layout: Partial<Record<PinSide, string[]>> = Array.isArray(pins) ? { right: pins } : pins;
  const sides: PinSide[] = ["top", "right", "bottom", "left"];
  return sides.flatMap((side) => {
    const sidePins = layout[side] ?? [];
    return sidePins.map((pin, index) => ({ pin, side, index, count: sidePins.length }));
  });
}

function parseComponentFile(source: string) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const program = parse(source, { ecmaVersion: "latest", sourceType: "module" }) as any;
  const definitions = new Map<string, Partial<CircuitComponent>>();

  for (const statement of program.body) {
    if (statement.type !== "ExportNamedDeclaration" || statement.declaration?.type !== "VariableDeclaration") {
      throw new Error("Component files may only contain exported component definitions");
    }
    for (const declaration of statement.declaration.declarations) {
      const call = declaration.init;
      const factory = call?.callee?.name;
      if (declaration.id.type !== "Identifier" || call?.type !== "CallExpression" || (factory !== "defineBoard" && factory !== "defineComponent")) {
        throw new Error("Use defineBoard({ ... }) or defineComponent({ ... })");
      }
      const options = literalValue(call.arguments[0]);
      if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error(`${factory}() requires an options object`);
      definitions.set(declaration.id.name, {
        kind: factory === "defineBoard" ? "Board" : "Custom",
        ...(options as Partial<CircuitComponent>),
      });
    }
  }
  return definitions;
}

export function validateComponentSource(source: string) {
  const definitions = parseComponentFile(source);
  if (!definitions.size) throw new Error("Component file must export at least one component definition");
  return [...definitions.keys()];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function literalValue(node: any): unknown {
  if (!node) return undefined;
  if (node.type === "Literal") return node.value;
  if (node.type === "ArrayExpression") return node.elements.map(literalValue);
  if (node.type === "ObjectExpression") {
    return Object.fromEntries(node.properties.map(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (property: any) => [property.key.name ?? property.key.value, literalValue(property.value)],
    ));
  }
  if (node.type === "UnaryExpression" && node.operator === "-") return -(literalValue(node.argument) as number);
  throw new Error(`Unsupported value in component file: ${node.type}`);
}
