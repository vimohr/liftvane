import { useMemo, useState } from 'react';
import { linearScale, niceTicks } from './scale';
import { useElementWidth } from './useElementWidth';
import './charts.css';

export interface Bar {
  key: string;
  /** Axis label (kept short, e.g. "21 Sep"). */
  label: string;
  value: number;
  /** Tooltip heading; defaults to `label`. */
  title?: string;
}

interface BarChartProps {
  bars: readonly Bar[];
  label: string;
  formatValue: (value: number) => string;
  height?: number;
  emptyText?: string;
}

const MARGIN = { top: 18, right: 8, bottom: 26, left: 34 };
const MAX_BAR_WIDTH = 24;
const RADIUS = 4;

/** Rounded top, square base: the data end carries the radius, the baseline stays flat. */
function barPath(x: number, y: number, width: number, height: number): string {
  const r = Math.min(RADIUS, width / 2, height);
  const bottom = y + height;
  return `M${x},${bottom} L${x},${y + r} Q${x},${y} ${x + r},${y} L${x + width - r},${y} Q${x + width},${y} ${x + width},${y + r} L${x + width},${bottom} Z`;
}

/**
 * Single-series column chart with a per-bar tooltip (tap, hover or focus). The latest bar carries
 * a direct value label; the axis and tooltip carry the rest.
 */
export function BarChart({
  bars,
  label,
  formatValue,
  height = 160,
  emptyText = 'No data yet.',
}: BarChartProps) {
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const hasData = bars.some((bar) => bar.value > 0);

  const geometry = useMemo(() => {
    if (!hasData || width === 0) return null;
    const ticks = niceTicks(0, Math.max(...bars.map((bar) => bar.value)), 3);
    const top = ticks.at(-1)!;
    const y = linearScale([0, top], [height - MARGIN.bottom, MARGIN.top]);
    const band = (width - MARGIN.left - MARGIN.right) / bars.length;
    // Leave air in each band and at least the 2px surface gap between neighbors.
    const barWidth = Math.max(2, Math.min(MAX_BAR_WIDTH, band * 0.6, band - 2));
    return { ticks, y, band, barWidth, baseline: height - MARGIN.bottom };
  }, [bars, hasData, width, height]);

  const labelEvery = bars.length > 8 ? Math.ceil(bars.length / 6) : 1;
  const lastIndex = bars.length - 1;
  const activeBar = active === null ? null : bars[active];

  return (
    <div ref={ref} className="gc-chart" style={{ height }}>
      {!hasData ? (
        <div className="gc-chart-empty">{emptyText}</div>
      ) : (
        geometry && (
          <svg
            width={width}
            height={height}
            role="group"
            aria-label={label}
            onPointerLeave={() => setActive(null)}
          >
            {geometry.ticks.map((tick) => (
              <g key={tick}>
                <line
                  className="gc-chart-grid"
                  x1={MARGIN.left}
                  x2={width - MARGIN.right}
                  y1={geometry.y(tick)}
                  y2={geometry.y(tick)}
                />
                <text
                  className="gc-chart-tick"
                  x={MARGIN.left - 6}
                  y={geometry.y(tick)}
                  textAnchor="end"
                  dominantBaseline="middle"
                >
                  {formatValue(tick)}
                </text>
              </g>
            ))}
            {bars.map((bar, index) => {
              const center = MARGIN.left + geometry.band * (index + 0.5);
              const top = geometry.y(bar.value);
              const barHeight = geometry.baseline - top;
              return (
                <g
                  key={bar.key}
                  tabIndex={0}
                  role="img"
                  aria-label={`${bar.title ?? bar.label}: ${formatValue(bar.value)}`}
                  onPointerEnter={() => setActive(index)}
                  onPointerDown={() => setActive(index)}
                  onFocus={() => setActive(index)}
                  onBlur={() => setActive(null)}
                  className="gc-chart-bar-group"
                >
                  <rect
                    x={MARGIN.left + geometry.band * index}
                    y={MARGIN.top}
                    width={geometry.band}
                    height={geometry.baseline - MARGIN.top}
                    fill="transparent"
                  />
                  {bar.value > 0 && (
                    <path
                      className={`gc-chart-bar ${active === index ? 'active' : ''}`}
                      d={barPath(
                        center - geometry.barWidth / 2,
                        top,
                        geometry.barWidth,
                        Math.max(barHeight, 1),
                      )}
                    />
                  )}
                  {index === lastIndex && bar.value > 0 && active === null && (
                    <text className="gc-chart-value" x={center} y={top - 5} textAnchor="middle">
                      {formatValue(bar.value)}
                    </text>
                  )}
                  {(index % labelEvery === 0 || index === lastIndex) && (
                    <text className="gc-chart-tick" x={center} y={height - 6} textAnchor="middle">
                      {bar.label}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        )
      )}
      {activeBar && geometry && active !== null && (
        <div
          className="gc-chart-tooltip"
          style={{
            left: Math.min(
              Math.max(MARGIN.left + geometry.band * (active + 0.5), 60),
              Math.max(60, width - 60),
            ),
            top: Math.max(0, geometry.y(activeBar.value) - 52),
          }}
          aria-live="polite"
        >
          <strong>{formatValue(activeBar.value)}</strong>
          <span>{activeBar.title ?? activeBar.label}</span>
        </div>
      )}
    </div>
  );
}
