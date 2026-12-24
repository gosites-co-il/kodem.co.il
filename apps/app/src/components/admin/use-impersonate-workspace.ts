import { useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '../../lib/api';
import { ROUTES } from '../../lib/constants';
import { useAuth } from '../../providers/auth-provider';

/** Opens a customer's workspace as the platform admin. Throws when refused. */
export function useImpersonateWorkspace() {
  const router = useRouter();
  const { setSession } = useAuth();
  return useCallback(
    async (workspaceId: string) => {
      const result = await api.adminImpersonateWorkspace(workspaceId);
      setSession({
        user: result.user,
        workspace: result.workspace,
        role: result.role,
        token: result.accessToken ?? result.token,
        impersonating: true,
      });
      router.push(ROUTES.dashboard);
    },
    [router, setSession],
  );
}
