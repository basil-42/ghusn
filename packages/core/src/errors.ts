export type CoreErrorCode =
  | "INVALID_RATE"
  | "INVALID_QUANTITY"
  | "INVALID_MARGIN"
  | "INVALID_AMOUNT"
  | "EMPTY_SHIPMENT"
  | "EMPTY_CART"
  | "INVALID_TRANSITION"
  | "INSUFFICIENT_STOCK"
  | "COST_REQUIRED"
  | "COUNT_REQUIRED"
  | "PROMO_DISCOUNT";

/** خطأ منطق عمل بكود ثابت، حتى تعرضه الواجهة برسالة عربية مناسبة. */
export class CoreError extends Error {
  constructor(
    readonly code: CoreErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "CoreError";
  }
}
