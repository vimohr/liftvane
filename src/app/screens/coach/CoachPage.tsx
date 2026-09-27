import {
  IonButton,
  IonContent,
  IonHeader,
  IonIcon,
  IonItem,
  IonItemOption,
  IonItemOptions,
  IonItemSliding,
  IonLabel,
  IonList,
  IonPage,
  IonTitle,
  IonToolbar,
  useIonToast,
} from '@ionic/react';
import { addOutline, chatbubblesOutline, cloudOfflineOutline, keyOutline } from 'ionicons/icons';
import { useEffect } from 'react';
import { useApp } from '@/app/AppContext';
import { errorMessage, relativeDay } from '@/app/format';
import { deleteConversation, listConversations } from '@/db/repositories/coach';
import { useLiveQuery } from '@/hooks/useLiveQuery';
import { useCoachKey } from '@/state/coachKey';
import { useConnectivity } from '@/state/connectivity';

export function CoachPage() {
  const { db, settings } = useApp();
  const [presentToast] = useIonToast();
  const online = useConnectivity((state) => state.online);
  const { hasKey, refresh } = useCoachKey();
  const conversations = useLiveQuery(
    (database) => listConversations(database),
    [],
    ['coach_conversations', 'coach_messages'],
  );

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const configured = settings.ai.enabled && hasKey === true;

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <IonTitle>Coach</IonTitle>
        </IonToolbar>
      </IonHeader>
      <IonContent className="gc-page">
        {!online && (
          <p className="gc-banner warning" role="status">
            <IonIcon icon={cloudOfflineOutline} aria-hidden />
            AI coach is unavailable while offline. Your workout data and progression features still
            work normally.
          </p>
        )}

        {!configured && hasKey !== null && (
          <div className="gc-card" style={{ marginTop: 16 }}>
            <p className="gc-kicker">Optional</p>
            <h2 className="gc-title">Set up the AI coach</h2>
            <p className="gc-subtitle" style={{ margin: '6px 0 12px', lineHeight: 1.45 }}>
              The coach answers questions about your training by reading your logs through a few
              safe tools. It uses your own OpenRouter API key and can run on free models. Your data
              stays on this phone except for what a question needs.
            </p>
            <IonButton routerLink="/settings">
              <IonIcon slot="start" icon={keyOutline} aria-hidden />
              {settings.ai.enabled ? 'Add API key' : 'Enable in Settings'}
            </IonButton>
          </div>
        )}

        {configured && (
          <div className="ion-padding">
            <IonButton expand="block" routerLink="/tabs/coach/new" disabled={!online}>
              <IonIcon slot="start" icon={addOutline} aria-hidden />
              New conversation
            </IonButton>
          </div>
        )}

        {(conversations.data?.length ?? 0) > 0 ? (
          <IonList inset>
            {conversations.data!.map((conversation) => (
              <IonItemSliding key={conversation.id}>
                <IonItem routerLink={`/tabs/coach/${conversation.id}`} detail>
                  <IonLabel>
                    <h3>{conversation.title}</h3>
                    <p>{relativeDay(conversation.updatedAt)}</p>
                  </IonLabel>
                </IonItem>
                <IonItemOptions side="end">
                  <IonItemOption
                    color="danger"
                    onClick={() =>
                      deleteConversation(db, conversation.id).catch((error: unknown) =>
                        presentToast({
                          message: errorMessage(error),
                          duration: 3000,
                          color: 'danger',
                        }),
                      )
                    }
                  >
                    Delete
                  </IonItemOption>
                </IonItemOptions>
              </IonItemSliding>
            ))}
          </IonList>
        ) : (
          configured && (
            <div className="gc-empty">
              <IonIcon icon={chatbubblesOutline} aria-hidden />
              <h2>Ask about your training</h2>
              <p>
                “Should I increase my bench today?” The coach checks your logs and progression rules
                before answering.
              </p>
            </div>
          )
        )}
      </IonContent>
    </IonPage>
  );
}
