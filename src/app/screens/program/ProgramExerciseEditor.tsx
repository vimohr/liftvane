import {
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonInput,
  IonItem,
  IonLabel,
  IonList,
  IonListHeader,
  IonModal,
  IonNote,
  IonSelect,
  IonSelectOption,
  IonTextarea,
  IonTitle,
  IonToggle,
  IonToolbar,
  useIonToast,
} from '@ionic/react';
import { useState } from 'react';
import { useApp } from '@/app/AppContext';
import { effortLabel, errorMessage } from '@/app/format';
import { updateProgramExercise } from '@/db/repositories/programs';
import { incrementFor } from '@/services/insights';
import {
  describeProgressionRule,
  formatNumber,
  fromKg,
  roundTo,
  toKg,
  type ProgressionRule,
} from '@/training';
import type { ProgramExerciseDetail } from '@/types/domain';

interface Props {
  slot: ProgramExerciseDetail | null;
  onClose: () => void;
  onRemove: (slot: ProgramExerciseDetail) => void;
}

type RuleType = ProgressionRule['type'];

interface FormState {
  sets: string;
  minReps: string;
  maxReps: string;
  rir: string;
  weight: string;
  rest: string;
  ruleType: RuleType;
  requiredSuccesses: string;
  increment: string;
  deload: boolean;
  deloadAfter: string;
  deloadPercent: string;
  notes: string;
  coachNote: string;
}

const REST_OPTIONS = ['', '60', '90', '120', '150', '180', '240', '300'];

function initialState(
  slot: ProgramExerciseDetail,
  units: 'kg' | 'lb',
  effortScale: 'rir' | 'rpe',
): FormState {
  const rule = slot.progressionRule;
  const deload = rule.type === 'manual' ? null : rule.deload;
  const rirValue =
    slot.targetRir === null
      ? ''
      : formatNumber(effortScale === 'rpe' ? 10 - slot.targetRir : slot.targetRir, 1);
  return {
    sets: String(slot.targetSets),
    minReps: String(slot.minReps),
    maxReps: String(slot.maxReps),
    rir: rirValue,
    weight: slot.targetWeight === null ? '' : formatNumber(fromKg(slot.targetWeight, units)),
    rest: slot.restSeconds === null ? '' : String(slot.restSeconds),
    ruleType: rule.type,
    requiredSuccesses: rule.type === 'double_progression' ? String(rule.requiredSuccesses) : '1',
    increment:
      rule.type !== 'manual' && rule.increment !== null
        ? formatNumber(fromKg(rule.increment, units))
        : '',
    deload: deload !== null,
    deloadAfter: String(deload?.afterFailures ?? 3),
    deloadPercent: String(Math.round((deload?.percent ?? 0.1) * 100)),
    notes: slot.notes,
    coachNote: slot.coachNote,
  };
}

const toNumber = (text: string) => (text.trim() === '' ? null : Number(text.replace(',', '.')));

export function ProgramExerciseEditor({ slot, onClose, onRemove }: Props) {
  return (
    <IonModal isOpen={slot !== null} onDidDismiss={onClose}>
      {slot && <EditorBody key={slot.id} slot={slot} onClose={onClose} onRemove={onRemove} />}
    </IonModal>
  );
}

function EditorBody({
  slot,
  onClose,
  onRemove,
}: {
  slot: ProgramExerciseDetail;
  onClose: () => void;
  onRemove: (slot: ProgramExerciseDetail) => void;
}) {
  const { db, settings } = useApp();
  const [presentToast] = useIonToast();
  const [form, setForm] = useState<FormState>(() =>
    initialState(slot, settings.units, settings.effortScale),
  );
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((current) => ({ ...current, [key]: value }));
  const unit = settings.units;

  const buildRule = (): ProgressionRule => {
    if (form.ruleType === 'manual') return { type: 'manual' };
    const incrementDisplay = toNumber(form.increment);
    const increment = incrementDisplay === null ? null : roundTo(toKg(incrementDisplay, unit), 4);
    const deload = form.deload
      ? { afterFailures: Number(form.deloadAfter), percent: Number(form.deloadPercent) / 100 }
      : null;
    if (form.ruleType === 'linear') return { type: 'linear', increment, deload };
    return {
      type: 'double_progression',
      increment,
      requiredSuccesses: Number(form.requiredSuccesses),
      deload,
    };
  };

  const save = async () => {
    setSaving(true);
    try {
      const effort = toNumber(form.rir);
      const weight = toNumber(form.weight);
      await updateProgramExercise(db, slot.id, {
        targetSets: Number(form.sets),
        minReps: Number(form.minReps),
        maxReps: Number(form.maxReps),
        targetRir: effort === null ? null : settings.effortScale === 'rpe' ? 10 - effort : effort,
        targetWeight: weight === null ? null : toKg(weight, unit),
        restSeconds: form.rest === '' ? null : Number(form.rest),
        progressionRule: buildRule(),
        notes: form.notes,
        coachNote: form.coachNote,
      });
      onClose();
    } catch (error) {
      await presentToast({ message: errorMessage(error), duration: 3000, color: 'danger' });
    } finally {
      setSaving(false);
    }
  };

  const rule = buildRule();
  const defaultStep = incrementFor({ ...slot, progressionRule: { type: 'manual' } }, settings);
  const ruleIncrement =
    rule.type !== 'manual' && rule.increment !== null ? fromKg(rule.increment, unit) : defaultStep;
  const ruleDescription = describeProgressionRule(rule, `${formatNumber(ruleIncrement)} ${unit}`);

  const numberInput = (
    label: string,
    key: keyof FormState,
    options: { decimal?: boolean; placeholder?: string } = {},
  ) => (
    <IonItem>
      <IonInput
        label={label}
        labelPlacement="start"
        inputmode={options.decimal ? 'decimal' : 'numeric'}
        value={form[key] as string}
        placeholder={options.placeholder}
        onIonInput={(event) => set(key, String(event.detail.value ?? '') as never)}
        style={{ textAlign: 'right' }}
      />
    </IonItem>
  );

  return (
    <>
      <IonHeader>
        <IonToolbar>
          <IonButtons slot="start">
            <IonButton onClick={onClose}>Cancel</IonButton>
          </IonButtons>
          <IonTitle>{slot.exercise.name}</IonTitle>
          <IonButtons slot="end">
            <IonButton strong disabled={saving} onClick={() => void save()}>
              Save
            </IonButton>
          </IonButtons>
        </IonToolbar>
      </IonHeader>
      <IonContent>
        <IonList inset>
          <IonListHeader>
            <IonLabel>Prescription</IonLabel>
          </IonListHeader>
          {numberInput('Sets', 'sets')}
          {numberInput('Reps from', 'minReps')}
          {numberInput('Reps to', 'maxReps')}
          {numberInput(`Target ${effortLabel(settings)}`, 'rir', {
            decimal: true,
            placeholder: 'optional',
          })}
          {numberInput(`Load (${unit})`, 'weight', {
            decimal: true,
            placeholder: 'set after first session',
          })}
          <IonItem>
            <IonSelect
              label="Rest"
              value={form.rest}
              onIonChange={(event) => set('rest', String(event.detail.value ?? ''))}
            >
              {REST_OPTIONS.map((value) => (
                <IonSelectOption key={value} value={value}>
                  {value === ''
                    ? `Default (${settings.defaultRestSeconds} s)`
                    : `${Number(value) / 60} min`}
                </IonSelectOption>
              ))}
            </IonSelect>
          </IonItem>
        </IonList>

        <IonList inset>
          <IonListHeader>
            <IonLabel>Progression</IonLabel>
          </IonListHeader>
          <IonItem>
            <IonSelect
              label="Rule"
              value={form.ruleType}
              onIonChange={(event) => set('ruleType', event.detail.value as RuleType)}
            >
              <IonSelectOption value="double_progression">Double progression</IonSelectOption>
              <IonSelectOption value="linear">Linear</IonSelectOption>
              <IonSelectOption value="manual">Manual</IonSelectOption>
            </IonSelect>
          </IonItem>
          {form.ruleType === 'double_progression' && (
            <IonItem>
              <IonSelect
                label="Successes needed"
                value={form.requiredSuccesses}
                onIonChange={(event) => set('requiredSuccesses', String(event.detail.value))}
              >
                {['1', '2', '3'].map((value) => (
                  <IonSelectOption key={value} value={value}>
                    {value}
                  </IonSelectOption>
                ))}
              </IonSelect>
            </IonItem>
          )}
          {form.ruleType !== 'manual' && (
            <>
              {numberInput(`Increment (${unit})`, 'increment', {
                decimal: true,
                placeholder: `default ${formatNumber(defaultStep)}`,
              })}
              <IonItem>
                <IonToggle
                  checked={form.deload}
                  onIonChange={(event) => set('deload', event.detail.checked)}
                >
                  Deload after repeated misses
                </IonToggle>
              </IonItem>
              {form.deload && (
                <>
                  {numberInput('Deload after misses', 'deloadAfter')}
                  {numberInput('Deload (%)', 'deloadPercent')}
                </>
              )}
            </>
          )}
          <IonItem lines="none">
            <IonNote style={{ padding: '8px 0', lineHeight: 1.4 }}>{ruleDescription}</IonNote>
          </IonItem>
        </IonList>

        <IonList inset>
          <IonListHeader>
            <IonLabel>Notes</IonLabel>
          </IonListHeader>
          <IonItem>
            <IonTextarea
              aria-label="Notes"
              autoGrow
              placeholder="Cues, setup, machine settings…"
              value={form.notes}
              onIonInput={(event) => set('notes', String(event.detail.value ?? ''))}
            />
          </IonItem>
          {form.coachNote && (
            <IonItem>
              <IonLabel className="ion-text-wrap">
                <p>Coach note</p>
                <h3>{form.coachNote}</h3>
              </IonLabel>
              <IonButton
                slot="end"
                fill="clear"
                color="medium"
                onClick={() => set('coachNote', '')}
              >
                Clear
              </IonButton>
            </IonItem>
          )}
        </IonList>

        <div className="ion-padding">
          <IonButton expand="block" fill="clear" color="danger" onClick={() => onRemove(slot)}>
            Remove from this day
          </IonButton>
        </div>
      </IonContent>
    </>
  );
}
