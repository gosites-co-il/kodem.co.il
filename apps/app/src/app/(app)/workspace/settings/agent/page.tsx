'use client';

import { useCallback, useEffect, useState } from 'react';
import type { AgentChannel, AgentSettings } from '@kodem/contracts';
import { Button } from '@kodem/design-system/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@kodem/design-system/components/ui/card';
import { Label } from '@kodem/design-system/components/ui/label';
import { Switch } from '@kodem/design-system/components/ui/switch';
import { Textarea } from '@kodem/design-system/components/ui/textarea';
import { api, isApiError, type AgentSettingsView } from '../../../../../lib/api';

const CHANNELS: { id: AgentChannel; label: string }[] = [
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'instagram', label: 'Instagram' },
  { id: 'facebook_messenger', label: 'Messenger' },
  { id: 'telegram', label: 'Telegram' },
];

const HANDOFF_MAX = 500;

export default function SettingsAgentPage() {
  const [view, setView] = useState<AgentSettingsView | null>(null);
  const [handoff, setHandoff] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const load = useCallback(async () => {
    try {
      const next = await api.getAgentSettings();
      setView(next);
      setHandoff(next.settings.handoffMessage);
      setError(null);
    } catch (err) {
      setError(isApiError(err) ? err.message : 'טעינת הגדרות הסוכן נכשלה');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function persist(patch: Partial<AgentSettings>) {
    if (!view) return;
    setSaving(true);
    setSaved(false);
    setError(null);
    const previous = view;
    setView({ ...view, settings: { ...view.settings, ...patch } });
    try {
      const next = await api.saveAgentSettings(patch);
      setView(next);
      setSaved(true);
    } catch (err) {
      setView(previous);
      setError(isApiError(err) ? err.message : 'שמירת ההגדרות נכשלה');
    } finally {
      setSaving(false);
    }
  }

  const settings = view?.settings;

  return (
    <div className="flex flex-col gap-4">
      <header className="space-y-2">
        <h2 className="text-lg font-semibold">סוכן AI</h2>
        <p className="max-w-[68ch] text-sm leading-6 text-muted-foreground">
          הסוכן עונה ללקוחות בערוצים המחוברים, רק כשיש לו מידע מתאים על העסק. כשאין, הוא
          שולח את הודעת ההעברה, מעביר את השיחה אליכם ושולח לכם מייל.
        </p>
      </header>
      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      {view && !view.autoReplyAvailable ? (
        <p className="rounded-md border border-border bg-muted/40 p-3 text-sm" role="status">
          המענה האוטומטי מושהה כרגע במערכת. ההגדרות נשמרות ויחולו כשהוא יחזור.
        </p>
      ) : null}

      {!settings ? (
        <p className="text-sm text-muted-foreground">טוען את הגדרות הסוכן…</p>
      ) : (
        <>
          <Card>
            <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
              <div className="space-y-1.5">
                <CardTitle className="text-base">מענה אוטומטי</CardTitle>
                <CardDescription>
                  {settings.enabled
                    ? 'הסוכן עונה ללקוחות בערוצים שמסומנים למטה.'
                    : settings.tried
                      ? 'הסוכן כבוי. הודעות נכנסות מחכות לתשובה שלכם.'
                      : 'לפני שמפעילים, נסו את הסוכן בדשבורד ושלחו לו הודעה אחת לפחות.'}
                </CardDescription>
              </div>
              <Switch
                aria-label="הפעלת הסוכן"
                checked={settings.enabled}
                disabled={saving || (!settings.enabled && !settings.tried)}
                onCheckedChange={(enabled) => void persist({ enabled })}
              />
            </CardHeader>
            <CardContent>
              <ul className="divide-y">
                {CHANNELS.map((channel) => {
                  const on = settings.channelModes[channel.id] !== 'off';
                  const id = `agent-channel-${channel.id}`;
                  return (
                    <li
                      key={channel.id}
                      className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                    >
                      <Label htmlFor={id} className="text-sm font-medium">
                        {channel.label}
                      </Label>
                      <Switch
                        id={id}
                        checked={settings.enabled && on}
                        disabled={saving || !settings.enabled}
                        onCheckedChange={(checked) =>
                          void persist({
                            channelModes: {
                              ...settings.channelModes,
                              [channel.id]: checked ? 'auto' : 'off',
                            },
                          })
                        }
                      />
                    </li>
                  );
                })}
              </ul>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">הודעת העברה לנציג</CardTitle>
              <CardDescription>
                נשלחת כשאין לסוכן תשובה בטוחה, כשהלקוח מבקש נציג, או כשמגיעה הקלטה או תמונה.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                className="space-y-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  void persist({ handoffMessage: handoff.trim() });
                }}
              >
                <Textarea
                  aria-label="הודעת העברה לנציג"
                  value={handoff}
                  maxLength={HANDOFF_MAX}
                  rows={3}
                  placeholder={view.defaultHandoffMessage}
                  onChange={(event) => {
                    setHandoff(event.target.value);
                    setSaved(false);
                  }}
                />
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs text-muted-foreground">
                    {handoff.trim() ? `${handoff.length}/${HANDOFF_MAX}` : 'ריק: תישלח ההודעה המוצגת, ולבקשות אישור שהבקשה נרשמה'}
                  </span>
                  <div className="flex items-center gap-3">
                    {saved ? (
                      <span className="text-xs text-muted-foreground" role="status">
                        נשמר
                      </span>
                    ) : null}
                    <Button
                      type="submit"
                      size="sm"
                      disabled={saving || handoff.trim() === settings.handoffMessage}
                    >
                      שמירה
                    </Button>
                  </div>
                </div>
              </form>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
