import {
  IonBackButton,
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonItem,
  IonLabel,
  IonList,
  IonPage,
  IonReorder,
  IonReorderGroup,
  IonTitle,
  IonToolbar,
  useIonActionSheet,
  useIonAlert,
  useIonRouter,
  useIonToast,
  type ItemReorderEventDetail,
} from '@ionic/react';
import { addOutline, ellipsisHorizontal } from 'ionicons/icons';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useApp } from '@/app/AppContext';
import { errorMessage, prescriptionLabel, weightLabel } from '@/app/format';
import { ExercisePicker } from '@/components/ExercisePicker';
import { NotFoundError } from '@/db/errors';
import {
  addProgramExercise,
  DEFAULT_PROGRAM_EXERCISE,
  deleteProgramDay,
  deleteProgramExercise,
  getProgramDay,
  getProgramDetail,
  moveProgramExercise,
  renameProgramDay,
} from '@/db/repositories/programs';
import { useLiveQuery } from '@/hooks/useLiveQuery';
import type { Exercise, ProgramExerciseDetail } from '@/types/domain';
import { ProgramExerciseEditor } from './ProgramExerciseEditor';

const RULE_LABELS = {
  double_progression: 'Double progression',
  linear: 'Linear',
  manual: 'Manual',
} as const;

export function ProgramDayPage() {
  const { dayId = '' } = useParams<{ dayId: string }>();
  const { db, settings } = useApp();
  const router = useIonRouter();
  const [presentAlert] = useIonAlert();
  const [presentSheet] = useIonActionSheet();
  const [presentToast] = useIonToast();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [editing, setEditing] = useState<ProgramExerciseDetail | null>(null);

  const day = useLiveQuery(
    async (database) => {
      try {
        const programDay = await getProgramDay(database, dayId);
        const program = await getProgramDetail(database, programDay.programId);
        return program.days.find((candidate) => candidate.id === dayId) ?? null;
      } catch (error) {
        if (error instanceof NotFoundError) return null;
        throw error;
      }
    },
    [dayId],
    ['programs', 'program_days', 'program_exercises', 'exercises'],
  );

  const fail = (error: unknown) =>
    void presentToast({ message: errorMessage(error), duration: 3000, color: 'danger' });

  const addExercise = async (exercise: Exercise) => {
    try {
      const id = await addProgramExercise(db, dayId, {
        ...DEFAULT_PROGRAM_EXERCISE,
        exerciseId: exercise.id,
      });
      const program = await getProgramDetail(db, (await getProgramDay(db, dayId)).programId);
      const created = program.days
        .flatMap((candidate) => candidate.exercises)
        .find((slot) => slot.id === id);
      if (created) setEditing(created);
    } catch (error) {
      fail(error);
    }
  };

  const onReorder = (event: CustomEvent<ItemReorderEventDetail>) => {
    const slots = day.data?.exercises ?? [];
    const moved = slots[event.detail.from];
    event.detail.complete();
    if (moved) void moveProgramExercise(db, moved.id, event.detail.to).catch(fail);
  };

  const openMenu = () =>
    presentSheet({
      header: day.data?.name,
      buttons: [
        {
          text: 'Rename day',
          handler: () =>
            void presentAlert({
              header: 'Rename day',
              inputs: [{ name: 'name', value: day.data?.name ?? '' }],
              buttons: [
                { text: 'Cancel', role: 'cancel' },
                {
                  text: 'Save',
                  handler: (values: { name: string }) =>
                    void renameProgramDay(db, dayId, values.name).catch(fail),
                },
              ],
            }),
        },
        {
          text: 'Delete day',
          role: 'destructive',
          handler: () =>
            void presentAlert({
              header: 'Delete this day?',
              message: 'Logged workouts stay in your history.',
              buttons: [
                { text: 'Cancel', role: 'cancel' },
                {
                  text: 'Delete',
                  role: 'destructive',
                  handler: () => {
                    deleteProgramDay(db, dayId)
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

  const remove = (slot: ProgramExerciseDetail) => {
    setEditing(null);
    void deleteProgramExercise(db, slot.id).catch(fail);
  };

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <IonButtons slot="start">
            <IonBackButton defaultHref="/tabs/program" />
          </IonButtons>
          <IonTitle>{day.data?.name ?? 'Day'}</IonTitle>
          {day.data && (
            <IonButtons slot="end">
              <IonButton onClick={() => void openMenu()} aria-label="Day options">
                <IonIcon slot="icon-only" icon={ellipsisHorizontal} />
              </IonButton>
            </IonButtons>
          )}
        </IonToolbar>
      </IonHeader>
      <IonContent className="gc-page">
        {day.data === null && <p className="gc-banner">This day no longer exists.</p>}
        {day.data && (
          <>
            <p className="gc-subtitle" style={{ margin: '14px 20px 0' }}>
              Tap an exercise to edit its prescription and progression. Drag the handles to reorder.
            </p>
            <IonList inset>
              <IonReorderGroup disabled={false} onIonReorderEnd={onReorder}>
                {day.data.exercises.map((slot) => (
                  <IonItem key={slot.id} button detail={false} onClick={() => setEditing(slot)}>
                    <IonLabel>
                      <h2 style={{ fontWeight: 600 }}>{slot.exercise.name}</h2>
                      <p className="num">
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
                      </p>
                      <p>{RULE_LABELS[slot.progressionRule.type]}</p>
                    </IonLabel>
                    <IonReorder slot="end" />
                  </IonItem>
                ))}
              </IonReorderGroup>
            </IonList>
            <div className="ion-padding-horizontal">
              <IonButton expand="block" fill="outline" onClick={() => setPickerOpen(true)}>
                <IonIcon slot="start" icon={addOutline} aria-hidden />
                Add exercise
              </IonButton>
            </div>
          </>
        )}
      </IonContent>
      <ExercisePicker
        isOpen={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSelect={(exercise) => void addExercise(exercise)}
      />
      <ProgramExerciseEditor slot={editing} onClose={() => setEditing(null)} onRemove={remove} />
    </IonPage>
  );
}
