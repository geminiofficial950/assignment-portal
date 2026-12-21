// Short messages for problems the browser sees itself (no connection, server timeouts, file too big),
// so users never see "Request failed (504)" or a technical error.

export const OFFLINE_MESSAGE = "Could not reach the server. Check your internet connection and try again.";

export function friendlyStatus(status: number): string {
  if (status === 413) return "The file is too large to upload. Use a file under 20 MB.";
  if (status === 408 || status === 504) return "The server took too long. Please try again.";
  if (status === 502 || status === 503) return "The server is busy right now. Please try again in a minute.";
  if (status === 404) return "This item no longer exists. Please refresh the page.";
  if (status === 401 || status === 403) return "You don't have access to this.";
  if (status === 429) return "Too many requests. Please wait a minute and try again.";
  return "Something went wrong. Please try again.";
}
