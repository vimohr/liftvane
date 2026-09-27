import { IonButton, IonIcon, useIonToast } from '@ionic/react';
import { checkmarkCircle, closeCircle, sparkles } from 'ionicons/icons';
import { useState } from 'react';
import { acceptProposal, rejectProposal } from '@/agent/proposals';
import { useApp } from '@/app/AppContext';
import { errorMessage } from '@/app/format';
import { successFeedback } from '@/services/haptics';
import type { CoachProposal } from '@/types/domain';

const STATUS_LABELS: Record<CoachProposal['status'], string> = {
  pending: 'Awaiting your decision',
  accepted: 'Applied',
  rejected: 'Rejected',
  superseded: 'Replaced by a newer suggestion',
  failed: 'Not applied',
};

/** A coach suggestion. Only the Accept button changes data, through deterministic code. */
export function ProposalCard({ proposal }: { proposal: CoachProposal }) {
  const { db } = useApp();
  const [presentToast] = useIonToast();
  const [busy, setBusy] = useState(false);
  const pending = proposal.status === 'pending';

  const accept = async () => {
    setBusy(true);
    try {
      const outcome = await acceptProposal(db, proposal.id);
      if (outcome.status === 'accepted') {
        successFeedback();
        await presentToast({ message: 'Program updated.', duration: 1800, color: 'success' });
      } else {
        await presentToast({ message: outcome.error, duration: 3500, color: 'warning' });
      }
    } catch (error) {
      await presentToast({ message: errorMessage(error), duration: 3000, color: 'danger' });
    } finally {
      setBusy(false);
    }
  };

  const reject = async () => {
    setBusy(true);
    try {
      await rejectProposal(db, proposal.id);
    } catch (error) {
      await presentToast({ message: errorMessage(error), duration: 3000, color: 'danger' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={`ch-proposal ${pending ? '' : 'resolved'}`} aria-label="Coach proposal">
      <p className="gc-kicker" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        <IonIcon
          icon={pending ? sparkles : proposal.status === 'accepted' ? checkmarkCircle : closeCircle}
          aria-hidden
        />
        {pending ? 'Coach proposes' : STATUS_LABELS[proposal.status]}
      </p>
      <h4 className="num">{proposal.summary}</h4>
      {proposal.reason && <p>{proposal.reason}</p>}
      {proposal.error && !pending && <p>{proposal.error}</p>}
      {pending && (
        <div className="gc-row">
          <IonButton size="small" disabled={busy} onClick={() => void accept()}>
            Accept
          </IonButton>
          <IonButton
            size="small"
            fill="outline"
            color="medium"
            disabled={busy}
            onClick={() => void reject()}
          >
            Reject
          </IonButton>
        </div>
      )}
    </section>
  );
}
