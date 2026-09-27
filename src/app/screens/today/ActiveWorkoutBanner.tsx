import { IonButton, IonIcon } from '@ionic/react';
import { timeOutline } from 'ionicons/icons';
import { clockLabel, countLabel } from '@/app/format';
import { useNow } from '@/hooks/useNow';
import type { WorkoutDetail } from '@/types/domain';

export function ActiveWorkoutBanner({ workout }: { workout: WorkoutDetail }) {
  const now = useNow(1000);
  const sets = workout.exercises.flatMap((exercise) => exercise.sets);
  const done = sets.filter((set) => set.completedAt !== null).length;
  return (
    <div className="gc-card" style={{ borderColor: 'var(--gc-accent)' }}>
      <p className="gc-kicker">Workout in progress</p>
      <div className="gc-spread">
        <h2 className="gc-title" style={{ fontSize: 22 }}>
          {workout.name}
        </h2>
        <span className="gc-chip accent num">
          <IonIcon icon={timeOutline} aria-hidden />
          {clockLabel((now - workout.startedAt) / 1000)}
        </span>
      </div>
      <p className="gc-subtitle num">
        {done} of {countLabel(sets.length, 'set')} done
      </p>
      <IonButton expand="block" routerLink="/workout" style={{ marginTop: 12 }}>
        Resume workout
      </IonButton>
    </div>
  );
}
