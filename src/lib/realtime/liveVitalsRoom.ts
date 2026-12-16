import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';

export const LIVE_VITALS_ROOM = 'live-vitals-room';

export const PULSO_RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    {
      urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'],
    },
  ],
};

let sharedClient: SupabaseClient | null = null;

function getRealtimeClient(): SupabaseClient | null {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
  if (!url || !key) return null;
  if (!sharedClient) {
    sharedClient = createClient(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
  }
  return sharedClient;
}

export interface RoomBroadcastPayload {
  type: 'telemetry-tick' | 'watch-ping' | 'webrtc-signal' | 'session-ended';
  session_id: string;
  watch_id?: string;
}

export interface LiveRoomSubscriptionHandlers {
  presenceKey: string;
  initialPresence?: Record<string, string | boolean>;
  onPresenceSync?: (activeSessionIds: string[]) => void;
  onBroadcast?: (payload: RoomBroadcastPayload) => void;
}

export interface LiveRoomHandle {
  updatePresence: (state: Record<string, string | boolean>) => Promise<void>;
  notify: (payload: RoomBroadcastPayload) => Promise<void>;
  close: () => Promise<void>;
}

/**
 * Joins Supabase Realtime Broadcast + Presence channel `live-vitals-room`
 * carrying ONLY opaque session/watch UUID notifications (PII & SDP stay on Clerk-JWKS API).
 */
export function joinLiveVitalsRoom(handlers: LiveRoomSubscriptionHandlers): LiveRoomHandle | null {
  const client = getRealtimeClient();
  if (!client) return null;

  let channel: RealtimeChannel | null = client.channel(LIVE_VITALS_ROOM, {
    config: {
      presence: { key: handlers.presenceKey },
      broadcast: { self: false },
    },
  });

  if (handlers.onPresenceSync) {
    channel.on('presence', { event: 'sync' }, () => {
      if (!channel) return;
      const state = channel.presenceState();
      const ids: string[] = [];
      for (const entries of Object.values(state)) {
        for (const item of entries) {
          const rec = item as Record<string, unknown>;
          if (rec.active === true && typeof rec.session_id === 'string') {
            ids.push(rec.session_id);
          }
        }
      }
      handlers.onPresenceSync?.(ids);
    });
  }

  if (handlers.onBroadcast) {
    channel.on('broadcast', { event: 'pulso-signal' }, ({ payload }) => {
      if (payload && typeof payload === 'object' && typeof (payload as RoomBroadcastPayload).session_id === 'string') {
        handlers.onBroadcast?.(payload as RoomBroadcastPayload);
      }
    });
  }

  channel.subscribe(async (status) => {
    if (status === 'SUBSCRIBED' && channel && handlers.initialPresence) {
      await channel.track(handlers.initialPresence).catch(() => {});
    }
  });

  return {
    async updatePresence(state) {
      if (!channel) return;
      await channel.track(state).catch(() => {});
    },
    async notify(payload) {
      if (!channel) return;
      await channel
        .send({
          type: 'broadcast',
          event: 'pulso-signal',
          payload,
        })
        .catch(() => {});
    },
    async close() {
      const target = channel;
      channel = null;
      if (!target) return;
      await target.untrack().catch(() => {});
      await client.removeChannel(target).catch(() => {});
    },
  };
}
