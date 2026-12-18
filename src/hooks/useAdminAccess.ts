import { useQuery } from '@tanstack/react-query';
import { useAppContext } from '@/context/AppContext';
import supabase from '@/lib/supabase';

export function useAdminAccess() {
  const { user, loading } = useAppContext();
  const check = useQuery({
    queryKey: ['can-manage-accounts', user?.id],
    enabled: !!user,
    gcTime: 0,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('can_manage_accounts');
      return !error && data === true;
    },
  });
  return { loading: loading || check.isLoading, adminId: check.data ? user?.id : null };
}
