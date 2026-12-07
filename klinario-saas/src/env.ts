export type Env = {
  DB: D1Database;
  CHALLENGES: KVNamespace;
  ENVIRONMENT: string;
  ALLOWED_ORIGIN?: string;
  AUTH_SECRET?: string;
  ENTITLEMENT_PRIVATE_KEY?: string;
  ATLOS_MERCHANT_ID?: string;
  ATLOS_API_SECRET?: string;
  ATLOS_POSTBACK_URL?: string;
  ATLOS_API_BASE?: string;
  RP_ID?: string;
  RP_NAME?: string;
  RP_ORIGIN?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM?: string;
  ANDROID_SHA256_FINGERPRINT?: string;
};
