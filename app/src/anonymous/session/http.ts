import { AnonymousError, AnonymousFailure, HttpStatus } from "@/anonymous/session/constants.ts";

export type HttpFetch = (url: string, init?: RequestInit) => Promise<Response>;

const ROBOT_CHECK_PATH = "/sorry/";
const SIGN_IN_HOST = "accounts.google.com";

function failureOfRedirect(location: string) {
  if (location.includes(ROBOT_CHECK_PATH)) {
    return AnonymousFailure.ROBOT_CHECK;
  }

  return location.includes(SIGN_IN_HOST) ? AnonymousFailure.SIGN_IN_REQUIRED : AnonymousFailure.UNEXPECTED_RESPONSE;
}

/**
 * The typed failure a response means, or undefined for a usable one. Redirects are never followed:
 * a bounce to Google's robot check or to sign-in is an answer, not a detour.
 */
function failureOf(response: Response) {
  const { status } = response;
  const isRedirect = status >= HttpStatus.REDIRECT_MIN && status <= HttpStatus.REDIRECT_MAX;
  if (isRedirect) {
    return failureOfRedirect(response.headers.get("location") ?? "");
  }

  if (status === HttpStatus.TOO_MANY_REQUESTS) {
    return AnonymousFailure.ROBOT_CHECK;
  }

  return response.ok ? undefined : AnonymousFailure.UNEXPECTED_RESPONSE;
}

/** The response, or the AnonymousError its status stands for. */
export function requireUsable({ response, genericFailure }: { response: Response; genericFailure?: AnonymousFailure }) {
  const failure = failureOf(response);
  if (!failure) {
    return response;
  }

  const isGeneric = failure === AnonymousFailure.UNEXPECTED_RESPONSE;
  throw new AnonymousError(isGeneric && genericFailure ? genericFailure : failure, `HTTP ${response.status}`);
}
