import { IonIcon } from '@ionic/react';
import { checkmark, trophy } from 'ionicons/icons';
import { useState } from 'react';
import { effortToRir, effortValue, setLabel } from '@/app/format';
import { formatNumber, fromKg, toKg, type PRType } from '@/training';
import type { WorkoutSet } from '@/types/domain';
import type { AppSettings } from '@/types/settings';

export interface SetValues {
  /** kg */
  weight: number;
  reps: number;
  rir: number | null;
}

interface Draft {
  weight: string;
  reps: string;
  effort: string;
}

export interface SetPlaceholder {
  /** kg */
  weight: number | null;
  reps: number | null;
  rir: number | null;
}

interface SetRowProps {
  set: WorkoutSet;
  label: string;
  previous: { weight: number; reps: number; rir: number | null } | null;
  placeholder: SetPlaceholder;
  prTypes: readonly PRType[];
  settings: AppSettings;
  allowZeroWeight: boolean;
  onSave: (patch: { weight?: number | null; reps?: number | null; rir?: number | null }) => void;
  onComplete: (values: SetValues) => void;
  onUncomplete: () => void;
  onOpenMenu: () => void;
  onInvalid: (message: string) => void;
}

const PR_LABELS: Record<PRType, string> = { weight: 'Weight PR', reps: 'Rep PR', e1rm: 'e1RM PR' };

function parseNumber(text: string): number | null | 'invalid' {
  const normalized = text.trim().replace(',', '.');
  if (normalized === '') return null;
  const value = Number(normalized);
  return Number.isFinite(value) && value >= 0 ? value : 'invalid';
}

function draftFrom(set: WorkoutSet, settings: AppSettings): Draft {
  return {
    weight: set.weight === null ? '' : formatNumber(fromKg(set.weight, settings.units)),
    reps: set.reps === null ? '' : String(set.reps),
    effort: effortValue(set.rir, settings),
  };
}

/**
 * One set in the logger. Inputs keep a local draft and save on blur; the check button completes the
 * set with the typed values, falling back to the placeholders (previous or target values).
 */
export function SetRow({
  set,
  label,
  previous,
  placeholder,
  prTypes,
  settings,
  allowZeroWeight,
  onSave,
  onComplete,
  onUncomplete,
  onOpenMenu,
  onInvalid,
}: SetRowProps) {
  const source = `${set.weight}|${set.reps}|${set.rir}|${settings.units}|${settings.effortScale}`;
  const [draft, setDraft] = useState<Draft>(() => draftFrom(set, settings));
  const [draftSource, setDraftSource] = useState(source);
  if (source !== draftSource) {
    setDraftSource(source);
    setDraft(draftFrom(set, settings));
  }

  const done = set.completedAt !== null;
  const unit = settings.units;
  const placeholderWeight =
    placeholder.weight === null ? '' : formatNumber(fromKg(placeholder.weight, unit));
  const placeholderReps = placeholder.reps === null ? '' : String(placeholder.reps);
  const placeholderEffort = effortValue(placeholder.rir, settings);

  const parsed = () => {
    const weight = parseNumber(draft.weight);
    const reps = parseNumber(draft.reps);
    const effort = parseNumber(draft.effort);
    return { weight, reps, effort };
  };

  const commitField = (field: keyof Draft) => {
    const value = parseNumber(draft[field]);
    if (value === 'invalid') {
      onInvalid('Enter a valid number.');
      setDraft(draftFrom(set, settings));
      return;
    }
    if (field === 'weight') {
      const kg = value === null ? null : toKg(value, unit);
      if (
        kg !== set.weight &&
        !(kg !== null && set.weight !== null && Math.abs(kg - set.weight) < 1e-9)
      )
        onSave({ weight: kg });
    } else if (field === 'reps') {
      if (value !== null && !Number.isInteger(value)) {
        onInvalid('Reps must be a whole number.');
        setDraft(draftFrom(set, settings));
        return;
      }
      if (value !== set.reps) onSave({ reps: value });
    } else {
      const rir = value === null ? null : effortToRir(value, settings);
      if (rir !== null && (rir < 0 || rir > 10)) {
        onInvalid(
          settings.effortScale === 'rpe'
            ? 'RPE must be between 0 and 10.'
            : 'RIR must be between 0 and 10.',
        );
        setDraft(draftFrom(set, settings));
        return;
      }
      if (rir !== set.rir) onSave({ rir });
    }
  };

  const complete = () => {
    if (done) {
      onUncomplete();
      return;
    }
    const values = parsed();
    if (values.weight === 'invalid' || values.reps === 'invalid' || values.effort === 'invalid') {
      onInvalid('Enter valid numbers before completing the set.');
      return;
    }
    const weightDisplay =
      values.weight ??
      (placeholderWeight === '' ? (allowZeroWeight ? 0 : null) : Number(placeholderWeight));
    const reps = values.reps ?? (placeholderReps === '' ? null : Number(placeholderReps));
    const effort = values.effort ?? (placeholderEffort === '' ? null : Number(placeholderEffort));
    if (weightDisplay === null || reps === null) {
      onInvalid('Enter the weight and reps first.');
      return;
    }
    if (!Number.isInteger(reps) || reps < 1) {
      onInvalid('Reps must be a whole number of at least 1.');
      return;
    }
    const rir = effort === null ? null : effortToRir(effort, settings);
    if (rir !== null && (rir < 0 || rir > 10)) {
      onInvalid('Effort must be between 0 and 10.');
      return;
    }
    onComplete({ weight: toKg(weightDisplay, unit), reps, rir });
  };

  const fillFromPrevious = () => {
    if (!previous || done) return;
    setDraft({
      weight: formatNumber(previous.weight),
      reps: String(previous.reps),
      effort:
        previous.rir === null
          ? ''
          : formatNumber(settings.effortScale === 'rpe' ? 10 - previous.rir : previous.rir, 1),
    });
    onSave({ weight: toKg(previous.weight, unit), reps: previous.reps, rir: previous.rir });
  };

  return (
    <div className={`wk-row ${done ? 'done' : ''}`}>
      <div className="wk-grid">
        <button
          type="button"
          className={`wk-setno ${set.isWarmup ? 'warmup' : ''}`}
          onClick={onOpenMenu}
          aria-label={`Set ${label} options`}
        >
          {label}
        </button>
        <button
          type="button"
          className="wk-prev"
          onClick={fillFromPrevious}
          disabled={!previous || done}
          aria-label="Copy previous"
        >
          {previous
            ? setLabel(
                { weight: toKg(previous.weight, unit), reps: previous.reps, rir: previous.rir },
                settings,
                { bodyweight: allowZeroWeight },
              )
            : '–'}
        </button>
        <input
          className="wk-input"
          inputMode="decimal"
          enterKeyHint="next"
          aria-label={`Weight in ${unit}`}
          placeholder={placeholderWeight}
          value={draft.weight}
          onChange={(event) => setDraft({ ...draft, weight: event.target.value })}
          onBlur={() => commitField('weight')}
        />
        <input
          className="wk-input"
          inputMode="numeric"
          enterKeyHint="next"
          aria-label="Reps"
          placeholder={placeholderReps}
          value={draft.reps}
          onChange={(event) => setDraft({ ...draft, reps: event.target.value })}
          onBlur={() => commitField('reps')}
        />
        <input
          className="wk-input"
          inputMode="decimal"
          enterKeyHint="done"
          aria-label={settings.effortScale === 'rpe' ? 'RPE' : 'Reps in reserve'}
          placeholder={placeholderEffort}
          value={draft.effort}
          onChange={(event) => setDraft({ ...draft, effort: event.target.value })}
          onBlur={() => commitField('effort')}
        />
        <button
          type="button"
          className={`wk-check ${done ? 'done' : ''}`}
          onClick={complete}
          aria-label={done ? 'Mark set as not done' : 'Complete set'}
          aria-pressed={done}
        >
          <IonIcon icon={checkmark} aria-hidden />
        </button>
        {prTypes.length > 0 && (
          <div className="wk-pr">
            {prTypes.map((type) => (
              <span key={type} className="gc-chip pr">
                <IonIcon icon={trophy} aria-hidden />
                {PR_LABELS[type]}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
