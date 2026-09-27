import {
  IonButton,
  IonContent,
  IonHeader,
  IonIcon,
  IonItem,
  IonItemDivider,
  IonItemGroup,
  IonLabel,
  IonList,
  IonPage,
  IonTitle,
  IonToolbar,
} from '@ionic/react';
import { calendarOutline } from 'ionicons/icons';
import { Fragment, useState } from 'react';
import { useApp } from '@/app/AppContext';
import {
  countLabel,
  durationLabel,
  formatDay,
  formatMonth,
  formatTime,
  volumeLabel,
} from '@/app/format';
import { listWorkoutSummaries } from '@/db/repositories/workouts';
import { useLiveQuery } from '@/hooks/useLiveQuery';
import { fromKg } from '@/training';
import type { WorkoutSummary } from '@/types/domain';

const PAGE = 30;

export function HistoryPage() {
  const { settings } = useApp();
  const [limit, setLimit] = useState(PAGE);
  const workouts = useLiveQuery(
    (db) => listWorkoutSummaries(db, { limit: limit + 1 }),
    [limit],
    ['workouts', 'workout_exercises', 'sets'],
  );
  const items = workouts.data?.slice(0, limit) ?? [];
  const hasMore = (workouts.data?.length ?? 0) > limit;

  const groups: { month: string; items: WorkoutSummary[] }[] = [];
  for (const item of items) {
    const month = formatMonth(item.startedAt);
    const group = groups.at(-1);
    if (group && group.month === month) group.items.push(item);
    else groups.push({ month, items: [item] });
  }

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <IonTitle>History</IonTitle>
        </IonToolbar>
      </IonHeader>
      <IonContent className="gc-page">
        {workouts.data && items.length === 0 && (
          <div className="gc-empty">
            <IonIcon icon={calendarOutline} aria-hidden />
            <h2>No workouts yet</h2>
            <p>Completed workouts are listed here. Everything is stored on this device.</p>
            <IonButton routerLink="/tabs/today">Start a workout</IonButton>
          </div>
        )}
        <IonList>
          {groups.map((group) => (
            <IonItemGroup key={group.month}>
              <IonItemDivider sticky>
                <IonLabel>{group.month}</IonLabel>
              </IonItemDivider>
              {group.items.map((workout) => (
                <IonItem key={workout.id} routerLink={`/tabs/history/${workout.id}`} detail>
                  <IonLabel>
                    <h2 style={{ fontWeight: 600 }}>{workout.name}</h2>
                    <p>
                      {formatDay(workout.startedAt)} · {formatTime(workout.startedAt)}
                      {workout.completedAt !== null &&
                        ` · ${durationLabel(Math.round((workout.completedAt - workout.startedAt) / 60_000))}`}
                    </p>
                    <p className="num">
                      {countLabel(workout.completedSets, 'set')} ·{' '}
                      {volumeLabel(fromKg(workout.tonnage, settings.units), settings.units)}
                    </p>
                    <p>
                      {workout.exerciseNames.slice(0, 4).map((name, index) => (
                        <Fragment key={`${name}-${index}`}>
                          {index > 0 && ', '}
                          {name}
                        </Fragment>
                      ))}
                      {workout.exerciseNames.length > 4 && ` +${workout.exerciseNames.length - 4}`}
                    </p>
                  </IonLabel>
                </IonItem>
              ))}
            </IonItemGroup>
          ))}
        </IonList>
        {hasMore && (
          <div className="ion-padding">
            <IonButton expand="block" fill="outline" onClick={() => setLimit(limit + PAGE)}>
              Show older workouts
            </IonButton>
          </div>
        )}
      </IonContent>
    </IonPage>
  );
}
