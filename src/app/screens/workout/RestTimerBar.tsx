import { IonButton, IonFooter } from '@ionic/react';
import { useEffect, useRef } from 'react';
import { useApp } from '@/app/AppContext';
import { clockLabel } from '@/app/format';
import { useNow } from '@/hooks/useNow';
import { useWakeLock } from '@/hooks/useWakeLock';
import { successFeedback } from '@/services/haptics';
import { useRestTimer } from '@/state/restTimer';

const LINGER_MS = 4000;

/** Countdown footer shown while resting between sets. */
export function RestTimerBar() {
  const { platform } = useApp();
  const { endsAt, durationSeconds, label, adjust, stop, expire } = useRestTimer();
  const now = useNow(250, endsAt !== null);
  const alerted = useRef<number | null>(null);
  const remaining = endsAt === null ? 0 : (endsAt - now) / 1000;
  const over = endsAt !== null && remaining <= 0;
  // The native apps schedule a notification. A web app cannot, and a locked phone would hide the
  // end of the rest.
  useWakeLock(platform === 'web' && endsAt !== null);

  useEffect(() => {
    if (!over || endsAt === null || alerted.current === endsAt) return;
    alerted.current = endsAt;
    successFeedback();
    const id = setTimeout(expire, LINGER_MS);
    return () => clearTimeout(id);
  }, [over, endsAt, expire]);

  if (endsAt === null) return null;
  const progress =
    durationSeconds > 0 ? Math.min(1, Math.max(0, 1 - remaining / durationSeconds)) : 1;

  return (
    <IonFooter>
      <div className={`wk-rest ${over ? 'over' : ''}`} role="timer" aria-live="off">
        <div className="wk-rest-bar" aria-hidden>
          <div style={{ width: `${progress * 100}%` }} />
        </div>
        <div className="gc-spread">
          <div style={{ minWidth: 0 }}>
            <div className="wk-rest-time">{over ? 'Go!' : clockLabel(Math.ceil(remaining))}</div>
            <div
              className="gc-list-meta"
              style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
            >
              {over ? 'Rest is over' : label ? `Next: ${label}` : 'Resting'}
            </div>
          </div>
          <div className="gc-row">
            <IonButton fill="outline" size="small" onClick={() => adjust(-15)} disabled={over}>
              −15
            </IonButton>
            <IonButton fill="outline" size="small" onClick={() => adjust(15)} disabled={over}>
              +15
            </IonButton>
            <IonButton size="small" onClick={stop}>
              {over ? 'Close' : 'Skip'}
            </IonButton>
          </div>
        </div>
      </div>
    </IonFooter>
  );
}
