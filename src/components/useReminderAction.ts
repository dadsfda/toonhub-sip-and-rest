import { useState } from 'react';
import type { ReminderAction } from '../../shared/types';

export function useReminderAction(displayId?: number) {
  const [pending, setPending] = useState<number>();
  const [failed, setFailed] = useState<number>();
  const busy = displayId !== undefined && pending === displayId;

  async function act(action: ReminderAction) {
    if (!displayId || busy) return;
    setPending(displayId);
    setFailed(undefined);
    try {
      if (await window.sipApi.reminderAction(displayId, action)) return;
    } catch (error) {
      console.error('提醒操作失败', error);
    }
    setPending(current => current === displayId ? undefined : current);
    setFailed(displayId);
  }

  return { act, busy, failed: !!displayId && failed === displayId };
}
