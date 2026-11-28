# Coach Feedback calls Claude from the phone with the Lifter's own API key

When a Session is finished, its log and the full training history are sent straight from the browser to the Anthropic API using an API key the Lifter pastes into Settings. We did this because DailyRep has no server yet (docs/adr/0002 puts Supabase sync later) and the only Lifter owns the key. We rejected a shared key baked into the build, because anyone who opened the site could read and spend it. A Supabase Edge Function holding the key is the better home once sign-in exists (docs/adr/0003).

## Consequences

- The key lives in `localStorage` on that phone only and is deliberately left out of backups. A new phone needs the key entered again.
- The reply is saved on the Session, so each Session is reviewed once. A review that fails for lack of signal can be requested later from History.
- Claude returns its Targets through a strict tool call alongside the written review. The app rounds them to each Exercise's Increment and offers each change one at a time; a Target changes only when the Lifter accepts, and never if the Exercise has changed since the review. Double Progression still sets every Target first.
- Each review is billed to the Lifter's Anthropic account (claude-opus-5-5, medium effort, refusal fallback on).
