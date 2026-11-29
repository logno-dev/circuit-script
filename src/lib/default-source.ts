export const DEFAULT_SOURCE = `// Welcome to Circuit Script
const board = new Board()
board.label = "CONTROL BOARD"
board.x = 110
board.y = 155
board.width = 230
board.height = 190
board.pins = {
  top: ["A0", "A1"],
  right: ["D9", "D10"],
  bottom: ["GND"],
  left: ["5V", "3V3"]
}

const led = new LED()
led.label = "STATUS"
led.x = 640
led.y = 145
led.color = "#e44732"

const resistor = new Resistor()
resistor.label = "220 Ω"
resistor.x = 460
resistor.y = 175
resistor.rotation = 0

connect(board.pin("D9"), resistor.pin("in"), {
  color: "#e44732",
  anchors: [[380, 210], [380, 175]]
})

connect(resistor.pin("out"), led.pin("anode"), {
  color: "#e44732"
})

connect(led.pin("cathode"), board.pin("GND"), {
  color: "#222222",
  anchors: [[690, 350], [380, 350], [380, 290]]
})`;
