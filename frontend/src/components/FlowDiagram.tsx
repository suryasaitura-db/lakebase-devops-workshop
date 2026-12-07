import { motion } from "framer-motion";
import type { ReactNode } from "react";

// Animated dots-between-boxes flow diagram (Databricks "Unity AI Gateway" GIF look).
// Nodes = glass cards; edges = bezier lanes with a translucent base stroke, an animated
// dashed "flow" stroke (requires `@keyframes dash-flow { to { stroke-dashoffset:-1000 } }`
// in your CSS), and N dots riding the path via SVG <animateMotion><mpath/>.
// Requires: framer-motion, Tailwind v4 HSL tokens (hsl(var(--primary)), hsl(var(--background))),
// and a `.glass` utility. See the how-it-works-flow skill for page composition.
//
// Action Tracker additions (props only, same look): optional `lanes` (titled background bands) and
// per-node `highlight` + `tag` ("you are here").

export interface FlowNode {
  id: string;
  x: number;
  y: number;
  w?: number;
  h?: number;
  step?: number;
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  accent?: string; // css color, e.g. "hsl(var(--primary))"
  highlight?: boolean; // pulsing ring + tag
  tag?: string; // small label shown above a highlighted node, e.g. "You are here"
}

export interface FlowEdge {
  from: string;
  to: string;
  fromSide?: "right" | "bottom" | "top" | "left";
  toSide?: "left" | "top" | "bottom" | "right";
  color?: string;
  dashed?: boolean;
  label?: string;
  dots?: number;
}

export interface FlowLane {
  id: string;
  y: number;
  h: number;
  title: string;
  subtitle?: string;
  color: string;
  active?: boolean;
}

const DEFAULT_W = 190;
const DEFAULT_H = 92;

function anchor(n: FlowNode, side: string): [number, number] {
  const w = n.w ?? DEFAULT_W;
  const h = n.h ?? DEFAULT_H;
  switch (side) {
    case "right":
      return [n.x + w, n.y + h / 2];
    case "left":
      return [n.x, n.y + h / 2];
    case "top":
      return [n.x + w / 2, n.y];
    case "bottom":
    default:
      return [n.x + w / 2, n.y + h];
  }
}

function bezier(p1: [number, number], p2: [number, number], vertical: boolean): string {
  const [x1, y1] = p1;
  const [x2, y2] = p2;
  if (vertical) {
    const dy = (y2 - y1) * 0.5;
    return `M ${x1} ${y1} C ${x1} ${y1 + dy}, ${x2} ${y2 - dy}, ${x2} ${y2}`;
  }
  const dx = (x2 - x1) * 0.5;
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
}

export default function FlowDiagram({
  nodes,
  edges,
  lanes = [],
  width = 1120,
  height = 600,
}: {
  nodes: FlowNode[];
  edges: FlowEdge[];
  lanes?: FlowLane[];
  width?: number;
  height?: number;
}) {
  const byId = Object.fromEntries(nodes.map((n) => [n.id, n]));

  const paths = edges
    .filter((e) => byId[e.from] && byId[e.to])
    .map((e, i) => {
      const from = byId[e.from];
      const to = byId[e.to];
      const fromSide = e.fromSide ?? "right";
      const toSide = e.toSide ?? "left";
      const p1 = anchor(from, fromSide);
      const p2 = anchor(to, toSide);
      const vertical = fromSide === "bottom" || fromSide === "top" || toSide === "top" || toSide === "bottom";
      const d = bezier(p1, p2, vertical);
      return { id: `${e.from}-${e.to}-${i}`, d, e, mid: [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2] as [number, number] };
    });

  return (
    <div className="relative mx-auto" style={{ width, height }} data-testid="flow-diagram">
      {/* lane bands */}
      {lanes.map((l) => (
        <div
          key={l.id}
          data-testid={`lane-${l.id}`}
          data-active={l.active ? "true" : "false"}
          className="absolute left-0 right-0 rounded-2xl border"
          style={{
            top: l.y,
            height: l.h,
            borderColor: `color-mix(in srgb, ${l.color} ${l.active ? 55 : 18}%, transparent)`,
            background: `linear-gradient(90deg, color-mix(in srgb, ${l.color} ${l.active ? 10 : 5}%, transparent), transparent 70%)`,
            boxShadow: l.active ? `0 0 0 1px color-mix(in srgb, ${l.color} 25%, transparent), 0 8px 28px -22px ${l.color}` : undefined,
          }}
        >
          <div className="absolute right-3 top-2 flex items-center gap-2 text-right">
            {l.subtitle && <span className="text-[11px] text-muted-foreground">{l.subtitle}</span>}
            <span
              className="rounded-full px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wider"
              style={{ color: l.color, background: `color-mix(in srgb, ${l.color} 14%, transparent)` }}
            >
              {l.title}
            </span>
          </div>
        </div>
      ))}

      <svg width={width} height={height} className="absolute inset-0" style={{ overflow: "visible" }} aria-hidden>
        <defs>
          {paths.map((p) => (
            <path key={`def-${p.id}`} id={`path-${p.id}`} d={p.d} fill="none" />
          ))}
        </defs>

        {/* base connector strokes + animated flow dashes */}
        {paths.map((p) => {
          const color = p.e.color ?? "hsl(var(--primary))";
          return (
            <g key={`edge-${p.id}`}>
              <path d={p.d} fill="none" stroke={color} strokeOpacity={0.22} strokeWidth={2.5} />
              <path
                d={p.d}
                fill="none"
                stroke={color}
                strokeOpacity={0.9}
                strokeWidth={2.5}
                strokeLinecap="round"
                strokeDasharray={p.e.dashed ? "2 10" : "10 240"}
                style={{ animation: "dash-flow 6s linear infinite" }}
              />
              {/* riding dots */}
              {Array.from({ length: p.e.dots ?? 2 }).map((_, di) => (
                <circle key={di} r={4} fill={color}>
                  <animateMotion
                    dur={`${3.2 + di * 0.6}s`}
                    begin={`-${di * 1.2}s`} /* negative offset: dot is on its path from the first frame */
                    repeatCount="indefinite"
                    keyPoints="0;1"
                    keyTimes="0;1"
                    calcMode="linear"
                  >
                    <mpath href={`#path-${p.id}`} />
                  </animateMotion>
                </circle>
              ))}
            </g>
          );
        })}
      </svg>

      {/* edge labels */}
      {paths.map(
        (p) =>
          p.e.label && (
            <div
              key={`lbl-${p.id}`}
              className="absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full bg-background/80 px-2 py-0.5 text-[10px] font-semibold text-muted-foreground backdrop-blur"
              style={{ left: p.mid[0], top: p.mid[1] }}
            >
              {p.e.label}
            </div>
          ),
      )}

      {/* nodes */}
      {nodes.map((n, i) => {
        const accent = n.accent ?? "hsl(var(--primary))";
        return (
          <motion.div
            key={n.id}
            data-node-id={n.id}
            data-highlight={n.highlight ? "true" : "false"}
            initial={{ opacity: 0, scale: 0.9, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ delay: 0.15 + i * 0.07, duration: 0.4, ease: "easeOut" }}
            whileHover={{ y: -3 }}
            className="glass absolute rounded-xl p-3 flex flex-col gap-1 shadow-lg"
            style={{
              left: n.x,
              top: n.y,
              width: n.w ?? DEFAULT_W,
              height: n.h ?? DEFAULT_H,
              borderColor: `color-mix(in srgb, ${accent} ${n.highlight ? 90 : 45}%, transparent)`,
              boxShadow: n.highlight ? `0 0 0 3px color-mix(in srgb, ${accent} 30%, transparent), 0 12px 32px -10px ${accent}` : undefined,
              ["--pulse-color" as string]: `color-mix(in srgb, ${accent} 55%, transparent)`,
              animation: n.highlight ? "pulse-ring 2s ease-out infinite" : undefined,
            }}
          >
            {n.highlight && n.tag && (
              <div
                className="absolute -top-3 left-3 rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider shadow"
                style={{ background: accent, color: "hsl(var(--background))" }}
              >
                {n.tag}
              </div>
            )}
            <div className="flex items-center gap-2">
              <div
                className="grid place-items-center h-7 w-7 rounded-md shrink-0"
                style={{ background: `color-mix(in srgb, ${accent} 18%, transparent)`, color: accent }}
              >
                {n.icon}
              </div>
              <div className="text-[13px] font-bold leading-tight">{n.title}</div>
              {n.step != null && (
                <div
                  className="ml-auto grid place-items-center h-5 w-5 rounded-full text-[10px] font-extrabold shrink-0"
                  style={{ background: accent, color: "hsl(var(--background))" }}
                >
                  {n.step}
                </div>
              )}
            </div>
            {n.subtitle && <div className="text-[10.5px] leading-snug text-muted-foreground font-mono">{n.subtitle}</div>}
          </motion.div>
        );
      })}
    </div>
  );
}
