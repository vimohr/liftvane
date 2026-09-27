import { SplashScreen } from '@capacitor/splash-screen';
import { IonButton, IonContent, IonIcon, IonPage } from '@ionic/react';
import { useEffect } from 'react';
import { alertCircleOutline } from 'ionicons/icons';
import { DatabaseTooNewError, MigrationError } from '@/db/migrate';
import { errorMessage } from '@/app/format';

export function FatalError({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  useEffect(() => {
    SplashScreen.hide().catch((hideError: unknown) =>
      console.warn('Could not hide the splash screen', hideError),
    );
  }, []);
  const title =
    error instanceof MigrationError
      ? 'Your data could not be upgraded'
      : error instanceof DatabaseTooNewError
        ? 'Please update the app'
        : 'Something went wrong';
  const hint =
    error instanceof MigrationError
      ? 'Your workout data has not been changed. Restart the app to try again; if the problem persists, keep the app installed and report the message below.'
      : 'Your workout data is stored on this device and has not been deleted.';
  return (
    <IonPage>
      <IonContent className="ion-padding">
        <div className="gc-empty" role="alert">
          <IonIcon icon={alertCircleOutline} aria-hidden />
          <h2>{title}</h2>
          <p>{hint}</p>
          <p className="num" style={{ fontSize: 13, wordBreak: 'break-word' }}>
            {errorMessage(error)}
          </p>
          {onRetry && <IonButton onClick={onRetry}>Try again</IonButton>}
        </div>
      </IonContent>
    </IonPage>
  );
}
