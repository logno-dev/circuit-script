export type ImportedBoard = {
  name: string;
  symbol: string;
  width: number;
  height: number;
  pins: { top?: string[]; right?: string[]; bottom?: string[]; left?: string[] };
  artwork?: Array<Record<string, string | number>>;
  sourceUrl: string;
  license: string;
};

export const BOARD_CATALOG = [
  { id: "raspberry-pi-1-b+", name: "Raspberry Pi 1 Model B+", provider: "Pinout.xyz", description: "40-pin J8 GPIO header" },
  { id: "raspberry-pi-4", name: "Raspberry Pi 4 Model B", provider: "Pinout.xyz", description: "40-pin J8 GPIO header" },
  { id: "raspberry-pi-5", name: "Raspberry Pi 5", provider: "Pinout.xyz", description: "40-pin J8 GPIO header" },
] as const;

type PinoutBoard = {
  name: string;
  headers: Array<{
    pins: Array<{ chip: string; signal: string }>;
  }>;
};

export function importPinoutBoard(id: string, data: PinoutBoard): ImportedBoard {
  const item = BOARD_CATALOG.find((board) => board.id === id);
  if (!item) throw new Error("Unknown board catalog entry");
  const pins = data.headers[0]?.pins;
  if (!pins?.length) throw new Error("Pinout data does not contain a header");
  const labels = pins.map((pin, index) => {
    const physical = index + 1;
    const signal = pin.chip === "common"
      ? pin.signal.replace("+", "").replace("ground", "GND").toUpperCase()
      : `GPIO${pin.signal}`;
    return `${signal} (${physical})`;
  });
  return {
    name: data.name,
    symbol: pascalCase(id),
    width: 260,
    height: 180,
    pins: {
      left: labels.filter((_, index) => index % 2 === 0),
      right: labels.filter((_, index) => index % 2 === 1),
    },
    artwork: [
      { type: "connector", connector: id === "raspberry-pi-1-b+" ? "generic" : "usb-c", side: "bottom", position: 0.18, label: "POWER" },
      { type: "connector", connector: "generic", side: "right", position: 0.72, label: "USB" },
      { type: "connector", connector: "generic", side: "top", position: 0.72, label: "HDMI" },
      { type: "chip", x: 91, y: 58, width: 76, height: 54, label: id === "raspberry-pi-5" ? "BCM2712" : "BROADCOM", package: "qfn" },
      { type: "label", x: 91, y: 145, text: data.name.toUpperCase() },
    ],
    sourceUrl: `https://github.com/pinout-xyz/pinout-2024/blob/main/boards/${id}.json`,
    license: "Pinout.xyz data · CC BY-SA 4.0",
  };
}

export function importFritzingPart(xml: string, fileName: string): ImportedBoard {
  const title = decodeXml(xml.match(/<title>([\s\S]*?)<\/title>/i)?.[1]?.trim() || fileName.replace(/\.fzp$/i, ""));
  const connectors = [...xml.matchAll(/<connector\b[^>]*\bname="([^"]+)"[^>]*>/gi)]
    .map((match, index) => `${decodeXml(match[1]).trim() || `PIN${index + 1}`} (${index + 1})`);
  if (!connectors.length) throw new Error("The Fritzing part does not define any connectors");
  const split = Math.ceil(connectors.length / 2);
  return {
    name: title,
    symbol: pascalCase(title),
    width: connectors.length > 24 ? 260 : 210,
    height: Math.max(130, Math.min(300, 70 + split * 10)),
    pins: { left: connectors.slice(0, split), right: connectors.slice(split) },
    artwork: [{ type: "label", x: 18, y: 38, text: title.toUpperCase().slice(0, 32) }],
    sourceUrl: `Imported from ${fileName}`,
    license: "Source-defined Fritzing license; verify attribution before redistribution",
  };
}

export function compileImportedBoard(board: ImportedBoard) {
  const comment = `// Imported from ${board.sourceUrl}\n// ${board.license}`;
  return `${comment}
export const ${board.symbol} = defineBoard({
  label: ${JSON.stringify(board.name.toUpperCase())},
  width: ${board.width},
  height: ${board.height},
  pins: ${JSON.stringify(board.pins, null, 2)},
  artwork: ${JSON.stringify(board.artwork ?? [], null, 2)}
})
`;
}

export function boardFileName(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
}

function pascalCase(value: string) {
  const symbol = value.split(/[^a-zA-Z0-9]+/).filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1)).join("");
  return /^\d/.test(symbol) ? `Board${symbol}` : symbol || "ImportedBoard";
}

function decodeXml(value: string) {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}
