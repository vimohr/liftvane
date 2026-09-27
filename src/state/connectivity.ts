import { Network } from '@capacitor/network';
import { create } from 'zustand';

interface ConnectivityState {
  online: boolean;
  connectionType: string;
}

export const useConnectivity = create<ConnectivityState>(() => ({
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  connectionType: 'unknown',
}));

let started = false;

/** Subscribes the store to network status changes; safe to call more than once. */
export async function startConnectivityMonitoring(): Promise<void> {
  if (started) return;
  started = true;
  const status = await Network.getStatus();
  useConnectivity.setState({ online: status.connected, connectionType: status.connectionType });
  await Network.addListener('networkStatusChange', (change) => {
    useConnectivity.setState({ online: change.connected, connectionType: change.connectionType });
  });
}
