// Errors meant for the person or agent at the prompt: printed as one "error: …" line.
export class UserError extends Error {}

export function fail(message) {
  throw new UserError(message);
}
