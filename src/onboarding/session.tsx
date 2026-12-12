import { createContext, useContext } from 'react';
import type { Client, SupabaseConfig } from './api';

export interface OwnerSession { client: Client; cfg: SupabaseConfig; openSell: boolean }
export const OwnerSessionContext = createContext<OwnerSession | null>(null);
export const useOwnerSession = () => useContext(OwnerSessionContext);
