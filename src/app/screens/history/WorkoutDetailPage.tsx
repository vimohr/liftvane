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
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useApp } from '@/app/AppContext';
import {
  durationLabel,
  effortLabel,
  effortValue,
  errorMessage,
  formatLongDay,
  formatTime,
  setNumberLabels,
  volumeLabel,
} from '@/app/format';
import { NotFoundError } from '@/db/errors';
import { deleteWorkout, updateWorkout } from '@/db/repositories/workouts';
import { useLiveQuery } from '@/hooks/useLiveQuery';
import { getWorkoutReview } from '@/services/workoutReview';
import { formatNumber, fromKg } from '@/training';
import { WorkoutEditor } from './WorkoutEditor';

export function WorkoutDetailPage() {
  const { workoutId = '' } = useParams<{ workoutId: string }>();
  const { db, settings } = useApp();
  const router = useIonRouter();
  const [presentAlert] = useIonAlert();
  const [presentSheet] = useIonActionSheet();
  const [presentToast] = useIonToast();
  const [editing, setEditing] = useState(false);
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
              {data.workout.completedAt !== null && (
                <IonButton onClick={() => setEditing(true)}>Edit</IonButton>
              )}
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
              const labels = setNumberLabels(exercise.sets);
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
                    {exercise.sets.map((set, index) => (
                      <button
                        key={set.id}
                        type="button"
                        onClick={() => setEditing(true)}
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
                          {labels[index]}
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
          </>
        )}
      </IonContent>
      {editing && data && (
        <WorkoutEditor workout={data.workout} onClose={() => setEditing(false)} />
      )}
    </IonPage>
  );
}
