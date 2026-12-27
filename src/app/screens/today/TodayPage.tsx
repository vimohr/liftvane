import {
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonPage,
  IonTitle,
  IonToolbar,
  useIonActionSheet,
  useIonRouter,
  useIonToast,
} from '@ionic/react';
import {
  addOutline,
  arrowDownOutline,
  arrowUpOutline,
  playOutline,
  settingsOutline,
  sparklesOutline,
  trophyOutline,
} from 'ionicons/icons';
import { useState } from 'react';
import { useApp } from '@/app/AppContext';
import {
  countLabel,
  errorMessage,
  formatLongDay,
  prescriptionLabel,
  relativeDay,
  volumeLabel,
  weightLabel,
} from '@/app/format';
import { ConflictError } from '@/db/errors';
import { getActiveProgramDetail, getNextProgramDay } from '@/db/repositories/programs';
import {
  getActiveWorkoutId,
  getWorkoutDetail,
  startEmptyWorkout,
  startProgramWorkout,
} from '@/db/repositories/workouts';
import { useLiveQuery } from '@/hooks/useLiveQuery';
import { useNow } from '@/hooks/useNow';
import { evaluateSlotProgression, getRecentPRs, getWeekComparison } from '@/services/insights';
import { InstallHint } from '@/components/InstallHint';
import type { ProgramDayDetail } from '@/types/domain';
import { ActiveWorkoutBanner } from './ActiveWorkoutBanner';

export function TodayPage() {
  const { db, settings } = useApp();
  const router = useIonRouter();
  const [presentToast] = useIonToast();
  const [presentSheet] = useIonActionSheet();
  const [starting, setStarting] = useState(false);
  const now = useNow(60_000);

  const activeWorkout = useLiveQuery(async (database) => {
    const id = await getActiveWorkoutId(database);
    return id ? getWorkoutDetail(database, id) : null;
  }, []);

  const plan = useLiveQuery(
    async (database) => {
      const program = await getActiveProgramDetail(database);
      if (!program) return null;
      const nextDay = await getNextProgramDay(database, program);
      const progressions = nextDay
        ? await Promise.all(
            nextDay.exercises.map((slot) => evaluateSlotProgression(database, slot, settings)),
          )
        : [];
      return { program, nextDay, progressions };
    },
    [settings],
  );

  const week = useLiveQuery((database) => getWeekComparison(database, settings), [settings]);
  const prs = useLiveQuery(
    (database) => getRecentPRs(database, settings, { days: 14 }),
    [settings],
  );

  const start = async (dayId: string | null) => {
    setStarting(true);
    try {
      if (dayId) await startProgramWorkout(db, dayId);
      else await startEmptyWorkout(db, 'Workout');
      router.push('/workout', 'forward');
    } catch (error) {
      const message =
        error instanceof ConflictError
          ? error.message
          : `Could not start the workout: ${errorMessage(error)}`;
      await presentToast({ message, duration: 3000, color: 'danger' });
    } finally {
      setStarting(false);
    }
  };

  const chooseDay = (days: ProgramDayDetail[]) =>
    presentSheet({
      header: 'Start which day?',
      buttons: [
        ...days.map((day) => ({ text: day.name, handler: () => void start(day.id) })),
        { text: 'Empty workout', handler: () => void start(null) },
        { text: 'Cancel', role: 'cancel' },
      ],
    });

  const inProgress = activeWorkout.data;
  const program = plan.data?.program;
  const nextDay = plan.data?.nextDay;

  return (
    <IonPage>
      <IonHeader collapse="fade">
        <IonToolbar>
          <IonTitle>Today</IonTitle>
          <IonButtons slot="end">
            <IonButton routerLink="/settings" aria-label="Settings">
              <IonIcon slot="icon-only" icon={settingsOutline} />
            </IonButton>
          </IonButtons>
        </IonToolbar>
      </IonHeader>
      <IonContent className="gc-page">
        <IonHeader collapse="condense">
          <IonToolbar>
            <IonTitle size="large">Today</IonTitle>
          </IonToolbar>
        </IonHeader>
        <p className="gc-subtitle" style={{ margin: '12px 20px 14px' }}>
          {formatLongDay(now)}
        </p>

        {!inProgress && <InstallHint />}
        {inProgress && <ActiveWorkoutBanner workout={inProgress} />}

        {!inProgress && program && nextDay && (
          <div className="gc-card">
            <p className="gc-kicker">Up next · {program.name}</p>
            <div className="gc-spread">
              <h2 className="gc-title" style={{ fontSize: 22 }}>
                {nextDay.name}
              </h2>
              <span className="gc-chip">{countLabel(nextDay.exercises.length, 'exercise')}</span>
            </div>
            <ul style={{ listStyle: 'none', padding: 0, margin: '12px 0 14px' }}>
              {nextDay.exercises.map((slot, index) => {
                const progression = plan.data?.progressions[index];
                const action = progression?.suggestion.action;
                return (
                  <li
                    key={slot.id}
                    className="gc-spread"
                    style={{
                      padding: '7px 0',
                      borderTop: index ? '1px solid var(--gc-border)' : undefined,
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600, color: 'var(--gc-text)' }}>
                        {slot.exercise.name}
                      </div>
                      <div className="gc-list-meta num">
                        {prescriptionLabel(
                          {
                            sets: slot.targetSets,
                            minReps: slot.minReps,
                            maxReps: slot.maxReps,
                            rir: slot.targetRir,
                          },
                          settings,
                        )}
                        {slot.targetWeight !== null &&
                          ` · ${weightLabel(slot.targetWeight, settings)}`}
                      </div>
                    </div>
                    {action === 'increase_load' && progression?.suggestedLoadKg !== null && (
                      <span
                        className="gc-chip done num"
                        title={progression?.suggestion.explanation}
                      >
                        <IonIcon icon={arrowUpOutline} aria-hidden />
                        {weightLabel(progression?.suggestedLoadKg, settings)}
                      </span>
                    )}
                    {action === 'deload' && progression?.suggestedLoadKg !== null && (
                      <span className="gc-chip pr num" title={progression?.suggestion.explanation}>
                        <IonIcon icon={arrowDownOutline} aria-hidden />
                        {weightLabel(progression?.suggestedLoadKg, settings)}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
            <div className="gc-row">
              <IonButton
                expand="block"
                style={{ flex: 1 }}
                disabled={starting}
                onClick={() => void start(nextDay.id)}
              >
                <IonIcon slot="start" icon={playOutline} aria-hidden />
                Start {nextDay.name}
              </IonButton>
              <IonButton
                fill="outline"
                disabled={starting}
                onClick={() => void chooseDay(program.days)}
              >
                Other
              </IonButton>
            </div>
          </div>
        )}

        {!inProgress && plan.data === null && !plan.loading && (
          <div className="gc-card">
            <p className="gc-kicker">Get started</p>
            <h2 className="gc-title">Choose a training program</h2>
            <p className="gc-subtitle" style={{ margin: '6px 0 12px' }}>
              Pick a template such as Upper / Lower or build your own. You can also log a free
              workout.
            </p>
            <div className="gc-row">
              <IonButton routerLink="/tabs/program" style={{ flex: 1 }}>
                Browse programs
              </IonButton>
              <IonButton fill="outline" disabled={starting} onClick={() => void start(null)}>
                <IonIcon slot="start" icon={addOutline} aria-hidden />
                Free workout
              </IonButton>
            </div>
          </div>
        )}

        {week.data && (
          <>
            <h3 className="gc-section-title">This week</h3>
            <div className="gc-stats">
              <Stat
                label="Workouts"
                value={String(week.data.thisWeek.workouts)}
                previous={week.data.lastWeek.workouts}
              />
              <Stat
                label="Sets"
                value={String(week.data.thisWeek.workingSets)}
                previous={week.data.lastWeek.workingSets}
              />
              <Stat
                label="Volume"
                value={volumeLabel(week.data.thisWeek.tonnage, settings.units)}
                previousLabel={volumeLabel(week.data.lastWeek.tonnage, settings.units)}
              />
            </div>
          </>
        )}

        <h3 className="gc-section-title">Recent records</h3>
        {prs.data && prs.data.length > 0 ? (
          <div className="gc-card flush">
            {prs.data.slice(0, 6).map((pr, index) => (
              <div
                key={`${pr.workoutId}-${pr.exerciseId}`}
                className="gc-spread"
                style={{
                  padding: '11px 16px',
                  borderTop: index ? '1px solid var(--gc-border)' : undefined,
                }}
              >
                <div className="gc-row" style={{ minWidth: 0 }}>
                  <IonIcon
                    icon={trophyOutline}
                    style={{ color: 'var(--gc-pr)', flex: 'none' }}
                    aria-hidden
                  />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600 }}>{pr.exerciseName}</div>
                    <div className="gc-list-meta">{relativeDay(pr.date)}</div>
                  </div>
                </div>
                <span className="gc-chip pr num">
                  {pr.weight > 0
                    ? `${pr.weight} ${settings.units} × ${pr.reps}`
                    : countLabel(pr.reps, 'rep')}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="gc-banner">
            <IonIcon icon={sparklesOutline} aria-hidden />
            Records from the last two weeks appear here. Log a few sessions to start tracking them.
          </p>
        )}
      </IonContent>
    </IonPage>
  );
}

function Stat({
  label,
  value,
  previous,
  previousLabel,
}: {
  label: string;
  value: string;
  previous?: number;
  previousLabel?: string;
}) {
  return (
    <div className="gc-stat">
      <p className="label">{label}</p>
      <p className="value">{value}</p>
      <p className="delta">last week {previousLabel ?? previous}</p>
    </div>
  );
}
