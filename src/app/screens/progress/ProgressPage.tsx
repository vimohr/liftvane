import {
  IonButton,
  IonContent,
  IonHeader,
  IonIcon,
  IonItem,
  IonItemOption,
  IonItemOptions,
  IonItemSliding,
  IonLabel,
  IonList,
  IonPage,
  IonSearchbar,
  IonSegment,
  IonSegmentButton,
  IonTitle,
  IonToolbar,
  useIonToast,
} from '@ionic/react';
import { addOutline, statsChartOutline } from 'ionicons/icons';
import { useMemo, useState } from 'react';
import { useApp } from '@/app/AppContext';
import {
  countLabel,
  equipmentLabel,
  errorMessage,
  formatDay,
  formatShortDate,
  muscleLabel,
  relativeDay,
} from '@/app/format';
import { LineChart } from '@/components/charts/LineChart';
import { addBodyweight, deleteBodyMetric, listBodyMetrics } from '@/db/repositories/bodyMetrics';
import { listExercises, searchExercises } from '@/db/repositories/exercises';
import { getExerciseUsage } from '@/db/repositories/history';
import { useLiveQuery } from '@/hooks/useLiveQuery';
import { getWeeklyMuscleVolume } from '@/services/insights';
import { formatNumber, fromKg, roundTo, toKg } from '@/training';

type Segment = 'exercises' | 'body';

export function ProgressPage() {
  const [segment, setSegment] = useState<Segment>('exercises');
  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <IonTitle>Progress</IonTitle>
        </IonToolbar>
        <IonToolbar>
          <IonSegment
            value={segment}
            onIonChange={(event) => setSegment((event.detail.value as Segment) ?? 'exercises')}
          >
            <IonSegmentButton value="exercises">
              <IonLabel>Exercises</IonLabel>
            </IonSegmentButton>
            <IonSegmentButton value="body">
              <IonLabel>Bodyweight</IonLabel>
            </IonSegmentButton>
          </IonSegment>
        </IonToolbar>
      </IonHeader>
      <IonContent className="gc-page">
        {segment === 'exercises' ? <ExercisesSegment /> : <BodySegment />}
      </IonContent>
    </IonPage>
  );
}

function ExercisesSegment() {
  const { settings } = useApp();
  const [query, setQuery] = useState('');
  const data = useLiveQuery(
    async (db) => ({
      exercises: await listExercises(db),
      usage: await getExerciseUsage(db),
      muscles: await getWeeklyMuscleVolume(db, settings, { weeks: 4 }),
    }),
    [settings],
  );

  const trained = useMemo(() => {
    if (!data.data) return [];
    const { exercises, usage } = data.data;
    const list = exercises.filter((exercise) => usage.has(exercise.id));
    const boost = new Map([...usage.values()].map((entry) => [entry.exerciseId, entry.sessions]));
    if (query.trim()) return searchExercises(exercises, query, 30, boost);
    return list.sort(
      (a, b) => (usage.get(b.id)?.lastPerformed ?? 0) - (usage.get(a.id)?.lastPerformed ?? 0),
    );
  }, [data.data, query]);

  const muscleRows = useMemo(() => {
    const weeks = data.data?.muscles ?? [];
    const current = weeks.at(-1)?.sets ?? {};
    const earlier = weeks.slice(0, -1);
    const average = (muscle: string) =>
      earlier.length === 0
        ? 0
        : earlier.reduce((sum, week) => sum + (week.sets[muscle] ?? 0), 0) / earlier.length;
    const muscles = new Set([
      ...Object.keys(current),
      ...earlier.flatMap((week) => Object.keys(week.sets)),
    ]);
    return [...muscles]
      .map((muscle) => ({
        muscle,
        current: current[muscle] ?? 0,
        average: roundTo(average(muscle), 1),
      }))
      .sort((a, b) => b.current - a.current || b.average - a.average);
  }, [data.data]);
  const maxSets = Math.max(1, ...muscleRows.map((row) => Math.max(row.current, row.average)));

  return (
    <>
      <IonSearchbar
        value={query}
        placeholder="Search all exercises"
        onIonInput={(event) => setQuery(event.detail.value ?? '')}
      />

      {!query && muscleRows.length > 0 && (
        <>
          <h3 className="gc-section-title">Sets per muscle this week</h3>
          <div className="gc-card">
            <p className="gc-list-meta" style={{ margin: '0 0 8px' }}>
              Bars show this week; the tick marks your average of the previous 3 weeks. Secondary
              muscles count half.
            </p>
            {muscleRows.map((row) => (
              <div
                key={row.muscle}
                className="gc-row"
                style={{ padding: '4px 0' }}
                aria-label={`${muscleLabel(row.muscle)}: ${countLabel(row.current, 'set')} this week, ${row.average} average`}
              >
                <span style={{ width: 92, flex: 'none', fontSize: 14 }}>
                  {muscleLabel(row.muscle)}
                </span>
                <div
                  style={{
                    position: 'relative',
                    flex: 1,
                    height: 10,
                    background: 'var(--gc-surface-2)',
                    borderRadius: 5,
                  }}
                >
                  <div
                    style={{
                      width: `${(row.current / maxSets) * 100}%`,
                      height: '100%',
                      background: 'var(--gc-chart)',
                      borderRadius: 5,
                    }}
                  />
                  {row.average > 0 && (
                    <div
                      style={{
                        position: 'absolute',
                        left: `calc(${(row.average / maxSets) * 100}% - 1px)`,
                        top: -3,
                        width: 2,
                        height: 16,
                        background: 'var(--gc-text-2)',
                        borderRadius: 1,
                      }}
                    />
                  )}
                </div>
                <span className="num" style={{ width: 36, textAlign: 'right', fontWeight: 600 }}>
                  {formatNumber(row.current, 1)}
                </span>
              </div>
            ))}
          </div>
        </>
      )}

      <h3 className="gc-section-title">{query ? 'Results' : 'Trained exercises'}</h3>
      {trained.length === 0 && data.data && (
        <div className="gc-empty">
          <IonIcon icon={statsChartOutline} aria-hidden />
          <h2>{query ? 'No matches' : 'Nothing logged yet'}</h2>
          <p>
            {query
              ? 'Try another name.'
              : 'Finish a workout and your exercises appear here with trends and records.'}
          </p>
        </div>
      )}
      {trained.length > 0 && (
        <IonList inset>
          {trained.map((exercise) => {
            const usage = data.data?.usage.get(exercise.id);
            return (
              <IonItem key={exercise.id} routerLink={`/tabs/progress/${exercise.id}`} detail>
                <IonLabel>
                  <h3>{exercise.name}</h3>
                  <p>
                    {usage
                      ? `${countLabel(usage.sessions, 'session')} · last ${relativeDay(usage.lastPerformed).toLowerCase()}`
                      : `${equipmentLabel(exercise.equipment)} · not trained yet`}
                  </p>
                </IonLabel>
              </IonItem>
            );
          })}
        </IonList>
      )}
    </>
  );
}

function BodySegment() {
  const { db, settings } = useApp();
  const [presentToast] = useIonToast();
  const [value, setValue] = useState('');
  const entries = useLiveQuery(
    (database) => listBodyMetrics(database, 'bodyweight', { limit: 365 }),
    [],
    ['body_metrics'],
  );
  const unit = settings.units;

  const save = async () => {
    const parsed = Number(value.replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed <= 0) {
      await presentToast({
        message: 'Enter your bodyweight as a number.',
        duration: 2000,
        color: 'warning',
      });
      return;
    }
    try {
      await addBodyweight(db, toKg(parsed, unit));
      setValue('');
    } catch (error) {
      await presentToast({ message: errorMessage(error), duration: 3000, color: 'danger' });
    }
  };

  const points = [...(entries.data ?? [])]
    .reverse()
    .map((entry) => ({ x: entry.recordedAt, y: roundTo(fromKg(entry.value, unit), 1) }));

  return (
    <>
      <div className="gc-card" style={{ marginTop: 16 }}>
        <p className="gc-kicker">Log bodyweight</p>
        <div className="gc-row">
          <input
            className="gc-input num"
            style={{ flex: 1 }}
            inputMode="decimal"
            placeholder={`Weight in ${unit}`}
            aria-label={`Bodyweight in ${unit}`}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void save();
            }}
          />
          <IonButton onClick={() => void save()} disabled={value.trim() === ''}>
            <IonIcon slot="start" icon={addOutline} aria-hidden />
            Add
          </IonButton>
        </div>
      </div>

      <h3 className="gc-section-title">Trend ({unit})</h3>
      <div className="gc-card">
        <LineChart
          points={points}
          label="Bodyweight"
          formatY={(y) => formatNumber(y, 1)}
          formatX={formatShortDate}
          emptyText="Log your bodyweight a few times to see the trend."
        />
      </div>

      {(entries.data?.length ?? 0) > 0 && (
        <IonList inset>
          {entries.data!.slice(0, 30).map((entry) => (
            <IonItemSliding key={entry.id}>
              <IonItem>
                <IonLabel>{formatDay(entry.recordedAt)}</IonLabel>
                <span slot="end" className="num" style={{ fontWeight: 600 }}>
                  {formatNumber(fromKg(entry.value, unit), 1)} {unit}
                </span>
              </IonItem>
              <IonItemOptions side="end">
                <IonItemOption
                  color="danger"
                  onClick={() =>
                    deleteBodyMetric(db, entry.id).catch((error: unknown) =>
                      presentToast({
                        message: errorMessage(error),
                        duration: 3000,
                        color: 'danger',
                      }),
                    )
                  }
                >
                  Delete
                </IonItemOption>
              </IonItemOptions>
            </IonItemSliding>
          ))}
        </IonList>
      )}
    </>
  );
}
