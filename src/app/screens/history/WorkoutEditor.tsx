import {
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonInput,
  IonItem,
  IonList,
  IonModal,
  IonTitle,
  IonToolbar,
  useIonActionSheet,
  useIonAlert,
  useIonToast,
} from '@ionic/react';
import { addOutline, closeOutline, ellipsisHorizontal } from 'ionicons/icons';
import { useRef, useState } from 'react';
import { useApp } from '@/app/AppContext';
import { effortLabel, errorMessage, setNumberLabels } from '@/app/format';
import { ExercisePicker } from '@/components/ExercisePicker';
import { saveWorkoutEdit } from '@/db/repositories/workouts';
import type { Exercise, WorkoutDetail } from '@/types/domain';
import {
  draftFromWorkout,
  newExerciseDraft,
  newSetDraft,
  parseWorkoutDraft,
  toDateTimeInput,
  type ExerciseDraft,
  type SetDraft,
} from './workoutDraft';
import '../workout/workout.css';
import './workoutEditor.css';

interface WorkoutEditorProps {
  workout: WorkoutDetail;
  /** Called once the editor has disappeared. */
  onClose: () => void;
}

/** Edits a finished workout as a draft, which is stored as a whole or not at all. */
export function WorkoutEditor({ workout, onClose }: WorkoutEditorProps) {
  const { db, settings } = useApp();
  const [presentAlert] = useIonAlert();
  const [presentSheet] = useIonActionSheet();
  const [presentToast] = useIonToast();
  const modal = useRef<HTMLIonModalElement>(null);
  const saved = useRef(false);
  const [initial] = useState(() => draftFromWorkout(workout, settings));
  const [draft, setDraft] = useState(initial);
  const [latestStart] = useState(() => toDateTimeInput(Date.now()));
  const [saving, setSaving] = useState(false);
  const [picker, setPicker] = useState<{ replaceKey: string | null } | null>(null);
  const changed = JSON.stringify(draft) !== JSON.stringify(initial);

  const setExercises = (update: (exercises: ExerciseDraft[]) => ExerciseDraft[]) =>
    setDraft((current) => ({ ...current, exercises: update(current.exercises) }));

  const removeExercise = (key: string) =>
    setExercises((exercises) => exercises.filter((exercise) => exercise.key !== key));

  const moveExercise = (index: number, direction: -1 | 1) =>
    setExercises((exercises) => {
      const next = [...exercises];
      next.splice(index + direction, 0, ...next.splice(index, 1));
      return next;
    });

  const setSets = (exerciseKey: string, update: (sets: SetDraft[]) => SetDraft[]) =>
    setExercises((exercises) =>
      exercises.map((exercise) =>
        exercise.key === exerciseKey ? { ...exercise, sets: update(exercise.sets) } : exercise,
      ),
    );

  const patchSet = (exerciseKey: string, setKey: string, patch: Partial<SetDraft>) =>
    setSets(exerciseKey, (sets) =>
      sets.map((set) => (set.key === setKey ? { ...set, ...patch } : set)),
    );

  const deleteSet = (exercise: ExerciseDraft, setKey: string) => {
    if (exercise.sets.length === 1) removeExercise(exercise.key);
    else setSets(exercise.key, (sets) => sets.filter((set) => set.key !== setKey));
  };

  const onPick = (exercise: Exercise) => {
    const replaceKey = picker?.replaceKey ?? null;
    if (replaceKey === null) {
      setExercises((exercises) => [...exercises, newExerciseDraft(exercise)]);
    } else {
      setExercises((exercises) =>
        exercises.map((item) => (item.key === replaceKey ? { ...item, exercise } : item)),
      );
    }
  };

  const openMenu = ({ key, exercise }: ExerciseDraft, index: number) =>
    presentSheet({
      header: exercise.name,
      buttons: [
        { text: 'Replace exercise', handler: () => setPicker({ replaceKey: key }) },
        ...(index > 0 ? [{ text: 'Move up', handler: () => moveExercise(index, -1) }] : []),
        ...(index < draft.exercises.length - 1
          ? [{ text: 'Move down', handler: () => moveExercise(index, 1) }]
          : []),
        { text: 'Remove exercise', role: 'destructive', handler: () => removeExercise(key) },
        { text: 'Cancel', role: 'cancel' },
      ],
    });

  const canDismiss = async () => {
    if (saved.current || !changed) return true;
    return new Promise<boolean>((resolve) => {
      void presentAlert({
        header: 'Discard changes?',
        message: 'The workout stays as it was.',
        buttons: [
          { text: 'Keep editing', role: 'cancel' },
          { text: 'Discard', role: 'destructive' },
        ],
        onDidDismiss: (event) => resolve(event.detail.role === 'destructive'),
      });
    });
  };

  const save = async () => {
    setSaving(true);
    try {
      await saveWorkoutEdit(db, workout.id, parseWorkoutDraft(draft, workout, settings));
    } catch (error) {
      setSaving(false);
      await presentToast({ message: errorMessage(error), duration: 4000, color: 'danger' });
      return;
    }
    saved.current = true;
    await modal.current?.dismiss();
  };

  return (
    <>
      <IonModal ref={modal} isOpen canDismiss={canDismiss} onDidDismiss={onClose}>
        <IonHeader>
          <IonToolbar>
            <IonButtons slot="start">
              <IonButton onClick={() => void modal.current?.dismiss()}>Cancel</IonButton>
            </IonButtons>
            <IonTitle>Edit workout</IonTitle>
            <IonButtons slot="end">
              <IonButton strong disabled={saving} onClick={() => void save()}>
                Save
              </IonButton>
            </IonButtons>
          </IonToolbar>
        </IonHeader>
        <IonContent className="gc-page">
          <IonList inset>
            <IonItem>
              <IonInput
                label="Name"
                value={draft.name}
                autocapitalize="words"
                className="ion-text-end"
                onIonInput={({ detail }) => setDraft({ ...draft, name: detail.value ?? '' })}
              />
            </IonItem>
            <IonItem>
              <IonInput
                label="Start"
                type="datetime-local"
                value={draft.start}
                max={latestStart}
                className="ion-text-end we-start"
                onIonInput={({ detail }) => setDraft({ ...draft, start: detail.value ?? '' })}
              />
            </IonItem>
            <IonItem lines="none">
              <IonInput
                label="Duration (min)"
                inputmode="numeric"
                value={draft.minutes}
                className="ion-text-end"
                onIonInput={({ detail }) => setDraft({ ...draft, minutes: detail.value ?? '' })}
              />
            </IonItem>
          </IonList>

          {draft.exercises.map((item, index) => {
            const labels = setNumberLabels(item.sets);
            return (
              <section key={item.key} className="wk-card" aria-label={item.exercise.name}>
                <div className="wk-card-header" style={{ alignItems: 'center' }}>
                  <strong>{item.exercise.name}</strong>
                  <IonButton
                    fill="clear"
                    size="small"
                    onClick={() => void openMenu(item, index)}
                    aria-label="Exercise options"
                  >
                    <IonIcon slot="icon-only" icon={ellipsisHorizontal} />
                  </IonButton>
                </div>
                <div className="we-grid wk-grid-head" aria-hidden>
                  <span>Set</span>
                  <span style={{ textAlign: 'center' }}>{settings.units}</span>
                  <span>Reps</span>
                  <span>{effortLabel(settings)}</span>
                  <span />
                </div>
                {item.sets.map((set, setIndex) => (
                  <div key={set.key} className="we-grid we-row">
                    <button
                      type="button"
                      className={`wk-setno ${set.isWarmup ? 'warmup' : ''}`}
                      aria-pressed={set.isWarmup}
                      aria-label={`Set ${labels[setIndex]}, warm-up`}
                      onClick={() => patchSet(item.key, set.key, { isWarmup: !set.isWarmup })}
                    >
                      {labels[setIndex]}
                    </button>
                    <input
                      className="wk-input"
                      inputMode="decimal"
                      aria-label={`Weight in ${settings.units}`}
                      value={set.weight}
                      onChange={({ target }) =>
                        patchSet(item.key, set.key, { weight: target.value })
                      }
                    />
                    <input
                      className="wk-input"
                      inputMode="numeric"
                      aria-label="Reps"
                      value={set.reps}
                      onChange={({ target }) => patchSet(item.key, set.key, { reps: target.value })}
                    />
                    <input
                      className="wk-input"
                      inputMode="decimal"
                      aria-label={settings.effortScale === 'rpe' ? 'RPE' : 'Reps in reserve'}
                      value={set.effort}
                      onChange={({ target }) =>
                        patchSet(item.key, set.key, { effort: target.value })
                      }
                    />
                    <button
                      type="button"
                      className="we-delete"
                      aria-label={`Delete set ${labels[setIndex]}`}
                      onClick={() => deleteSet(item, set.key)}
                    >
                      <IonIcon icon={closeOutline} aria-hidden />
                    </button>
                  </div>
                ))}
                <IonButton
                  className="wk-add-set"
                  fill="clear"
                  size="small"
                  onClick={() => setSets(item.key, (sets) => [...sets, newSetDraft(sets.at(-1))])}
                >
                  <IonIcon slot="start" icon={addOutline} aria-hidden />
                  Add set
                </IonButton>
              </section>
            );
          })}
          <div className="ion-padding-horizontal">
            <IonButton
              expand="block"
              fill="outline"
              onClick={() => setPicker({ replaceKey: null })}
            >
              <IonIcon slot="start" icon={addOutline} aria-hidden />
              Add exercise
            </IonButton>
          </div>
          <p className="gc-list-meta" style={{ textAlign: 'center' }}>
            Tap a set number to switch between warm-up (W) and working set.
          </p>
          <div className="gc-bottom-spacer" />
        </IonContent>
      </IonModal>
      <ExercisePicker
        isOpen={picker !== null}
        title={picker?.replaceKey ? 'Replace exercise' : 'Add exercise'}
        onClose={() => setPicker(null)}
        onSelect={onPick}
      />
    </>
  );
}
