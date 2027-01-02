/**
 * For tests of a state machine: every state that any run of moves can lead to, and every step between
 * them. A move is an event, with whatever else the step is judged by. States are told apart by
 * `nameOf`, so what never stops changing (a count, a time) must be left out of the name.
 */
export function walkStates<State, Move>({
  starts,
  moves,
  next,
  nameOf = state => JSON.stringify(state)
}: {
  starts: readonly State[];
  moves: readonly Move[];
  next: (options: { state: State; move: Move }) => State;
  nameOf?: (state: State) => string;
}) {
  const seen = new Map<string, State>();
  const waiting = [...starts];
  for (let state = waiting.pop(); state !== undefined; state = waiting.pop()) {
    const name = nameOf(state);
    if (seen.has(name)) {
      continue;
    }

    seen.set(name, state);
    for (const move of moves) {
      waiting.push(
        next({
          state,
          move
        })
      );
    }
  }

  const states = [...seen.values()];
  return {
    states,
    steps: states.flatMap(state =>
      moves.map(move => ({
        state,
        move,
        next: next({
          state,
          move
        })
      }))
    )
  };
}
