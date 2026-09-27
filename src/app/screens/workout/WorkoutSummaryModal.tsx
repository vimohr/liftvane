import {
  IonButton,
  IonCheckbox,
  IonContent,
  IonFooter,
  IonHeader,
  IonIcon,
  IonItem,
  IonLabel,
  IonList,
  IonModal,
  IonTitle,
  IonToolbar,
  useIonToast,
} from '@ionic/react';
import { trophy, trophyOutline } from 'ionicons/icons';
import { useState } from 'react';
import { useApp } from '@/app/AppContext';
import { countLabel, durationLabel, errorMessage, volumeLabel, weightLabel } from '@/app/format';
import { useLiveQuery } from '@/hooks/useLiveQuery';
import {
  applyProgressionUpdates,
  getProgressionUpdates,
  getWorkoutReview,
} from '@/services/workoutReview';

interface Props {
  workoutId: string | null;
  /** Closes the modal (after saving). */
  onClose: () => void;
  /** Called once the modal has disappeared, however it was dismissed. */
  onDismissed: () => void;
}

/** Shown after finishing: totals, records and the program changes the progression rules call for. */
export function WorkoutSummaryModal({ workoutId, onClose, onDismissed }: Props) {
  const { db, settings } = useApp();
  const [presentToast] = useIonToast();
  const [deselected, setDeselected] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);

  const data = useLiveQuery(
    async (database) => {
      if (!workoutId) return null;
      const [review, updates] = await Promise.all([
        getWorkoutReview(database, workoutId, settings),
        getProgressionUpdates(database, workoutId, settings),
      ]);
      return { review, updates };
    },
    [workoutId, settings],
    ['workouts'],
  );

  const save = async () => {
    if (!data.data) return;
    setSaving(true);
    try {
      await applyProgressionUpdates(
        db,
        data.data.updates.filter((update) => !deselected.has(update.programExerciseId)),
      );
      onClose();
    } catch (error) {
      await presentToast({
        message: `Could not update the program: ${errorMessage(error)}`,
        duration: 3000,
        color: 'danger',
      });
    } finally {
      setSaving(false);
    }
  };

  const review = data.data?.review;
  const updates = data.data?.updates ?? [];

  return (
    <IonModal isOpen={workoutId !== null} canDismiss={!saving} onDidDismiss={onDismissed}>
      <IonHeader>
        <IonToolbar>
          <IonTitle>Workout complete</IonTitle>
        </IonToolbar>
      </IonHeader>
      <IonContent>
        {review && (
          <>
            <div className="wk-summary-hero">
              <IonIcon
                icon={review.prCount > 0 ? trophy : trophyOutline}
                style={{ fontSize: 44, color: 'var(--gc-pr)' }}
                aria-hidden
              />
              <h2>{review.workout.name}</h2>
              <p className="gc-subtitle">
                {review.prCount > 0
                  ? `${review.prCount} new personal record${review.prCount === 1 ? '' : 's'}`
                  : 'Solid work. Consistency builds strength.'}
              </p>
            </div>
            <div className="gc-stats">
              <div className="gc-stat">
                <p className="label">Duration</p>
                <p className="value">{durationLabel(review.durationMinutes)}</p>
              </div>
              <div className="gc-stat">
                <p className="label">Sets</p>
                <p className="value">{review.workingSets}</p>
              </div>
              <div className="gc-stat">
                <p className="label">Volume</p>
                <p className="value">{volumeLabel(review.tonnage, settings.units)}</p>
              </div>
            </div>

            <h3 className="gc-section-title">Exercises</h3>
            <div className="gc-card flush">
              {review.exercises.map((exercise, index) => (
                <div
                  key={exercise.workoutExerciseId}
                  className="gc-spread"
                  style={{
                    padding: '10px 16px',
                    borderTop: index ? '1px solid var(--gc-border)' : undefined,
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600 }}>{exercise.name}</div>
                    <div className="gc-list-meta num">
                      {countLabel(exercise.workingSets, 'set')}
                      {exercise.bestSet && exercise.bestSet.weight > 0
                        ? ` · best ${exercise.bestSet.weight} ${settings.units} × ${exercise.bestSet.reps}`
                        : exercise.bestSet
                          ? ` · best ${countLabel(exercise.bestSet.reps, 'rep')}`
                          : ''}
                    </div>
                  </div>
                  {exercise.prs.length > 0 && (
                    <span className="gc-chip pr">
                      <IonIcon icon={trophy} aria-hidden />
                      PR
                    </span>
                  )}
                </div>
              ))}
            </div>

            {updates.length > 0 && (
              <>
                <h3 className="gc-section-title">Program updates</h3>
                <p className="gc-subtitle" style={{ margin: '0 20px 8px' }}>
                  Your progression rules suggest these target changes for next time.
                </p>
                <IonList inset>
                  {updates.map((update) => (
                    <IonItem key={update.programExerciseId}>
                      <IonCheckbox
                        slot="start"
                        checked={!deselected.has(update.programExerciseId)}
                        onIonChange={(event) => {
                          const next = new Set(deselected);
                          if (event.detail.checked) next.delete(update.programExerciseId);
                          else next.add(update.programExerciseId);
                          setDeselected(next);
                        }}
                        aria-label={`Apply ${update.exerciseName}`}
                      />
                      <IonLabel className="ion-text-wrap">
                        <h3>
                          {update.exerciseName}:{' '}
                          <span className="num">
                            {update.fromKg === null
                              ? 'set target'
                              : weightLabel(update.fromKg, settings)}{' '}
                            → {weightLabel(update.toKg, settings)}
                          </span>
                        </h3>
                        <p>{update.explanation}</p>
                      </IonLabel>
                    </IonItem>
                  ))}
                </IonList>
              </>
            )}
          </>
        )}
      </IonContent>
      <IonFooter>
        <IonToolbar>
          <div className="ion-padding-horizontal">
            <IonButton expand="block" disabled={saving || !data.data} onClick={() => void save()}>
              {updates.length > 0 ? 'Save and update program' : 'Done'}
            </IonButton>
          </div>
        </IonToolbar>
      </IonFooter>
    </IonModal>
  );
}
