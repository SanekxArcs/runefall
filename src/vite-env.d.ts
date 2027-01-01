/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Another address of the payment site, for development. */
  readonly VITE_PAY_URL?: string;
  /** '1' shows accounts: set it only where api/account.ts has its settings. */
  readonly VITE_ACCOUNTS?: string;
}
