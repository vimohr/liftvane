import { IonIcon, IonLabel, IonRouterOutlet, IonTabBar, IonTabButton, IonTabs } from '@ionic/react';
import {
  barbellOutline,
  chatbubblesOutline,
  listOutline,
  statsChartOutline,
  todayOutline,
} from 'ionicons/icons';
import { Navigate, Route } from 'react-router-dom';
import { ChatPage } from './screens/coach/ChatPage';
import { CoachPage } from './screens/coach/CoachPage';
import { HistoryPage } from './screens/history/HistoryPage';
import { WorkoutDetailPage } from './screens/history/WorkoutDetailPage';
import { ProgramDayPage } from './screens/program/ProgramDayPage';
import { ProgramPage } from './screens/program/ProgramPage';
import { ExerciseDetailPage } from './screens/progress/ExerciseDetailPage';
import { ProgressPage } from './screens/progress/ProgressPage';
import { TodayPage } from './screens/today/TodayPage';

export function Tabs() {
  return (
    <IonTabs>
      <IonRouterOutlet>
        <Route path="today" element={<TodayPage />} />
        <Route path="history" element={<HistoryPage />} />
        <Route path="history/:workoutId" element={<WorkoutDetailPage />} />
        <Route path="progress" element={<ProgressPage />} />
        <Route path="progress/:exerciseId" element={<ExerciseDetailPage />} />
        <Route path="program" element={<ProgramPage />} />
        <Route path="program/day/:dayId" element={<ProgramDayPage />} />
        <Route path="coach" element={<CoachPage />} />
        <Route path="coach/:conversationId" element={<ChatPage />} />
        <Route index element={<Navigate to="today" replace />} />
      </IonRouterOutlet>
      <IonTabBar slot="bottom">
        <IonTabButton tab="today" href="/tabs/today">
          <IonIcon icon={todayOutline} aria-hidden />
          <IonLabel>Today</IonLabel>
        </IonTabButton>
        <IonTabButton tab="history" href="/tabs/history">
          <IonIcon icon={listOutline} aria-hidden />
          <IonLabel>History</IonLabel>
        </IonTabButton>
        <IonTabButton tab="progress" href="/tabs/progress">
          <IonIcon icon={statsChartOutline} aria-hidden />
          <IonLabel>Progress</IonLabel>
        </IonTabButton>
        <IonTabButton tab="program" href="/tabs/program">
          <IonIcon icon={barbellOutline} aria-hidden />
          <IonLabel>Program</IonLabel>
        </IonTabButton>
        <IonTabButton tab="coach" href="/tabs/coach">
          <IonIcon icon={chatbubblesOutline} aria-hidden />
          <IonLabel>Coach</IonLabel>
        </IonTabButton>
      </IonTabBar>
    </IonTabs>
  );
}
