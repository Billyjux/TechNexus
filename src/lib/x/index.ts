import { X_BEARER_TOKEN, hasX } from "@/lib/env";

import { XApiV2Provider } from "./api-v2";
import {
  XNotConfiguredError,
  type XPost,
  type XProvider,
  type XRateLimitState,
  type XSearchOptions,
  type XTimelineOptions,
  type XUser,
} from "./provider";

export {
  XApiError,
  XNotConfiguredError,
  XRateLimitError,
  type XPost,
  type XProvider,
  type XRateLimitState,
  type XUser,
} from "./provider";

/**
 * Stand-in used when no credentials are configured.
 *
 * Reads resolve to empty rather than throwing, so pages and the ingestion loop
 * render a NOT CONFIGURED state instead of an error. Operations that only make
 * sense with real credentials — adding an account, which requires verifying the
 * handle — throw XNotConfiguredError so the UI can say precisely what is missing.
 */
class NullXProvider implements XProvider {
  readonly name = "x-not-configured";
  readonly live = false;

  async getUser(): Promise<XUser | null> {
    throw new XNotConfiguredError();
  }
  async getUserPosts(): Promise<XPost[]> {
    return [];
  }
  async searchPosts(): Promise<XPost[]> {
    return [];
  }
  async getPost(): Promise<XPost | null> {
    return null;
  }
  async getThread(): Promise<XPost[]> {
    return [];
  }
  rateLimitState(): XRateLimitState | null {
    return null;
  }
}

let cached: XProvider | null = null;

/**
 * Resolves the active X provider. Swap the constructed implementation here to
 * change transports; no call site outside this module names a concrete class.
 */
export function getXProvider(): XProvider {
  if (cached) return cached;
  cached = hasX ? new XApiV2Provider(X_BEARER_TOKEN) : new NullXProvider();
  return cached;
}

export type { XTimelineOptions, XSearchOptions };
