import { IonButton, IonIcon, useIonActionSheet, useIonAlert } from '@ionic/react';
import { addOutline, arrowDownOutline, arrowUpOutline, ellipsisHorizontal } from 'ionicons/icons';
import { effortLabel, prescriptionLabel, weightLabel } from '@/app/format';
import { toKg, type PRType } from '@/training';
import type { WorkoutExerciseDetail } from '@/types/domain';
import type { AppSettings } from '@/types/settings';
import type { ExerciseLiveContext } from '@/services/workoutReview';
import { SetRow, type SetPlaceholder, type SetValues } from './SetRow';

export interface ExerciseCardActions {
  onSaveSet: (
    setId: string,
    patch: { weight?: number | null; reps?: number | null; rir?: number | null },
  ) => void;
  onCompleteSet: (
    setId: string,
    values: SetValues,
    exercise: WorkoutExerciseDetail,
    setIndex: number,
  ) => void;
  onUncompleteSet: (setId: string) => void;
  onToggleWarmup: (setId: string, isWarmup: boolean) => void;
  onDeleteSet: (setId: string) => void;
  onAddSet: (exercise: WorkoutExerciseDetail) => void;
  onOpenHistory: (exercise: WorkoutExerciseDetail) => void;
  onReplace: (exercise: WorkoutExerciseDetail) => void;
  onRemove: (exercise: WorkoutExerciseDetail) => void;
  onMove: (exercise: WorkoutExerciseDetail, direction: -1 | 1) => void;
  onApplyProgression: (exercise: WorkoutExerciseDetail, weightKg: number) => void;
  onInvalid: (message: string) => void;
}

interface ExerciseCardProps extends ExerciseCardActions {
  exercise: WorkoutExerciseDetail;
  index: number;
  count: number;
  context: ExerciseLiveContext | undefined;
  prFlags: PRType[][];
  settings: AppSettings;
}

/** Working sets are numbered 1..n; warm-up sets are labelled W. */
function setLabels(exercise: WorkoutExerciseDetail): string[] {
  let working = 0;
  return exercise.sets.map((set) => (set.isWarmup ? 'W' : String(++working)));
}

export function ExerciseCard(props: ExerciseCardProps) {
  const { exercise, index, count, context, prFlags, settings } = props;
  const [presentSheet] = useIonActionSheet();
  const [presentAlert] = useIonAlert();
  const labels = setLabels(exercise);
  const target = exercise.target;
  const progression = context?.progression;
  const suggestion = progression?.suggestion;
  const suggestedKg = progression?.suggestedLoadKg ?? null;
  const targetKg = target?.weight ?? null;
  const showHint =
    suggestion !== undefined &&
    (suggestion.action === 'increase_load' || suggestion.action === 'deload') &&
    suggestedKg !== null &&
    (targetKg === null || Math.abs(suggestedKg - targetKg) > 1e-6);
  const previousSets = context?.previous?.sets ?? [];
  const allowZeroWeight =
    exercise.exercise.equipment === 'bodyweight' || exercise.exercise.equipment === 'band';

  const placeholderFor = (setIndex: number): SetPlaceholder => {
    // Prefer the working set above in this session, then the prescription, then last session.
    const current = exercise.sets[setIndex]!;
    const previous = previousSets[setIndex];
    const previousKg = previous ? toKg(previous.weight, settings.units) : null;
    if (current.isWarmup) return { weight: previousKg, reps: previous?.reps ?? null, rir: null };
    const above = exercise.sets[setIndex - 1];
    const aboveWorking = above && !above.isWarmup && above.weight !== null ? above : undefined;
    return {
      weight: aboveWorking?.weight ?? targetKg ?? previousKg,
      reps: aboveWorking?.reps ?? previous?.reps ?? target?.minReps ?? null,
      rir: target?.rir ?? null,
    };
  };

  const openSetMenu = (setId: string, isWarmup: boolean) =>
    presentSheet({
      header: 'Set options',
      buttons: [
        {
          text: isWarmup ? 'Mark as working set' : 'Mark as warm-up',
          handler: () => props.onToggleWarmup(setId, !isWarmup),
        },
        { text: 'Delete set', role: 'destructive', handler: () => props.onDeleteSet(setId) },
        { text: 'Cancel', role: 'cancel' },
      ],
    });

  const openMenu = () =>
    presentSheet({
      header: exercise.exercise.name,
      buttons: [
        { text: 'History and records', handler: () => props.onOpenHistory(exercise) },
        { text: 'Replace exercise', handler: () => props.onReplace(exercise) },
        ...(index > 0 ? [{ text: 'Move up', handler: () => props.onMove(exercise, -1) }] : []),
        ...(index < count - 1
          ? [{ text: 'Move down', handler: () => props.onMove(exercise, 1) }]
          : []),
        {
          text: 'Remove exercise',
          role: 'destructive',
          handler: () =>
            void presentAlert({
              header: 'Remove exercise?',
              message: `${exercise.exercise.name} and its sets will be removed from this workout.`,
              buttons: [
                { text: 'Cancel', role: 'cancel' },
                { text: 'Remove', role: 'destructive', handler: () => props.onRemove(exercise) },
              ],
            }),
        },
        { text: 'Cancel', role: 'cancel' },
      ],
    });

  return (
    <section className="wk-card" aria-label={exercise.exercise.name}>
      <div className="wk-card-header">
        <div style={{ minWidth: 0 }}>
          <button
            type="button"
            className="wk-exercise-name"
            onClick={() => props.onOpenHistory(exercise)}
          >
            {exercise.exercise.name}
          </button>
          <p className="wk-target num">
            {target ? prescriptionLabel(target, settings) : 'Free exercise'}
            {targetKg !== null && ` · ${weightLabel(targetKg, settings)}`}
          </p>
        </div>
        <IonButton
          fill="clear"
          size="small"
          onClick={() => void openMenu()}
          aria-label="Exercise options"
        >
          <IonIcon slot="icon-only" icon={ellipsisHorizontal} />
        </IonButton>
      </div>

      {showHint && suggestion && (
        <div className={`wk-hint ${suggestion.action === 'deload' ? 'deload' : ''}`}>
          <button
            type="button"
            style={{
              all: 'unset',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
            }}
            onClick={() =>
              void presentAlert({
                header: 'Progression',
                message: suggestion.explanation,
                buttons: ['OK'],
              })
            }
          >
            <IonIcon
              icon={suggestion.action === 'deload' ? arrowDownOutline : arrowUpOutline}
              aria-hidden
            />
            <span>
              {suggestion.action === 'deload' ? 'Deload to' : 'Ready for'}{' '}
              <strong className="num">{weightLabel(suggestedKg, settings)}</strong>
            </span>
          </button>
          <IonButton size="small" onClick={() => props.onApplyProgression(exercise, suggestedKg!)}>
            Use
          </IonButton>
        </div>
      )}

      {exercise.notes && <p className="wk-note">{exercise.notes}</p>}

      <div className="wk-grid wk-grid-head" aria-hidden>
        <span>Set</span>
        <span>Previous</span>
        <span>{settings.units}</span>
        <span>Reps</span>
        <span>{effortLabel(settings)}</span>
        <span />
      </div>
      {exercise.sets.map((set, setIndex) => (
        <SetRow
          key={set.id}
          set={set}
          label={labels[setIndex]!}
          previous={previousSets[setIndex] ?? null}
          placeholder={placeholderFor(setIndex)}
          prTypes={prFlags[setIndex] ?? []}
          settings={settings}
          allowZeroWeight={allowZeroWeight}
          onSave={(patch) => props.onSaveSet(set.id, patch)}
          onComplete={(values) => props.onCompleteSet(set.id, values, exercise, setIndex)}
          onUncomplete={() => props.onUncompleteSet(set.id)}
          onOpenMenu={() => void openSetMenu(set.id, set.isWarmup)}
          onInvalid={props.onInvalid}
        />
      ))}
      <IonButton
        className="wk-add-set"
        fill="clear"
        size="small"
        onClick={() => props.onAddSet(exercise)}
      >
        <IonIcon slot="start" icon={addOutline} aria-hidden />
        Add set
      </IonButton>
    </section>
  );
}
