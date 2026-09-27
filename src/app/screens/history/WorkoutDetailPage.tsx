import {
  IonBackButton,
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonPage,
  IonTitle,
  IonToolbar,
  useIonActionSheet,
  useIonAlert,
  useIonRouter,
  useIonToast,
} from '@ionic/react';
import { ellipsisHorizontal, trophy } from 'ionicons/icons';
import { useParams } from 'react-router-dom';
import { useApp } from '@/app/AppContext';
import {
  durationLabel,
  effortLabel,
  effortToRir,
  effortValue,
  errorMessage,
  formatLongDay,
  formatTime,
  volumeLabel,
  weightValue,
} from '@/app/format';
import { NotFoundError } from '@/db/errors';
import { deleteSet, deleteWorkout, updateSet, updateWorkout } from '@/db/repositories/workouts';
import { useLiveQuery } from '@/hooks/useLiveQuery';
import { getWorkoutReview } from '@/services/workoutReview';
import { formatNumber, fromKg, toKg } from '@/training';
import type { WorkoutSet } from '@/types/domain';

export function WorkoutDetailPage() {
  const { workoutId = '' } = useParams<{ workoutId: string }>();
  const { db, settings } = useApp();
  const router = useIonRouter();
  const [presentAlert] = useIonAlert();
  const [presentSheet] = useIonActionSheet();
  const [presentToast] = useIonToast();
  const review = useLiveQuery(
    async (database) => {
      try {
        return await getWorkoutReview(database, workoutId, settings);
      } catch (error) {
        // The workout may have just been deleted from this screen.
        if (error instanceof NotFoundError) return null;
        throw error;
      }
    },
    [workoutId, settings],
  );

  const fail = (error: unknown) =>
    void presentToast({ message: errorMessage(error), duration: 3000, color: 'danger' });
  const data = review.data;

  const editSet = (set: WorkoutSet) =>
    presentAlert({
      header: `Edit set ${set.setNumber}`,
      inputs: [
        {
          name: 'weight',
          type: 'number',
          label: settings.units,
          placeholder: `Weight (${settings.units})`,
          value: weightValue(set.weight, settings),
          attributes: { inputmode: 'decimal' },
        },
        {
          name: 'reps',
          type: 'number',
          placeholder: 'Reps',
          value: set.reps ?? '',
          attributes: { inputmode: 'numeric' },
        },
        {
          name: 'effort',
          type: 'number',
          placeholder: effortLabel(settings),
          value: effortValue(set.rir, settings),
          attributes: { inputmode: 'decimal' },
        },
      ],
      buttons: [
        {
          text: 'Delete set',
          role: 'destructive',
          handler: () => void deleteSet(db, set.id).catch(fail),
        },
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Save',
          handler: (values: { weight: string; reps: string; effort: string }) => {
            const weight = Number(String(values.weight).replace(',', '.'));
            const reps = Number(values.reps);
            const effort =
              values.effort === '' ? null : Number(String(values.effort).replace(',', '.'));
            if (
              !Number.isFinite(weight) ||
              weight < 0 ||
              !Number.isInteger(reps) ||
              reps < 1 ||
              (effort !== null && !Number.isFinite(effort))
            ) {
              void presentToast({
                message: 'Enter a valid weight and whole number of reps.',
                duration: 2500,
                color: 'warning',
              });
              return false;
            }
            void updateSet(db, set.id, {
              weight: toKg(weight, settings.units),
              reps,
              rir: effort === null ? null : effortToRir(effort, settings),
            }).catch(fail);
            return true;
          },
        },
      ],
    });

  const openMenu = () =>
    presentSheet({
      header: data?.workout.name,
      buttons: [
        {
          text: 'Rename',
          handler: () =>
            void presentAlert({
              header: 'Rename workout',
              inputs: [{ name: 'name', value: data?.workout.name ?? '' }],
              buttons: [
                { text: 'Cancel', role: 'cancel' },
                {
                  text: 'Save',
                  handler: (values: { name: string }) =>
                    void updateWorkout(db, workoutId, { name: values.name }).catch(fail),
                },
              ],
            }),
        },
        {
          text: 'Delete workout',
          role: 'destructive',
          handler: () =>
            void presentAlert({
              header: 'Delete workout?',
              message: 'This removes the workout and its sets from your history.',
              buttons: [
                { text: 'Cancel', role: 'cancel' },
                {
                  text: 'Delete',
                  role: 'destructive',
                  handler: () => {
                    deleteWorkout(db, workoutId)
                      .then(() => router.goBack())
                      .catch(fail);
                  },
                },
              ],
            }),
        },
        { text: 'Cancel', role: 'cancel' },
      ],
    });

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <IonButtons slot="start">
            <IonBackButton defaultHref="/tabs/history" />
          </IonButtons>
          <IonTitle>{data?.workout.name ?? 'Workout'}</IonTitle>
          {data && (
            <IonButtons slot="end">
              <IonButton onClick={() => void openMenu()} aria-label="Workout options">
                <IonIcon slot="icon-only" icon={ellipsisHorizontal} />
              </IonButton>
            </IonButtons>
          )}
        </IonToolbar>
      </IonHeader>
      <IonContent className="gc-page">
        {data === null && <p className="gc-banner">This workout no longer exists.</p>}
        {data && (
          <>
            <p className="gc-subtitle" style={{ margin: '14px 20px 12px' }}>
              {formatLongDay(data.workout.startedAt)} · {formatTime(data.workout.startedAt)}
              {data.workout.programName && ` · ${data.workout.programName}`}
            </p>
            <div className="gc-stats">
              <div className="gc-stat">
                <p className="label">Duration</p>
                <p className="value">{durationLabel(data.durationMinutes)}</p>
              </div>
              <div className="gc-stat">
                <p className="label">Sets</p>
                <p className="value">{data.workingSets}</p>
              </div>
              <div className="gc-stat">
                <p className="label">Volume</p>
                <p className="value">{volumeLabel(data.tonnage, settings.units)}</p>
              </div>
            </div>
            {data.workout.exercises.map((exercise) => {
              const summary = data.exercises.find((item) => item.workoutExerciseId === exercise.id);
              const prSets = new Set(summary?.prs.map((pr) => pr.setNumber));
              return (
                <div key={exercise.id} className="gc-card">
                  <div className="gc-spread">
                    <strong>{exercise.exercise.name}</strong>
                    {(summary?.prs.length ?? 0) > 0 && (
                      <span className="gc-chip pr">
                        <IonIcon icon={trophy} aria-hidden />
                        PR
                      </span>
                    )}
                  </div>
                  <div style={{ marginTop: 6 }}>
                    {exercise.sets.map((set) => (
                      <button
                        key={set.id}
                        type="button"
                        onClick={() => void editSet(set)}
                        className="gc-spread num"
                        style={{
                          all: 'unset',
                          boxSizing: 'border-box',
                          display: 'flex',
                          justifyContent: 'space-between',
                          width: '100%',
                          padding: '6px 0',
                          borderTop: '1px solid var(--gc-border)',
                          cursor: 'pointer',
                        }}
                        aria-label={`Edit set ${set.setNumber}`}
                      >
                        <span className="muted" style={{ width: 28 }}>
                          {set.isWarmup ? 'W' : set.setNumber}
                        </span>
                        <span style={{ flex: 1, fontWeight: 600 }}>
                          {set.weight !== null
                            ? `${formatNumber(fromKg(set.weight, settings.units))} ${settings.units}`
                            : '–'}{' '}
                          × {set.reps ?? '–'}
                        </span>
                        <span className="muted">
                          {set.rir !== null &&
                            `${effortLabel(settings)} ${effortValue(set.rir, settings)}`}
                          {prSets.has(set.setNumber) && (
                            <IonIcon
                              icon={trophy}
                              style={{
                                color: 'var(--gc-pr)',
                                marginLeft: 6,
                                verticalAlign: '-2px',
                              }}
                              aria-label="Personal record"
                            />
                          )}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
            <p className="gc-list-meta" style={{ textAlign: 'center' }}>
              Tap a set to edit it.
            </p>
          </>
        )}
      </IonContent>
    </IonPage>
  );
}
