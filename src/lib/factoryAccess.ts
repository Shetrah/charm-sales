import { useQuery } from '@tanstack/react-query';
import { rpc } from './supabase';
export type FactoryAccess={read:boolean;write:boolean;appoint:boolean};
export function useFactoryAccess(scope:string){return useQuery({queryKey:[scope,'factory-access'],queryFn:()=>rpc<FactoryAccess>('factory_access'),refetchInterval:10000,staleTime:0,retry:false});}
