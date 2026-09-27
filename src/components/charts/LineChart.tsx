import { useId, useMemo, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { linearScale, nearestIndex, niceTicks } from './scale';
import { useElementWidth } from './useElementWidth';
import './charts.css';

export interface LinePoint {
  x: number;
  y: number;
}

interface LineChartProps {
  points: readonly LinePoint[];
  /** Accessible name, e.g. "Estimated 1RM per session". */
  label: string;
  formatY: (value: number) => string;
  formatX: (value: number) => string;
  height?: number;
  emptyText?: string;
}

const MARGIN = { top: 16, right: 16, bottom: 26, left: 40 };
const MAX_MARKERS = 16;

/**
 * Single-series line chart: 2px line with a light area wash, hairline grid, an end label, and a
 * crosshair tooltip that snaps to the nearest point (pointer and arrow keys).
 */
export function LineChart({
  points,
  label,
  formatY,
  formatX,
  height = 180,
  emptyText = 'No data yet.',
}: LineChartProps) {
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const gradientId = useId();

  const geometry = useMemo(() => {
    if (points.length === 0 || width === 0) return null;
    const ys = points.map((point) => point.y);
    const ticks = niceTicks(Math.min(...ys), Math.max(...ys), 3);
    const x0 = points[0]!.x;
    const x1 = points.at(-1)!.x;
    const plotRight = width - MARGIN.right;
    const x =
      points.length === 1
        ? () => (MARGIN.left + plotRight) / 2
        : linearScale([x0, x1], [MARGIN.left, plotRight]);
    const y = linearScale([ticks[0]!, ticks.at(-1)!], [height - MARGIN.bottom, MARGIN.top]);
    const coords = points.map((point) => ({ px: x(point.x), py: y(point.y) }));
    const path = coords
      .map(
        (coord, index) => `${index === 0 ? 'M' : 'L'}${coord.px.toFixed(1)},${coord.py.toFixed(1)}`,
      )
      .join(' ');
    const baseline = height - MARGIN.bottom;
    const area = `${path} L${coords.at(-1)!.px.toFixed(1)},${baseline} L${coords[0]!.px.toFixed(1)},${baseline} Z`;
    return { ticks, coords, path, area, y, baseline, plotRight };
  }, [points, width, height]);

  const pick = (event: PointerEvent<SVGSVGElement>) => {
    if (!geometry) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const px = event.clientX - bounds.left;
    setActive(
      nearestIndex(
        geometry.coords.map((coord) => coord.px),
        px,
      ),
    );
  };

  const onKey = (event: KeyboardEvent<SVGSVGElement>) => {
    if (points.length === 0) return;
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      const step = event.key === 'ArrowRight' ? 1 : -1;
      setActive((current) =>
        Math.min(points.length - 1, Math.max(0, (current ?? points.length - 1) + step)),
      );
    } else if (event.key === 'Escape') {
      setActive(null);
    }
  };

  const last = points.at(-1);
  const summary = last
    ? `${label}: ${points.length} points, latest ${formatY(last.y)} on ${formatX(last.x)}.`
    : `${label}: no data.`;
  const activePoint = active === null ? null : points[active];
  const activeCoord = active === null || !geometry ? null : geometry.coords[active];
  const showMarkers = points.length <= MAX_MARKERS;

  return (
    <div ref={ref} className="gc-chart" style={{ height }}>
      {points.length === 0 ? (
        <div className="gc-chart-empty">{emptyText}</div>
      ) : (
        geometry && (
          <svg
            width={width}
            height={height}
            role="img"
            aria-label={summary}
            tabIndex={0}
            onPointerDown={pick}
            onPointerMove={pick}
            onPointerLeave={() => setActive(null)}
            onKeyDown={onKey}
            onBlur={() => setActive(null)}
          >
            <defs>
              <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="var(--gc-chart)" stopOpacity={0.14} />
                <stop offset="100%" stopColor="var(--gc-chart)" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            {geometry.ticks.map((tick) => (
              <g key={tick}>
                <line
                  className="gc-chart-grid"
                  x1={MARGIN.left}
                  x2={geometry.plotRight}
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
                  {formatY(tick)}
                </text>
              </g>
            ))}
            <text className="gc-chart-tick" x={MARGIN.left} y={height - 6} textAnchor="start">
              {formatX(points[0]!.x)}
            </text>
            {points.length > 1 && (
              <text
                className="gc-chart-tick"
                x={geometry.plotRight}
                y={height - 6}
                textAnchor="end"
              >
                {formatX(last!.x)}
              </text>
            )}
            <path d={geometry.area} fill={`url(#${gradientId})`} />
            <path className="gc-chart-line" d={geometry.path} />
            {geometry.coords.map((coord, index) =>
              showMarkers || index === geometry.coords.length - 1 ? (
                <circle key={index} className="gc-chart-dot" cx={coord.px} cy={coord.py} r={4} />
              ) : null,
            )}
            {!activeCoord && last && (
              <text
                className="gc-chart-value"
                x={geometry.coords.at(-1)!.px}
                y={geometry.coords.at(-1)!.py - 10}
                textAnchor={points.length > 1 ? 'end' : 'middle'}
              >
                {formatY(last.y)}
              </text>
            )}
            {activeCoord && (
              <>
                <line
                  className="gc-chart-crosshair"
                  x1={activeCoord.px}
                  x2={activeCoord.px}
                  y1={MARGIN.top}
                  y2={geometry.baseline}
                />
                <circle
                  className="gc-chart-dot active"
                  cx={activeCoord.px}
                  cy={activeCoord.py}
                  r={5}
                />
              </>
            )}
          </svg>
        )
      )}
      {activePoint && activeCoord && (
        <div
          className="gc-chart-tooltip"
          style={{
            left: Math.min(Math.max(activeCoord.px, 60), Math.max(60, width - 60)),
            top: Math.max(0, activeCoord.py - 52),
          }}
          aria-live="polite"
        >
          <strong>{formatY(activePoint.y)}</strong>
          <span>{formatX(activePoint.x)}</span>
        </div>
      )}
    </div>
  );
}
