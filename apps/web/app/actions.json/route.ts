// /actions.json (Solana Actions): the ticket's links are Actions, so a /cover link unfurls as a
// Blink that buys the cover. Query parameters carry over to the API path.
import { ACTION_HEADERS } from '@/server/blink';

const RULES = { rules: [{ pathPattern: '/cover', apiPath: '/api/actions/cover' }] };

export function GET() {
  return Response.json(RULES, { headers: ACTION_HEADERS });
}

export function OPTIONS() {
  return new Response(null, { headers: ACTION_HEADERS });
}
