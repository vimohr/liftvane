import {
  IonBackButton,
  IonButton,
  IonButtons,
  IonContent,
  IonFooter,
  IonHeader,
  IonIcon,
  IonPage,
  IonSpinner,
  IonTitle,
  IonToolbar,
} from '@ionic/react';
import { arrowUp, cloudOfflineOutline, refreshOutline, stop } from 'ionicons/icons';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { AgentError, runCoachTurn, type CoachEvent } from '@/agent/agent';
import { SUGGESTED_PROMPTS } from '@/agent/prompts';
import { ProviderError } from '@/agent/providers/provider';
import { useApp } from '@/app/AppContext';
import { errorMessage } from '@/app/format';
import {
  createConversation,
  getConversation,
  listMessages,
  listProposals,
} from '@/db/repositories/coach';
import { NotFoundError } from '@/db/errors';
import { useLiveQuery } from '@/hooks/useLiveQuery';
import { createCoachProvider, modelSupportsTools, toolLabel } from '@/services/coach';
import { useCoachKey } from '@/state/coachKey';
import { useConnectivity } from '@/state/connectivity';
import type { CoachProposal } from '@/types/domain';
import { AssistantMarkdown, ToolTrace } from './MessageParts';
import { ProposalCard } from './ProposalCard';
import './coach.css';

interface Activity {
  callId: string;
  name: string;
  done: boolean;
  ok: boolean;
}

interface RunState {
  running: boolean;
  text: string;
  activity: Activity[];
  error: string | null;
}

const IDLE: RunState = { running: false, text: '', activity: [], error: null };

function coachErrorMessage(error: unknown): string {
  if (error instanceof ProviderError || error instanceof AgentError) return error.message;
  return `Something went wrong: ${errorMessage(error)}`;
}

export function ChatPage() {
  const { conversationId: routeId = 'new' } = useParams<{ conversationId: string }>();
  const { db, settings } = useApp();
  const online = useConnectivity((state) => state.online);
  const { hasKey, refresh } = useCoachKey();
  const [createdId, setCreatedId] = useState<string | null>(null);
  const conversationId = routeId === 'new' ? createdId : routeId;
  const [draft, setDraft] = useState('');
  const [run, setRun] = useState<RunState>(IDLE);
  const abortRef = useRef<AbortController | null>(null);
  const contentRef = useRef<HTMLIonContentElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const thread = useLiveQuery(
    async (database) => {
      if (!conversationId)
        return { title: 'New conversation', messages: [], proposals: [] as CoachProposal[] };
      try {
        const [conversation, messages, proposals] = await Promise.all([
          getConversation(database, conversationId),
          listMessages(database, conversationId),
          listProposals(database, conversationId),
        ]);
        return { title: conversation.title, messages, proposals };
      } catch (error) {
        if (error instanceof NotFoundError) return null;
        throw error;
      }
    },
    [conversationId],
    ['coach_conversations', 'coach_messages', 'coach_proposals'],
  );

  const proposalsByMessage = useMemo(() => {
    const map = new Map<string, CoachProposal[]>();
    for (const proposal of thread.data?.proposals ?? []) {
      if (!proposal.messageId) continue;
      map.set(proposal.messageId, [...(map.get(proposal.messageId) ?? []), proposal]);
    }
    return map;
  }, [thread.data]);

  const messages = thread.data?.messages ?? [];
  const lastMessage = messages.at(-1);
  const unanswered = !run.running && lastMessage?.role === 'user';
  const ready = settings.ai.enabled && hasKey === true && online;

  useEffect(() => {
    void contentRef.current?.scrollToBottom(200);
  }, [messages.length, run.text, run.activity.length, run.error]);

  const onEvent = (event: CoachEvent) => {
    setRun((current) => {
      switch (event.type) {
        case 'text':
          return { ...current, text: current.text + event.delta };
        case 'step':
          return event.index > 0 && current.text && !current.text.endsWith('\n\n')
            ? { ...current, text: `${current.text}\n\n` }
            : current;
        case 'tool_start':
          return {
            ...current,
            activity: [
              ...current.activity,
              { callId: event.callId, name: event.name, done: false, ok: true },
            ],
          };
        case 'tool_end':
          return {
            ...current,
            activity: current.activity.map((item) =>
              item.callId === event.callId ? { ...item, done: true, ok: event.ok } : item,
            ),
          };
        case 'chat_only':
          return { ...current, text: '' };
      }
    });
  };

  const execute = async (userText: string | undefined) => {
    const controller = new AbortController();
    abortRef.current = controller;
    setRun({ ...IDLE, running: true });
    try {
      let id = conversationId;
      if (!id) {
        id = await createConversation(db, (userText ?? 'New conversation').slice(0, 60));
        setCreatedId(id);
      }
      const { provider, modelId } = await createCoachProvider(settings);
      const toolsEnabled = await modelSupportsTools(modelId);
      await runCoachTurn({
        db,
        provider,
        settings,
        conversationId: id,
        userText,
        toolsEnabled,
        signal: controller.signal,
        onEvent,
      });
      setRun(IDLE);
    } catch (error) {
      const aborted = error instanceof ProviderError && error.kind === 'aborted';
      if (!aborted) console.error('Coach turn failed', error);
      setRun({
        ...IDLE,
        error: aborted ? 'Stopped. Tap retry to ask again.' : coachErrorMessage(error),
      });
    } finally {
      abortRef.current = null;
    }
  };

  const send = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || run.running || !ready) return;
    setDraft('');
    if (textareaRef.current) textareaRef.current.style.height = '';
    void execute(trimmed);
  };

  if (thread.data === null) {
    return (
      <IonPage>
        <IonHeader>
          <IonToolbar>
            <IonButtons slot="start">
              <IonBackButton defaultHref="/tabs/coach" />
            </IonButtons>
            <IonTitle>Conversation</IonTitle>
          </IonToolbar>
        </IonHeader>
        <IonContent>
          <p className="gc-banner">This conversation was deleted.</p>
        </IonContent>
      </IonPage>
    );
  }

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <IonButtons slot="start">
            <IonBackButton defaultHref="/tabs/coach" />
          </IonButtons>
          <IonTitle>{thread.data?.title ?? 'Coach'}</IonTitle>
        </IonToolbar>
      </IonHeader>
      <IonContent ref={contentRef}>
        {!online && (
          <p className="gc-banner warning" role="status">
            <IonIcon icon={cloudOfflineOutline} aria-hidden />
            AI coach is unavailable while offline. Your workout data and progression features still
            work normally.
          </p>
        )}
        {online && (!settings.ai.enabled || hasKey === false) && (
          <p className="gc-banner">
            The coach is not set up yet.&nbsp;
            <IonButton size="small" fill="clear" routerLink="/settings">
              Open Settings
            </IonButton>
          </p>
        )}

        {messages.length === 0 && !run.running && ready && (
          <div className="ch-suggestions">
            <p className="gc-subtitle">Try asking:</p>
            {SUGGESTED_PROMPTS.map((prompt) => (
              <button key={prompt} type="button" onClick={() => send(prompt)}>
                {prompt}
              </button>
            ))}
          </div>
        )}

        <div className="ch-thread" aria-live="polite">
          {messages.map((message) =>
            message.role === 'user' ? (
              <div key={message.id} className="ch-bubble user">
                {message.content}
              </div>
            ) : (
              <div key={message.id} style={{ display: 'contents' }}>
                <div className="ch-bubble assistant">
                  <AssistantMarkdown text={message.content} />
                </div>
                {settings.ai.showToolTrace && (
                  <ToolTrace trace={message.trace} model={message.model} />
                )}
                {(proposalsByMessage.get(message.id) ?? []).map((proposal) => (
                  <ProposalCard key={proposal.id} proposal={proposal} />
                ))}
              </div>
            ),
          )}

          {run.running && (
            <>
              {run.activity.length > 0 && (
                <div className="ch-meta">
                  {run.activity.map((item) => (
                    <span
                      key={item.callId}
                      className={`gc-chip ${item.done ? (item.ok ? 'done' : 'pr') : 'accent'}`}
                    >
                      {!item.done && <IonSpinner name="dots" style={{ width: 14, height: 14 }} />}
                      {toolLabel(item.name)}
                    </span>
                  ))}
                </div>
              )}
              {run.text ? (
                <div className="ch-bubble assistant">
                  <AssistantMarkdown text={run.text} />
                </div>
              ) : (
                <div className="ch-activity">
                  <IonSpinner name="dots" />
                  {run.activity.length > 0 ? 'Thinking about your data…' : 'Thinking…'}
                </div>
              )}
            </>
          )}

          {run.error && (
            <div className="gc-banner error" role="alert" style={{ margin: 0 }}>
              <span style={{ flex: 1 }}>{run.error}</span>
            </div>
          )}
          {unanswered && ready && (
            <IonButton
              fill="outline"
              size="small"
              style={{ alignSelf: 'flex-start' }}
              onClick={() => void execute(undefined)}
            >
              <IonIcon slot="start" icon={refreshOutline} aria-hidden />
              Retry
            </IonButton>
          )}
        </div>
      </IonContent>
      <IonFooter>
        <div className="ch-composer">
          <textarea
            ref={textareaRef}
            rows={1}
            value={draft}
            placeholder={ready ? 'Ask your coach…' : 'Coach unavailable'}
            aria-label="Message"
            disabled={!ready}
            onChange={(event) => {
              setDraft(event.target.value);
              event.target.style.height = 'auto';
              event.target.style.height = `${Math.min(event.target.scrollHeight, 140)}px`;
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                send(draft);
              }
            }}
          />
          {run.running ? (
            <button
              type="button"
              className="ch-send"
              onClick={() => abortRef.current?.abort()}
              aria-label="Stop"
            >
              <IonIcon icon={stop} aria-hidden />
            </button>
          ) : (
            <button
              type="button"
              className="ch-send"
              disabled={!ready || draft.trim() === ''}
              onClick={() => send(draft)}
              aria-label="Send"
            >
              <IonIcon icon={arrowUp} aria-hidden />
            </button>
          )}
        </div>
      </IonFooter>
    </IonPage>
  );
}
