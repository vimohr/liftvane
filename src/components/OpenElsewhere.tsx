import { IonButton, IonContent, IonIcon, IonPage } from '@ionic/react';
import { browsersOutline } from 'ionicons/icons';

/** Shown in a web app window after another window has taken over the database. */
export function OpenElsewhere() {
  return (
    <IonPage>
      <IonContent className="ion-padding">
        <div className="gc-empty" role="alert">
          <IonIcon icon={browsersOutline} aria-hidden />
          <h2>Liftvane is open in another window</h2>
          <p>Only one window at a time can use your workout data.</p>
          <IonButton onClick={() => window.location.reload()}>Use it here</IonButton>
        </div>
      </IonContent>
    </IonPage>
  );
}
