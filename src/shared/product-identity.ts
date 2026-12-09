/** Product identity the Host half reports to the browser half; never a credential. */
export interface ProductIdentity {
  /** Installed TokensCowork release, when the shell tells the Host (TokensCowork 0.8+ desktop). */
  readonly version?: string;
}

export const PRODUCT_CHANNEL = "/tokens-product";

/** The variable the TokensCowork desktop shell sets on the Host it launches. */
export const PRODUCT_VERSION_ENV = "TOKENSCOWORK_VERSION";

const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.+-]{1,48})?$/u;

/** A displayable release version, or undefined for anything else. */
export function productVersion(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const version = value.trim();
  return VERSION_PATTERN.test(version) ? version : undefined;
}
