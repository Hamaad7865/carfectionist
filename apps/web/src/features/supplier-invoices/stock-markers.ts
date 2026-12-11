/** The note written on a credit note's stock-out movements. It is also how a retry knows which products are done. */
export const returnMarker = (invoiceNumber: string | null, invoiceId: string) =>
  `Supplier credit note ${invoiceNumber ?? ""} [${invoiceId.slice(0, 8)}]`.replace("  ", " ");
