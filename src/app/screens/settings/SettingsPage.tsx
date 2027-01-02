import {
  IonBackButton,
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonInput,
  IonItem,
  IonLabel,
  IonList,
  IonListHeader,
  IonNote,
  IonPage,
  IonSegment,
  IonSegmentButton,
  IonSelect,
  IonSelectOption,
  IonTextarea,
  IonTitle,
  IonToggle,
  IonToolbar,
  useIonAlert,
  useIonToast,
} from '@ionic/react';
import { checkmarkCircle, keyOutline, warningOutline } from 'ionicons/icons';
import { useEffect, useState } from 'react';
import { fetchKeyInfo, type ModelInfo } from '@/agent/providers/openrouter';
import { useApp } from '@/app/AppContext';
import { errorMessage, relativeDay } from '@/app/format';
import { wipeAllData } from '@/db/backup';
import { deleteAllConversations } from '@/db/repositories/coach';
import { countCompletedWorkouts } from '@/db/repositories/workouts';
import { useLiveQuery } from '@/hooks/useLiveQuery';
import { loadDemoData } from '@/services/demoData';
import type { DeepPartial } from '@/db/repositories/settings';
import { getLastBackupAt, restoreSavedBackup, saveBackup } from '@/services/backupReminder';
import { getModelCatalog } from '@/services/coach';
import { pickTextFile } from '@/services/files';
import {
  getPreciseAlertStatus,
  requestPreciseAlerts,
  type PreciseAlertStatus,
} from '@/services/restNotifications';
import {
  isSecureStorageAvailable,
  getOpenRouterKey,
  removeOpenRouterKey,
  setOpenRouterKey,
} from '@/services/secureStorage';
import { useCoachKey } from '@/state/coachKey';
import { useConnectivity } from '@/state/connectivity';
import { formatNumber } from '@/training';
import {
  AUTO_FREE_MODEL,
  BACKUP_REMINDER_INTERVALS,
  COACHING_STYLES,
  EXPERIENCE_LEVELS,
  INCREMENT_CLASSES,
  type AppSettings,
  type CoachingStyle,
  type ExperienceLevel,
} from '@/types/settings';
import packageInfo from '../../../../package.json';
import { useAppUpdates } from '@/state/appUpdates';
import { AndroidUpdateSettings } from './AndroidUpdateSettings';
import { clearRecoveryBackups } from '@/services/updateBackups';

const STYLE_LABELS: Record<CoachingStyle, string> = {
  general: 'General strength',
  hypertrophy: 'Hypertrophy',
  powerlifting: 'Powerlifting',
  beginner: 'Beginner friendly',
  minimalist: 'Minimalist',
};

const REMINDER_LABELS: Record<AppSettings['backupReminderDays'], string> = {
  1: 'Every day',
  7: 'Every week',
  14: 'Every 2 weeks',
  30: 'Every 30 days',
  0: 'Never',
};

const INCREMENT_LABELS = {
  barbell: 'Barbell',
  dumbbell: 'Dumbbell',
  machine: 'Machine / cable',
  other: 'Other',
} as const;

export function SettingsPage() {
  const version =
    useAppUpdates((state) => state.result?.installed.versionName) ?? packageInfo.version;
  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <IonButtons slot="start">
            <IonBackButton defaultHref="/tabs/today" />
          </IonButtons>
          <IonTitle>Settings</IonTitle>
        </IonToolbar>
      </IonHeader>
      <IonContent className="gc-page">
        <TrainingSettings />
        <ProfileSettings />
        <CoachSettings />
        <AndroidUpdateSettings />
        <DataSettings />
        <p
          className="gc-list-meta"
          style={{ textAlign: 'center', padding: '8px 24px 24px', lineHeight: 1.5 }}
        >
          Liftvane {version} · Your training data is stored only on this device. The AI coach, when
          enabled, sends only the data a question needs to OpenRouter.
        </p>
      </IonContent>
    </IonPage>
  );
}

function useSettingsUpdater() {
  const { updateSettings } = useApp();
  const [presentToast] = useIonToast();
  return (patch: DeepPartial<AppSettings>) =>
    updateSettings(patch).catch((error: unknown) =>
      presentToast({ message: errorMessage(error), duration: 3000, color: 'danger' }),
    );
}

function TrainingSettings() {
  const { settings, platform } = useApp();
  const update = useSettingsUpdater();
  const unit = settings.units;
  return (
    <IonList inset>
      <IonListHeader>
        <IonLabel>Training</IonLabel>
      </IonListHeader>
      <IonItem>
        <IonLabel>Units</IonLabel>
        <IonSegment
          slot="end"
          style={{ width: 140 }}
          value={unit}
          onIonChange={(event) => void update({ units: event.detail.value as 'kg' | 'lb' })}
        >
          <IonSegmentButton value="kg">
            <IonLabel>kg</IonLabel>
          </IonSegmentButton>
          <IonSegmentButton value="lb">
            <IonLabel>lb</IonLabel>
          </IonSegmentButton>
        </IonSegment>
      </IonItem>
      <IonItem>
        <IonSelect
          label="Effort scale"
          value={settings.effortScale}
          onIonChange={(event) => void update({ effortScale: event.detail.value as 'rir' | 'rpe' })}
        >
          <IonSelectOption value="rir">RIR (reps in reserve)</IonSelectOption>
          <IonSelectOption value="rpe">RPE (1–10)</IonSelectOption>
        </IonSelect>
      </IonItem>
      <IonItem>
        <IonSelect
          label="Default rest"
          value={settings.defaultRestSeconds}
          onIonChange={(event) => void update({ defaultRestSeconds: Number(event.detail.value) })}
        >
          {[0, 60, 90, 120, 150, 180, 240, 300].map((seconds) => (
            <IonSelectOption key={seconds} value={seconds}>
              {seconds === 0 ? 'No timer' : `${formatNumber(seconds / 60, 1)} min`}
            </IonSelectOption>
          ))}
        </IonSelect>
      </IonItem>
      <PreciseRestAlerts />
      {platform === 'web' && (
        <IonItem>
          <IonNote style={{ padding: '6px 0', lineHeight: 1.4 }}>
            The rest timer keeps the screen on. The web app cannot alert you while it is in the
            background.
          </IonNote>
        </IonItem>
      )}
      <IonItem>
        <IonSelect
          label="Week starts on"
          value={settings.weekStartsOn}
          onIonChange={(event) =>
            void update({ weekStartsOn: Number(event.detail.value) as 0 | 1 })
          }
        >
          <IonSelectOption value={1}>Monday</IonSelectOption>
          <IonSelectOption value={0}>Sunday</IonSelectOption>
        </IonSelect>
      </IonItem>
      <IonItem>
        <IonSelect
          label="1RM estimate"
          value={settings.e1rmFormula}
          onIonChange={(event) =>
            void update({ e1rmFormula: event.detail.value as 'epley' | 'brzycki' })
          }
        >
          <IonSelectOption value="epley">Epley</IonSelectOption>
          <IonSelectOption value="brzycki">Brzycki</IonSelectOption>
        </IonSelect>
      </IonItem>
      {INCREMENT_CLASSES.map((kind) => (
        <IonItem key={`${unit}-${kind}`}>
          <IonInput
            label={`${INCREMENT_LABELS[kind]} step (${unit})`}
            labelPlacement="fixed"
            inputmode="decimal"
            style={{ textAlign: 'right' }}
            value={formatNumber(settings.increments[unit][kind])}
            onIonChange={(event) => {
              const value = Number(String(event.detail.value ?? '').replace(',', '.'));
              if (Number.isFinite(value) && value > 0)
                void update({ increments: { [unit]: { [kind]: value } } });
            }}
          />
        </IonItem>
      ))}
      <IonItem lines="none">
        <IonNote style={{ padding: '6px 0', lineHeight: 1.4 }}>
          Load steps are the default increments used by progression rules.
        </IonNote>
      </IonItem>
    </IonList>
  );
}

/** Android only: without exact-alarm access the system may deliver rest alerts late. */
function PreciseRestAlerts() {
  const [presentToast] = useIonToast();
  const [status, setStatus] = useState<PreciseAlertStatus | null>(null);

  useEffect(() => {
    getPreciseAlertStatus().then(setStatus, (error: unknown) =>
      console.warn('Could not read the alarm permission', error),
    );
  }, []);

  if (status !== 'granted' && status !== 'denied') return null;
  const allow = () =>
    requestPreciseAlerts().then(setStatus, (error: unknown) =>
      presentToast({ message: errorMessage(error), duration: 3000, color: 'danger' }),
    );
  return (
    <>
      <IonItem lines={status === 'denied' ? 'none' : undefined}>
        <IonLabel>Precise rest alerts</IonLabel>
        {status === 'granted' ? (
          <IonNote slot="end">On</IonNote>
        ) : (
          <IonButton slot="end" fill="clear" onClick={() => void allow()}>
            Allow
          </IonButton>
        )}
      </IonItem>
      {status === 'denied' && (
        <IonItem>
          <IonNote style={{ padding: '6px 0', lineHeight: 1.4 }}>
            Without “Alarms &amp; reminders” access, Android can deliver the end-of-rest alert late.
          </IonNote>
        </IonItem>
      )}
    </>
  );
}

function ProfileSettings() {
  const { settings } = useApp();
  const update = useSettingsUpdater();
  return (
    <IonList inset>
      <IonListHeader>
        <IonLabel>About you</IonLabel>
      </IonListHeader>
      <IonItem>
        <IonTextarea
          label="Goal"
          labelPlacement="stacked"
          autoGrow
          maxlength={500}
          placeholder="e.g. Bench 100 kg by summer while staying lean"
          value={settings.profile.goal}
          onIonChange={(event) =>
            void update({ profile: { goal: String(event.detail.value ?? '') } })
          }
        />
      </IonItem>
      <IonItem>
        <IonSelect
          label="Experience"
          placeholder="Not set"
          value={settings.profile.experience}
          onIonChange={(event) =>
            void update({
              profile: { experience: (event.detail.value as ExperienceLevel) ?? null },
            })
          }
        >
          {EXPERIENCE_LEVELS.map((level) => (
            <IonSelectOption key={level} value={level}>
              {level[0]!.toUpperCase() + level.slice(1)}
            </IonSelectOption>
          ))}
        </IonSelect>
      </IonItem>
    </IonList>
  );
}

function CoachSettings() {
  const { settings } = useApp();
  const update = useSettingsUpdater();
  const [presentToast] = useIonToast();
  const [presentAlert] = useIonAlert();
  const online = useConnectivity((state) => state.online);
  const { hasKey, refresh } = useCoachKey();
  const [keyDraft, setKeyDraft] = useState('');
  const [testing, setTesting] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [models, setModels] = useState<ModelInfo[] | null>(null);
  const [modelError, setModelError] = useState<string | null>(null);
  const ai = settings.ai;

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!ai.enabled || ai.modelMode !== 'manual' || models !== null || !online) return;
    getModelCatalog().then(
      (catalog) =>
        setModels(
          catalog
            .filter((model) => model.supportsTools)
            .sort((a, b) => Number(b.isFree) - Number(a.isFree) || a.name.localeCompare(b.name)),
        ),
      (error: unknown) => setModelError(errorMessage(error)),
    );
  }, [ai.enabled, ai.modelMode, models, online]);

  const saveKey = async () => {
    const key = keyDraft.trim();
    if (!key) return;
    try {
      await setOpenRouterKey(key);
      setKeyDraft('');
      await refresh();
      await presentToast({ message: 'API key saved.', duration: 1500, color: 'success' });
    } catch (error) {
      await presentToast({
        message: `Could not save the key: ${errorMessage(error)}`,
        duration: 3000,
        color: 'danger',
      });
    }
  };

  const removeKey = () =>
    presentAlert({
      header: 'Remove API key?',
      message: 'The coach stops working until you add a key again.',
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Remove',
          role: 'destructive',
          handler: () => {
            removeOpenRouterKey()
              .then(refresh)
              .then(() => setStatus(null))
              .catch((error: unknown) =>
                presentToast({ message: errorMessage(error), duration: 3000, color: 'danger' }),
              );
          },
        },
      ],
    });

  const testConnection = async () => {
    setTesting(true);
    setStatus(null);
    try {
      const key = await getOpenRouterKey();
      if (!key) throw new Error('Save an API key first.');
      const info = await fetchKeyInfo(key);
      const usage =
        info.freeRequestsLimit !== null
          ? ` Free-model requests today: ${info.freeRequestsUsedToday ?? 0} of ${info.freeRequestsLimit}.`
          : info.isFreeTier
            ? ' Free tier: about 50 free-model requests per day.'
            : '';
      let modelNote = '';
      if (ai.modelMode === 'manual' && ai.model.trim()) {
        const catalog = await getModelCatalog({ force: true });
        const model = catalog.find((candidate) => candidate.id === ai.model.trim());
        modelNote = !model
          ? ` Model “${ai.model}” was not found.`
          : model.supportsTools
            ? ` ${model.name} supports tool calling.`
            : ` ${model.name} does not support tool calling; the coach will run in chat-only mode.`;
      }
      setStatus(`Connected${info.label ? ` (${info.label})` : ''}.${usage}${modelNote}`);
    } catch (error) {
      setStatus(`Connection failed: ${errorMessage(error)}`);
    } finally {
      setTesting(false);
    }
  };

  return (
    <IonList inset>
      <IonListHeader>
        <IonLabel>AI coach</IonLabel>
      </IonListHeader>
      <IonItem>
        <IonToggle
          checked={ai.enabled}
          onIonChange={(event) => void update({ ai: { enabled: event.detail.checked } })}
        >
          Enable AI coach
        </IonToggle>
      </IonItem>
      {ai.enabled && (
        <>
          <IonItem>
            <IonLabel>Provider</IonLabel>
            <IonNote slot="end">OpenRouter</IonNote>
          </IonItem>
          {hasKey ? (
            <IonItem>
              <IonIcon slot="start" icon={checkmarkCircle} color="success" aria-hidden />
              <IonLabel>API key saved</IonLabel>
              <IonButton slot="end" fill="clear" color="danger" onClick={() => void removeKey()}>
                Remove
              </IonButton>
            </IonItem>
          ) : (
            <IonItem>
              <IonInput
                label="API key"
                labelPlacement="stacked"
                type="password"
                autocomplete="off"
                placeholder="sk-or-v1-…"
                value={keyDraft}
                onIonInput={(event) => setKeyDraft(String(event.detail.value ?? ''))}
              />
              <IonButton
                slot="end"
                disabled={keyDraft.trim() === ''}
                onClick={() => void saveKey()}
              >
                <IonIcon slot="start" icon={keyOutline} aria-hidden />
                Save
              </IonButton>
            </IonItem>
          )}
          {!isSecureStorageAvailable() && (
            <IonItem lines="none">
              <IonIcon slot="start" icon={warningOutline} color="warning" aria-hidden />
              <IonNote style={{ padding: '6px 0', lineHeight: 1.4 }}>
                The web app keeps the key unencrypted in this browser’s storage. Use a key with a
                low credit limit that you can revoke.
              </IonNote>
            </IonItem>
          )}
          <IonItem>
            <IonSelect
              label="Model"
              value={ai.modelMode}
              onIonChange={(event) =>
                void update({ ai: { modelMode: event.detail.value as 'auto_free' | 'manual' } })
              }
            >
              <IonSelectOption value="auto_free">Automatic free model</IonSelectOption>
              <IonSelectOption value="manual">Choose a model</IonSelectOption>
            </IonSelect>
          </IonItem>
          {ai.modelMode === 'auto_free' && (
            <IonItem lines="none">
              <IonNote style={{ padding: '6px 0', lineHeight: 1.4 }}>
                Uses OpenRouter’s free router ({AUTO_FREE_MODEL}), which picks a free model that
                supports tool calling. Free models are rate limited (about 50 requests per day
                without credits); each answer takes one to three requests.
              </IonNote>
            </IonItem>
          )}
          {ai.modelMode === 'manual' && (
            <>
              {models && models.length > 0 && (
                <IonItem>
                  <IonSelect
                    label="Tool-capable models"
                    interface="action-sheet"
                    value={models.some((model) => model.id === ai.model) ? ai.model : undefined}
                    placeholder="Pick one"
                    onIonChange={(event) =>
                      void update({ ai: { model: String(event.detail.value) } })
                    }
                  >
                    {models.slice(0, 80).map((model) => (
                      <IonSelectOption key={model.id} value={model.id}>
                        {model.name}
                        {model.isFree ? ' (free)' : ''}
                      </IonSelectOption>
                    ))}
                  </IonSelect>
                </IonItem>
              )}
              {modelError && (
                <IonItem lines="none">
                  <IonNote color="danger">Model list unavailable: {modelError}</IonNote>
                </IonItem>
              )}
              <IonItem>
                <IonInput
                  label="Model ID"
                  labelPlacement="stacked"
                  placeholder="e.g. qwen/qwen3.8-27b:free"
                  value={ai.model}
                  onIonChange={(event) =>
                    void update({ ai: { model: String(event.detail.value ?? '').trim() } })
                  }
                />
              </IonItem>
            </>
          )}
          <IonItem>
            <IonSelect
              label="Coaching style"
              value={ai.coachingStyle}
              onIonChange={(event) =>
                void update({ ai: { coachingStyle: event.detail.value as CoachingStyle } })
              }
            >
              {COACHING_STYLES.map((style) => (
                <IonSelectOption key={style} value={style}>
                  {STYLE_LABELS[style]}
                </IonSelectOption>
              ))}
            </IonSelect>
          </IonItem>
          <IonItem>
            <IonToggle
              checked={ai.showToolTrace}
              onIonChange={(event) => void update({ ai: { showToolTrace: event.detail.checked } })}
            >
              Show what the coach looked at
            </IonToggle>
          </IonItem>
          <IonItem lines="none">
            <IonButton
              fill="outline"
              disabled={testing || !hasKey || !online}
              onClick={() => void testConnection()}
            >
              {testing ? 'Testing…' : 'Test connection'}
            </IonButton>
          </IonItem>
          {status && (
            <IonItem lines="none">
              <IonNote style={{ padding: '4px 0 10px', lineHeight: 1.4 }}>{status}</IonNote>
            </IonItem>
          )}
        </>
      )}
    </IonList>
  );
}

function DataSettings() {
  const { db, flush, platform, settings } = useApp();
  const update = useSettingsUpdater();
  const [presentAlert] = useIonAlert();
  const [presentToast] = useIonToast();
  const [loadingDemo, setLoadingDemo] = useState(false);
  const workoutCount = useLiveQuery(
    (database) => countCompletedWorkouts(database),
    [],
    ['workouts'],
  );
  const lastBackup = useLiveQuery(getLastBackupAt, [], ['settings']);
  const fail = (error: unknown) =>
    void presentToast({ message: errorMessage(error), duration: 3500, color: 'danger' });

  const loadSample = async () => {
    setLoadingDemo(true);
    try {
      await loadDemoData(db);
      await flush?.();
      await presentToast({
        message: 'Sample data added: 8 weeks of Upper / Lower training.',
        duration: 2500,
        color: 'success',
      });
    } catch (error) {
      fail(error);
    } finally {
      setLoadingDemo(false);
    }
  };

  const exportData = async () => {
    try {
      if (await saveBackup(db)) {
        await flush?.();
        await presentToast({ message: 'Backup created.', duration: 2000, color: 'success' });
      }
    } catch (error) {
      fail(error);
    }
  };

  const importData = async () => {
    try {
      const text = await pickTextFile();
      if (text === null) return;
      const raw: unknown = JSON.parse(text);
      await presentAlert({
        header: 'Replace all data?',
        message: 'Restoring a backup replaces every workout, program and setting on this device.',
        buttons: [
          { text: 'Cancel', role: 'cancel' },
          {
            text: 'Restore',
            role: 'destructive',
            handler: () => {
              restoreSavedBackup(db, raw)
                .then(() => flush?.())
                .then(() =>
                  presentToast({ message: 'Backup restored.', duration: 2000, color: 'success' }),
                )
                .catch(fail);
            },
          },
        ],
      });
    } catch (error) {
      fail(error instanceof SyntaxError ? new Error('That file is not valid JSON.') : error);
    }
  };

  return (
    <IonList inset>
      <IonListHeader>
        <IonLabel>Your data</IonLabel>
      </IonListHeader>
      <IonItem button detail={false} onClick={() => void exportData()}>
        <IonLabel>
          <h3>Export backup</h3>
          <p>All workouts, programs and settings as JSON. Never includes your API key.</p>
          <p>Last backup: {lastBackup.data ? relativeDay(lastBackup.data) : 'none yet'}</p>
        </IonLabel>
      </IonItem>
      <IonItem>
        <IonSelect
          label="Backup reminder"
          value={settings.backupReminderDays}
          onIonChange={(event) =>
            void update({
              backupReminderDays: event.detail.value as AppSettings['backupReminderDays'],
            })
          }
        >
          {BACKUP_REMINDER_INTERVALS.map((days) => (
            <IonSelectOption key={days} value={days}>
              {REMINDER_LABELS[days]}
            </IonSelectOption>
          ))}
        </IonSelect>
      </IonItem>
      <IonItem button detail={false} onClick={() => void importData()}>
        <IonLabel>
          <h3>Restore backup</h3>
          <p>Replace the data on this device with a backup file.</p>
        </IonLabel>
      </IonItem>
      {workoutCount.data === 0 && (
        <IonItem button detail={false} disabled={loadingDemo} onClick={() => void loadSample()}>
          <IonLabel>
            <h3>{loadingDemo ? 'Adding sample data…' : 'Try with sample data'}</h3>
            <p>
              Adds 8 weeks of example workouts to explore charts and the coach. Remove it with
              “Delete all data”.
            </p>
          </IonLabel>
        </IonItem>
      )}
      <IonItem
        button
        detail={false}
        onClick={() =>
          void presentAlert({
            header: 'Delete coach history?',
            message: 'All conversations and proposals are deleted. Your training data stays.',
            buttons: [
              { text: 'Cancel', role: 'cancel' },
              {
                text: 'Delete',
                role: 'destructive',
                handler: () => void deleteAllConversations(db).catch(fail),
              },
            ],
          })
        }
      >
        <IonLabel color="danger">Delete coach history</IonLabel>
      </IonItem>
      <IonItem
        button
        detail={false}
        lines="none"
        onClick={() =>
          void presentAlert({
            header: 'Delete all data?',
            message:
              'Every workout, program, measurement, conversation and setting on this device is permanently deleted. Export a backup first if you might need it.',
            buttons: [
              { text: 'Cancel', role: 'cancel' },
              {
                text: 'Delete everything',
                role: 'destructive',
                handler: () => {
                  (platform === 'android' ? clearRecoveryBackups() : Promise.resolve())
                    .then(() => wipeAllData(db))
                    .then(() => flush?.())
                    .then(() => presentToast({ message: 'All data deleted.', duration: 2000 }))
                    .catch(fail);
                },
              },
            ],
          })
        }
      >
        <IonLabel color="danger">Delete all data</IonLabel>
      </IonItem>
    </IonList>
  );
}
