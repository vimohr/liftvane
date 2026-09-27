import { IonIcon, IonLabel, IonSegment, IonSegmentButton } from '@ionic/react';
import {
  arrowDownOutline,
  arrowForwardOutline,
  arrowUpOutline,
  removeOutline,
} from 'ionicons/icons';
import { useState } from 'react';
import { useApp } from '@/app/AppContext';
import {
  equipmentLabel,
  errorMessage,
  formatDay,
  formatShortDate,
  muscleLabel,
  prescriptionLabel,
  relativeDay,
  volumeLabel,
  weightLabel,
} from '@/app/format';
import { BarChart } from '@/components/charts/BarChart';
import { LineChart } from '@/components/charts/LineChart';
import { useLiveQuery } from '@/hooks/useLiveQuery';
import { getExerciseInsights } from '@/services/insights';
import { formatNumber, isWorkingSet } from '@/training';

type Tab = 'overview' | 'history' | 'records';

/** Exercise statistics, charts, records and session history. Used as a page and inside modals. */
export function ExerciseDetailView({ exerciseId }: { exerciseId: string }) {
  const { settings } = useApp();
  const [tab, setTab] = useState<Tab>('overview');
  const insights = useLiveQuery(
    (db) => getExerciseInsights(db, exerciseId, settings),
    [exerciseId, settings],
  );
  const unit = settings.units;

  if (insights.error) {
    return (
      <p className="gc-banner error">
        Could not load this exercise: {errorMessage(insights.error)}
      </p>
    );
  }
  const data = insights.data;
  if (!data) return null;

  const { exercise, records, trend } = data;
  const usesLoad = data.e1rmSeries.length > 0;
  const series = usesLoad
    ? data.e1rmSeries.map((point) => ({ x: point.date, y: point.e1rm }))
    : [...data.sessions].reverse().map((session) => ({
        x: session.date,
        y: Math.max(0, ...session.sets.filter(isWorkingSet).map((set) => set.reps)),
      }));
  const trendIcon =
    trend.direction === 'improving'
      ? arrowUpOutline
      : trend.direction === 'declining'
        ? arrowDownOutline
        : arrowForwardOutline;

  return (
    <div style={{ paddingBottom: 24 }}>
      <p className="gc-subtitle" style={{ margin: '12px 20px 4px' }}>
        {equipmentLabel(exercise.equipment)} · {exercise.primaryMuscles.map(muscleLabel).join(', ')}
        {exercise.secondaryMuscles.length > 0 &&
          ` (+ ${exercise.secondaryMuscles.map(muscleLabel).join(', ')})`}
      </p>

      <IonSegment
        value={tab}
        onIonChange={(event) => setTab((event.detail.value as Tab) ?? 'overview')}
        style={{ margin: '8px 16px 12px', width: 'auto' }}
      >
        <IonSegmentButton value="overview">
          <IonLabel>Overview</IonLabel>
        </IonSegmentButton>
        <IonSegmentButton value="history">
          <IonLabel>History</IonLabel>
        </IonSegmentButton>
        <IonSegmentButton value="records">
          <IonLabel>Records</IonLabel>
        </IonSegmentButton>
      </IonSegment>

      {data.sessions.length === 0 && (
        <p className="gc-banner">
          No completed sessions yet. Statistics appear after your first workout with this exercise.
        </p>
      )}

      {tab === 'overview' && data.sessions.length > 0 && (
        <>
          <div className="gc-stats">
            <div className="gc-stat">
              <p className="label">{usesLoad ? 'Best e1RM' : 'Most reps'}</p>
              <p className="value">
                {usesLoad
                  ? `${formatNumber(records.bestE1RM?.value ?? 0, 1)}`
                  : (records.mostReps?.value ?? 0)}
                {usesLoad && (
                  <span className="muted" style={{ fontSize: 13 }}>
                    {' '}
                    {unit}
                  </span>
                )}
              </p>
            </div>
            <div className="gc-stat">
              <p className="label">Heaviest</p>
              <p className="value">
                {records.heaviestWeight ? formatNumber(records.heaviestWeight.value) : '–'}
                <span className="muted" style={{ fontSize: 13 }}>
                  {' '}
                  {unit}
                </span>
              </p>
            </div>
            <div className="gc-stat">
              <p className="label">Last done</p>
              <p className="value" style={{ fontSize: 17 }}>
                {data.daysSinceLast === 0 ? 'Today' : `${data.daysSinceLast} d ago`}
              </p>
              <p className="delta">{formatNumber(data.frequency.perWeek, 1)}× per week</p>
            </div>
          </div>

          {data.slots.map((slot) => (
            <div key={slot.programExerciseId} className="gc-card">
              <p className="gc-kicker">In your program</p>
              <p className="gc-subtitle num" style={{ margin: '0 0 6px' }}>
                {prescriptionLabel(slot.prescription, settings)}
                {slot.targetWeightKg !== null && ` · ${weightLabel(slot.targetWeightKg, settings)}`}
              </p>
              <p style={{ margin: 0, lineHeight: 1.45 }}>{slot.suggestion.explanation}</p>
            </div>
          ))}

          <h3 className="gc-section-title">
            {usesLoad ? `Estimated 1RM (${unit})` : 'Best reps per session'}
            {trend.direction !== 'insufficient_data' && (
              <span
                className={`gc-chip ${trend.direction === 'improving' ? 'done' : trend.direction === 'declining' ? 'pr' : ''}`}
              >
                <IonIcon
                  icon={trend.direction === 'stable' ? removeOutline : trendIcon}
                  aria-hidden
                />
                {trend.percentPerWeek !== null &&
                  `${trend.percentPerWeek > 0 ? '+' : ''}${formatNumber(trend.percentPerWeek, 1)} %/wk`}
              </span>
            )}
          </h3>
          <div className="gc-card">
            <LineChart
              points={series}
              label={usesLoad ? 'Estimated one-rep max per session' : 'Best reps per session'}
              formatY={(value) => formatNumber(value, 1)}
              formatX={formatShortDate}
            />
          </div>

          <h3 className="gc-section-title">Working sets per week</h3>
          <div className="gc-card">
            <BarChart
              bars={data.weeklyVolume.map((week) => ({
                key: String(week.weekStart),
                label: formatShortDate(week.weekStart),
                title: `Week of ${formatShortDate(week.weekStart)}`,
                value: week.workingSets,
              }))}
              label="Working sets per week, last 12 weeks"
              formatValue={(value) => String(Math.round(value))}
            />
          </div>
        </>
      )}

      {tab === 'history' &&
        data.sessions.map((session) => (
          <div key={session.workoutId} className="gc-card">
            <div className="gc-spread">
              <strong>{relativeDay(session.date)}</strong>
              <span className="gc-list-meta">{session.workoutName}</span>
            </div>
            <div
              className="num"
              style={{ marginTop: 6, display: 'flex', flexWrap: 'wrap', gap: 6 }}
            >
              {session.sets.map((set, index) => (
                <span key={index} className={`gc-chip ${set.isWarmup ? '' : 'accent'}`}>
                  {set.isWarmup ? 'W ' : ''}
                  {formatNumber(set.weight)}×{set.reps}
                  {set.rir !== null
                    ? ` @${formatNumber(settings.effortScale === 'rpe' ? 10 - set.rir : set.rir, 1)}`
                    : ''}
                </span>
              ))}
            </div>
          </div>
        ))}

      {tab === 'records' && data.sessions.length > 0 && (
        <>
          <div className="gc-card flush">
            {[
              [
                'Best estimated 1RM',
                records.bestE1RM ? `${formatNumber(records.bestE1RM.value, 1)} ${unit}` : '–',
                records.bestE1RM?.date,
              ],
              [
                'Heaviest weight',
                records.heaviestWeight
                  ? `${formatNumber(records.heaviestWeight.value)} ${unit} × ${records.heaviestWeight.reps}`
                  : '–',
                records.heaviestWeight?.date,
              ],
              [
                'Most reps',
                records.mostReps
                  ? `${records.mostReps.value} × ${formatNumber(records.mostReps.weight)} ${unit}`
                  : '–',
                records.mostReps?.date,
              ],
              [
                'Best session volume',
                records.bestSessionVolume
                  ? volumeLabel(records.bestSessionVolume.value, unit)
                  : '–',
                records.bestSessionVolume?.date,
              ],
            ].map(([name, value, date], index) => (
              <div
                key={String(name)}
                className="gc-spread"
                style={{
                  padding: '11px 16px',
                  borderTop: index ? '1px solid var(--gc-border)' : undefined,
                }}
              >
                <span className="secondary">{name}</span>
                <span style={{ textAlign: 'right' }}>
                  <strong className="num">{value}</strong>
                  {typeof date === 'number' && (
                    <div className="gc-list-meta">{formatDay(date)}</div>
                  )}
                </span>
              </div>
            ))}
          </div>
          {records.repMaxes.length > 0 && (
            <>
              <h3 className="gc-section-title">Rep maxes</h3>
              <div className="gc-card flush">
                <table style={{ width: '100%', borderCollapse: 'collapse' }} className="num">
                  <thead>
                    <tr className="gc-list-meta">
                      <th style={{ textAlign: 'left', padding: '8px 16px', fontWeight: 600 }}>
                        Reps
                      </th>
                      <th style={{ textAlign: 'right', padding: '8px 16px', fontWeight: 600 }}>
                        Best load
                      </th>
                      <th style={{ textAlign: 'right', padding: '8px 16px', fontWeight: 600 }}>
                        Date
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {records.repMaxes.map((entry) => (
                      <tr key={entry.reps} style={{ borderTop: '1px solid var(--gc-border)' }}>
                        <td style={{ padding: '8px 16px' }}>{entry.reps} RM</td>
                        <td style={{ padding: '8px 16px', textAlign: 'right', fontWeight: 600 }}>
                          {formatNumber(entry.weight)} {unit}
                        </td>
                        <td style={{ padding: '8px 16px', textAlign: 'right' }} className="muted">
                          {formatShortDate(entry.date)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
