import { IonContent, IonPage, IonSpinner } from '@ionic/react';

export function Splash() {
  return (
    <IonPage>
      <IonContent>
        <div style={{ display: 'grid', placeItems: 'center', height: '100%' }}>
          <IonSpinner name="crescent" aria-label="Loading" />
        </div>
      </IonContent>
    </IonPage>
  );
}
