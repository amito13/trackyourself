import { Redirect } from 'expo-router';
import { useCallback } from 'react';
import { Text } from 'react-native';
import { Brand, Button, Loading, Notice, Screen } from '@/components/ui';
import { useTheme } from '@/constants/theme';
import type { Repositories } from '@/db/repositories';
import { useData } from '@/features/app/data-context';
import { useLocalQuery } from '@/hooks/use-local-query';
import { useAuthStore } from '@/state/auth-store';
export default function Index() {
  const session = useAuthStore((s) => s.session);
  const { restore } = useData();
  const { ui } = useTheme();
  const restored = restore.status === 'ready';
  // Re-read the plan once the restore finishes; tagging the result means a read
  // from before the restore can never decide the route.
  const { data, error, reload } = useLocalQuery(
    useCallback(
      async (r: Repositories) => ({ restored, plan: await r.plans.get() }),
      [restored],
    ),
  );
  if (!session) return <Redirect href="/(auth)/sign-in" />;
  // Wait for a fresh install to get the account's data back before deciding
  // between home and onboarding; otherwise returning users start from zero.
  if (data?.restored) return <Redirect href={data.plan ? '/home' : '/onboarding'} />;
  return (
    <Screen>
      <Brand />
      {restore.status === 'running' && (
        <Text style={[ui.muted, { textAlign: 'center' }]}>Restoring your workouts…</Text>
      )}
      {restore.status === 'failed' ? (
        <>
          <Notice
            error
            message={`We couldn’t load your saved workouts. Check your internet connection and try again. (${restore.error})`}
            onRetry={restore.retry}
          />
          <Button title="Continue offline for now" secondary onPress={restore.skip} />
        </>
      ) : error ? (
        <Notice error message={error} onRetry={() => void reload()} />
      ) : (
        <Loading />
      )}
    </Screen>
  );
}
