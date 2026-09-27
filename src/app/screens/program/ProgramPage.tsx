import {
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonItem,
  IonLabel,
  IonList,
  IonPage,
  IonTitle,
  IonToolbar,
  useIonActionSheet,
  useIonAlert,
  useIonToast,
} from '@ionic/react';
import { addOutline, ellipsisHorizontal } from 'ionicons/icons';
import { useApp } from '@/app/AppContext';
import { countLabel, errorMessage } from '@/app/format';
import {
  addProgramDay,
  createProgram,
  createProgramFromTemplate,
  deleteProgram,
  getActiveProgramDetail,
  listPrograms,
  setActiveProgram,
  updateProgram,
} from '@/db/repositories/programs';
import { PROGRAM_TEMPLATES, type ProgramTemplate } from '@/db/seed/templates';
import { useLiveQuery } from '@/hooks/useLiveQuery';

export function ProgramPage() {
  const { db } = useApp();
  const [presentAlert] = useIonAlert();
  const [presentSheet] = useIonActionSheet();
  const [presentToast] = useIonToast();
  const data = useLiveQuery(
    async (database) => ({
      active: await getActiveProgramDetail(database),
      programs: await listPrograms(database),
    }),
    [],
    ['programs', 'program_days', 'program_exercises', 'exercises'],
  );
  const active = data.data?.active ?? null;
  const others = data.data?.programs.filter((program) => !program.isActive) ?? [];

  const fail = (error: unknown) =>
    void presentToast({ message: errorMessage(error), duration: 3000, color: 'danger' });

  const applyTemplate = (template: ProgramTemplate) =>
    createProgramFromTemplate(db, template, { activate: true })
      .then(() =>
        presentToast({ message: `${template.name} is now your active program.`, duration: 2000 }),
      )
      .catch(fail);

  const promptName = (
    header: string,
    initial: string,
    onSave: (name: string) => Promise<unknown>,
  ) =>
    presentAlert({
      header,
      inputs: [
        {
          name: 'name',
          value: initial,
          placeholder: 'Name',
          attributes: { autocapitalize: 'words' },
        },
      ],
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Save',
          handler: (values: { name: string }) => void onSave(values.name).catch(fail),
        },
      ],
    });

  const openMenu = () => {
    if (!active) return;
    void presentSheet({
      header: active.name,
      buttons: [
        {
          text: 'Rename program',
          handler: () =>
            void promptName('Rename program', active.name, (name) =>
              updateProgram(db, active.id, { name }),
            ),
        },
        {
          text: 'Add a day',
          handler: () =>
            void promptName('New day', `Day ${active.days.length + 1}`, (name) =>
              addProgramDay(db, active.id, name),
            ),
        },
        { text: 'Deactivate', handler: () => void setActiveProgram(db, null).catch(fail) },
        {
          text: 'Delete program',
          role: 'destructive',
          handler: () =>
            void presentAlert({
              header: 'Delete program?',
              message: 'Your logged workouts are kept; only the plan is deleted.',
              buttons: [
                { text: 'Cancel', role: 'cancel' },
                {
                  text: 'Delete',
                  role: 'destructive',
                  handler: () => void deleteProgram(db, active.id).catch(fail),
                },
              ],
            }),
        },
        { text: 'Cancel', role: 'cancel' },
      ],
    });
  };

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <IonTitle>Program</IonTitle>
          {active && (
            <IonButtons slot="end">
              <IonButton onClick={openMenu} aria-label="Program options">
                <IonIcon slot="icon-only" icon={ellipsisHorizontal} />
              </IonButton>
            </IonButtons>
          )}
        </IonToolbar>
      </IonHeader>
      <IonContent className="gc-page">
        {active && (
          <>
            <div className="gc-card" style={{ marginTop: 16 }}>
              <p className="gc-kicker">Active program</p>
              <h2 className="gc-title" style={{ fontSize: 22 }}>
                {active.name}
              </h2>
              {active.description && <p className="gc-subtitle">{active.description}</p>}
            </div>
            <h3 className="gc-section-title">
              Days
              <IonButton
                fill="clear"
                size="small"
                onClick={() =>
                  void promptName('New day', `Day ${active.days.length + 1}`, (name) =>
                    addProgramDay(db, active.id, name),
                  )
                }
              >
                <IonIcon slot="start" icon={addOutline} aria-hidden />
                Add day
              </IonButton>
            </h3>
            {active.days.length === 0 && (
              <p className="gc-banner">
                This program has no days yet. Add one to plan your exercises.
              </p>
            )}
            <IonList inset>
              {active.days.map((day) => (
                <IonItem key={day.id} routerLink={`/tabs/program/day/${day.id}`} detail>
                  <IonLabel>
                    <h2 style={{ fontWeight: 600 }}>{day.name}</h2>
                    <p>
                      {day.exercises.length === 0
                        ? 'No exercises yet'
                        : day.exercises.map((exercise) => exercise.exercise.name).join(' · ')}
                    </p>
                  </IonLabel>
                </IonItem>
              ))}
            </IonList>
          </>
        )}

        {others.length > 0 && (
          <>
            <h3 className="gc-section-title">Your other programs</h3>
            <IonList inset>
              {others.map((program) => (
                <IonItem key={program.id}>
                  <IonLabel>
                    <h3>{program.name}</h3>
                    <p>{countLabel(program.dayCount, 'day')}</p>
                  </IonLabel>
                  <IonButton
                    slot="end"
                    fill="outline"
                    size="small"
                    onClick={() => void setActiveProgram(db, program.id).catch(fail)}
                  >
                    Activate
                  </IonButton>
                </IonItem>
              ))}
            </IonList>
          </>
        )}

        <h3 className="gc-section-title">{active ? 'Start a new program' : 'Choose a program'}</h3>
        {PROGRAM_TEMPLATES.map((template) => (
          <div key={template.id} className="gc-card">
            <div className="gc-spread">
              <h2 className="gc-title">{template.name}</h2>
              <span className="gc-chip">{countLabel(template.days.length, 'day')}</span>
            </div>
            <p className="gc-subtitle" style={{ margin: '4px 0 8px' }}>
              {template.description}
            </p>
            <p className="gc-list-meta" style={{ margin: '0 0 10px' }}>
              {template.days.map((day) => day.name).join(' · ')}
            </p>
            <IonButton
              size="small"
              fill={active ? 'outline' : 'solid'}
              onClick={() => void applyTemplate(template)}
            >
              Use template
            </IonButton>
          </div>
        ))}
        <div className="ion-padding">
          <IonButton
            expand="block"
            fill="clear"
            onClick={() =>
              void promptName('New program', 'My program', (name) =>
                createProgram(db, { name, activate: true }),
              )
            }
          >
            <IonIcon slot="start" icon={addOutline} aria-hidden />
            Build your own from scratch
          </IonButton>
        </div>
      </IonContent>
    </IonPage>
  );
}
