import {
  IonBackButton,
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonModal,
  IonPage,
  IonTitle,
  IonToolbar,
  useIonAlert,
  useIonRouter,
  useIonToast,
} from '@ionic/react';
import { addOutline, barbellOutline, trashOutline } from 'ionicons/icons';
import { useMemo, useState } from 'react';
import { useApp } from '@/app/AppContext';
import { clockLabel, errorMessage } from '@/app/format';
import { ExercisePicker } from '@/components/ExercisePicker';
import { updateProgramExercise } from '@/db/repositories/programs';
import {
  addSet,
  addWorkoutExercise,
  completeSet,
  deleteSet,
  deleteWorkout,
  finishWorkout,
  getActiveWorkoutId,
  getWorkoutDetail,
  moveWorkoutExercise,
  removeWorkoutExercise,
  replaceWorkoutExercise,
  uncompleteSet,
  updateSet,
  updateWorkoutExerciseTargetWeight,
} from '@/db/repositories/workouts';
import { useLiveQuery } from '@/hooks/useLiveQuery';
import { useNow } from '@/hooks/useNow';
import { successFeedback, tapFeedback } from '@/services/haptics';
import { getWorkoutLiveContext, prFlagsForExercise } from '@/services/workoutReview';
import { useRestTimer } from '@/state/restTimer';
import type { Exercise, WorkoutDetail, WorkoutExerciseDetail } from '@/types/domain';
import { ExerciseDetailView } from '../progress/ExerciseDetailView';
import { ExerciseCard, type ExerciseCardActions } from './ExerciseCard';
import { RestTimerBar } from './RestTimerBar';
import { WorkoutSummaryModal } from './WorkoutSummaryModal';
import './workout.css';

type PickerMode = { kind: 'add' } | { kind: 'replace'; workoutExerciseId: string } | null;

export function WorkoutPage() {
  const { db, settings } = useApp();
  const router = useIonRouter();
  const [presentToast] = useIonToast();
  const [presentAlert] = useIonAlert();
  const startRest = useRestTimer((state) => state.start);
  const stopRest = useRestTimer((state) => state.stop);
  const [picker, setPicker] = useState<PickerMode>(null);
  const [historyExercise, setHistoryExercise] = useState<Exercise | null>(null);
  const [finishedId, setFinishedId] = useState<string | null>(null);
  const now = useNow(1000);

  const workout = useLiveQuery(
    async (database) => {
      const id = await getActiveWorkoutId(database);
      return id ? getWorkoutDetail(database, id) : null;
    },
    [],
    ['workouts', 'workout_exercises', 'sets', 'exercises'],
  );
  const detail = workout.data ?? null;
  const structureKey = detail
    ? `${detail.id}:${detail.exercises.map((exercise) => `${exercise.id}/${exercise.exerciseId}/${exercise.target?.weight}`).join(',')}`
    : '';

  const context = useLiveQuery(
    async (database) => (detail ? getWorkoutLiveContext(database, detail, settings) : new Map()),
    [structureKey, settings],
    ['workouts', 'workout_exercises', 'program_exercises'],
  );

  const prFlags = useMemo(() => {
    const flags = new Map<string, ReturnType<typeof prFlagsForExercise>>();
    if (!detail || !context.data) return flags;
    for (const exercise of detail.exercises) {
      const history = context.data.get(exercise.id)?.history ?? [];
      flags.set(exercise.id, prFlagsForExercise(detail, exercise, history, settings));
    }
    return flags;
  }, [detail, context.data, settings]);

  const fail = (action: string) => (error: unknown) => {
    void presentToast({
      message: `${action}: ${errorMessage(error)}`,
      duration: 3000,
      color: 'danger',
    });
  };

  const run = (action: string, work: () => Promise<unknown>) => {
    work().catch(fail(action));
  };

  const nextSetLabel = (
    exercise: WorkoutExerciseDetail,
    setIndex: number,
    current: WorkoutDetail,
  ) => {
    const remaining = exercise.sets.slice(setIndex + 1).find((set) => set.completedAt === null);
    if (remaining) return `${exercise.exercise.name} · set ${remaining.setNumber}`;
    const nextExercise = current.exercises.find(
      (candidate) =>
        candidate.sortOrder > exercise.sortOrder &&
        candidate.sets.some((set) => set.completedAt === null),
    );
    return nextExercise ? nextExercise.exercise.name : 'Finish workout';
  };

  const actions: ExerciseCardActions = {
    onSaveSet: (setId, patch) => run('Could not save the set', () => updateSet(db, setId, patch)),
    onCompleteSet: (setId, values, exercise, setIndex) =>
      run('Could not complete the set', async () => {
        await completeSet(db, setId, values);
        tapFeedback();
        const set = exercise.sets[setIndex];
        const rest = exercise.restSeconds ?? settings.defaultRestSeconds;
        if (detail && rest > 0) {
          startRest(
            set?.isWarmup ? Math.min(60, rest) : rest,
            nextSetLabel(exercise, setIndex, detail),
          );
        }
      }),
    onUncompleteSet: (setId) => run('Could not update the set', () => uncompleteSet(db, setId)),
    onToggleWarmup: (setId, isWarmup) =>
      run('Could not update the set', () => updateSet(db, setId, { isWarmup })),
    onDeleteSet: (setId) => run('Could not delete the set', () => deleteSet(db, setId)),
    onAddSet: (exercise) => run('Could not add a set', () => addSet(db, exercise.id)),
    onOpenHistory: (exercise) => setHistoryExercise(exercise.exercise),
    onReplace: (exercise) => setPicker({ kind: 'replace', workoutExerciseId: exercise.id }),
    onRemove: (exercise) =>
      run('Could not remove the exercise', () => removeWorkoutExercise(db, exercise.id)),
    onMove: (exercise, direction) =>
      run('Could not move the exercise', () =>
        moveWorkoutExercise(db, exercise.id, exercise.sortOrder + direction),
      ),
    onApplyProgression: (exercise, weightKg) =>
      run('Could not apply the new target', async () => {
        await db.transaction(async (tx) => {
          await updateWorkoutExerciseTargetWeight(tx, exercise.id, weightKg);
          if (exercise.programExerciseId) {
            await updateProgramExercise(tx, exercise.programExerciseId, { targetWeight: weightKg });
          }
        });
        successFeedback();
      }),
    onInvalid: (message) => void presentToast({ message, duration: 2200, color: 'warning' }),
  };

  const onPick = (exercise: Exercise) => {
    if (!detail || !picker) return;
    if (picker.kind === 'add') {
      run('Could not add the exercise', () =>
        addWorkoutExercise(db, detail.id, exercise.id, { initialSets: 3 }),
      );
    } else {
      run('Could not replace the exercise', () =>
        replaceWorkoutExercise(db, picker.workoutExerciseId, exercise.id),
      );
    }
  };

  const discard = () =>
    presentAlert({
      header: 'Discard workout?',
      message: 'All sets logged in this workout will be deleted.',
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Discard',
          role: 'destructive',
          handler: () =>
            run('Could not discard the workout', async () => {
              if (!detail) return;
              await deleteWorkout(db, detail.id);
              stopRest();
              leave();
            }),
        },
      ],
    });

  const finish = async (completeFilledSets: boolean) => {
    if (!detail) return;
    try {
      await finishWorkout(db, detail.id, { completeFilledSets });
      stopRest();
      successFeedback();
      setFinishedId(detail.id);
    } catch (error) {
      fail('Could not finish the workout')(error);
    }
  };

  const confirmFinish = () => {
    if (!detail) return;
    const sets = detail.exercises.flatMap((exercise) => exercise.sets);
    const completed = sets.filter((set) => set.completedAt !== null).length;
    const filled = sets.filter(
      (set) => set.completedAt === null && set.weight !== null && set.reps !== null && set.reps > 0,
    ).length;
    if (completed === 0 && filled === 0) {
      void presentAlert({
        header: 'No completed sets',
        message: 'Complete at least one set to save this workout, or discard it.',
        buttons: [
          { text: 'Keep training', role: 'cancel' },
          { text: 'Discard workout', role: 'destructive', handler: () => void discard() },
        ],
      });
      return;
    }
    if (filled > 0) {
      void presentAlert({
        header: 'Unchecked sets',
        message: `${filled} set${filled === 1 ? ' has' : 's have'} values but ${filled === 1 ? 'is' : 'are'} not checked. Count ${filled === 1 ? 'it' : 'them'} as done?`,
        buttons: [
          { text: 'Cancel', role: 'cancel' },
          ...(completed > 0 ? [{ text: 'Drop them', handler: () => void finish(false) }] : []),
          { text: 'Count as done', handler: () => void finish(true) },
        ],
      });
      return;
    }
    const pending = sets.length - completed;
    void presentAlert({
      header: 'Finish workout?',
      message:
        pending > 0
          ? `${pending} empty set${pending === 1 ? '' : 's'} will be removed.`
          : 'Great session.',
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: 'Finish', handler: () => void finish(false) },
      ],
    });
  };

  const leave = () => {
    if (router.canGoBack()) router.goBack();
    else router.push('/tabs/today', 'root', 'replace');
  };

  const leaveAfterSummary = () => {
    setFinishedId(null);
    leave();
  };

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <IonButtons slot="start">
            <IonBackButton defaultHref="/tabs/today" text="" />
          </IonButtons>
          <IonTitle>
            {detail ? detail.name : 'Workout'}
            {detail && (
              <div className="gc-list-meta num" style={{ fontWeight: 500 }}>
                {clockLabel((now - detail.startedAt) / 1000)}
              </div>
            )}
          </IonTitle>
          {detail && (
            <IonButtons slot="end">
              <IonButton strong color="success" onClick={confirmFinish}>
                Finish
              </IonButton>
            </IonButtons>
          )}
        </IonToolbar>
      </IonHeader>
      <IonContent className="gc-page">
        {!workout.loading && !detail && finishedId === null && (
          <div className="gc-empty">
            <IonIcon icon={barbellOutline} aria-hidden />
            <h2>No workout in progress</h2>
            <p>Start a workout from the Today tab.</p>
            <IonButton routerLink="/tabs/today" routerDirection="back">
              Go to Today
            </IonButton>
          </div>
        )}
        {detail && (
          <div style={{ paddingTop: 10 }}>
            {detail.exercises.map((exercise, index) => (
              <ExerciseCard
                key={exercise.id}
                exercise={exercise}
                index={index}
                count={detail.exercises.length}
                context={context.data?.get(exercise.id)}
                prFlags={prFlags.get(exercise.id) ?? []}
                settings={settings}
                {...actions}
              />
            ))}
            <div className="ion-padding-horizontal">
              <IonButton expand="block" fill="outline" onClick={() => setPicker({ kind: 'add' })}>
                <IonIcon slot="start" icon={addOutline} aria-hidden />
                Add exercise
              </IonButton>
              <IonButton expand="block" fill="clear" color="danger" onClick={() => void discard()}>
                <IonIcon slot="start" icon={trashOutline} aria-hidden />
                Discard workout
              </IonButton>
            </div>
            <div className="gc-bottom-spacer" />
          </div>
        )}
      </IonContent>
      <RestTimerBar />

      <ExercisePicker
        isOpen={picker !== null}
        title={picker?.kind === 'replace' ? 'Replace exercise' : 'Add exercise'}
        onClose={() => setPicker(null)}
        onSelect={onPick}
      />

      <IonModal isOpen={historyExercise !== null} onDidDismiss={() => setHistoryExercise(null)}>
        <IonHeader>
          <IonToolbar>
            <IonTitle>{historyExercise?.name}</IonTitle>
            <IonButtons slot="end">
              <IonButton onClick={() => setHistoryExercise(null)}>Close</IonButton>
            </IonButtons>
          </IonToolbar>
        </IonHeader>
        <IonContent>
          {historyExercise && <ExerciseDetailView exerciseId={historyExercise.id} />}
        </IonContent>
      </IonModal>

      <WorkoutSummaryModal
        workoutId={finishedId}
        onClose={() => setFinishedId(null)}
        onDismissed={leaveAfterSummary}
      />
    </IonPage>
  );
}
