// Registrato con `node --import ./test/register.js` (script npm test): risolve l'alias Vite '@legacy/…' = ../js/ di root,
// così i test possono importare src/lib/data.js come fa Vite.
import { register } from 'node:module';

register('./legacy-hooks.js', import.meta.url);
