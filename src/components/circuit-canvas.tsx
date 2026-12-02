"use client";

import { forwardRef, PointerEvent as ReactPointerEvent, useCallback, useEffect, useId, useImperativeHandle, useMemo, useRef, useState, WheelEvent as ReactWheelEvent } from "react";
import { BoardArtwork, boardPins, Circuit, CircuitComponent, formatCapacitance, formatResistance, formatVoltage, orthogonalRoute, pinPosition, PinSide, Point, projectPointToWire } from "@/lib/dsl";

type Drag =
  | { type: "component"; id: string; offset: Point }
  | { type: "anchor"; wireIndex: number; anchorIndex: number; offset: Point }
  | { type: "pan"; lastClient: Point };

const DEFAULT_VIEW = { x: 0, y: 0, width: 840, height: 520 };

export type CircuitCanvasHandle = {
  fitToView: () => void;
};

export const CircuitCanvas = forwardRef<CircuitCanvasHandle, {
  circuit: Circuit;
  error?: string;
  interactive?: boolean;
  onMoveComponent: (id: string, x: number, y: number) => void;
  onMoveAnchor: (wireIndex: number, anchorIndex: number, point: Point) => void;
  onAddAnchor: (wireIndex: number, anchorIndex: number, point: Point) => void;
}>(function CircuitCanvas({
  circuit,
  error,
  interactive = true,
  onMoveComponent,
  onMoveAnchor,
  onAddAnchor,
}, ref) {
  const byId = useMemo(
    () => new Map(circuit.components.map((component) => [component.id, component])),
    [circuit.components],
  );
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  const autoFitted = useRef(false);
  const [view, setView] = useState(DEFAULT_VIEW);
  const [panning, setPanning] = useState(false);
  const occlusionClipId = `wire-occlusion-${useId().replace(/:/g, "")}`;
  const solidComponents = circuit.components.filter((component) =>
    ["Board", "Custom", "TemperatureSensor", "Relay"].includes(component.kind),
  );

  function canvasPoint(event: { clientX: number; clientY: number }): Point {
    const svg = svgRef.current;
    if (!svg) return [0, 0];
    const point = svg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const transformed = point.matrixTransform(svg.getScreenCTM()?.inverse());
    return [transformed.x, transformed.y];
  }

  function beginComponentDrag(event: ReactPointerEvent<SVGGElement>, component: CircuitComponent) {
    const point = canvasPoint(event);
    drag.current = {
      type: "component",
      id: component.id,
      offset: [point[0] - component.x, point[1] - component.y],
    };
    svgRef.current?.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  function beginAnchorDrag(event: ReactPointerEvent<SVGCircleElement>, wireIndex: number, anchorIndex: number, anchor: Point) {
    const point = canvasPoint(event);
    drag.current = {
      type: "anchor",
      wireIndex,
      anchorIndex,
      offset: [point[0] - anchor[0], point[1] - anchor[1]],
    };
    svgRef.current?.setPointerCapture(event.pointerId);
    event.stopPropagation();
    event.preventDefault();
  }

  function beginPan(event: ReactPointerEvent<SVGRectElement>) {
    if (event.button !== 0) return;
    drag.current = { type: "pan", lastClient: [event.clientX, event.clientY] };
    setPanning(true);
    svgRef.current?.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  function continueDrag(event: ReactPointerEvent<SVGSVGElement>) {
    if (!drag.current) return;
    if (drag.current.type === "pan") {
      const svg = svgRef.current;
      const matrix = svg?.getScreenCTM();
      if (!matrix) return;
      const deltaX = event.clientX - drag.current.lastClient[0];
      const deltaY = event.clientY - drag.current.lastClient[1];
      drag.current.lastClient = [event.clientX, event.clientY];
      setView((current) => ({
        ...current,
        x: current.x - deltaX / matrix.a,
        y: current.y - deltaY / matrix.d,
      }));
      return;
    }
    const point = canvasPoint(event);
    const position: Point = [
      point[0] - drag.current.offset[0],
      point[1] - drag.current.offset[1],
    ];
    if (drag.current.type === "component") {
      onMoveComponent(drag.current.id, position[0], position[1]);
    } else {
      onMoveAnchor(drag.current.wireIndex, drag.current.anchorIndex, position);
    }
  }

  function endDrag(event: ReactPointerEvent<SVGSVGElement>) {
    drag.current = null;
    setPanning(false);
    if (svgRef.current?.hasPointerCapture(event.pointerId)) svgRef.current.releasePointerCapture(event.pointerId);
  }

  function zoomAt(factor: number, focus?: Point) {
    setView((current) => {
      const targetWidth = Math.max(210, Math.min(3360, current.width * factor));
      const appliedFactor = targetWidth / current.width;
      const targetHeight = current.height * appliedFactor;
      const point = focus ?? [current.x + current.width / 2, current.y + current.height / 2];
      return {
        x: point[0] - (point[0] - current.x) * appliedFactor,
        y: point[1] - (point[1] - current.y) * appliedFactor,
        width: targetWidth,
        height: targetHeight,
      };
    });
  }

  function handleWheel(event: ReactWheelEvent<SVGSVGElement>) {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    zoomAt(Math.exp(event.deltaY * 0.002), canvasPoint(event));
  }

  const fitToView = useCallback(() => {
    if (!circuit.components.length) {
      setView(DEFAULT_VIEW);
      return;
    }

    const points: Point[] = circuit.components.flatMap((component) => [
      [component.x, component.y],
      [component.x + component.width, component.y + component.height],
    ]);
    for (const wire of circuit.wires) {
      const from = byId.get(wire.from.componentId);
      const to = byId.get(wire.to.componentId);
      if (from && to) points.push(...orthogonalRoute(from, wire.from.pin, to, wire.to.pin, wire.anchors));
    }

    const xs = points.map((point) => point[0]);
    const ys = points.map((point) => point[1]);
    const padding = 55;
    const minX = Math.min(...xs) - padding;
    const maxX = Math.max(...xs) + padding;
    const minY = Math.min(...ys) - padding;
    const maxY = Math.max(...ys) + padding;
    let width = Math.max(120, maxX - minX);
    let height = Math.max(100, maxY - minY);
    const svg = svgRef.current;
    const aspect = svg?.clientWidth && svg.clientHeight
      ? svg.clientWidth / svg.clientHeight
      : DEFAULT_VIEW.width / DEFAULT_VIEW.height;
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;

    if (width / height > aspect) height = width / aspect;
    else width = height * aspect;
    setView({
      x: centerX - width / 2,
      y: centerY - height / 2,
      width,
      height,
    });
  }, [byId, circuit.components, circuit.wires]);

  useImperativeHandle(ref, () => ({ fitToView }));

  useEffect(() => {
    if (autoFitted.current || !circuit.components.length) return;
    autoFitted.current = true;
    const frame = requestAnimationFrame(fitToView);
    return () => cancelAnimationFrame(frame);
  }, [circuit.components.length, fitToView]);

  const zoomPercent = Math.round((DEFAULT_VIEW.width / view.width) * 100);

  return (
    <div className={`canvas-wrap ${panning ? "is-panning" : ""}`}>
      <div className="canvas-grid" />
      <svg
        ref={svgRef}
        className="circuit-canvas"
        viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`}
        role="img"
        aria-label="Interactive circuit layout"
        onPointerMove={continueDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onWheel={handleWheel}
      >
        <defs>
          <pattern id="dots" width="20" height="20" patternUnits="userSpaceOnUse">
            <circle cx="1" cy="1" r="1" fill="#d9d9d4" />
          </pattern>
          <clipPath id={occlusionClipId}>
            {solidComponents.map((component) => (
              <rect
                key={component.id}
                x={component.x + 1}
                y={component.y + 1}
                width={Math.max(0, component.width - 2)}
                height={Math.max(0, component.height - 2)}
                rx="4"
              />
            ))}
          </clipPath>
        </defs>
        <rect
          className="canvas-background"
          x="-10000"
          y="-10000"
          width="20000"
          height="20000"
          fill="url(#dots)"
          onPointerDown={beginPan}
        />
        <g className="wires">
          {circuit.wires.map((wire, index) => {
            const fromComponent = byId.get(wire.from.componentId);
            const toComponent = byId.get(wire.to.componentId);
            if (!fromComponent || !toComponent) return null;
            const points = orthogonalRoute(
              fromComponent,
              wire.from.pin,
              toComponent,
              wire.to.pin,
              wire.anchors,
            );
            return (
              <g key={index}>
                <polyline points={points.map((point) => point.join(",")).join(" ")} fill="none" stroke="white" strokeWidth="7" strokeLinejoin="round" />
                <polyline points={points.map((point) => point.join(",")).join(" ")} fill="none" stroke={wire.color} strokeWidth="3" strokeLinejoin="round" />
                {interactive && (
                  <polyline
                    className="wire-hit-path"
                    points={points.map((point) => point.join(",")).join(" ")}
                    fill="none"
                    stroke="transparent"
                    strokeWidth="14"
                    onDoubleClick={(event) => {
                      const projected = projectPointToWire(
                        fromComponent,
                        wire.from.pin,
                        toComponent,
                        wire.to.pin,
                        wire.anchors,
                        canvasPoint(event),
                      );
                      onAddAnchor(index, projected.anchorIndex, projected.point);
                      event.stopPropagation();
                      event.preventDefault();
                    }}
                  >
                    <title>Double-click to add a wire anchor</title>
                  </polyline>
                )}
                {wire.anchors.map((point, anchorIndex) => (
                  <circle
                    key={anchorIndex}
                    className={interactive ? "wire-anchor" : ""}
                    cx={point[0]}
                    cy={point[1]}
                    r="6"
                    fill="white"
                    stroke={wire.color}
                    strokeWidth="2"
                    onPointerDown={interactive ? (event) => beginAnchorDrag(event, index, anchorIndex, point) : undefined}
                  />
                ))}
              </g>
            );
          })}
        </g>
        {circuit.components.map((component) => (
          <ComponentDrawing
            key={component.id}
            component={component}
            onPointerDown={interactive ? (event) => beginComponentDrag(event, component) : undefined}
          />
        ))}
        {solidComponents.length > 0 && (
          <g className="occluded-wires" clipPath={`url(#${occlusionClipId})`} pointerEvents="none">
            {circuit.wires.map((wire, index) => {
              const fromComponent = byId.get(wire.from.componentId);
              const toComponent = byId.get(wire.to.componentId);
              if (!fromComponent || !toComponent) return null;
              const points = orthogonalRoute(fromComponent, wire.from.pin, toComponent, wire.to.pin, wire.anchors);
              return (
                <polyline
                  key={index}
                  points={points.map((point) => point.join(",")).join(" ")}
                  fill="none"
                  stroke={wire.color}
                  strokeWidth="2"
                  strokeDasharray="5 5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity=".32"
                />
              );
            })}
          </g>
        )}
      </svg>
      <div className="zoom-control">
        <button onClick={() => zoomAt(1.2)} title="Zoom out">−</button>
        <span>{zoomPercent}%</span>
        <button onClick={() => zoomAt(1 / 1.2)} title="Zoom in">+</button>
      </div>
      {error && <div className="canvas-error"><b>DSL error</b><span>{error}</span></div>}
    </div>
  );
});

function ComponentDrawing({
  component: c,
  onPointerDown,
}: {
  component: CircuitComponent;
  onPointerDown?: (event: ReactPointerEvent<SVGGElement>) => void;
}) {
  const common = { stroke: "#20211f", strokeWidth: 2, fill: "#fff" };
  const interaction = { className: onPointerDown ? "draggable-component" : "preview-component", onPointerDown };
  const hitbox = (
    <rect
      className="component-hitbox"
      x={c.x - 12}
      y={c.y - 22}
      width={c.width + 24}
      height={c.height + 44}
      fill="transparent"
      stroke="none"
      pointerEvents="all"
    />
  );
  if (c.kind === "Board") return (
    <g {...interaction}>
      {hitbox}
      <rect x={c.x} y={c.y} width={c.width} height={c.height} rx="5" {...common} />
      <text x={c.x + 14} y={c.y - 12} className="component-label">{c.label}</text>
      {boardPins(c).map(({ pin, side }) => <BoardPin key={`${side}-${pin}`} component={c} pin={pin} side={side} />)}
      {c.artwork?.map((item, index) => <BoardArtworkDrawing key={index} board={c} item={item} />)}
    </g>
  );
  if (c.kind === "LED") return (
    <g {...interaction}>
      {hitbox}
      <text x={c.x + 32} y={c.y - 12} textAnchor="middle" className="component-label">{c.label}</text>
      <line x1={c.x} y1={c.y + 32} x2={c.x + 14} y2={c.y + 32} stroke="#20211f" strokeWidth="2" />
      <line x1={c.x + 50} y1={c.y + 32} x2={c.x + 64} y2={c.y + 32} stroke="#20211f" strokeWidth="2" />
      <circle cx={c.x + 32} cy={c.y + 32} r="18" fill="#fff" stroke={c.color ?? "#20211f"} strokeWidth="3" />
      <path d={`M${c.x + 22} ${c.y + 22}l20 20m0-20l-20 20m25-29l9-9m-4 14l9-9`} fill="none" stroke="#20211f" strokeWidth="1.7" />
      <circle cx={c.x} cy={c.y + 32} r="4" fill="#fff" stroke="#20211f" />
      <circle cx={c.x + 64} cy={c.y + 32} r="4" fill="#fff" stroke="#20211f" />
    </g>
  );
  if (c.kind === "Resistor") return (
    <g {...interaction}>
      {hitbox}
      <text x={c.x + c.width / 2} y={c.y - 9} textAnchor="middle" className="component-label">
        {valueCaption(c, c.resistance === undefined ? undefined : formatResistance(c.resistance), ["RESISTOR", "1 kΩ"])}
      </text>
      <line x1={c.x} y1={c.y + 18} x2={c.x + 18} y2={c.y + 18} stroke="#20211f" strokeWidth="2" />
      <path d={`M${c.x + 18} ${c.y + 18}l8-11 12 22 12-22 12 22 12-22 12 22 8-11h16`} fill="none" stroke="#20211f" strokeWidth="2" />
      <circle cx={c.x} cy={c.y + 18} r="4" fill="#fff" stroke="#20211f" />
      <circle cx={c.x + c.width} cy={c.y + 18} r="4" fill="#fff" stroke="#20211f" />
    </g>
  );
  if (c.kind === "Switch") return (
    <g {...interaction}>{hitbox}<text x={c.x + c.width / 2} y={c.y - 8} textAnchor="middle" className="component-label">{c.label}</text>
      <circle cx={c.x + 12} cy={c.y + 24} r="5" {...common} /><circle cx={c.x + c.width - 12} cy={c.y + 24} r="5" {...common} />
      <line x1={c.x + 16} y1={c.y + 21} x2={c.x + c.width - 18} y2={c.y + 7} stroke="#20211f" strokeWidth="2" />
      <line x1={c.x} y1={c.y + 24} x2={c.x + 7} y2={c.y + 24} stroke="#20211f" /><line x1={c.x + c.width - 7} y1={c.y + 24} x2={c.x + c.width} y2={c.y + 24} stroke="#20211f" />
    </g>
  );
  if (c.kind === "Battery") return (
    <g {...interaction}>{hitbox}<text x={c.x + c.width / 2} y={c.y + c.height + 18} textAnchor="middle" className="component-label">
      {valueCaption(c, c.voltage === undefined ? undefined : formatVoltage(c.voltage), ["BATTERY", "9V"])}
    </text>
      <line x1={c.x + 20} y1={c.y} x2={c.x + 20} y2={c.y + 28} stroke="#20211f" strokeWidth="2" /><line x1={c.x + 55} y1={c.y} x2={c.x + 55} y2={c.y + 28} stroke="#20211f" strokeWidth="2" />
      <line x1={c.x + 5} y1={c.y + 29} x2={c.x + 35} y2={c.y + 29} stroke="#20211f" strokeWidth="3" /><line x1={c.x + 44} y1={c.y + 29} x2={c.x + 66} y2={c.y + 29} stroke="#20211f" />
      <line x1={c.x + 20} y1={c.y + 29} x2={c.x + 20} y2={c.y + 70} stroke="#20211f" /><line x1={c.x + 55} y1={c.y + 29} x2={c.x + 55} y2={c.y + 70} stroke="#20211f" />
      <line x1={c.x + 8} y1={c.y + 70} x2={c.x + 32} y2={c.y + 70} stroke="#20211f" /><line x1={c.x + 40} y1={c.y + 70} x2={c.x + 70} y2={c.y + 70} stroke="#20211f" strokeWidth="3" />
      <text x={c.x + 4} y={c.y + 20} className="pin-label">+</text><text x={c.x + 62} y={c.y + 20} className="pin-label">−</text>
    </g>
  );
  if (c.kind === "TemperatureSensor") return (
    <g {...interaction}>
      {hitbox}
      <rect x={c.x} y={c.y} width={c.width} height={c.height} rx="7" {...common} />
      <text x={c.x + c.width / 2} y={c.y - 10} textAnchor="middle" className="component-label">{c.label}</text>
      <circle cx={c.x + 29} cy={c.y + 34} r="12" fill="none" stroke="#20211f" strokeWidth="2" />
      <line x1={c.x + 29} y1={c.y + 13} x2={c.x + 29} y2={c.y + 34} stroke="#20211f" strokeWidth="4" strokeLinecap="round" />
      <path d={`M${c.x + 55} ${c.y + 24}h28m-28 10h20m-20 10h24`} stroke="#20211f" fill="none" />
      {boardPins(c).map(({ pin, side }) => <BoardPin key={`${side}-${pin}`} component={c} pin={pin} side={side} />)}
    </g>
  );
  if (c.kind === "Relay") return (
    <g {...interaction}>
      {hitbox}
      <rect x={c.x} y={c.y} width={c.width} height={c.height} rx="4" {...common} />
      <text x={c.x + c.width / 2} y={c.y - 10} textAnchor="middle" className="component-label">{c.label}</text>
      <path d={`M${c.x + 23} ${c.y + 26}c25 0 25 34 0 34c-18 0-18-34 0-34M${c.x + 66} ${c.y + 44}l31-16M${c.x + 66} ${c.y + 44}h31`} fill="none" stroke="#20211f" strokeWidth="1.7" />
      {boardPins(c).map(({ pin, side }) => <BoardPin key={`${side}-${pin}`} component={c} pin={pin} side={side} />)}
    </g>
  );
  if (c.kind === "Custom") return (
    <g {...interaction}>
      {hitbox}
      <rect x={c.x} y={c.y} width={c.width} height={c.height} rx="4" {...common} />
      <text x={c.x + c.width / 2} y={c.y - 10} textAnchor="middle" className="component-label">{c.label}</text>
      {boardPins(c).map(({ pin, side }) => <BoardPin key={`${side}-${pin}`} component={c} pin={pin} side={side} />)}
      {c.artwork?.map((item, index) => <BoardArtworkDrawing key={index} board={c} item={item} />)}
    </g>
  );
  if (c.kind === "Transistor") return (
    <g {...interaction}>
      {hitbox}
      <text x={c.x + c.width / 2} y={c.y - 9} textAnchor="middle" className="component-label">{c.label}</text>
      <circle cx={c.x + 45} cy={c.y + 40} r="24" {...common} />
      <path d={`M${c.x + 22} ${c.y + 40}h16m0-15v30m0-22l20-15m-20 29l20 15`} fill="none" stroke="#20211f" strokeWidth="2" />
      <path d={`M${c.x + 53} ${c.y + 56}l7 7l-9 1`} fill="none" stroke="#20211f" />
      {boardPins(c).map(({ pin, side }) => <BoardPin key={`${side}-${pin}`} component={c} pin={pin} side={side} />)}
    </g>
  );
  if (c.kind === "Diode") return (
    <g {...interaction}>
      {hitbox}
      <text x={c.x + c.width / 2} y={c.y - 8} textAnchor="middle" className="component-label">{c.label}</text>
      <line x1={c.x} y1={c.y + 20} x2={c.x + 27} y2={c.y + 20} stroke="#20211f" strokeWidth="2" />
      <path d={`M${c.x + 27} ${c.y + 7}l28 13l-28 13zM${c.x + 57} ${c.y + 6}v28`} fill="#fff" stroke="#20211f" strokeWidth="2" />
      <line x1={c.x + 57} y1={c.y + 20} x2={c.x + 90} y2={c.y + 20} stroke="#20211f" strokeWidth="2" />
      <Terminal x={c.x} y={c.y + 20} /><Terminal x={c.x + c.width} y={c.y + 20} />
    </g>
  );
  if (c.kind === "Capacitor") return (
    <g {...interaction}>
      {hitbox}
      <text x={c.x + c.width / 2} y={c.y - 8} textAnchor="middle" className="component-label">
        {valueCaption(c, c.capacitance === undefined ? undefined : formatCapacitance(c.capacitance), ["CAPACITOR"])}
      </text>
      <path d={`M${c.x} ${c.y + 25}h31m0-17v34m18-34v34m0-17h31`} fill="none" stroke="#20211f" strokeWidth="2" />
      <text x={c.x + 23} y={c.y + 12} className="pin-label">+</text>
      <Terminal x={c.x} y={c.y + 25} /><Terminal x={c.x + c.width} y={c.y + 25} />
    </g>
  );
  if (c.kind === "Motor") return (
    <g {...interaction}>
      {hitbox}
      <text x={c.x + c.width / 2} y={c.y - 8} textAnchor="middle" className="component-label">{c.label}</text>
      <line x1={c.x} y1={c.y + 35} x2={c.x + 12} y2={c.y + 35} stroke="#20211f" strokeWidth="2" />
      <circle cx={c.x + 40} cy={c.y + 35} r="27" {...common} />
      <text x={c.x + 40} y={c.y + 41} textAnchor="middle" className="component-label">M</text>
      <line x1={c.x + 68} y1={c.y + 35} x2={c.x + 80} y2={c.y + 35} stroke="#20211f" strokeWidth="2" />
      <Terminal x={c.x} y={c.y + 35} /><Terminal x={c.x + c.width} y={c.y + 35} />
    </g>
  );
  if (c.kind === "Buzzer") return (
    <g {...interaction}>
      {hitbox}
      <text x={c.x + c.width / 2} y={c.y - 8} textAnchor="middle" className="component-label">{c.label}</text>
      <path d={`M${c.x + 10} ${c.y + 22}h15l18-14v49L25 ${c.y + 43}H10zM${c.x + 49} ${c.y + 21}q18 11 0 23`} fill="#fff" stroke="#20211f" strokeWidth="2" />
      <Terminal x={c.x} y={c.y + 32} /><Terminal x={c.x + c.width} y={c.y + 32} />
    </g>
  );
  if (c.kind === "Potentiometer") return (
    <g {...interaction}>
      {hitbox}
      <text x={c.x + c.width / 2} y={c.y - 8} textAnchor="middle" className="component-label">
        {valueCaption(c, c.resistance === undefined ? undefined : formatResistance(c.resistance), ["POT"])}
      </text>
      <path d={`M${c.x} ${c.y + 31}h16l8-11l12 22l12-22l12 22l12-22l9 11h19M${c.x + 55} ${c.y}v16m0 0l-5-7m5 7l6-7`} fill="none" stroke="#20211f" strokeWidth="2" />
      <Terminal x={c.x} y={c.y + 31} /><Terminal x={c.x + c.width} y={c.y + 31} /><Terminal x={c.x + 55} y={c.y} />
    </g>
  );
  if (c.kind === "Fuse") return (
    <g {...interaction}>
      {hitbox}
      <text x={c.x + c.width / 2} y={c.y - 8} textAnchor="middle" className="component-label">{c.label}</text>
      <line x1={c.x} y1={c.y + 20} x2={c.x + 18} y2={c.y + 20} stroke="#20211f" strokeWidth="2" />
      <rect x={c.x + 18} y={c.y + 10} width="54" height="20" rx="8" {...common} />
      <path d={`M${c.x + 22} ${c.y + 20}q12-13 23 0t23 0`} fill="none" stroke="#20211f" />
      <line x1={c.x + 72} y1={c.y + 20} x2={c.x + 90} y2={c.y + 20} stroke="#20211f" strokeWidth="2" />
      <Terminal x={c.x} y={c.y + 20} /><Terminal x={c.x + c.width} y={c.y + 20} />
    </g>
  );
  return (
    <g {...interaction}>{hitbox}<text x={c.x + 25} y={c.y + 64} textAnchor="middle" className="component-label">{c.label}</text>
      <line x1={c.x + 25} y1={c.y} x2={c.x + 25} y2={c.y + 22} stroke="#20211f" strokeWidth="2" />
      <path d={`M${c.x + 5} ${c.y + 22}h40m-34 8h28m-22 8h16`} fill="none" stroke="#20211f" strokeWidth="2" />
    </g>
  );
}

function Terminal({ x, y }: { x: number; y: number }) {
  return <circle cx={x} cy={y} r="4" fill="#fff" stroke="#20211f" strokeWidth="1.5" />;
}

function valueCaption(component: CircuitComponent, value: string | undefined, genericLabels: string[]) {
  if (!value) return component.label;
  return component.label && !genericLabels.includes(component.label) ? `${component.label} · ${value}` : value;
}

function BoardPin({ component, pin, side }: { component: CircuitComponent; pin: string; side: PinSide }) {
  const [x, y] = pinPosition(component, pin);
  const labelPosition = {
    top: { x, y: y + 17, anchor: "middle" as const },
    right: { x: x - 11, y: y - 7, anchor: "end" as const },
    bottom: { x, y: y - 11, anchor: "middle" as const },
    left: { x: x + 11, y: y - 7, anchor: "start" as const },
  }[side];
  return (
    <g>
      <text x={labelPosition.x} y={labelPosition.y} textAnchor={labelPosition.anchor} className="pin-label">{pin}</text>
      <circle cx={x} cy={y} r="5" fill="#fff" stroke="#20211f" strokeWidth="2" />
    </g>
  );
}

function BoardArtworkDrawing({ board, item }: { board: CircuitComponent; item: BoardArtwork }) {
  if (item.type === "chip") {
    const x = board.x + item.x;
    const y = board.y + item.y;
    const width = item.width ?? 64;
    const height = item.height ?? 42;
    const pinCount = Math.max(2, item.pins ?? 8);
    const pinsPerSide = Math.ceil(pinCount / 2);
    const dip = item.package !== "qfn";
    return (
      <g className="board-artwork">
        <rect x={x} y={y} width={width} height={height} rx={dip ? 2 : 5} fill="#f5f5f1" stroke="#20211f" strokeWidth="1.5" />
        {dip && Array.from({ length: pinsPerSide }, (_, index) => {
          const pinY = y + ((index + 1) * height) / (pinsPerSide + 1);
          return <g key={index}><line x1={x - 5} y1={pinY} x2={x} y2={pinY} stroke="#20211f" /><line x1={x + width} y1={pinY} x2={x + width + 5} y2={pinY} stroke="#20211f" /></g>;
        })}
        {!dip && <circle cx={x + 7} cy={y + 7} r="2" fill="#20211f" />}
        <text x={x + width / 2} y={y + height / 2 + 3} textAnchor="middle" className="chip-label">{item.label}</text>
      </g>
    );
  }

  if (item.type === "label") {
    return <text x={board.x + item.x} y={board.y + item.y} className="board-label">{item.text}</text>;
  }

  const position = Math.max(0, Math.min(1, item.position));
  const point: Point = item.side === "top" || item.side === "bottom"
    ? [board.x + board.width * position, item.side === "top" ? board.y : board.y + board.height]
    : [item.side === "left" ? board.x : board.x + board.width, board.y + board.height * position];
  const rotation = item.side === "left" || item.side === "right" ? 90 : 0;
  const width = item.width ?? (item.connector === "usb-a" ? 38 : 31);
  const radius = item.connector === "usb-c" ? 7 : 2;
  const labelY = item.side === "top" ? 22 : item.side === "bottom" ? -15 : -12;
  return (
    <g className="board-artwork" transform={`translate(${point[0]} ${point[1]}) rotate(${rotation})`}>
      {item.connector === "barrel"
        ? <g><circle r="11" fill="#fff" stroke="#20211f" strokeWidth="2" /><circle r="4" fill="none" stroke="#20211f" /></g>
        : <g>
            <rect x={-width / 2} y="-8" width={width} height="16" rx={radius} fill="#fff" stroke="#20211f" strokeWidth="2" />
            <rect x={-width / 2 + 5} y="-4" width={width - 10} height="8" rx={item.connector === "usb-c" ? 4 : 1} fill="none" stroke="#20211f" />
            {item.connector === "usb-a" && <><circle cx="-10" cy="0" r="1.5" fill="#20211f" /><circle cx="10" cy="0" r="1.5" fill="#20211f" /></>}
          </g>}
      {item.label && <text x="0" y={labelY} textAnchor="middle" className="connector-label">{item.label}</text>}
    </g>
  );
}
