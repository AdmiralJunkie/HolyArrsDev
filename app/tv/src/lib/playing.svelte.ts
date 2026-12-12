// Whether this person plays on the TV or only browses, from the start-up
// check. Home and the title page read it; Account can send them back to
// setting up.
import type { Check } from './startup.ts';

export const playing = $state<{ mode: 'checking' | 'ready' | 'setup' | 'browse'; check: Check | null }>({ mode: 'checking', check: null });
