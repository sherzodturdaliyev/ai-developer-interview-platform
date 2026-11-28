import { AppError } from "../common/errors.js";

export type AIErrorKind = "NOT_CONFIGURED" | "UNAVAILABLE" | "INVALID_OUTPUT";

export interface AIErrorDetails {
  /** Last HTTP status from the provider, when there was one. */
  httpStatus?: number;
  /** True when trying another model could help (404, 429, 5xx, timeout, network error). */
  fallbackEligible?: boolean;
}

/** Internal AI failure. The message may contain provider details and is never sent to candidates. */
export class AIError extends AppError {
  constructor(
    public readonly kind: AIErrorKind,
    public readonly provider: string,
    internalMessage: string,
    details: AIErrorDetails = {},
  ) {
    super(
      kind === "NOT_CONFIGURED" ? 503 : 502,
      kind === "NOT_CONFIGURED" ? "AI_NOT_CONFIGURED" : "AI_UNAVAILABLE",
      kind === "NOT_CONFIGURED"
        ? "AI kaliti sozlanmagan. Administrator muhit o'zgaruvchilarini sozlashi kerak."
        : "AI xizmati vaqtincha ishlamayapti. Keyinroq qayta urinib ko'ring.",
    );
    this.internal = internalMessage;
    this.httpStatus = details.httpStatus;
    this.fallbackEligible = details.fallbackEligible ?? false;
  }
  readonly internal: string;
  readonly httpStatus?: number;
  readonly fallbackEligible: boolean;
}
