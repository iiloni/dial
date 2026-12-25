import {
  API_PROTOCOL_HEADER,
  API_PROTOCOL_VERSION,
  type CompatibilityIssue,
  protocolCompatibility,
  protocolErrorSchema,
} from '@dial/shared';

export class CompatibilityError extends Error {
  constructor(readonly issue: CompatibilityIssue) {
    super(
      issue === 'client-too-old'
        ? 'This app is older than the server. Update it and try again.'
        : 'The server is older than this app. Ask its admin to update it.',
    );
  }
}

/** `fetch` for the API's data requests, which the server answers only to a protocol it speaks. */
export const compatibleFetch: typeof fetch = async (input, init) => {
  const headers = new Headers(init?.headers);
  headers.set(API_PROTOCOL_HEADER, String(API_PROTOCOL_VERSION));
  const response = await fetch(input, { ...init, headers });
  if (response.status === 426) {
    const error = protocolErrorSchema.safeParse(
      await response
        .clone()
        .json()
        .catch(() => null),
    );
    const issue = error.success
      ? protocolCompatibility(API_PROTOCOL_VERSION, error.data.protocol)
      : null;
    if (issue) throw new CompatibilityError(issue);
  }
  return response;
};
