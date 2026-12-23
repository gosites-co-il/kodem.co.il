'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Bot, Loader2, Send, UserRound } from 'lucide-react';
import type { AgentMessage, AgentTurnResult, KnowledgeTopic, PendingFact } from '@kodem/contracts';
import { cn } from '@kodem/design-system/lib/utils';
import { api, isApiError } from '../../lib/api';
import { can } from '../../lib/auth/permissions';
import { ROUTES } from '../../lib/constants';
import { useAuth } from '../../providers/auth-provider';

const TOPIC_LABEL: Record<KnowledgeTopic, string> = {
  openingHours: 'שעות פעילות',
  serviceAreas: 'אזורי שירות',
  pricing: 'מחירים',
  faqs: 'שאלות נפוצות',
  policies: 'מדיניות',
  targetAudience: 'קהל יעד',
  advantages: 'יתרונות',
  tone: 'טון דיבור',
  paymentMethods: 'אמצעי תשלום',
};

const STARTERS = ['מה שעות הפעילות?', 'כמה זה עולה?', 'איפה אתם נמצאים?', 'אפשר לדבר עם נציג?'];

type Turn = AgentMessage & { result?: AgentTurnResult };

/**
 * "Try your agent": the owner writes as a customer and sees how the agent
 * answers from what Kodem knows, and what it is missing.
 */
export function AgentTryChat({
  businessName,
  onReplied,
  linkToKnowledge = true,
}: {
  businessName?: string;
  /** The agent answered at least once. */
  onReplied?: () => void;
  /** Off during onboarding, where the link would leave the flow. */
  linkToKnowledge?: boolean;
}) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'nearest' });
  }, [turns.length, sending]);

  async function send(text: string) {
    const message = text.trim();
    if (!message || sending) return;
    const history: AgentMessage[] = turns.map(({ role, text: t }) => ({ role, text: t }));
    setTurns((prev) => [...prev, { role: 'customer', text: message }]);
    setDraft('');
    setError(null);
    setSending(true);
    try {
      const result = await api.tryAgent(message, history);
      setTurns((prev) => [...prev, { role: 'agent', text: result.reply, result }]);
      onReplied?.();
    } catch (err) {
      setError(isApiError(err) ? err.message : 'הסוכן לא זמין כרגע. נסו שוב.');
      setTurns((prev) => prev.slice(0, -1));
      setDraft(message);
    } finally {
      setSending(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void send(draft);
  }

  const lead = [...turns].reverse().find((t) => t.result)?.result?.lead;
  const leadParts = [lead?.name, lead?.phone, lead?.need].filter(Boolean);

  return (
    <div className="flex flex-col gap-3">
      <div
        className="flex max-h-96 min-h-48 flex-col gap-2 overflow-y-auto rounded-lg border bg-muted/30 p-3"
        aria-live="polite"
      >
        {turns.length === 0 ? (
          <div className="m-auto space-y-3 text-center">
            <p className="text-sm text-muted-foreground">
              כתבו כמו לקוח של {businessName || 'העסק'} ותראו איך הסוכן עונה.
            </p>
            <div className="flex flex-wrap justify-center gap-1.5">
              {STARTERS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => void send(s)}
                  className="rounded-full border bg-card px-3 py-1 text-xs transition-colors hover:bg-muted"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          turns.map((turn, i) => {
            const customer = turn.role === 'customer';
            const missing = turn.result?.missingTopics ?? [];
            return (
              <div key={i} className={cn('flex gap-2', customer ? 'justify-start' : 'justify-end')}>
                {customer ? <UserRound className="mt-2 size-4 shrink-0 text-muted-foreground" aria-hidden /> : null}
                <div className="max-w-[85%] space-y-1">
                  <div
                    className={cn(
                      'rounded-lg px-3 py-2 text-sm leading-6',
                      customer ? 'border bg-card text-foreground' : 'bg-primary text-primary-foreground',
                    )}
                  >
                    <p className="whitespace-pre-wrap">{turn.text}</p>
                  </div>
                  {turn.result?.unapproved ? (
                    <UnapprovedAnswer {...turn.result.unapproved} />
                  ) : turn.result && (!turn.result.answered || missing.length > 0) ? (
                    <p className="text-xs text-amber-700">
                      {missing.length
                        ? `לא ידעתי לענות על ${missing.map((t) => TOPIC_LABEL[t]).join(', ')}. `
                        : 'לא ידעתי לענות על זה. '}
                      {linkToKnowledge ? (
                        <Link href={ROUTES.workspaceBusiness} className="font-medium underline">
                          הוסיפו את המידע
                        </Link>
                      ) : null}
                    </p>
                  ) : null}
                  {turn.result?.handoff && turn.result.answered ? (
                    <p className="text-xs text-muted-foreground">בשיחה אמיתית השיחה הייתה מועברת אליכם.</p>
                  ) : null}
                </div>
                {!customer ? <Bot className="mt-2 size-4 shrink-0 text-primary" aria-hidden /> : null}
              </div>
            );
          })
        )}
        {sending ? (
          <div className="flex justify-end">
            <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="הסוכן כותב" />
          </div>
        ) : null}
        <div ref={endRef} />
      </div>

      {leadParts.length > 0 ? (
        <p className="text-xs text-muted-foreground">
          <span className="font-medium text-foreground">פרטי ליד שהסוכן זיהה: </span>
          {leadParts.join(' · ')}
        </p>
      ) : null}

      <form onSubmit={onSubmit} className="flex items-center gap-2">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={1000}
          placeholder="כתבו הודעה כמו לקוח…"
          aria-label="הודעה לסוכן"
          className="h-10 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <button
          type="submit"
          disabled={!draft.trim() || sending}
          aria-label="שליחה"
          className="inline-flex size-10 items-center justify-center rounded-md bg-primary text-primary-foreground disabled:opacity-50"
        >
          <Send className="size-4 rtl:-scale-x-100" aria-hidden />
        </button>
      </form>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
    </div>
  );
}

/** The agent has an answer, but the facts behind it wait for the owner. */
function UnapprovedAnswer({ reply, facts }: { reply: string; facts: PendingFact[] }) {
  const { role } = useAuth();
  const [state, setState] = useState<'waiting' | 'saving' | 'approved'>('waiting');
  const [error, setError] = useState<string | null>(null);

  async function approve() {
    setState('saving');
    setError(null);
    try {
      await api.saveBusinessRecord({ approve: facts });
      setState('approved');
    } catch (err) {
      setError(isApiError(err) ? err.message : 'האישור נכשל. נסו שוב.');
      setState('waiting');
    }
  }

  return (
    <div className="space-y-2 rounded-lg border bg-card p-3 text-sm">
      <p className="font-medium">יש לי תשובה, אבל היא לא אושרה:</p>
      <p className="whitespace-pre-wrap">{reply}</p>
      <p className="text-xs text-muted-foreground">היא מבוססת על:</p>
      <ul className="max-h-40 list-disc space-y-0.5 overflow-y-auto ps-4 text-xs">
        {facts.map((fact) => (
          <li key={fact.id}>{fact.text}</li>
        ))}
      </ul>
      {state === 'approved' ? (
        <p className="text-xs font-medium" role="status">
          אושר. מעכשיו הסוכן יכול לענות על זה.
        </p>
      ) : can(role, 'workspace.settings.update') ? (
        <button
          type="button"
          disabled={state === 'saving'}
          onClick={() => void approve()}
          className="rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-50"
        >
          {state === 'saving' ? 'מאשרים…' : facts.length === 1 ? 'אישור הפרט' : 'אישור הפרטים'}
        </button>
      ) : null}
      {error ? (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
