import {
  IonBackButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonPage,
  IonTitle,
  IonToolbar,
} from '@ionic/react';
import { useParams } from 'react-router-dom';
import { getExercise } from '@/db/repositories/exercises';
import { useLiveQuery } from '@/hooks/useLiveQuery';
import { ExerciseDetailView } from './ExerciseDetailView';

export function ExerciseDetailPage() {
  const { exerciseId = '' } = useParams<{ exerciseId: string }>();
  const exercise = useLiveQuery((db) => getExercise(db, exerciseId), [exerciseId], ['exercises']);
  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <IonButtons slot="start">
            <IonBackButton defaultHref="/tabs/progress" />
          </IonButtons>
          <IonTitle>{exercise.data?.name ?? 'Exercise'}</IonTitle>
        </IonToolbar>
      </IonHeader>
      <IonContent>{exerciseId && <ExerciseDetailView exerciseId={exerciseId} />}</IonContent>
    </IonPage>
  );
}
