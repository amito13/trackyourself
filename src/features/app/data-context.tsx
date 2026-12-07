import { AppState } from 'react-native';
import { addNetworkStateListener, getNetworkStateAsync } from 'expo-network';
import { createSyncController, type SyncState } from '@/db/sync/controller';
import { restoreFromCloud } from '@/db/sync/restore';
import { uploadPending } from '@/db/sync/upload';
import { supabase } from '@/lib/supabase';
import type { Repositories } from '@/db/repositories';
import { useAuthStore } from '@/state/auth-store';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

/**
 * checking/running: copying cloud data onto this device (fresh install).
 * failed: could not reach the cloud; the user can retry or continue offline.
 * ready: restored earlier, just now, or skipped for this launch.
 */
export type RestoreStatus = 'checking' | 'running' | 'failed' | 'ready';
interface RestoreState {
  status: RestoreStatus;
  error: string | null;
  retry: () => void;
  skip: () => void;
}
interface DataState {
  repositories: Repositories | null;
  error: string | null;
  retry: () => void;
  sync: SyncState;
  restore: RestoreState;
}
const DataContext = createContext<DataState>({
  restore: { status: 'checking', error: null, retry: () => {}, skip: () => {} },
  sync: { status: 'pending', pending: 0, error: null, lastSyncedAt: null },
  repositories: null,
  error: null,
  retry: () => {},
});

export function DataProvider({ children }: { children: ReactNode }) {
  const user = useAuthStore((s) => s.user);
  const [state, setState] = useState<{
    userId: string;
    repositories: Repositories | null;
    error: string | null;
  } | null>(null);
  const [sync, setSync] = useState<SyncState>({ status: 'pending', pending: 0, error: null, lastSyncedAt: null });
  const [attempt, setAttempt] = useState(0);
  const [restore, setRestore] = useState<{
    repositories: Repositories;
    status: RestoreStatus;
    error: string | null;
  } | null>(null);
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  useEffect(() => {
    const currentUser = useAuthStore.getState().user;
    if (!currentUser) return;
    let cancelled = false;
    const load = async () => {
      try {
        const { openRepositories } = await import('@/db/sqlite/open');
        const repositories = await openRepositories(currentUser.id);
        await repositories.profile.cacheIdentity({
          id: currentUser.id,
          name:
            currentUser.user_metadata.full_name ??
            currentUser.user_metadata.name ??
            'Athlete',
          email: currentUser.email ?? null,
          avatarUrl: currentUser.user_metadata.avatar_url ?? null,
        });
        if (!cancelled) setState({ userId: currentUser.id, repositories, error: null });
      } catch (error) {
        if (!cancelled)
          setState({
            userId: currentUser.id,
            repositories: null,
            error:
              error instanceof Error ? error.message : 'Could not open your saved data.',
          });
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [user?.id, attempt]);
  const repositories = state?.userId === user?.id ? (state?.repositories ?? null) : null;
  useEffect(() => {
    if (!repositories) return;
    let cancelled = false;
    const update = (status: RestoreStatus, error: string | null = null) => {
      if (!cancelled) setRestore({ repositories, status, error });
    };
    void (async () => {
      try {
        if (await repositories.restore.isDone()) return update('ready');
        update('running');
        await restoreFromCloud(repositories, supabase);
        update('ready');
      } catch (error) {
        update('failed', error instanceof Error ? error.message : String(error));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [repositories, restoreAttempt]);
  const restoreStatus: RestoreStatus =
    restore?.repositories === repositories ? restore.status : 'checking';
  useEffect(() => {
    // Uploads wait for the restore: a fresh install must not push its empty
    // profile or a new plan over the account's saved data.
    if (!repositories || restoreStatus !== 'ready') return;
    const controller = createSyncController(repositories,
      (isCurrent) => uploadPending(repositories, supabase, isCurrent), setSync);
    controller.setActive(AppState.currentState !== 'background' && AppState.currentState !== 'inactive');
    let disposed = false;
    let receivedNetworkEvent = false;
    const network = addNetworkStateListener((value) => {
      receivedNetworkEvent = true;
      controller.setOnline(value.isConnected !== false && value.isInternetReachable !== false);
    });
    void getNetworkStateAsync().then((value) => {
      if (!disposed && !receivedNetworkEvent) controller.setOnline(value.isConnected !== false && value.isInternetReachable !== false);
    }).catch(() => { if (!disposed && !receivedNetworkEvent) controller.setOnline(true); });
    const appState = AppState.addEventListener('change', (value) => controller.setActive(value === 'active'));
    return () => {
      disposed = true;
      controller.stop();
      network.remove();
      appState.remove();
    };
  }, [repositories, restoreStatus]);
  return (
    <DataContext.Provider
      value={{
        sync,
        restore: {
          status: restoreStatus,
          error: restore?.repositories === repositories ? restore.error : null,
          retry: () => setRestoreAttempt((n) => n + 1),
          // Continue offline for this launch; the restore runs again next time.
          skip: () => {
            if (repositories) setRestore({ repositories, status: 'ready', error: null });
          },
        },
        repositories,
        error: state?.userId === user?.id ? (state?.error ?? null) : null,
        retry: () => {
          setState(null);
          setAttempt((n) => n + 1);
        },
      }}
    >
      {children}
    </DataContext.Provider>
  );
}
export function useData() {
  return useContext(DataContext);
}
