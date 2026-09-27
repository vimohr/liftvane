import {
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonInput,
  IonItem,
  IonLabel,
  IonList,
  IonModal,
  IonSearchbar,
  IonSegment,
  IonSegmentButton,
  IonSelect,
  IonSelectOption,
  IonTitle,
  IonToolbar,
  useIonToast,
} from '@ionic/react';
import { addOutline, checkmarkCircle } from 'ionicons/icons';
import { useMemo, useState } from 'react';
import { useApp } from '@/app/AppContext';
import { categoryLabel, equipmentLabel, errorMessage, muscleLabel } from '@/app/format';
import { createCustomExercise, listExercises, searchExercises } from '@/db/repositories/exercises';
import { getExerciseUsage } from '@/db/repositories/history';
import { useLiveQuery } from '@/hooks/useLiveQuery';
import {
  EQUIPMENT,
  EXERCISE_CATEGORIES,
  MUSCLES,
  type Equipment,
  type Exercise,
  type ExerciseCategory,
  type Muscle,
} from '@/types/domain';

interface ExercisePickerProps {
  isOpen: boolean;
  title?: string;
  onClose: () => void;
  onSelect: (exercise: Exercise) => void;
}

type CategoryFilter = ExerciseCategory | 'all';

export function ExercisePicker({
  isOpen,
  title = 'Add exercise',
  onClose,
  onSelect,
}: ExercisePickerProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<CategoryFilter>('all');
  const [creating, setCreating] = useState(false);

  const library = useLiveQuery(
    async (db) => ({ exercises: await listExercises(db), usage: await getExerciseUsage(db) }),
    [],
    ['exercises', 'workouts'],
  );

  const results = useMemo(() => {
    if (!library.data) return [];
    const { exercises, usage } = library.data;
    const inCategory =
      category === 'all'
        ? exercises
        : exercises.filter((exercise) => exercise.category === category);
    const boost = new Map([...usage.values()].map((entry) => [entry.exerciseId, entry.sessions]));
    if (query.trim() !== '') return searchExercises(inCategory, query, 50, boost);
    // Without a query: recently used first, then alphabetical.
    return [...inCategory].sort((a, b) => {
      const lastA = usage.get(a.id)?.lastPerformed ?? 0;
      const lastB = usage.get(b.id)?.lastPerformed ?? 0;
      return lastB - lastA || a.name.localeCompare(b.name);
    });
  }, [library.data, category, query]);

  const close = () => {
    setQuery('');
    setCreating(false);
    onClose();
  };

  return (
    <IonModal isOpen={isOpen} onDidDismiss={close}>
      <IonHeader>
        <IonToolbar>
          <IonButtons slot="start">
            <IonButton onClick={close}>Cancel</IonButton>
          </IonButtons>
          <IonTitle>{creating ? 'New exercise' : title}</IonTitle>
          {!creating && (
            <IonButtons slot="end">
              <IonButton onClick={() => setCreating(true)} aria-label="Create exercise">
                <IonIcon slot="icon-only" icon={addOutline} />
              </IonButton>
            </IonButtons>
          )}
        </IonToolbar>
        {!creating && (
          <>
            <IonToolbar>
              <IonSearchbar
                value={query}
                debounce={100}
                placeholder="Search exercises"
                onIonInput={(event) => setQuery(event.detail.value ?? '')}
              />
            </IonToolbar>
            <IonToolbar>
              <IonSegment
                scrollable
                value={category}
                onIonChange={(event) =>
                  setCategory((event.detail.value as CategoryFilter) ?? 'all')
                }
              >
                <IonSegmentButton value="all">
                  <IonLabel>All</IonLabel>
                </IonSegmentButton>
                {EXERCISE_CATEGORIES.map((value) => (
                  <IonSegmentButton key={value} value={value}>
                    <IonLabel>{categoryLabel(value)}</IonLabel>
                  </IonSegmentButton>
                ))}
              </IonSegment>
            </IonToolbar>
          </>
        )}
      </IonHeader>
      <IonContent>
        {creating ? (
          <CreateExerciseForm
            initialName={query}
            onCancel={() => setCreating(false)}
            onCreated={(exercise) => {
              onSelect(exercise);
              close();
            }}
          />
        ) : (
          <IonList>
            {results.map((exercise) => (
              <IonItem
                key={exercise.id}
                button
                detail={false}
                onClick={() => {
                  onSelect(exercise);
                  close();
                }}
              >
                <IonLabel>
                  <h3>{exercise.name}</h3>
                  <p>
                    {equipmentLabel(exercise.equipment)} ·{' '}
                    {exercise.primaryMuscles.map(muscleLabel).join(', ')}
                    {exercise.isCustom ? ' · Custom' : ''}
                  </p>
                </IonLabel>
                {(library.data?.usage.get(exercise.id)?.sessions ?? 0) > 0 && (
                  <span className="gc-chip num" slot="end">
                    {library.data?.usage.get(exercise.id)?.sessions}×
                  </span>
                )}
              </IonItem>
            ))}
            {library.data && results.length === 0 && (
              <div className="gc-empty">
                <p>No exercise matches “{query}”.</p>
                <IonButton onClick={() => setCreating(true)}>
                  Create “{query.trim() || 'new exercise'}”
                </IonButton>
              </div>
            )}
          </IonList>
        )}
      </IonContent>
    </IonModal>
  );
}

function CreateExerciseForm({
  initialName,
  onCancel,
  onCreated,
}: {
  initialName: string;
  onCancel: () => void;
  onCreated: (exercise: Exercise) => void;
}) {
  const { db } = useApp();
  const [presentToast] = useIonToast();
  const [name, setName] = useState(initialName.trim());
  const [category, setCategory] = useState<ExerciseCategory>('chest');
  const [equipment, setEquipment] = useState<Equipment>('barbell');
  const [primary, setPrimary] = useState<Muscle[]>([]);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      const exercise = await createCustomExercise(db, {
        name,
        category,
        equipment,
        mechanic: primary.length > 1 ? 'compound' : 'isolation',
        primaryMuscles: primary,
        secondaryMuscles: [],
      });
      onCreated(exercise);
    } catch (error) {
      await presentToast({ message: errorMessage(error), duration: 3000, color: 'danger' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <IonList inset>
      <IonItem>
        <IonInput
          label="Name"
          labelPlacement="stacked"
          value={name}
          autocapitalize="words"
          placeholder="e.g. Pendulum Squat"
          onIonInput={(event) => setName(String(event.detail.value ?? ''))}
        />
      </IonItem>
      <IonItem>
        <IonSelect
          label="Category"
          value={category}
          onIonChange={(event) => setCategory(event.detail.value as ExerciseCategory)}
        >
          {EXERCISE_CATEGORIES.map((value) => (
            <IonSelectOption key={value} value={value}>
              {categoryLabel(value)}
            </IonSelectOption>
          ))}
        </IonSelect>
      </IonItem>
      <IonItem>
        <IonSelect
          label="Equipment"
          value={equipment}
          onIonChange={(event) => setEquipment(event.detail.value as Equipment)}
        >
          {EQUIPMENT.map((value) => (
            <IonSelectOption key={value} value={value}>
              {equipmentLabel(value)}
            </IonSelectOption>
          ))}
        </IonSelect>
      </IonItem>
      <IonItem>
        <IonSelect
          label="Main muscles"
          multiple
          value={primary}
          onIonChange={(event) => setPrimary(event.detail.value as Muscle[])}
        >
          {MUSCLES.map((value) => (
            <IonSelectOption key={value} value={value}>
              {muscleLabel(value)}
            </IonSelectOption>
          ))}
        </IonSelect>
      </IonItem>
      <div className="ion-padding gc-row">
        <IonButton fill="outline" onClick={onCancel}>
          Back
        </IonButton>
        <IonButton
          style={{ flex: 1 }}
          disabled={saving || name.trim().length < 2 || primary.length === 0}
          onClick={() => void save()}
        >
          <IonIcon slot="start" icon={checkmarkCircle} aria-hidden />
          Create exercise
        </IonButton>
      </div>
    </IonList>
  );
}
