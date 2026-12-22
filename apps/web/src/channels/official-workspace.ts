import { useSession } from '../auth/SessionProvider.js';

// This is a presentation scope, never an authorization or transport switch.
export function useOfficialWorkspace() {
  const {session}=useSession();
  return window.location.hostname==='jrc-broker.jrcws.cloud' &&
    session?.activeOrganization.slug==='grupo-jrc';
}
