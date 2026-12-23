import type { ConnectionActionResult, WorkspaceChannel } from '@kodem/contracts';

/** What opening the WhatsApp channel needs to know and do. */
export interface WhatsAppChannelPort {
  current: () => Promise<WorkspaceChannel | null>;
  /** Whether a connection exists and is connected. */
  isLive: (connectionId: string) => Promise<boolean>;
  configure: (connectionId: string) => Promise<unknown>;
}

/**
 * Connecting a WhatsApp number also opens the WhatsApp channel, because the
 * agent sends through the channel. A channel that already works through
 * another live connection is left alone.
 */
export async function openWhatsAppChannel(
  port: WhatsAppChannelPort,
  result: ConnectionActionResult,
): Promise<ConnectionActionResult> {
  const connection = result.connection;
  if (!result.success || !connection || !connection.metadata?.['phoneNumberId']) return result;

  try {
    const channel = await port.current();
    const binding = channel?.bindings.find((b) => b.isPrimary) ?? channel?.bindings[0];
    const works =
      channel?.status === 'connected' && binding !== undefined && (await port.isLive(binding.connectionId));
    if (!works) await port.configure(connection.id);
    return result;
  } catch (err) {
    console.error('[channels] opening the WhatsApp channel failed', err);
    return {
      success: false,
      code: 'error',
      message: 'המספר נשמר, אבל הגדרת הערוץ נכשלה. נסו שוב בעוד רגע',
      connection,
    };
  }
}
