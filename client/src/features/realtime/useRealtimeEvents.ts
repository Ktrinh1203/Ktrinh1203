import { useEffect, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/AuthContext';
import {
  createRealtimeController,
  DEVICE_SSE_EVENTS,
  type DeviceSseEventName,
  type RealtimeSnapshot,
  type RealtimeStreamController,
} from './realtimeLifecycle';

export const DEVICE_REALTIME_EVENT_NAME = 'neurolink:device-event';

const INITIAL_SNAPSHOT: RealtimeSnapshot = {
  state: 'DISCONNECTED',
  authExpired: false,
  reconnectAttempt: 0,
  connectionGeneration: 0,
  lastError: null,
  lastEventAt: null,
};

let sharedSnapshot: RealtimeSnapshot = { ...INITIAL_SNAPSHOT };
let activeController: RealtimeStreamController | null = null;
const subscribers = new Set<() => void>();

function updateSharedSnapshot(next: RealtimeSnapshot) {
  sharedSnapshot = next;
  for (const listener of subscribers) {
    listener();
  }
}

function subscribeRealtimeSnapshot(listener: () => void): () => void {
  subscribers.add(listener);
  return () => {
    subscribers.delete(listener);
  };
}

function getRealtimeSnapshot(): RealtimeSnapshot {
  return sharedSnapshot;
}

export function triggerRealtimeReconnect(): Promise<void> {
  if (!activeController) return Promise.resolve();
  return activeController.reconnectNow();
}

export function useRealtimeStatus(): RealtimeSnapshot & { reconnectNow: () => Promise<void> } {
  const snap = useSyncExternalStore(
    subscribeRealtimeSnapshot,
    getRealtimeSnapshot,
    getRealtimeSnapshot,
  );
  return {
    ...snap,
    reconnectNow: triggerRealtimeReconnect,
  };
}

const DEVICE_SSE_SET = new Set<string>(DEVICE_SSE_EVENTS);

export function useRealtimeEvents(enabled?: boolean) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const isActive = enabled ?? Boolean(user?.id);

  useEffect(() => {
    if (!isActive || typeof EventSource === 'undefined') {
      updateSharedSnapshot({
        ...INITIAL_SNAPSHOT,
        connectionGeneration: sharedSnapshot.connectionGeneration,
      });
      return;
    }

    const controller = createRealtimeController({
      onStateChange: (snap) => {
        updateSharedSnapshot(snap);
      },
      onEvent: (eventName, payload) => {
        if (eventName === 'message:new') {
          void queryClient.invalidateQueries({ queryKey: ['messages'] });
          void queryClient.invalidateQueries({ queryKey: ['conversations'] });
          return;
        }
        if (eventName === 'notification:new') {
          void queryClient.invalidateQueries({ queryKey: ['notifications'] });
          return;
        }
        if (eventName === 'payment:paid' || eventName === 'wallet:updated') {
          void queryClient.invalidateQueries({ queryKey: ['rewards'] });
          void queryClient.invalidateQueries({ queryKey: ['wallet'] });
          void queryClient.invalidateQueries({ queryKey: ['my-wallet'] });
          void queryClient.invalidateQueries({ queryKey: ['payments'] });
          return;
        }
        if (DEVICE_SSE_SET.has(eventName)) {
          if (typeof window !== 'undefined') {
            window.dispatchEvent(
              new CustomEvent(DEVICE_REALTIME_EVENT_NAME, {
                detail: { type: eventName as DeviceSseEventName, payload },
              }),
            );
          }
          if (eventName !== 'device:waveform') {
            void queryClient.invalidateQueries({ queryKey: ['devices'] });
          }
        }
      },
    });

    activeController = controller;
    void controller.connect();

    return () => {
      if (activeController === controller) {
        activeController = null;
      }
      controller.dispose();
      updateSharedSnapshot({
        ...INITIAL_SNAPSHOT,
        connectionGeneration: sharedSnapshot.connectionGeneration,
      });
    };
  }, [isActive, queryClient]);

  return useRealtimeStatus();
}
