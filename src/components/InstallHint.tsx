import { IonButton, IonIcon, useIonToast } from '@ionic/react';
import { shareOutline } from 'ionicons/icons';
import { useApp } from '@/app/AppContext';
import { errorMessage } from '@/app/format';
import { isIos, isStandalone } from '@/services/webPlatform';
import { useWebApp } from '@/state/webApp';

/**
 * Offers to install the web app: a button where the browser supports it, instructions on iOS,
 * where only the user can add a page to the home screen.
 */
export function InstallHint() {
  const { platform } = useApp();
  const { installPrompt, installHintDismissed, dismissInstallHint, install } = useWebApp();
  const [presentToast] = useIonToast();
  if (platform !== 'web' || installHintDismissed || isStandalone()) return null;
  const ios = isIos();
  if (!ios && !installPrompt) return null;
  return (
    <section className="gc-card" aria-labelledby="install-hint-title">
      <h2 id="install-hint-title" className="gc-title">
        Install as an app
      </h2>
      <p className="gc-subtitle" style={{ margin: '6px 0 12px', lineHeight: 1.45 }}>
        {ios ? (
          <>
            In Safari, tap Share <IonIcon icon={shareOutline} aria-hidden />, then “Add to Home
            Screen”. Install before you log workouts: the installed app keeps its own data, separate
            from Safari.
          </>
        ) : (
          'Opens full screen from the home screen and works offline.'
        )}
      </p>
      <div className="gc-row">
        {installPrompt && (
          <IonButton
            style={{ flex: 1 }}
            onClick={() =>
              void install().catch((error: unknown) =>
                presentToast({ message: errorMessage(error), duration: 3000, color: 'danger' }),
              )
            }
          >
            Install
          </IonButton>
        )}
        <IonButton fill="outline" onClick={dismissInstallHint}>
          Dismiss
        </IonButton>
      </div>
    </section>
  );
}
